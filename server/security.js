// Authentication, sessions, authorization and CSRF helpers (Lecture 11).
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const SCRYPT = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export const SESSION_COOKIE = 'campusfix_session';
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // absolute lifetime: 2 hours

// ---- Passwords: store a salted, deliberately slow hash; never the password.
export async function hashPassword(password, saltHex = randomBytes(16).toString('hex')) {
  const hash = await scrypt(password, Buffer.from(saltHex, 'hex'), 32, SCRYPT);
  return { salt: saltHex, hash: hash.toString('hex') };
}

export async function verifyPassword(password, row) {
  const candidate = await hashPassword(password, row.salt);
  return timingSafeEqual(Buffer.from(candidate.hash, 'hex'), Buffer.from(row.hash, 'hex'));
}

// A fixed verifier used for unknown usernames so the response time does not
// reveal which usernames exist.
const DUMMY = { salt: '00'.repeat(16), hash: '00'.repeat(32) };
export const dummyVerifier = () => DUMMY;

// ---- Sessions: random opaque token in an HttpOnly cookie; the server keeps
// only a SHA-256 digest of it, the actor and a CSRF token.
const digest = (token) => createHash('sha256').update(token).digest('hex');

export function createSessionStore({ now = () => Date.now(), ttl = SESSION_TTL_MS, max = 1000 } = {}) {
  const records = new Map();
  return {
    create(actor) {
      if (records.size >= max) {
        for (const [key, r] of records) if (r.expires <= now()) records.delete(key);
        if (records.size >= max) records.delete(records.keys().next().value);
      }
      const token = randomBytes(32).toString('hex');
      const csrf = randomBytes(32).toString('hex');
      records.set(digest(token), { actor, csrf, expires: now() + ttl });
      return { token, csrf };
    },
    get(token) {
      if (typeof token !== 'string' || token.length !== 64) return null;
      const key = digest(token);
      const record = records.get(key);
      if (!record) return null;
      if (record.expires <= now()) { records.delete(key); return null; }
      return record;
    },
    destroy(token) {
      if (typeof token === 'string') records.delete(digest(token));
    },
  };
}

export function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export function sessionCookie(token, maxAgeMs) {
  const attrs = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
  if (process.env.COOKIE_SECURE === 'true') attrs.push('Secure'); // enable when served over HTTPS
  return attrs.join('; ');
}

export function csrfMatches(record, supplied) {
  if (typeof supplied !== 'string' || supplied.length !== record.csrf.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(record.csrf));
}

// ---- Authorization policy (deny by default).
const PERMISSIONS = {
  'request:update-status': ['staff', 'admin'],
  'request:delete': ['admin'],
};

export function can(actor, permission) {
  return Boolean(actor && PERMISSIONS[permission]?.includes(actor.role));
}

// ---- Simple login budget: at most 5 failed attempts per username per 15 minutes.
export function createLoginBudget({ limit = 5, windowMs = 15 * 60 * 1000, now = () => Date.now() } = {}) {
  const failures = new Map();
  const recent = (key) => (failures.get(key) ?? []).filter((t) => now() - t < windowMs);
  return {
    blocked: (key) => recent(key).length >= limit,
    fail: (key) => failures.set(key, [...recent(key), now()]),
    reset: (key) => failures.delete(key),
  };
}
