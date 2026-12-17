# CampusFix — University Maintenance Request ServiceHub

CSE362c / CSE5531 Web Programming / Web Design Concepts — Fall 2026 — Dr. Ahmed Ayoub, MSA University

Team: Gamila Hasan (242127) · Marina Ayman (246635)
Repository: https://github.com/gamilahasan17/CampusFix

CampusFix lets students report campus maintenance problems (broken furniture, electrical faults, plumbing issues, internet problems) and follow each request through the workflow **Pending → In Progress → Resolved**. Authorized maintenance staff sign in to review requests and move them forward.

**Stack:** semantic HTML5, CSS and vanilla JavaScript (ES modules) · Node.js + Express (REST-style JSON API) · SQLite through Node's built-in `node:sqlite` module (data is stored in a file and survives restarts).

---

## The three user journeys

| ID | Journey | Who | How to try it |
|---|---|---|---|
| J1 | Browse / discover | Anyone | Open the home page. Search, filter by category or status, and press **Show details** to inspect a request and its status history. |
| J2 | Create / submit | Student | Fill in **Report a fault** (name, university email ending in `@msa.edu.eg`, location, category, description of at least 20 characters) and press **Submit request**. The server validates everything again and stores the request as **Pending**. |
| J3 | Review / update | Staff / admin | Open **Staff sign-in**, sign in, and press **Start work** (Pending → In Progress) or **Mark resolved** (In Progress → Resolved). Admins can also **Delete** a request. Without signing in, the server refuses every change. |

---

## Prerequisites

- **Node.js 22.13 or newer** (Node 24 LTS recommended) with npm. Check with `node -v`.
- A modern browser (Chrome, Edge, Firefox or Safari).
- Nothing else: SQLite is built into Node, so no database server or `sqlite3` tool is needed.

## Setup and run (tested from a clean copy)

```bash
git clone https://github.com/gamilahasan17/CampusFix.git
cd CampusFix
npm install
npm run create-staff -- maint.staff
npm start
```

1. `npm install` installs Express (the only dependency).
2. `npm run create-staff -- <username> [staff|admin]` creates a local staff account. You type the password at the prompt (at least 10 characters). Only a salted scrypt hash is stored; no password is in the repository. Add `admin` as a second argument for an account that can also delete requests, e.g. `npm run create-staff -- facilities.admin admin`.
3. `npm start` creates `data/campusfix.db` on first run (schema + 6 sample requests) and prints `CampusFix running at http://localhost:3000`.
4. Open **http://localhost:3000**. Stop the server with **Ctrl+C**.

Configuration (all optional, set as environment variables):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Interface to bind (local only by default) |
| `CAMPUSFIX_DB` | `data/campusfix.db` | Path of the SQLite file |
| `COOKIE_SECURE` | not set | Set to `true` when served over HTTPS so the session cookie gets `Secure` |

Port already in use? Windows PowerShell: `$env:PORT=4000; npm start` · Windows cmd: `set PORT=4000&& npm start` · macOS/Linux: `PORT=4000 npm start`.

## Verify it works

| Step | Action | Expected |
|---|---|---|
| 1 | Open http://localhost:3000 | 6 sample requests; DevTools → Network shows `GET /api/requests` → 200 |
| 2 | Status filter → **Resolved** | Only Resolved requests |
| 3 | Submit a valid request | Message "Request #7 was submitted. Status: Pending."; new card appears |
| 4 | `npm run show-request -- 7` in a second terminal | The stored row with `status: 'Pending'` |
| 5 | Staff sign-in → **Start work** on #7 | Badge changes to In Progress; `show-request` shows the same |
| 6 | Ctrl+C, `npm start` again, reload | Request #7 is still there with the same status |
| 7 | `npm test` | `# tests 36  # pass 36  # fail 0` |

## Scripts

| Command | What it does |
|---|---|
| `npm start` | Start the server |
| `npm run create-staff -- <user> [staff\|admin]` | Create a staff or admin account |
| `npm run show-request -- <id>` | Print a stored request and its status history straight from SQLite |
| `npm run show-request` | Print the number of stored requests per status |
| `npm run reset-db` | Delete the database file (sample data is recreated on next start; create staff again) |
| `npm test` | Run the 36 automated tests (unit, API, business rules, security, restart) |

## API

| Method | Path | Who | Success | Main errors |
|---|---|---|---|---|
| GET | `/api/requests?q=&category=&status=` | anyone | 200 JSON array | 422 invalid filter |
| GET | `/api/requests/:id` | anyone | 200 request + `history` | 400 bad id, 404 |
| POST | `/api/requests` | anyone | 201 + `Location` header | 400 bad JSON, 413 too large, 415 not JSON, 422 validation |
| PATCH | `/api/requests/:id` body `{"status": "..."}` | staff, admin | 200 updated request | 401, 403 (CSRF/origin), 404, 409 workflow, 422 |
| DELETE | `/api/requests/:id` | admin | 204 | 401, 403 (role/CSRF), 404 |
| POST | `/api/auth/login` | anyone | 200 user + CSRF token, session cookie | 400, 401, 429 |
| GET | `/api/auth/me` | signed in | 200 | 401 |
| POST | `/api/auth/logout` | signed in | 204 | 401, 403 |

## Project structure

```
public/            front end (served as static files)
  index.html       student page: browse/search/filter (J1) and report form (J2)
  staff.html       staff page: sign-in and review/update (J3)
  css/styles.css   mobile-first responsive styles
  js/api.js        fetch() wrapper - the only module that talks HTTP
  js/ui.js         DOM rendering with createElement/textContent
  js/app.js        student page state + events
  js/staff.js      staff page state + events
shared/rules.js    validation + workflow rules used by BOTH browser and server
server/
  index.js         entry point (opens DB, listens, clean shutdown)
  app.js           Express routes, parsing, auth checks, status codes
  service.js       business logic (no HTTP, no SQL)
  repository.js    all SQL (parameterized statements only)
  security.js      password hashing, sessions, CSRF, roles, login limit
  db.js            opens SQLite, creates schema, seeds a new database once
db/schema.sql      tables and constraints
db/seed.sql        6 fictional sample requests (no accounts, no passwords)
scripts/           create-staff, show-request, reset-db
tests/             node:test suites (36 tests)
evidence/          UI, HTTP, validation, quality, security and diagnosis evidence
```

## Evidence

See [evidence/README.md](evidence/README.md) for the index of all test and verification evidence.

## Security notes

- Every write is validated on the server; browser validation is only for convenience.
- SQL uses `?` placeholders only. User text is rendered with `textContent`, never `innerHTML`.
- Staff passwords are stored as salted scrypt hashes. Sessions use a random token in an `HttpOnly; SameSite=Strict` cookie, and every write needs the session's CSRF token.
- No secrets, passwords or API keys are committed. `data/` (the database) and `.env` are in `.gitignore`.
- This is a local project: production hosting (HTTPS, backups, monitoring) is out of scope.
