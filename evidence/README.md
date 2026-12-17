# CampusFix — Evidence & Verification Index

All evidence was produced from the final code with the commands shown inside each file.
Screenshots are always paired with an HTTP log, a test result or a direct SQLite read.
Passwords, session cookies and CSRF tokens are redacted in every log.

| Folder / file | What it proves | Requirement |
|---|---|---|
| `quality/clean-setup-log.txt` | A fresh copy installs, creates a staff account, starts and serves pages | Tested setup (M5) |
| `quality/test-run.txt` | `npm test`: 36 tests, 36 pass, 0 fail (unit, API, business rules, security, restart) | Quality, regression |
| `quality/R1-restart-log.txt` | Same stored rows and byte-identical API output after Ctrl+C and `npm start` | Data survives restart |
| `quality/browser-checks.txt` | 23 real-browser checks (J1–J3, keyboard, 375/1280 px, XSS, console/CSP): 23 pass | Interface, a11y, compatibility |
| `quality/axe-*.json` | axe-core WCAG 2.x A/AA audit of 4 screens: 0 violations | Accessibility |
| `quality/K1-tab-order-375.txt` | Keyboard Tab order on the student page | Keyboard use |
| `quality/C7-html-validate.txt` | `html-validate` on both pages: 0 errors | Meaningful HTML |
| `http/J1-browse-search-filter.txt` | GET list / filter / search / inspect, compared with stored row counts | J1 |
| `http/J3-staff-update.txt` | 401 without sign-in, 409 skipped/backwards steps, 422 bad status, 200 forward steps, stored row after each | J3, business rules |
| `http/browser-network-log.txt` | Every API call made by the browser run, with status codes | HTTP contract |
| `http/server-request-log.txt` | Server-side log of every request during the evidence run | Diagnosis support |
| `validation/J2-create-and-B1.txt` | 201 + Location; stored row is Pending although the client sent "Resolved" | J2, business rule B1 |
| `validation/N-negative-cases.txt` | Browser bypassed: every invalid body rejected (422/400/415), row count unchanged | Server-side validation |
| `security/S-security-checks.txt` | CSRF/Origin 403, staff cannot delete (403), admin can (204), SQL text stored literally, hashed passwords, headers, logout | Security |
| `security/S4-xss-rendered-as-text.png` | Stored HTML shown as plain text in the page | XSS control |
| `security/S9-secrets-scan.txt` | No real passwords, secrets or API keys in committed files | No committed secrets |
| `ui/*.png` | J1 (wide, narrow, filter, search, details), J2 (success, new card), J3 (dashboard, In Progress, Resolved) | UI evidence |
| `diagnosis/D01-logout-415-before.txt`, `D01-logout-415-after.txt` | Defect found by the tests: body-less logout rejected with 415; fixed; 204 after fix | Defect diagnosed and fixed (M2) |
| `diagnosis/D02-initial-observation.txt`, `D02-duplicated-text-evidence.txt` | Insufficient-evidence case: duplicated text stored; further evidence located the cause | Insufficient-evidence diagnosis (M4) |
| `scripts/` | The scripts that regenerate the browser, HTTP and D-02 evidence | Reproducibility |

## Regenerate the evidence

```bash
npm test
```

Optional browser and HTTP evidence (needs `npm install --no-save playwright axe-core` and `npx playwright install chromium`), with the app running and accounts created:

```bash
BASE=http://localhost:3000 STAFF_USER=<staff> STAFF_PASSWORD=<password> node evidence/scripts/browser-checks.mjs
```

```bash
STAFF_USER=<staff> STAFF_PASSWORD=<pw> ADMIN_USER=<admin> ADMIN_PASSWORD=<pw> node evidence/scripts/http-evidence.mjs
```
