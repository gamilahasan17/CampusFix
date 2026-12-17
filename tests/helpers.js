// Test helpers: start the real Express app on a random port with a fresh
// SQLite file, and open a SECOND connection to read what was actually stored.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createRepository } from '../server/repository.js';
import { hashPassword } from '../server/security.js';

export const STAFF = { username: 'staff.tester', password: 'test-only-password-1', role: 'staff' };
export const ADMIN = { username: 'admin.tester', password: 'test-only-password-2', role: 'admin' };

export const VALID = Object.freeze({
  name: 'Test Student',
  email: 'test.student@msa.edu.eg',
  location: 'Building A, Room 101',
  category: 'electrical',
  description: 'The ceiling light keeps flickering all day long.',
});

export async function startTestServer() {
  const dir = mkdtempSync(join(tmpdir(), 'campusfix-test-'));
  const file = join(dir, 'test.db');
  const db = openDatabase(file);
  const repo = createRepository(db);
  for (const account of [STAFF, ADMIN]) {
    const { salt, hash } = await hashPassword(account.password);
    repo.createStaff(account.username, account.role, salt, hash);
  }
  const app = createApp({ db, log: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const inspect = new DatabaseSync(file, { readOnly: true }); // independent reader

  return {
    base,
    // Read stored rows directly from SQLite (proof beyond the HTTP status).
    row: (id) => inspect.prepare('SELECT * FROM requests WHERE id = ?').get(id),
    count: () => inspect.prepare('SELECT COUNT(*) AS n FROM requests').get().n,
    query: (sql, ...params) => inspect.prepare(sql).all(...params),
    async close() {
      await new Promise((resolve) => server.close(resolve));
      inspect.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function http(base, method, path, { body, rawBody, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] ??= 'application/json';
  } else if (rawBody !== undefined) {
    init.body = rawBody;
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, headers: res.headers, data };
}

// Sign in and return the headers a legitimate client sends on writes.
export async function signIn(base, account) {
  const res = await http(base, 'POST', '/api/auth/login', {
    body: { username: account.username, password: account.password },
  });
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return { cookie, csrf: res.data.csrfToken, headers: { Cookie: cookie, 'X-CSRF-Token': res.data.csrfToken } };
}
