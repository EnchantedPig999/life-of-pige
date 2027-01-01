// Weekly encrypted backup. Runs on GitHub Actions (.github/workflows/backup.yml).
// Reads every collection under users/<uid> with the service account (except push / sync / old "events"),
// writes the same format as the app's "Back up" button, then encrypts it with BACKUP_PASSWORD
// (PBKDF2-SHA256 → AES-256-GCM, WebCrypto-compatible) so it is safe to keep on a public repo's Actions page.
// The app's Restore asks for the password and decrypts it in the browser.
import crypto from "node:crypto";
import fs from "node:fs";

const SA = JSON.parse(process.env.FIREBASE_SA || "{}"), UID = process.env.OWNER_UID, PASS = process.env.BACKUP_PASSWORD || "";
if (!SA.private_key || !UID) { console.error("Missing FIREBASE_SA or OWNER_UID"); process.exit(1); }
if (PASS.length < 8) { console.error("BACKUP_PASSWORD secret is missing or shorter than 8 characters. Add it in GitHub → Settings → Secrets → Actions."); process.exit(1); }
const DOC = `projects/${SA.project_id}/databases/(default)/documents/users/${UID}`, API = "https://firestore.googleapis.com/v1/";
const SKIP = new Set(["push", "sync", "events"]);

async function token() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url"), now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "RS256", typ: "JWT" }), body = b64({ iss: SA.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(head + "." + body).sign(SA.private_key, "base64url");
  const j = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + body + "." + sig }) })).json();
  if (!j.access_token) throw new Error("Token error: " + JSON.stringify(j));
  return j.access_token;
}
const H = { authorization: "Bearer " + await token() };

// Firestore REST value → plain JSON (maps, arrays, numbers, strings, booleans, null, timestamps)
const val = v => v == null ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue
  : "booleanValue" in v ? v.booleanValue : "nullValue" in v ? null : "timestampValue" in v ? v.timestampValue
  : "arrayValue" in v ? (v.arrayValue.values || []).map(val) : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : null;

const ids = []; let pt = "";
do { const j = await (await fetch(`${API}${DOC}:listCollectionIds`, { method: "POST", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ pageSize: 100, ...(pt ? { pageToken: pt } : {}) }) })).json();
  if (j.error) throw new Error(j.error.message); ids.push(...(j.collectionIds || [])); pt = j.nextPageToken || ""; } while (pt);

// Shared household space (homes/pige): once it's set up, Bills / Networth / shared Calendar are read from there instead of the old personal copies
const HDOC = DOC.replace(/users\/[^/]+$/, "homes/pige"), SHR = ["bill", "paid", "acct", "bal", "goal", "ev"];
const HOME = (await fetch(`${API}${HDOC}/cfg/mig`, { headers: H })).ok;
if (HOME) SHR.forEach(c => { if (!ids.includes(c)) ids.push(c) });
console.log(HOME ? "Shared household space: on" : "Shared household space: not set up");
const data = {}; let total = 0;
for (const col of ids.filter(c => !SKIP.has(c)).sort()) {
  const out = []; let page = "", base = HOME && SHR.includes(col) ? HDOC : DOC;
  do { const j = await (await fetch(`${API}${base}/${col}?pageSize=300${page ? "&pageToken=" + page : ""}`, { headers: H })).json();
    if (j.error) throw new Error(col + ": " + j.error.message);
    (j.documents || []).forEach(d => out.push({ id: d.name.split("/").pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)])) })); page = j.nextPageToken || "";
  } while (page);
  data[col] = out; total += out.length; console.log(`${col}: ${out.length}`);
}
const plain = Buffer.from(JSON.stringify({ app: "life-of-pige", v: 1, exported: new Date().toISOString(), data }));
const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), iter = 250000;
const key = crypto.pbkdf2Sync(PASS, salt, iter, 32, "sha256"), c = crypto.createCipheriv("aes-256-gcm", key, iv);
const ct = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
const name = `life-of-pige-backup-${new Date().toISOString().slice(0, 10)}.json`;
fs.writeFileSync(name, JSON.stringify({ app: "life-of-pige", enc: 1, kdf: "PBKDF2-SHA256", iter, salt: salt.toString("base64"), iv: iv.toString("base64"), data: ct.toString("base64") }));
console.log(`Saved ${name}: ${total} documents in ${Object.keys(data).length} collections (encrypted).`);
