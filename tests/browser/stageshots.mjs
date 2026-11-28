import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
for (const id of ['pine-ridge', 'col-de-ruisseau', 'dust-bowl']) {
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
  await page.waitForSelector('.stage-card', { timeout: 20000 });
  await page.click(`.stage-card[data-stage="${id}"]`);
  await page.waitForSelector('#hud:not([hidden])', { timeout: 40000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `tests/browser/screenshots/stage-${id}.png` });
  const rg = await page.evaluate(() => window.__rg);
  console.log(id.padEnd(16), 'surface=' + rg.surface, 'onTrack=' + rg.onTrack, 'grounded=' + rg.grounded);
}
console.log('console errors:', errs.length ? errs.slice(0,3) : 'none');
await browser.close();
