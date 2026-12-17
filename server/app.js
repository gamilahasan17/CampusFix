// Express application: routing, parsing, authentication/authorization and
// translation of service outcomes into HTTP status codes (the "controller").
import express from 'express';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRepository } from './repository.js';
import { createService } from './service.js';
import {
  SESSION_COOKIE, SESSION_TTL_MS, createSessionStore, createLoginBudget, readCookie,
  sessionCookie, csrfMatches, can, verifyPassword, dummyVerifier,
} from './security.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Domain outcome -> HTTP status (Lectures 6 and 9).
const STATUS_FOR = {
  INVALID_INPUT: 422,
  NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  NO_CHANGE: 409,
};

const MESSAGES = {
  INVALID_INPUT: 'Some fields are not valid.',
  NOT_FOUND: 'Request not found.',
  INVALID_TRANSITION: 'That status change is not allowed. The workflow is Pending → In Progress → Resolved.',
  NO_CHANGE: 'The request already has that status.',
};

function sendOutcome(res, result) {
  const status = STATUS_FOR[result.code] ?? 500;
  const body = { error: MESSAGES[result.code] ?? 'Unexpected error.', code: result.code };
  if (result.errors) body.fields = result.errors;
  if (result.current) body.currentStatus = result.current;
  return res.status(status).json(body);
}

function parseId(req, res) {
  if (!/^[1-9]\d{0,9}$/.test(req.params.id)) {
    res.status(400).json({ error: 'Request id must be a positive whole number.', code: 'INVALID_ID' });
    return null;
  }
  return Number(req.params.id);
}

export function createApp({ db, log = true, now } = {}) {
  const repo = createRepository(db);
  const service = createService(repo);
  const sessions = createSessionStore({ now });
  const loginBudget = createLoginBudget({ now });
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', false);

  // Request log: method, path, status, duration (useful diagnosis evidence).
  if (log) {
    app.use((req, res, next) => {
      const start = process.hrtime.bigint();
      res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms.toFixed(1)} ms)`);
      });
      next();
    });
  }

  // Security headers. CSP allows only our own scripts and styles.
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    });
    next();
  });

  // Body parsing: JSON only, at most 10 KB. The media-type check applies only
  // when a body is actually sent (fix D-01: body-less POST /api/auth/logout
  // was wrongly rejected with 415).
  const hasBody = (req) => req.headers['transfer-encoding'] !== undefined
    || (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0');
  app.use('/api', (req, res, next) => {
    if (['POST', 'PATCH', 'PUT'].includes(req.method) && hasBody(req) && !req.is('application/json')) {
      return res.status(415).json({ error: 'Send the body as application/json.', code: 'UNSUPPORTED_MEDIA_TYPE' });
    }
    next();
  });
  app.use('/api', express.json({ limit: '10kb' }));

  // Resolve the session (if any) for every API request.
  app.use('/api', (req, res, next) => {
    req.sessionToken = readCookie(req, SESSION_COOKIE);
    req.session = sessions.get(req.sessionToken);
    next();
  });

  // Guard for protected writes: identity (401) -> same-origin + CSRF (403) -> permission (403).
  const requirePermission = (permission) => (req, res, next) => {
    if (!req.session) return res.status(401).json({ error: 'Sign in as maintenance staff first.', code: 'AUTH_REQUIRED' });
    const origin = req.get('origin');
    if (origin && origin !== `${req.protocol}://${req.get('host')}`) {
      return res.status(403).json({ error: 'Cross-origin request refused.', code: 'ORIGIN_DENIED' });
    }
    if (!csrfMatches(req.session, req.get('x-csrf-token'))) {
      return res.status(403).json({ error: 'Missing or invalid CSRF token.', code: 'CSRF_DENIED' });
    }
    if (permission && !can(req.session.actor, permission)) {
      return res.status(403).json({ error: 'Your role is not allowed to do this.', code: 'FORBIDDEN' });
    }
    next();
  };

  // ---------------- J1: browse / search / filter / inspect
  app.get('/api/requests', (req, res) => {
    const result = service.listRequests(req.query);
    if (!result.ok) return sendOutcome(res, result);
    res.json(result.requests);
  });

  app.get('/api/requests/:id', (req, res) => {
    const id = parseId(req, res);
    if (id === null) return;
    const result = service.getRequest(id);
    if (!result.ok) return sendOutcome(res, result);
    res.json(result.request);
  });

  // ---------------- J2: create (public: any student may report a fault)
  app.post('/api/requests', (req, res) => {
    const result = service.createRequest(req.body ?? {});
    if (!result.ok) return sendOutcome(res, result);
    res.status(201).location(`/api/requests/${result.request.id}`).json(result.request);
  });

  // ---------------- J3: authorized status update
  app.patch('/api/requests/:id', requirePermission('request:update-status'), (req, res) => {
    const id = parseId(req, res);
    if (id === null) return;
    const result = service.changeStatus(id, req.body?.status, req.session.actor);
    if (!result.ok) return sendOutcome(res, result);
    res.json(result.request);
  });

  // ---------------- Delete (admin only), e.g. duplicate or spam reports
  app.delete('/api/requests/:id', requirePermission('request:delete'), (req, res) => {
    const id = parseId(req, res);
    if (id === null) return;
    const result = service.deleteRequest(id);
    if (!result.ok) return sendOutcome(res, result);
    res.status(204).end();
  });

  // ---------------- Authentication
  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const { username, password } = req.body ?? {};
      if (typeof username !== 'string' || typeof password !== 'string'
          || username.length === 0 || username.length > 40 || password.length === 0 || password.length > 200) {
        return res.status(400).json({ error: 'Username and password are required.', code: 'INVALID_INPUT' });
      }
      const key = username.toLowerCase();
      if (loginBudget.blocked(key)) {
        return res.status(429).json({ error: 'Too many failed attempts. Try again later.', code: 'TOO_MANY_ATTEMPTS' });
      }
      const row = repo.findStaff(key);
      const valid = await verifyPassword(password, row ?? dummyVerifier());
      if (!row || !valid) {
        loginBudget.fail(key);
        return res.status(401).json({ error: 'Invalid username or password.', code: 'INVALID_CREDENTIALS' });
      }
      loginBudget.reset(key);
      sessions.destroy(req.sessionToken); // fresh token on every login (no session fixation)
      const actor = { username: row.username, role: row.role };
      const { token, csrf } = sessions.create(actor);
      res.set('Set-Cookie', sessionCookie(token, SESSION_TTL_MS));
      res.json({ user: actor, csrfToken: csrf });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/auth/me', (req, res) => {
    if (!req.session) return res.status(401).json({ error: 'Not signed in.', code: 'AUTH_REQUIRED' });
    res.json({ user: req.session.actor, csrfToken: req.session.csrf });
  });

  app.post('/api/auth/logout', requirePermission(null), (req, res) => {
    sessions.destroy(req.sessionToken);
    res.set('Set-Cookie', sessionCookie('', 0));
    res.status(204).end();
  });

  // Unknown API route -> controlled JSON 404.
  app.use('/api', (req, res) => res.status(404).json({ error: 'No such API route.', code: 'ROUTE_NOT_FOUND' }));

  // Static front end. /shared serves the same rules module the server uses.
  app.use('/shared', express.static(resolve(ROOT, 'shared')));
  app.use(express.static(resolve(ROOT, 'public')));
  app.use((req, res) => res.status(404).type('text/plain').send('Not Found'));

  // Controlled errors: parser problems are 4xx; anything else is a generic 500.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON body.', code: 'INVALID_JSON' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large (max 10 KB).', code: 'BODY_TOO_LARGE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.', code: 'SERVER_ERROR' });
  });

  return app;
}
