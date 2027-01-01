// Streak reminders. Runs hourly on GitHub Actions (.github/workflows/reminders.yml).
// Reads the owner's data from Firestore with a service account, and sends a Web Push
// notification once a day, at the hour chosen in the app, if any streak is about to end.
// Streak rules mirror index.html: GAP=3, sleep goal GOAL=8, "at risk" = streak alive but
// not done today, yesterday or the day before.
import crypto from "node:crypto";
import webpush from "web-push";

const SA = JSON.parse(process.env.FIREBASE_SA || "{}");
const UID = process.env.OWNER_UID;
const PROJECT = SA.project_id;
const FORCE = process.env.FORCE === "true";
let GAP = 3, GOAL = 8; // overwritten from cfg/prefs (gap, sgoal: Settings → Your rules)
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/users/${UID}`;
const SITE = "https://enchantedpig999.github.io/life-of-pige/";

if (!SA.private_key || !UID || !process.env.VAPID_PRIVATE || !process.env.VAPID_PUBLIC) {
  console.error("Missing FIREBASE_SA, OWNER_UID, VAPID_PUBLIC or VAPID_PRIVATE");
  process.exit(1);
}

// ---- Google access token from the service account (JWT bearer flow) ----
async function token() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", typ: "JWT" });
  const body = b64({ iss: SA.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(head + "." + body).sign(SA.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${sig}` }) });
  const j = await r.json();
  if (!j.access_token) throw new Error("Token error: " + JSON.stringify(j));
  return j.access_token;
}
const TOKEN = await token();
const H = { authorization: "Bearer " + TOKEN };

// ---- Firestore REST helpers ----
const val = v => v == null ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue : null;
const flat = d => { const o = { id: d.name.split("/").pop() }; for (const [k, v] of Object.entries(d.fields || {})) o[k] = val(v); return o; };
// Shared household space: once the app has copied the data in (homes/pige/cfg/mig), bills / paid / ev come from there; private events are "evp"
const HBASE = BASE.replace(/users\/[^/]+$/, "homes/pige"), SHR = new Set(["bill", "paid", "acct", "bal", "goal", "ev"]);
let HOME = false;
async function list(col) {
  const out = []; let page = "";
  do {
    const r = await fetch(`${HOME && SHR.has(col) ? HBASE : BASE}/${col}?pageSize=300${page ? "&pageToken=" + page : ""}`, { headers: H });
    const j = await r.json(); if (j.error) throw new Error(col + ": " + j.error.message);
    (j.documents || []).forEach(d => out.push(flat(d))); page = j.nextPageToken || "";
  } while (page);
  return out;
}
async function patch(col, id, fields) {
  const mask = Object.keys(fields).map(k => "updateMask.fieldPaths=" + k).join("&");
  const f = {}; for (const [k, v] of Object.entries(fields)) f[k] = typeof v === "boolean" ? { booleanValue: v } : { stringValue: String(v) };
  await fetch(`${BASE}/${col}/${id}?${mask}`, { method: "PATCH", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ fields: f }) });
}

HOME = (await fetch(`${HBASE}/cfg/mig`, { headers: H })).ok;
const push = (await list("push")).find(d => d.id === "main");
if (!push || !push.on || !push.sub) { console.log("Reminders are off."); process.exit(0); }

// ---- Local date/hour in the phone's time zone ----
const tz = push.tz || "America/New_York";
const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map(p => [p.type, p.value]));
const TODAY = `${parts.year}-${parts.month}-${parts.day}`, HOUR = Number(parts.hour), WANT = push.hour ?? 19;
// Two daily checks: morning events summary (EVH, default 7 AM) and the evening streak/bill check (WANT)
const EVH = push.evHour ?? 7;
// Settings → Notifications can switch single reminders off: push.off = {eve, ev, noon, rdy, rev, res}
const OFF = push.off || {};
const EVE = FORCE || (!OFF.eve && HOUR >= WANT && push.lastSent !== TODAY), MORN = FORCE || (!OFF.ev && HOUR >= EVH && push.lastEv !== TODAY);
// Midday nudge (12 PM, only if nothing is logged yet today) and Sunday weekly review (7 PM Sundays)
const WD = new Date(TODAY + "T12:00:00Z").getUTCDay();
const NOON = !FORCE && !OFF.noon && HOUR >= (push.nudgeHour ?? 12) && HOUR < 18 && push.lastNudge !== TODAY;
const REV = !FORCE && !OFF.rev && WD === 0 && HOUR >= (push.revHour ?? 19) && push.lastRev !== TODAY;
// Morning readiness ping: the app stores today's score in sync/health (rdyDate, rdySc, rdyLab, rdyWhy) once the sleep sync lands
const HS = push.lastRdy !== TODAY && !FORCE && !OFF.rdy ? (await list("sync")).find(d => d.id === "health") : null;
const RDY = !!(HS && HS.rdyDate === TODAY && HS.rdySc != null);
// Monthly resolutions check-in (1st of the month, resHour default 19): the app keeps a summary in sync/res = {y, g:[{n, em, cur, s0, t, u, m}]}
const RESC = !FORCE && !OFF.res && TODAY.slice(8) === "01" && HOUR >= (push.resHour ?? 19) && push.lastRes !== TODAY;
const RS = RESC ? (await list("sync")).find(d => d.id === "res") : null;
console.log(`Local ${TODAY} ${HOUR}:00 (${tz}); evening hour ${WANT} (last ${push.lastSent || "never"}); events hour ${EVH} (last ${push.lastEv || "never"})`);
if (!EVE && !MORN && !NOON && !REV && !RDY && !RESC) { console.log("Nothing due this hour."); process.exit(0); }
const marks = FORCE ? {} : { ...(EVE ? { lastSent: TODAY } : {}), ...(MORN ? { lastEv: TODAY } : {}), ...(NOON ? { lastNudge: TODAY } : {}), ...(REV ? { lastRev: TODAY } : {}), ...(RDY ? { lastRdy: TODAY } : {}), ...(RESC ? { lastRes: TODAY } : {}) };

// ---- Streaks (same rules as the app) ----
const addD = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diff = (a, b) => Math.round((new Date(a + "T12:00:00Z") - new Date(b + "T12:00:00Z")) / 864e5);
const [acts, logs, sleep, cfgs] = await Promise.all([list("act"), list("log"), list("sleep"), list("cfg")]);
const PREFS = cfgs.find(x => x.id === "prefs") || {};
if (+PREFS.gap > 0) GAP = +PREFS.gap;
if (+PREFS.sgoal > 0) GOAL = +PREFS.sgoal;
const L = new Set(logs.map(l => l.id)), SL = Object.fromEntries(sleep.map(s => [s.id, s.hours]));
const done = (a, d) => a.auto === "sleep" ? (SL[d] != null && SL[d] >= GOAL) : L.has(d + "_" + a.id);
const streak = a => { let d = TODAY, g = 0, f = null; if (!done(a, d)) d = addD(d, -1); for (let i = 0; i < 3650; i++) { if (done(a, d)) { f = d; g = 0 } else if (++g >= GAP) break; d = addD(d, -1) } return f ? diff(TODAY, f) + 1 : 0; };
const risk = acts.map(a => ({ a, k: streak(a) })).filter(x => x.k > 0 && !done(x.a, TODAY) && !done(x.a, addD(TODAY, -1)) && !done(x.a, addD(TODAY, -2))).sort((x, y) => y.k - x.k);

// ---- Bills (same due-date rules as the app): unpaid, not autopay, due within 3 days or overdue ----
const [bills, paids] = await Promise.all([list("bill"), list("paid")]);
const PS = new Set(paids.map(p => p.id)), z2 = n => String(n).padStart(2, "0");
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const bdue = (b, y, m) => `${y}-${z2(m)}-${z2(Math.min(+b.day || 1, dim(y, m)))}`;
function bcyc(b, from, to) {
  const o = [];
  if (b.freq === "yearly") { for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) { const d = bdue(b, y, +b.month || 1); if (d >= from && d <= to) o.push(d) } return o }
  // "every": due every N months counting from b.start ("YYYY-MM")
  const N = b.freq === "every" ? Math.max(1, +b.every || 3) : 1, [sy, sm] = (b.start || "2000-01").split("-").map(Number);
  let [y, m] = from.split("-").map(Number);
  for (let i = 0; i < 600; i++) {
    const k = (y * 12 + m) - (sy * 12 + sm);
    if (N === 1 || (k >= 0 && k % N === 0)) {
      const ds = [...new Set([bdue(b, y, m), ...(b.freq === "twice" ? [bdue({ day: b.day2 || 15 }, y, m)] : [])])].sort();
      if (ds[0] > to) break; ds.forEach(d => { if (d >= from && d <= to) o.push(d) });
    } else if (bdue(b, y, m) > to) break;
    if (++m > 12) { m = 1; y++ }
  }
  return o;
}
const bnext = b => { for (const d of bcyc(b, b.since || TODAY, addD(TODAY, 800))) { if (b.auto && d < TODAY) continue; if (!PS.has(b.id + "_" + d)) return d } return null };
const due = bills.filter(b => !b.auto).map(b => ({ b, d: bnext(b) })).filter(x => x.d && diff(x.d, TODAY) <= 3).sort((x, y) => x.d < y.d ? -1 : 1);

// ---- Messages (short: at most 2 names) ----
const two = n => n.length > 2 ? `${n[0]}, ${n[1]} +${n.length - 2} more` : n.join(" & ");
const bpay = b => b.freq === "twice" ? (+b.amt || 0) / 2 : +b.amt || 0;
const usd = n => "$" + (+n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const when = d => { const n = diff(d, TODAY); return n === 0 ? "today" : n === 1 ? "tomorrow" : new Date(d + "T12:00:00Z").toLocaleString("en-US", { weekday: "long", timeZone: "UTC" }) };
const msgs = [];
if (RDY) msgs.push({ title: `☀️ Readiness ${HS.rdySc} · ${HS.rdyLab}`, body: HS.rdyWhy || "Tap to see your morning briefing.", url: SITE, tag: "ready" });
// ---- Today's events (same repeat rules as the app's evOn; keep in sync) ----
if (MORN) {
  const evs = [...await list("ev"), ...(HOME ? await list("evp") : [])], dd = TODAY.slice(8) * 1, mm = TODAY.slice(5, 7) * 1, yy = TODAY.slice(0, 4) * 1;
  const evOn = e => { if (!e.date || TODAY < e.date) return false; const n = diff(TODAY, e.date), ed = e.date.slice(8) * 1, em = e.date.slice(5, 7) * 1;
    return e.rep === "weekly" ? n % 7 === 0 : e.rep === "biweekly" ? n % 14 === 0 : e.rep === "monthly" ? dd === Math.min(ed, dim(yy, mm)) : e.rep === "yearly" ? mm === em && dd === Math.min(ed, dim(yy, mm)) : n === 0; };
  const t12 = t => { const [h, m] = t.split(":").map(Number); return (h % 12 || 12) + ":" + String(m).padStart(2, "0") + (h < 12 ? " AM" : " PM") };
  // US federal holidays (same list as the app; hidden if cfg/prefs.hol === false)
  const prefs = PREFS;
  const dow = (m, d) => new Date(Date.UTC(yy, m - 1, d)).getUTCDay(), md = (m, d) => `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const nth = (m, w, n) => md(m, 1 + ((w - dow(m, 1) + 7) % 7) + 7 * (n - 1)), last = (m, w) => { const L = dim(yy, m); return md(m, L - ((dow(m, L) - w + 7) % 7)) };
  const HOL = [[md(1, 1), "New Year's Day"], [nth(1, 1, 3), "Martin Luther King Jr. Day"], [nth(2, 1, 3), "Presidents' Day"], [last(5, 1), "Memorial Day"], [md(6, 19), "Juneteenth"], [md(7, 4), "Independence Day"], [nth(9, 1, 1), "Labor Day"], [nth(10, 1, 2), "Columbus Day"], [md(11, 11), "Veterans Day"], [nth(11, 4, 4), "Thanksgiving"], [md(12, 25), "Christmas Day"]];
  const hols = prefs.hol === false ? [] : HOL.filter(h => h[0] === TODAY).map(h => ({ title: "🇺🇸 " + h[1], allDay: true }));
  const today = hols.concat(evs.filter(evOn)).sort((a, b) => (a.allDay ? "" : a.start || "") < (b.allDay ? "" : b.start || "") ? -1 : 1);
  const lab = e => (e.allDay || !e.start ? "" : t12(e.start) + " ") + e.title;
  if (today.length === 1) { const e = today[0]; msgs.push({ title: `${e.title.startsWith("🇺🇸") ? "" : "📅 "}${e.title}${e.allDay || !e.start ? " today" : " at " + t12(e.start)}`, body: e.loc ? e.loc : "Tap to see your day.", url: SITE, tag: "events" }); }
  else if (today.length) msgs.push({ title: `📅 ${today.length} events today`, body: two(today.map(lab)) + ".", url: SITE, tag: "events" });
}
if (NOON && !logs.some(l => l.date === TODAY)) msgs.push({ title: "🐷 Nothing logged yet today", body: "Tap to check off your first task.", url: SITE, tag: "nudge" });
// resolutions: progress as of yesterday (so Jan 1 gives last year's final score), pace = straight line from the start value to the target over the year
if (RS && Array.isArray(RS.g) && RS.g.length) {
  const yd = addD(TODAY, -1), Y = +yd.slice(0, 4);
  if (+RS.y === Y) {
    const st = `${Y}-01-01`, nd = diff(`${Y}-12-31`, st) + 1, el = diff(yd, st) + 1, f = el / nd, monthsLeft = 12 - +yd.slice(5, 7);
    const fmtV = (u, v) => u === "$" ? usd(v) : (Math.round(v * 10) / 10).toLocaleString("en-US") + (u ? " " + u : "");
    const rows = RS.g.map(g => { const span = g.t - g.s0, dir = span >= 0 ? 1 : -1, hit = (g.cur - g.t) * dir >= 0, exp = g.s0 + span * f, behind = !hit && (exp - g.cur) * dir > Math.max(Math.abs(span) * .02, /^(\$|hrs|mi|lbs)$/.test(g.u) ? 0 : .999); return { ...g, hit, behind, need: Math.max(0, (g.t - g.cur) * dir) }; });
    const nh = rows.filter(r => r.hit).length, nb = rows.filter(r => r.behind);
    if (monthsLeft === 0) msgs.push({ title: `🏁 ${Y} final: ${nh} of ${rows.length} resolutions hit`, body: rows.map(r => (r.hit ? "✅ " : "⬜ ") + r.n).slice(0, 4).join(" · "), url: SITE, tag: "res" });
    else msgs.push({ title: `🏁 ${Y} check-in: ${rows.length - nb.length} on pace, ${nb.length} behind`, body: nb.length ? two(nb.map(r => `${r.n}${r.m === "sum" ? ` needs ${fmtV(r.u, r.need / monthsLeft)}/mo` : ` (${fmtV(r.u, r.cur)} of ${fmtV(r.u, r.t)})`}`)) : `All on pace 🔥 ${nh ? nh + " already done." : "Keep it going."}`, url: SITE, tag: "res" });
  }
}
if (REV) { const mon = addD(TODAY, -6), revs = await list("review"); if (!revs.some(r => r.id === mon)) msgs.push({ title: "📝 Your weekly review is ready", body: "2 minutes: see your week and pick next week's focus.", url: SITE, tag: "review" }); }
const names = risk.map(x => x.a.name);
if (!EVE) risk.length = 0, due.length = 0;
if (risk.length === 1) msgs.push({ title: `🔥 ${names[0]} streak ends today`, body: "Tap to keep it going.", url: SITE, tag: "streak" });
else if (risk.length) msgs.push({ title: `🔥 ${risk.length} streaks end today`, body: two(names) + ". Tap to keep them going.", url: SITE, tag: "streak" });
const over = due.filter(x => x.d < TODAY);
if (due.length === 1) { const { b, d } = due[0]; msgs.push(d < TODAY ? { title: `⚠️ ${b.name} is overdue`, body: `${usd(bpay(b))}${+b.extra > 0 ? ` + ${usd(b.extra)} extra` : ""} · Tap to mark it paid.`, url: SITE, tag: "bill" } : { title: `💵 ${b.name} due ${when(d)}`, body: `${usd(bpay(b))}${+b.extra > 0 ? ` + ${usd(b.extra)} extra` : ""} · Tap to mark it paid.`, url: SITE, tag: "bill" }); }
else if (due.length) msgs.push({ title: over.length ? `⚠️ ${due.length} bills need paying` : `💵 ${due.length} bills due soon`, body: two(due.map(x => x.b.name)) + ".", url: SITE, tag: "bill" });
if (!msgs.length && FORCE) msgs.push({ title: "🐷 Reminders are working", body: "This is a test. You'll get these when a streak is about to end or a bill is due.", url: SITE, tag: "test" });
if (!msgs.length) { console.log("Nothing to send."); if (Object.keys(marks).length) await patch("push", "main", marks); process.exit(0); }

// ---- Send ----
msgs.forEach(m => console.log("Message:", m.title, "-", m.body));
// Secrets pasted into GitHub can pick up spaces, line breaks or quotes; keep only URL-safe base64 characters
const clean = k => String(k || "").replace(/[^A-Za-z0-9_-]/g, "");
const VPRIV = clean(process.env.VAPID_PRIVATE);
if (VPRIV.length !== 43) { console.error(`VAPID_PRIVATE looks wrong (${VPRIV.length} characters after cleanup, expected 43). Re-paste it in GitHub secrets.`); process.exit(1); }
webpush.setVapidDetails(SITE, clean(process.env.VAPID_PUBLIC), VPRIV);
try {
  for (const m of msgs) { await webpush.sendNotification(JSON.parse(push.sub), JSON.stringify(m), { TTL: 6 * 3600 }); console.log("Sent:", m.title); }
  if (Object.keys(marks).length) await patch("push", "main", marks);
} catch (e) {
  console.error("Push failed:", e.statusCode, e.body || e.message);
  if (e.statusCode === 404 || e.statusCode === 410) { await patch("push", "main", { on: false }); console.log("Subscription expired; turned reminders off. Turn them on again in the app."); }
  process.exit(1);
}
