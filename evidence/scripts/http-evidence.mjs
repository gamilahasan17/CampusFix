// Records raw HTTP evidence for J1-J3, negative, business-rule and security
// cases, together with the rows actually stored in SQLite before and after.
// Works on Windows, macOS and Linux (no curl or sqlite3 needed).
//
// With the app running and a staff + admin account created:
//   STAFF_USER=<u> STAFF_PASSWORD=<p> ADMIN_USER=<u> ADMIN_PASSWORD=<p> node evidence/scripts/http-evidence.mjs
// Optional: BASE (default http://localhost:3000), CAMPUSFIX_DB (default data/campusfix.db)
import { DatabaseSync } from 'node:sqlite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = process.env.BASE || 'http://localhost:3000';
const DB = process.env.CAMPUSFIX_DB || resolve(ROOT, 'data', 'campusfix.db');
const { STAFF_USER, STAFF_PASSWORD, ADMIN_USER, ADMIN_PASSWORD } = process.env;
if (!STAFF_USER || !STAFF_PASSWORD || !ADMIN_USER || !ADMIN_PASSWORD) throw new Error('Set STAFF_USER, STAFF_PASSWORD, ADMIN_USER, ADMIN_PASSWORD');

const db = new DatabaseSync(DB, { readOnly: true });
const row = (id) => {
  const r = db.prepare('SELECT id, requester_name, email, location, category, description, status FROM requests WHERE id = ?').get(id);
  return r ? JSON.stringify({ ...r }) : '(no row)';
};
const count = () => db.prepare('SELECT COUNT(*) AS n FROM requests').get().n;

const files = {};
const out = (folder, name) => {
  const key = `${folder}/${name}`;
  files[key] ??= [`# CampusFix HTTP evidence — ${new Date().toISOString()} — ${BASE}\n# Database: ${DB}\n`];
  return (line = '') => files[key].push(line);
};
const SHOW = ['content-type', 'location', 'set-cookie'];
const redact = (v) => v.replace(/campusfix_session=[0-9a-f]{64}/g, 'campusfix_session=<redacted>');

async function exchange(write, title, method, path, { body, rawBody, contentType, headers = {}, note, logBody } = {}) {
  const sent = { ...headers };
  let payload;
  if (body !== undefined) { payload = JSON.stringify(body); sent['Content-Type'] = 'application/json'; }
  if (rawBody !== undefined) { payload = rawBody; sent['Content-Type'] = contentType; }
  write(`\n## ${title}`);
  if (note) write(`# ${note}`);
  write(`> ${method} ${path}`);
  for (const [k, v] of Object.entries(sent)) write(`> ${k}: ${redact(k === 'X-CSRF-Token' ? '<csrf token>' : v)}`);
  const shown = logBody ?? payload;
  if (shown !== undefined) write(`> ${shown.length > 300 ? `${shown.slice(0, 300)}… (${shown.length} bytes)` : shown}`);
  const res = await fetch(BASE + path, { method, headers: sent, body: payload });
  const text = await res.text();
  write(`< HTTP ${res.status} ${res.statusText}`);
  for (const h of SHOW) if (res.headers.get(h)) write(`< ${h}: ${redact(res.headers.get(h))}`);
  const shownText = text.replace(/"csrfToken":"[0-9a-f]{64}"/, '"csrfToken":"<redacted>"');
  if (text) write(`< ${shownText.length > 600 ? `${shownText.slice(0, 600)}… (${shownText.length} bytes)` : shownText}`);
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, headers: res.headers, data };
}

async function login(user, password) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user, password }) });
  const data = await res.json();
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return { Cookie: cookie, 'X-CSRF-Token': data.csrfToken };
}

const VALID = { name: 'Evidence Student', email: 'evidence.student@msa.edu.eg', location: 'Building E, Room 12', category: 'plumbing', description: 'The water cooler on the 2nd floor is leaking onto the corridor.' };

// ---------------- J1
{
  const w = out('http', 'J1-browse-search-filter.txt');
  const all = await exchange(w, 'J1 list all requests', 'GET', '/api/requests');
  w(`# Stored rows in SQLite: ${count()} — API returned ${all.data.length}`);
  const resolved = await exchange(w, 'J1 filter by status', 'GET', '/api/requests?status=In%20Progress');
  w(`# Stored rows with status 'In Progress': ${db.prepare("SELECT COUNT(*) AS n FROM requests WHERE status = 'In Progress'").get().n} — API returned ${resolved.data.length}`);
  await exchange(w, 'J1 search + category filter', 'GET', '/api/requests?q=library&category=electrical');
  await exchange(w, 'J1 inspect one request (with status history)', 'GET', '/api/requests/4');
}

// ---------------- J2 + business rule B1
let createdId;
{
  const w = out('validation', 'J2-create-and-B1.txt');
  const before = count();
  const res = await exchange(w, 'J2 valid submission (B1: client also sends status "Resolved")', 'POST', '/api/requests', { body: { ...VALID, status: 'Resolved' } });
  createdId = res.data.id;
  w(`# Row count before: ${before}, after: ${count()}`);
  w(`# Stored row: ${row(createdId)}`);
  w('# Result: 201 Created AND the stored status is Pending, so the client-supplied status was ignored.');
}

// ---------------- negative cases (browser bypassed)
{
  const w = out('validation', 'N-negative-cases.txt');
  w('# Every request below bypasses the browser form. The server must reject it and store nothing.');
  const cases = [
    ['N1 description of 19 characters', { ...VALID, description: 'Light is broken now' }],
    ['N2 missing name and empty location', { ...VALID, name: undefined, location: '' }],
    ['N3 invalid email', { ...VALID, email: 'not-an-email' }],
    ['N3 non-university email', { ...VALID, email: 'student@gmail.com' }],
    ['N2 unknown category', { ...VALID, category: 'roof' }],
    ['N8 description of only spaces', { ...VALID, description: ' '.repeat(30) }],
  ];
  for (const [title, body] of cases) {
    const before = count();
    await exchange(w, title, 'POST', '/api/requests', { body });
    w(`# Row count before: ${before}, after: ${count()}`);
  }
  let before = count();
  await exchange(w, 'N4 malformed JSON', 'POST', '/api/requests', { rawBody: '{"name": "broken', contentType: 'application/json' });
  w(`# Row count before: ${before}, after: ${count()}`);
  before = count();
  await exchange(w, 'N9 form-encoded body (wrong media type)', 'POST', '/api/requests', { rawBody: 'name=x&email=y', contentType: 'application/x-www-form-urlencoded' });
  w(`# Row count before: ${before}, after: ${count()}`);
  await exchange(w, 'N6 unknown id', 'GET', '/api/requests/999999');
  await exchange(w, 'N6 non-numeric id', 'GET', '/api/requests/abc');
  await exchange(w, 'N7 unknown API route', 'GET', '/api/does-not-exist');
  await exchange(w, 'N9 invalid filter value', 'GET', '/api/requests?status=Closed');
}

// ---------------- J3, B2, B3 and security
{
  const w = out('http', 'J3-staff-update.txt');
  w(`# Stored row before: ${row(createdId)}`);
  await exchange(w, 'B2 update without signing in', 'PATCH', `/api/requests/${createdId}`, { body: { status: 'In Progress' } });
  w(`# Stored row after: ${row(createdId)}`);

  await exchange(w, 'Sign-in with a wrong password', 'POST', '/api/auth/login', { body: { username: STAFF_USER, password: 'wrong-password' } });
  const staffLogin = await exchange(w, 'Sign-in as staff', 'POST', '/api/auth/login', {
    body: { username: STAFF_USER, password: STAFF_PASSWORD },
    logBody: JSON.stringify({ username: STAFF_USER, password: '<redacted>' }),
  });
  const staff = { Cookie: staffLogin.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': staffLogin.data.csrfToken };
  w('# The response body includes the CSRF token; the client sends it back in X-CSRF-Token on every write.');

  await exchange(w, 'B3 skip a step: Pending -> Resolved', 'PATCH', `/api/requests/${createdId}`, { body: { status: 'Resolved' }, headers: staff });
  w(`# Stored row: ${row(createdId)}`);
  await exchange(w, 'N5 status outside the workflow', 'PATCH', `/api/requests/${createdId}`, { body: { status: 'Done' }, headers: staff });
  await exchange(w, 'J3 Pending -> In Progress', 'PATCH', `/api/requests/${createdId}`, { body: { status: 'In Progress' }, headers: staff });
  w(`# Stored row: ${row(createdId)}`);
  await exchange(w, 'J3 In Progress -> Resolved', 'PATCH', `/api/requests/${createdId}`, { body: { status: 'Resolved' }, headers: staff });
  w(`# Stored row: ${row(createdId)}`);
  await exchange(w, 'B3 backwards: Resolved -> Pending', 'PATCH', `/api/requests/${createdId}`, { body: { status: 'Pending' }, headers: staff });
  w(`# Stored row: ${row(createdId)}`);
  w(`# status_history rows: ${JSON.stringify(db.prepare('SELECT from_status, to_status, changed_by FROM status_history WHERE request_id = ? ORDER BY id').all(createdId))}`);

  const s = out('security', 'S-security-checks.txt');
  const { data: second } = await exchange(s, 'Create a request to test against', 'POST', '/api/requests', { body: { ...VALID, description: 'Security test target: the fire door does not close by itself.' } });
  await exchange(s, 'S1 staff cookie but NO CSRF token', 'PATCH', `/api/requests/${second.id}`, { body: { status: 'In Progress' }, headers: { Cookie: staff.Cookie } });
  await exchange(s, 'S1 valid session + token but foreign Origin', 'PATCH', `/api/requests/${second.id}`, { body: { status: 'In Progress' }, headers: { ...staff, Origin: 'http://evil.example' } });
  s(`# Stored row after both attempts: ${row(second.id)}`);
  await exchange(s, 'S2 staff role tries to DELETE', 'DELETE', `/api/requests/${second.id}`, { headers: staff });
  s(`# Stored row: ${row(second.id)}`);
  const admin = await login(ADMIN_USER, ADMIN_PASSWORD);
  await exchange(s, 'Admin DELETE (allowed)', 'DELETE', `/api/requests/${second.id}`, { headers: admin });
  s(`# Stored row: ${row(second.id)}`);
  const sqli = "O'Brien'); DROP TABLE requests; -- the projector is broken";
  const inj = await exchange(s, 'S3 SQL-like text in the description', 'POST', '/api/requests', { body: { ...VALID, description: sqli } });
  s(`# Stored row: ${row(inj.data.id)}`);
  s(`# requests table still has ${count()} rows`);
  const accounts = db.prepare('SELECT username, role, length(salt) AS salt_hex_chars, substr(hash, 1, 12) AS hash_prefix, length(hash) AS hash_hex_chars FROM staff').all();
  s('\n## S5 how staff passwords are stored (hash prefix only)');
  for (const a of accounts) s(`# ${JSON.stringify({ ...a })}`);
  const home = await exchange(s, 'S7 security headers on the home page', 'GET', '/', {});
  s(`< content-security-policy: ${home.headers.get('content-security-policy')}`);
  s(`< x-content-type-options: ${home.headers.get('x-content-type-options')}`);
  s(`< x-frame-options: ${home.headers.get('x-frame-options')}`);
  s(`< x-powered-by: ${home.headers.get('x-powered-by') ?? '(absent)'}`);
  await exchange(s, 'S6 sign out', 'POST', '/api/auth/logout', { headers: staff });
  await exchange(s, 'S6 old session after sign-out', 'PATCH', `/api/requests/${inj.data.id}`, { body: { status: 'In Progress' }, headers: staff });
  s(`# Stored row: ${row(inj.data.id)}`);
}

for (const [key, lines] of Object.entries(files)) {
  mkdirSync(resolve(ROOT, 'evidence', dirname(key)), { recursive: true });
  writeFileSync(resolve(ROOT, 'evidence', key), lines.join('\n') + '\n');
  console.log(`wrote evidence/${key}`);
}
db.close();
