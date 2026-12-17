// R1: data must survive a normal server restart. This test starts the REAL
// server process (npm start equivalent), writes data, stops it with SIGINT
// (like Ctrl+C), starts it again on the same database file and reads back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { http, VALID } from './helpers.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;

function startServer(env) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT, env: { ...process.env, ...env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolveStart, reject) => {
    child.stdout.on('data', (chunk) => { if (String(chunk).includes('running at')) resolveStart(child); });
    child.on('exit', (code) => reject(new Error(`server exited early with code ${code}`)));
  });
}

const stopServer = (child) => new Promise((done) => { child.on('exit', done); child.kill('SIGINT'); });

test('R1 created and updated data survives a server restart; seed does not re-run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'campusfix-restart-'));
  const env = { CAMPUSFIX_DB: join(dir, 'restart.db'), STAFF_PASSWORD: 'restart-test-password' };
  try {
    execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/create-staff.js', 'restart.staff'], { cwd: ROOT, env: { ...process.env, ...env } });

    let server = await startServer(env);
    const created = await http(base, 'POST', '/api/requests', { body: { ...VALID, description: 'Restart test: radiator in Room 12 is leaking water.' } });
    assert.equal(created.status, 201);
    const login = await http(base, 'POST', '/api/auth/login', { body: { username: 'restart.staff', password: env.STAFF_PASSWORD } });
    const headers = { Cookie: login.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': login.data.csrfToken };
    const updated = await http(base, 'PATCH', `/api/requests/${created.data.id}`, { body: { status: 'In Progress' }, headers });
    assert.equal(updated.status, 200);
    const beforeList = (await http(base, 'GET', '/api/requests')).data;
    await stopServer(server);

    server = await startServer(env);
    const after = await http(base, 'GET', `/api/requests/${created.data.id}`);
    assert.equal(after.status, 200);
    assert.equal(after.data.status, 'In Progress');
    assert.equal(after.data.description, 'Restart test: radiator in Room 12 is leaking water.');
    const afterList = (await http(base, 'GET', '/api/requests')).data;
    assert.deepEqual(afterList, beforeList, 'the full list is identical after restart');

    // Sessions are kept in server memory, so a restart signs staff out (documented limitation).
    const stale = await http(base, 'PATCH', `/api/requests/${created.data.id}`, { body: { status: 'Resolved' }, headers });
    assert.equal(stale.status, 401);
    await stopServer(server);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
