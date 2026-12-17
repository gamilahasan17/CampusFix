// Browser evidence for J1-J3, keyboard use, responsive layout, XSS rendering
// and an automated accessibility audit (axe-core).
//
// Optional tooling (not needed to run the app):
//   npm install --no-save playwright axe-core && npx playwright install chromium
// Then, with the app running and a staff account created:
//   BASE=http://localhost:3000 STAFF_USER=<user> STAFF_PASSWORD=<password> node evidence/scripts/browser-checks.mjs
//
// Writes screenshots and logs into evidence/ui, evidence/quality and evidence/security.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const axeSource = readFileSync(require.resolve(process.env.AXE_PATH || 'axe-core/axe.min.js'), 'utf8');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = (p) => resolve(ROOT, 'evidence', p);
for (const d of ['ui', 'quality', 'security', 'http']) mkdirSync(OUT(d), { recursive: true });

const BASE = process.env.BASE || 'http://localhost:3000';
const STAFF_USER = process.env.STAFF_USER;
const STAFF_PASSWORD = process.env.STAFF_PASSWORD;
if (!STAFF_USER || !STAFF_PASSWORD) throw new Error('Set STAFF_USER and STAFF_PASSWORD');

const log = [];
const check = (id, description, pass, detail = '') => {
  log.push({ id, description, result: pass ? 'PASS' : 'FAIL', detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} ${description}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const network = [];
const consoleProblems = [];

async function newPage(viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on('response', (r) => {
    if (r.url().includes('/api/')) network.push(`${r.request().method()} ${r.url().replace(BASE, '')} -> ${r.status()}`);
  });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) consoleProblems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => consoleProblems.push(`pageerror: ${e.message}`));
  let dialogs = 0;
  page.on('dialog', async (d) => { dialogs += 1; page.lastDialog = d.message(); await d.accept(); });
  page.dialogCount = () => dialogs;
  return { context, page };
}

async function axe(page, name) {
  await page.evaluate(axeSource); // evaluated via DevTools protocol; the page CSP stays active
  const result = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
    return {
      violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length })),
      passes: r.passes.length,
      incomplete: r.incomplete.map((v) => v.id),
    };
  });
  writeFileSync(OUT(`quality/axe-${name}.json`), JSON.stringify(result, null, 2));
  return result;
}

const apiCount = async (page, query = '') => page.evaluate(async (q) => (await (await fetch(`/api/requests${q}`)).json()).length, query);

// ---------------------------------------------------------------- J1 wide
{
  const { context, page } = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE);
  await page.waitForSelector('#request-list article');
  const cards = await page.locator('#request-list article').count();
  const total = await apiCount(page);
  check('J1-a', 'Wide (1280px): list shows every stored request', cards === total, `${cards} cards / ${total} from API`);
  const columns = await page.evaluate(() => getComputedStyle(document.querySelector('#request-list')).gridTemplateColumns.split(' ').length);
  check('C2', 'Wide layout uses a 3-column card grid', columns === 3, `${columns} columns`);
  await page.screenshot({ path: OUT('ui/J1-wide-1280.png'), fullPage: true });

  await page.selectOption('#filter-status', 'Resolved');
  await page.waitForFunction(() => [...document.querySelectorAll('#request-list .badge')].every((b) => b.textContent === 'Resolved'));
  const badges = await page.locator('#request-list .badge').allTextContents();
  check('J1-b', 'Status filter shows only Resolved requests', badges.length > 0 && badges.every((b) => b === 'Resolved'), `${badges.length} shown`);
  await page.screenshot({ path: OUT('ui/J1-filter-resolved.png') });

  await page.click('button[type="reset"]');
  await page.fill('#search', 'zzz-no-match');
  await page.waitForFunction(() => document.querySelector('#result-count').textContent.startsWith('No requests match'));
  check('J1-c', 'Search with no match shows an explicit empty-state message', true, await page.textContent('#result-count'));
  await page.fill('#search', 'wi-fi');
  await page.waitForFunction(() => document.querySelectorAll('#request-list article').length === 1);
  check('J1-d', 'Search "wi-fi" finds the matching request', true, await page.textContent('#request-list h3'));
  await page.screenshot({ path: OUT('ui/J1-search-wifi.png') });

  // Inspect with the keyboard: focus "Show details" and press Enter.
  await page.focus('#request-list button[data-action="toggle-details"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#request-list .history li');
  const expanded = await page.getAttribute('#request-list button[data-action="toggle-details"]', 'aria-expanded');
  check('J1-e', 'Show details opens the panel with status history (Enter key)', expanded === 'true');
  await page.screenshot({ path: OUT('ui/J1-details-expanded.png') });
  const a = await axe(page, 'index-wide');
  check('A1', 'axe audit: student page (wide, details open)', a.violations.length === 0, `${a.violations.length} violations, ${a.passes} rules passed`);
  await context.close();
}

// ---------------------------------------------------------------- narrow + keyboard-only J2
let createdId;
{
  const { context, page } = await newPage({ width: 375, height: 812 });
  await page.goto(BASE);
  await page.waitForSelector('#request-list article');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('C1', 'Narrow (375px): no horizontal overflow', overflow <= 0, `overflow ${overflow}px`);
  const columns = await page.evaluate(() => getComputedStyle(document.querySelector('#request-list')).gridTemplateColumns.split(' ').length);
  check('C1-b', 'Narrow layout uses a single column', columns === 1, `${columns} column(s)`);
  await page.screenshot({ path: OUT('ui/J1-narrow-375.png'), fullPage: true });

  // Tab order from the top of the page.
  const order = [];
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(() => {
      const e = document.activeElement;
      const label = e.labels?.[0]?.textContent?.trim() || e.getAttribute('aria-label') || e.textContent.trim();
      return `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''} "${label.slice(0, 40)}"`;
    }));
  }
  const skipFirst = order[0].includes('Skip to main content');
  check('K1', 'First Tab reaches the skip link; focus order follows the page', skipFirst, order.slice(0, 6).join(' | '));
  const focusStyle = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  check('K2', 'Focused control shows a visible outline', focusStyle !== 'none', `outline-style: ${focusStyle}`);

  // Client-side check with the browser: a too-short description is blocked before any request.
  const postsBefore = network.filter((n) => n.startsWith('POST /api/requests')).length;
  await page.fill('#name', 'Keyboard Tester');
  await page.fill('#email', 'keyboard.tester@msa.edu.eg');
  await page.fill('#location', 'Building D, Room 3');
  await page.selectOption('#category', 'plumbing');
  await page.fill('#description', 'Too short');
  await page.click('#request-form button[type="submit"]');
  const invalid = await page.evaluate(() => !document.querySelector('#description').checkValidity());
  const postsAfter = network.filter((n) => n.startsWith('POST /api/requests')).length;
  check('J2-neg-UI', 'Browser blocks a 9-character description (no POST sent)', invalid && postsAfter === postsBefore);

  // Complete J2 using only the keyboard.
  await page.goto(BASE + '/?fresh=1#new-request'); // full reload: empty form
  await page.waitForSelector('#request-list article');
  await page.focus('#name');
  await page.keyboard.type('Keyboard Tester');
  await page.keyboard.press('Tab'); await page.keyboard.type('keyboard.tester@msa.edu.eg');
  await page.keyboard.press('Tab'); await page.keyboard.type('Building D, Room 3');
  await page.keyboard.press('Tab'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  const category = await page.inputValue('#category');
  await page.keyboard.press('Tab'); await page.keyboard.type('Keyboard-only test: the basin drain in Room 3 is blocked.');
  await page.keyboard.press('Tab'); // -> submit button
  const onSubmit = await page.evaluate(() => document.activeElement.type === 'submit');
  const responsePromise = page.waitForResponse((r) => r.url().endsWith('/api/requests') && r.request().method() === 'POST');
  await page.keyboard.press('Enter');
  const response = await responsePromise;
  createdId = (await response.json()).id;
  await page.waitForFunction(() => document.querySelector('#form-message').dataset.kind === 'success');
  const message = await page.textContent('#form-message');
  check('J2-UI', 'Keyboard-only submission: 201, success message, new card with Pending', response.status() === 201 && onSubmit && /Pending/.test(message),
    `category chosen with arrows: ${category}; message: ${message}`);
  await page.waitForSelector(`#request-list article[data-id="${createdId}"]`);
  await page.locator(`#request-list article[data-id="${createdId}"]`).screenshot({ path: OUT('ui/J2-new-card-pending.png') });
  await page.screenshot({ path: OUT('ui/J2-form-success-375.png'), fullPage: true });
  writeFileSync(OUT('quality/K1-tab-order-375.txt'), order.map((o, i) => `${i + 1}. ${o}`).join('\n') + '\n');
  const a = await axe(page, 'index-narrow');
  check('A2', 'axe audit: student page (narrow, after submit)', a.violations.length === 0, `${a.violations.length} violations, ${a.passes} rules passed`);
  await context.close();
}

// ---------------------------------------------------------------- XSS rendering
{
  const { context, page } = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE);
  const payload = '<img src=x onerror=alert("xss")> <b>bold?</b> The desk drawer is jammed shut.';
  const id = await page.evaluate(async (text) => {
    const r = await fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'XSS Check', email: 'xss.check@msa.edu.eg', location: 'Room <script>1</script>', category: 'furniture', description: text }) });
    return (await r.json()).id;
  }, payload);
  await page.reload();
  const card = page.locator(`#request-list article[data-id="${id}"]`);
  await card.waitFor();
  const shown = await card.locator('.card-description').textContent();
  const injected = await card.locator('img, b, script').count();
  await page.waitForTimeout(300);
  check('S4-UI', 'Stored HTML is displayed as text: no element created, no script run', shown === payload && injected === 0 && page.dialogCount() === 0,
    `elements injected: ${injected}; dialogs: ${page.dialogCount()}`);
  await card.screenshot({ path: OUT('security/S4-xss-rendered-as-text.png') });
  await context.close();
}

// ---------------------------------------------------------------- J3 staff (keyboard)
{
  const { context, page } = await newPage({ width: 1280, height: 900 });
  await page.goto(BASE + '/staff.html');
  await page.waitForSelector('#signin:not([hidden])');
  const loginAxe = await axe(page, 'staff-signin');
  check('A3', 'axe audit: staff sign-in page', loginAxe.violations.length === 0, `${loginAxe.violations.length} violations, ${loginAxe.passes} rules passed`);

  await page.focus('#username');
  await page.keyboard.type(STAFF_USER);
  await page.keyboard.press('Tab');
  await page.keyboard.type('wrong-password');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#login-message').dataset.kind === 'error');
  check('S5-UI', 'Wrong password shows a generic error and no dashboard', await page.isHidden('#dashboard'), await page.textContent('#login-message'));

  await page.focus('#username');
  await page.keyboard.type(STAFF_USER);
  await page.keyboard.press('Tab');
  await page.keyboard.type(STAFF_PASSWORD);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#dashboard:not([hidden])');
  await page.screenshot({ path: OUT('ui/J3-dashboard.png'), fullPage: true });

  const card = page.locator(`#staff-list article[data-id="${createdId}"]`);
  await card.waitFor();
  await card.locator('button[data-action="advance"]').focus();
  const patch1 = page.waitForResponse((r) => r.request().method() === 'PATCH');
  await page.keyboard.press('Space');
  const r1 = await patch1;
  await page.waitForFunction((id) => document.querySelector(`#staff-list article[data-id="${id}"] .badge`).textContent === 'In Progress', createdId);
  check('J3-a', 'Staff "Start work" (Space key): PATCH 200, badge In Progress', r1.status() === 200);
  await card.screenshot({ path: OUT('ui/J3-in-progress.png') });

  await page.reload();
  await page.locator(`#staff-list article[data-id="${createdId}"] .badge`).waitFor();
  const afterReload = await page.textContent(`#staff-list article[data-id="${createdId}"] .badge`);
  check('J3-b', 'Status is still In Progress after reload (read back from server)', afterReload === 'In Progress');

  await page.locator(`#staff-list article[data-id="${createdId}"] button[data-action="advance"]`).focus();
  const patch2 = page.waitForResponse((r) => r.request().method() === 'PATCH');
  await page.keyboard.press('Enter');
  const r2 = await patch2;
  await page.waitForFunction((id) => document.querySelector(`#staff-list article[data-id="${id}"] .badge`).textContent === 'Resolved', createdId);
  const noMoreActions = await page.locator(`#staff-list article[data-id="${createdId}"] button[data-action="advance"]`).count();
  check('J3-c', 'Staff "Mark resolved" (Enter key): PATCH 200, Resolved is final (no further action)', r2.status() === 200 && noMoreActions === 0);
  await page.locator(`#staff-list article[data-id="${createdId}"]`).screenshot({ path: OUT('ui/J3-resolved.png') });
  const dashAxe = await axe(page, 'staff-dashboard');
  check('A4', 'axe audit: staff dashboard', dashAxe.violations.length === 0, `${dashAxe.violations.length} violations, ${dashAxe.passes} rules passed`);

  await page.click('#logout');
  await page.waitForSelector('#signin:not([hidden])');
  check('J3-d', 'Sign out returns to the sign-in form', true);
  await context.close();
}

await browser.close();
// Chromium logs every 4xx response as "Failed to load resource". The run triggers two
// expected 401s on purpose (GET /api/auth/me before sign-in, wrong password), so those
// are listed separately; anything else (script errors, CSP violations) fails the check.
const expected401 = consoleProblems.filter((m) => m.includes('status of 401'));
const realProblems = consoleProblems.filter((m) => !m.includes('status of 401'));
check('C3', 'No JavaScript errors or CSP violations during the run', realProblems.length === 0,
  `${realProblems.length} problems; ${expected401.length} expected 401 resource messages (signed-out /api/auth/me and wrong-password test)`);

const failed = log.filter((l) => l.result === 'FAIL').length;
const header = `CampusFix browser checks — ${new Date().toISOString()} — ${BASE}\nBrowser: Chromium ${browser.version()} (Playwright, headless)\n\n`;
writeFileSync(OUT('quality/browser-checks.txt'), header + log.map((l) => `${l.result}  ${l.id.padEnd(10)} ${l.description}${l.detail ? `\n            ${l.detail}` : ''}`).join('\n') + `\n\n${log.length - failed} passed, ${failed} failed\n`);
writeFileSync(OUT('http/browser-network-log.txt'), header + network.join('\n') + '\n');
process.exitCode = failed ? 1 : 0;
