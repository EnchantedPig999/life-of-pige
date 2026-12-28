// Strava → Life of Pige run sync. Runs hourly on GitHub Actions (.github/workflows/strava.yml).
// The app's "Connect Strava" button sends you through Strava's sign-in and saves the one-time code
// (plus the public Client ID) in users/<uid>/sync/strava. This script swaps that code for a refresh token
// (needs the STRAVA_CLIENT_SECRET secret), keeps the rotating refresh token in the same doc, and saves
// every run to users/<uid>/strun/s<activityId>. Mile splits come from the activity detail (a few per run
// of the job, to stay inside Strava's rate limits). Runs from the last 3 days also check off the "Run" habit.
import crypto from "node:crypto";

const SA = JSON.parse(process.env.FIREBASE_SA || "{}");
const UID = process.env.OWNER_UID, SECRET = process.env.STRAVA_CLIENT_SECRET, FULL = process.env.FULL === "true";
const BASE = `https://firestore.googleapis.com/v1/projects/${SA.project_id}/databases/(default)/documents/users/${UID}`;
if (!SA.private_key || !UID) { console.error("Missing FIREBASE_SA or OWNER_UID"); process.exit(1); }

async function gtoken() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url"), now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", typ: "JWT" }), body = b64({ iss: SA.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(head + "." + body).sign(SA.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${sig}` }) });
  const j = await r.json(); if (!j.access_token) throw new Error("Token error: " + JSON.stringify(j)); return j.access_token;
}
const H = { authorization: "Bearer " + await gtoken() };

// ---- Firestore REST: full value encode/decode ----
const enc = v => v == null ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : typeof v === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } } : { stringValue: String(v) };
const dec = v => !v || "nullValue" in v ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue
  : "timestampValue" in v ? Date.parse(v.timestampValue) : "arrayValue" in v ? (v.arrayValue.values || []).map(dec) : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)])) : null;
const flat = d => ({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, x]) => [k, dec(x)])) });
async function list(col) { const out = []; let page = ""; do { const r = await fetch(`${BASE}/${col}?pageSize=300${page ? "&pageToken=" + page : ""}`, { headers: H }), j = await r.json(); if (j.error) throw new Error(col + ": " + j.error.message); (j.documents || []).forEach(d => out.push(flat(d))); page = j.nextPageToken || ""; } while (page); return out; }
async function get(col, id) { const r = await fetch(`${BASE}/${col}/${id}`, { headers: H }); if (r.status === 404) return null; const j = await r.json(); if (j.error) throw new Error(j.error.message); return flat(j); }
// set only the given fields (fields the app adds, like the run type `rt`, are kept)
async function patch(col, id, o, del = []) {
  const keys = [...Object.keys(o), ...del], mask = keys.map(k => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
  const r = await fetch(`${BASE}/${col}/${id}?${mask}`, { method: "PATCH", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)])) }) });
  if (!r.ok) throw new Error(`save ${col}/${id}: ${r.status} ${await r.text()}`);
}

const st = await get("sync", "strava");
if (!st) { console.log("Strava isn't connected in the app."); process.exit(0); }
const fail = async msg => { console.error(msg); await patch("sync", "strava", { st: "error", msg, at: Date.now() }); process.exit(1); };
if (!SECRET) await fail("STRAVA_CLIENT_SECRET is missing in GitHub → Settings → Secrets → Actions");
if (!st.cid) await fail("No Strava Client ID saved. Paste it in the app's Strava card and tap Connect again.");

// ---- Strava token: first time swap the code, after that refresh (the refresh token can rotate) ----
const tok = async body => { const r = await fetch("https://www.strava.com/oauth/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_id: st.cid, client_secret: SECRET, ...body }) }); const j = await r.json(); return r.ok && j.access_token ? j : Promise.reject(new Error(j.message || JSON.stringify(j))); };
let T;
try { T = st.code ? await tok({ code: st.code, grant_type: "authorization_code" }) : st.refresh ? await tok({ refresh_token: st.refresh, grant_type: "refresh_token" }) : null; }
catch (e) { await fail((st.code ? "Couldn't finish connecting" : "Strava sign-in expired") + ": " + e.message + ". Tap Connect Strava again."); }
if (!T) await fail("Not connected yet. Tap Connect Strava in the app.");
const meta = { refresh: T.refresh_token, ...(T.athlete ? { ath: [T.athlete.firstname, T.athlete.lastname].filter(Boolean).join(" ") } : {}) };
await patch("sync", "strava", meta, st.code ? ["code"] : []);   // save the new refresh token right away
const S = { authorization: "Bearer " + T.access_token };
const sget = async path => { const r = await fetch("https://www.strava.com/api/v3" + path, { headers: S }); if (r.status === 429) throw Object.assign(new Error("rate"), { rate: 1 }); const j = await r.json(); if (!r.ok) throw new Error(path + ": " + (j.message || r.status)); return j; };

// ---- Runs ----
const RUN = /^(Run|TrailRun|VirtualRun)$/, mi = m => Math.round(m / 1609.344 * 100) / 100;
const after = FULL || !st.last ? 0 : st.last - 14 * 864e2;   // re-read the last 2 weeks so edits in Strava come through
let acts = [], page = 1, rated = false;
try { for (;;) { const a = await sget(`/athlete/activities?per_page=100&page=${page}${after ? "&after=" + Math.floor(after) : ""}`); acts.push(...a); if (a.length < 100 || page++ >= 30) break; } }
catch (e) { if (e.rate) rated = true; else await fail("Reading Strava activities failed: " + e.message); }
const runs = acts.filter(a => RUN.test(a.sport_type || a.type));
// counts only (the repo is public, so logs never show names or routes)
const types = {}; acts.forEach(a => { const t = a.sport_type || a.type; types[t] = types[t] || { n: 0, last: "" }; types[t].n++; const d = (a.start_date_local || "").slice(0, 10); if (d > types[t].last) types[t].last = d; });
console.log("Activity types from Strava:", Object.entries(types).map(([t, v]) => `${t} ×${v.n} (newest ${v.last})`).join(", ") || "none");
// what's already saved: list everything on a big import, else read just these runs (keeps Firestore reads low)
const have = new Map();
if (runs.length > 40) (await list("strun")).forEach(d => have.set(d.id, d));
else for (const a of runs) { const d = await get("strun", "s" + a.id); if (d) have.set(d.id, d); }
let saved = 0, splits = 0, last = st.last || 0;
const wantSplits = runs.filter(a => !(have.get("s" + a.id) || {}).sp).sort((a, b) => b.start_date < a.start_date ? -1 : 1).slice(0, 25).map(a => a.id);
for (const a of runs) {
  const id = "s" + a.id, old = have.get(id) || {}, t = Date.parse(a.start_date) / 1000; if (t > last) last = t;
  const o = { date: a.start_date_local.slice(0, 10), time: a.start_date_local.slice(11, 16), name: a.name || "Run", dist: mi(a.distance), secs: a.moving_time, el: a.elapsed_time,
    elev: Math.round((a.total_elevation_gain || 0) * 3.28084), sport: a.sport_type || a.type, wt: a.workout_type ?? 0, ...(a.average_heartrate ? { hr: Math.round(a.average_heartrate) } : {}),
    ...(a.max_heartrate ? { mhr: Math.round(a.max_heartrate) } : {}), ...(a.average_cadence ? { cad: Math.round(a.average_cadence * 2) } : {}), src: "strava" };
  if (!rated && wantSplits.includes(a.id)) {
    try { const d = await sget("/activities/" + a.id); o.sp = (d.splits_standard || []).map(s => ({ d: mi(s.distance), s: s.moving_time, e: Math.round((s.elevation_difference || 0) * 3.28084), ...(s.average_heartrate ? { hr: Math.round(s.average_heartrate) } : {}) })); splits++; }
    catch (e) { if (e.rate) rated = true; else console.log("splits skipped for", a.id, e.message); }
  }
  const same = ["date", "time", "name", "dist", "secs", "el", "elev", "sport", "wt", "hr", "mhr", "cad"].every(k => old[k] === o[k]);
  if (same && !o.sp) continue;
  await patch("strun", id, o); saved++;
}

// ---- Check off the Run habit for runs in the last 3 days (keeps the bigger time) ----
const push = await get("push", "main"), tz = (push && push.tz) || "America/New_York";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const back = n => { const d = new Date(today + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const recent = new Set([today, back(1), back(2)]), runAct = (await list("act")).find(a => /^run(ning)?$/i.test((a.name || "").trim()));
let checked = 0;
if (runAct) {
  const byDay = {}; runs.forEach(a => { const d = a.start_date_local.slice(0, 10); if (recent.has(d)) byDay[d] = (byDay[d] || 0) + a.moving_time; });
  for (const [d, s] of Object.entries(byDay)) { const id = d + "_" + runAct.id, cur = await get("log", id), m = Math.max((cur && cur.mins) || 0, Math.round(s / 60)); if (!cur || m !== cur.mins) { await patch("log", id, { date: d, act: runAct.id, mins: m }); checked++; } }
}
await patch("sync", "strava", { st: "ok", msg: rated ? "Strava's rate limit hit; the rest comes next hour" : "", at: Date.now(), last, n: (runs.length > 40 ? have.size : st.n || 0) + runs.filter(a => !have.has("s" + a.id)).length });
console.log(`Strava: ${runs.length} runs read, ${saved} saved, ${splits} with new splits, ${checked} Run check-offs${rated ? " (rate limited)" : ""}`);
