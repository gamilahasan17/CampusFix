// HTTP-level tests against the real Express app and a real SQLite file.
// Every state-changing test checks the HTTP response AND the stored row,
// because a 2xx status alone does not prove the business result (Lecture 1).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, http, signIn, VALID, STAFF, ADMIN } from './helpers.js';

let srv;
before(async () => { srv = await startTestServer(); });
after(async () => { await srv.close(); });

const create = (body) => http(srv.base, 'POST', '/api/requests', { body });

// ------------------------------------------------------------- positive
test('P1 GET /api/requests returns 200 and every stored row', async () => {
  const res = await http(srv.base, 'GET', '/api/requests');
  assert.equal(res.status, 200);
  assert.equal(res.data.length, srv.count());
});

test('P2 filter by status returns only rows with that stored status', async () => {
  const res = await http(srv.base, 'GET', '/api/requests?status=Resolved');
  assert.equal(res.status, 200);
  assert.ok(res.data.length > 0);
  assert.ok(res.data.every((r) => r.status === 'Resolved'));
  const stored = srv.query("SELECT COUNT(*) AS n FROM requests WHERE status = 'Resolved'")[0].n;
  assert.equal(res.data.length, stored);
});

test('P3 search and category filter combine', async () => {
  const res = await http(srv.base, 'GET', '/api/requests?q=wi-fi&category=internet');
  assert.equal(res.status, 200);
  assert.equal(res.data.length, 1);
  assert.match(res.data[0].description, /Wi-Fi/);
});

test('P4 GET /api/requests/:id returns one request with its status history', async () => {
  const res = await http(srv.base, 'GET', '/api/requests/4');
  assert.equal(res.status, 200);
  assert.equal(res.data.id, 4);
  assert.deepEqual(res.data.history.map((h) => h.to), ['In Progress', 'Resolved']);
});

test('P5 valid POST returns 201 + Location and stores exactly one Pending row', async () => {
  const before = srv.count();
  const res = await create({ ...VALID, name: '  Test Student  ', email: 'Test.Student@MSA.edu.eg' });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('location'), `/api/requests/${res.data.id}`);
  assert.equal(srv.count(), before + 1);
  const row = srv.row(res.data.id);
  assert.equal(row.status, 'Pending');
  assert.equal(row.requester_name, 'Test Student');          // trimmed
  assert.equal(row.email, 'test.student@msa.edu.eg');       // normalised
  assert.equal(row.description, VALID.description);
});

test('P6 staff moves Pending -> In Progress -> Resolved; DB and history agree', async () => {
  const { data: created } = await create(VALID);
  const staff = await signIn(srv.base, STAFF);

  const r1 = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'In Progress' }, headers: staff.headers });
  assert.equal(r1.status, 200);
  assert.equal(srv.row(created.id).status, 'In Progress');

  const r2 = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'Resolved' }, headers: staff.headers });
  assert.equal(r2.status, 200);
  assert.equal(r2.data.status, 'Resolved');
  assert.equal(srv.row(created.id).status, 'Resolved');

  const history = srv.query('SELECT from_status, to_status, changed_by FROM status_history WHERE request_id = ? ORDER BY id', created.id);
  assert.deepEqual(history.map((h) => [h.from_status, h.to_status, h.changed_by]), [
    ['Pending', 'In Progress', STAFF.username],
    ['In Progress', 'Resolved', STAFF.username],
  ]);
});

test('P7 admin DELETE returns 204 and removes the row and its history', async () => {
  const { data: created } = await create(VALID);
  const admin = await signIn(srv.base, ADMIN);
  await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'In Progress' }, headers: admin.headers });
  const res = await http(srv.base, 'DELETE', `/api/requests/${created.id}`, { headers: admin.headers });
  assert.equal(res.status, 204);
  assert.equal(srv.row(created.id), undefined);
  assert.equal(srv.query('SELECT COUNT(*) AS n FROM status_history WHERE request_id = ?', created.id)[0].n, 0);
});

// ------------------------------------------------------------- negative (browser bypassed)
async function rejectedWithoutInsert(body, field) {
  const before = srv.count();
  const res = await create(body);
  assert.equal(res.status, 422);
  assert.equal(res.data.code, 'INVALID_INPUT');
  assert.ok(res.data.fields[field], `expected an error for ${field}`);
  assert.equal(srv.count(), before, 'no row may be inserted');
}

test('N1 description of 19 characters -> 422, no row stored', () =>
  rejectedWithoutInsert({ ...VALID, description: 'Light is broken now' }, 'description'));

test('N2 missing name, location and category -> 422, no row stored', async () => {
  await rejectedWithoutInsert({ ...VALID, name: undefined }, 'name');
  await rejectedWithoutInsert({ ...VALID, location: '' }, 'location');
  await rejectedWithoutInsert({ ...VALID, category: undefined }, 'category');
});

test('N3 invalid email and non-university email -> 422, no row stored', async () => {
  await rejectedWithoutInsert({ ...VALID, email: 'not-an-email' }, 'email');
  await rejectedWithoutInsert({ ...VALID, email: 'student@gmail.com' }, 'email');
});

test('N4 malformed JSON -> 400 controlled error without stack trace', async () => {
  const res = await http(srv.base, 'POST', '/api/requests', { rawBody: '{"name": "broken', headers: { 'Content-Type': 'application/json' } });
  assert.equal(res.status, 400);
  assert.deepEqual(res.data, { error: 'Invalid JSON body.', code: 'INVALID_JSON' });
});

test('N5 status value outside the workflow -> 422, row unchanged', async () => {
  const { data: created } = await create(VALID);
  const staff = await signIn(srv.base, STAFF);
  const res = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'Done' }, headers: staff.headers });
  assert.equal(res.status, 422);
  assert.equal(srv.row(created.id).status, 'Pending');
});

test('N6 unknown id -> 404; non-numeric id -> 400', async () => {
  assert.equal((await http(srv.base, 'GET', '/api/requests/999999')).status, 404);
  assert.equal((await http(srv.base, 'GET', '/api/requests/abc')).status, 400);
  const staff = await signIn(srv.base, STAFF);
  const res = await http(srv.base, 'PATCH', '/api/requests/999999', { body: { status: 'In Progress' }, headers: staff.headers });
  assert.equal(res.status, 404);
});

test('N7 unknown API route -> 404 JSON; unknown page -> 404 text', async () => {
  const api = await http(srv.base, 'GET', '/api/nothing-here');
  assert.equal(api.status, 404);
  assert.equal(api.data.code, 'ROUTE_NOT_FOUND');
  assert.equal((await http(srv.base, 'GET', '/no-such-page')).status, 404);
});

test('N8 description of only spaces -> 422 (checked after trimming)', () =>
  rejectedWithoutInsert({ ...VALID, description: ' '.repeat(30) }, 'description'));

test('N9 invalid filter value -> 422; wrong content type -> 415; body over 10 KB -> 413', async () => {
  assert.equal((await http(srv.base, 'GET', '/api/requests?status=Closed')).status, 422);
  const before = srv.count();
  const form = await http(srv.base, 'POST', '/api/requests', { rawBody: 'name=x', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(form.status, 415);
  const big = await create({ ...VALID, description: 'x'.repeat(11000) });
  assert.equal(big.status, 413);
  assert.equal(srv.count(), before);
});

// ------------------------------------------------------------- business rules
test('B1 client-supplied status is ignored: new request is stored as Pending', async () => {
  const res = await create({ ...VALID, status: 'Resolved' });
  assert.equal(res.status, 201);
  assert.equal(res.data.status, 'Pending');
  assert.equal(srv.row(res.data.id).status, 'Pending');
});

test('B2 status cannot change without a staff session (401), row unchanged', async () => {
  const { data: created } = await create(VALID);
  const res = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'In Progress' } });
  assert.equal(res.status, 401);
  assert.equal(srv.row(created.id).status, 'Pending');
});

test('B3 workflow order enforced: skip and backwards moves -> 409, row unchanged', async () => {
  const { data: created } = await create(VALID);
  const staff = await signIn(srv.base, STAFF);
  const skip = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'Resolved' }, headers: staff.headers });
  assert.equal(skip.status, 409);
  assert.equal(skip.data.code, 'INVALID_TRANSITION');
  assert.equal(srv.row(created.id).status, 'Pending');

  await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'In Progress' }, headers: staff.headers });
  await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'Resolved' }, headers: staff.headers });
  const back = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'Pending' }, headers: staff.headers });
  assert.equal(back.status, 409);
  assert.equal(srv.row(created.id).status, 'Resolved');
});

// ------------------------------------------------------------- security
test('S1 missing CSRF token or foreign Origin -> 403 and no change', async () => {
  const { data: created } = await create(VALID);
  const staff = await signIn(srv.base, STAFF);
  const noToken = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'In Progress' }, headers: { Cookie: staff.cookie } });
  assert.equal(noToken.status, 403);
  assert.equal(noToken.data.code, 'CSRF_DENIED');
  const foreign = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'In Progress' }, headers: { ...staff.headers, Origin: 'http://evil.example' } });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.data.code, 'ORIGIN_DENIED');
  assert.equal(srv.row(created.id).status, 'Pending');
});

test('S2 staff role cannot delete (403); row still stored', async () => {
  const { data: created } = await create(VALID);
  const staff = await signIn(srv.base, STAFF);
  const res = await http(srv.base, 'DELETE', `/api/requests/${created.id}`, { headers: staff.headers });
  assert.equal(res.status, 403);
  assert.equal(res.data.code, 'FORBIDDEN');
  assert.ok(srv.row(created.id));
});

test('S3 SQL-like input is stored as literal text; table intact', async () => {
  const text = "O'Brien'); DROP TABLE requests; -- the projector is broken";
  const res = await create({ ...VALID, description: text });
  assert.equal(res.status, 201);
  assert.equal(srv.row(res.data.id).description, text);
  assert.ok(srv.count() > 1);
});

test('S4 HTML in input is stored and returned unchanged as JSON text (rendered later with textContent)', async () => {
  const text = '<img src=x onerror=alert(1)> chair leg is broken';
  const res = await create({ ...VALID, description: text });
  assert.equal(res.status, 201);
  assert.equal(srv.row(res.data.id).description, text);
  const read = await http(srv.base, 'GET', `/api/requests/${res.data.id}`);
  assert.match(read.headers.get('content-type'), /application\/json/);
  assert.equal(read.data.description, text);
});

test('S5 passwords stored only as salted scrypt hashes; wrong password -> generic 401', async () => {
  const rows = srv.query('SELECT username, salt, hash FROM staff');
  for (const r of rows) {
    assert.match(r.salt, /^[0-9a-f]{32}$/);
    assert.match(r.hash, /^[0-9a-f]{64}$/);
    assert.ok(!r.hash.includes(STAFF.password) && !r.hash.includes(ADMIN.password));
  }
  assert.notEqual(rows[0].salt, rows[1].salt);
  const wrong = await http(srv.base, 'POST', '/api/auth/login', { body: { username: STAFF.username, password: 'wrong-password' } });
  const unknown = await http(srv.base, 'POST', '/api/auth/login', { body: { username: 'nobody', password: 'wrong-password' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.data, unknown.data); // same message: does not reveal which usernames exist
});

test('S6 session cookie is HttpOnly + SameSite=Strict; logout revokes the session', async () => {
  const login = await http(srv.base, 'POST', '/api/auth/login', { body: { username: STAFF.username, password: STAFF.password } });
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const staff = await signIn(srv.base, STAFF);
  assert.equal((await http(srv.base, 'GET', '/api/auth/me', { headers: { Cookie: staff.cookie } })).status, 200);
  assert.equal((await http(srv.base, 'POST', '/api/auth/logout', { headers: staff.headers })).status, 204);
  assert.equal((await http(srv.base, 'GET', '/api/auth/me', { headers: { Cookie: staff.cookie } })).status, 401);
  const { data: created } = await create(VALID);
  const after = await http(srv.base, 'PATCH', `/api/requests/${created.id}`, { body: { status: 'In Progress' }, headers: staff.headers });
  assert.equal(after.status, 401);
  assert.equal(srv.row(created.id).status, 'Pending');
});

test('S7 security headers are present on every response', async () => {
  const res = await http(srv.base, 'GET', '/');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('S8 login budget: 6th failed attempt for one username -> 429', async () => {
  for (let i = 0; i < 5; i += 1) {
    const r = await http(srv.base, 'POST', '/api/auth/login', { body: { username: 'budget.user', password: 'wrong' } });
    assert.equal(r.status, 401);
  }
  const blocked = await http(srv.base, 'POST', '/api/auth/login', { body: { username: 'budget.user', password: 'wrong' } });
  assert.equal(blocked.status, 429);
});
