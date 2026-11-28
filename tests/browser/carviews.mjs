/**
 * Capture the car from the same angles as the photo reference, for reviewing the model.
 * Needs the dev server: `npx vite` (port 5173).
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:5173';
const OUT = 'tests/browser/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on('pageerror', (e) => console.error('PAGE ERROR', String(e)));
for (const view of ['front34', 'rear34', 'side', 'top']) {
  await page.goto(`${BASE}/inspect.html?view=${view}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/car-${view}.png` });
  console.log('captured', view);
}
await browser.close();
