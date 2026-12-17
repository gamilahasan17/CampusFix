// D-02 reproduction: why was request #7 stored as "Keyboard TesterKeyboard Tester"?
// Collects the evidence that the first observation (201 + stored row) could not give:
//   E1 the exact JSON payload the browser sent,
//   E2 whether navigating to "/#new-request" loaded a NEW document,
//   E3 the value already in the field before typing started.
// Usage (app running): BASE=http://localhost:3000 node evidence/scripts/d02-duplicated-text-repro.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://localhost:3000';
const browser = await chromium.launch();
const page = await browser.newPage();

async function attempt(label, url) {
  console.log(`\n## ${label}`);
  await page.goto(BASE);
  await page.waitForSelector('#request-list article');
  const originBefore = await page.evaluate(() => performance.timeOrigin);
  await page.fill('#name', 'Keyboard Tester');                 // earlier step of the test
  await page.goto(url);                                         // the navigation under suspicion
  const originAfter = await page.evaluate(() => performance.timeOrigin);
  const valueBeforeTyping = await page.inputValue('#name');
  await page.focus('#name');
  await page.keyboard.type('Keyboard Tester');
  const valueAfterTyping = await page.inputValue('#name');
  await page.fill('#email', 'repro@msa.edu.eg');
  await page.fill('#location', 'Repro Room 1');
  await page.selectOption('#category', 'plumbing');
  await page.fill('#description', 'Reproduction of the duplicated-text observation.');
  const req = page.waitForRequest((r) => r.url().endsWith('/api/requests') && r.method() === 'POST');
  await page.click('#request-form button[type="submit"]');
  const sent = JSON.parse((await req).postData());
  console.log(`navigate to: ${url.replace(BASE, '')}`);
  console.log(`E2 new document loaded: ${originBefore !== originAfter} (performance.timeOrigin ${originBefore} -> ${originAfter})`);
  console.log(`E3 #name value before typing: ${JSON.stringify(valueBeforeTyping)}`);
  console.log(`   #name value after typing:  ${JSON.stringify(valueAfterTyping)}`);
  console.log(`E1 payload sent by the browser: name = ${JSON.stringify(sent.name)}`);
}

await attempt('Original test step: hash-only navigation', `${BASE}/#new-request`);
await attempt('Corrected test step: navigation with a query string (full reload)', `${BASE}/?fresh=1#new-request`);
await browser.close();
