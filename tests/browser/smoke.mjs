/**
 * Browser smoke test: drives the real game in headless Chromium and checks the things
 * the Node suite cannot — that WebGL actually renders, that the HUD updates, and that
 * records survive a reload. Covers part of the manual matrix in spec 008 §5.
 *
 * Usage: node tests/browser/smoke.mjs [baseURL]
 */

import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { PNG } from 'pngjs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173/';
const SHOTS = 'tests/browser/screenshots';
mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(id, name, ok, detail = '') {
  results.push({ id, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(5)} ${name}${detail ? `  — ${detail}` : ''}`);
}

/**
 * Analyse what is actually on screen by decoding a screenshot.
 *
 * Reading the WebGL drawing buffer directly does not work here: without
 * `preserveDrawingBuffer` it is cleared once the frame is composited, so `readPixels`
 * returns an empty buffer even though the frame rendered perfectly well.
 */
async function analyseFrame(page, path) {
  const buf = await page.screenshot({ path, clip: { x: 0, y: 0, width: 800, height: 450 } });
  const png = PNG.sync.read(buf);
  const seen = new Set();
  let nonBlack = 0;
  let total = 0;
  for (let i = 0; i < png.data.length; i += 4 * 7) {
    total++;
    const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
    seen.add(`${r >> 4},${g >> 4},${b >> 4}`);
    if (r + g + b > 24) nonBlack++;
  }
  return { distinct: seen.size, nonBlackFraction: nonBlack / total };
}

/** Poll the in-page debug surface until `predicate` holds, or give up. */
async function waitForSim(page, predicate, { timeout = 180000, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    last = await page.evaluate(() => window.__rg ?? null);
    if (last && predicate(last)) return last;
    await page.waitForTimeout(250);
  }
  throw new Error(`timed out waiting for ${label}; last state ${JSON.stringify(last)}`);
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });

const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push(String(e)));

try {
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('.stage-card', { timeout: 20000 });
  const loadMs = Date.now() - t0;

  check('M1', 'page loads to the stage menu', true, `${loadMs} ms`);
  check('NFR-PRD-02', 'playable menu within 3 s', loadMs < 3000, `${loadMs} ms`);

  const cards = await page.$$eval('.stage-card', (els) =>
    els.map((e) => e.querySelector('.stage-card-name').textContent.trim()),
  );
  check('FR-PRD-02', 'three stages are listed', cards.length === 3, cards.join(', '));
  await page.screenshot({ path: `${SHOTS}/01-menu.png` });

  // ---- start a stage
  await page.click('.stage-card[data-stage="pine-ridge"]');
  await page.waitForSelector('#hud:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(600);

  const countdown = await page.textContent('[data-el="countdown"]');
  check('M3', 'countdown is showing', ['3', '2', '1', 'GO'].includes(countdown?.trim()), `"${countdown}"`);
  await page.screenshot({ path: `${SHOTS}/02-countdown.png` });

  const frame = await analyseFrame(page, `${SHOTS}/02b-rendered.png`);
  check('FR-RND-01', 'WebGL renders a frame', frame.distinct > 1, JSON.stringify(frame));
  check('M2', 'the scene actually renders (not a blank canvas)',
    frame.distinct > 20 && frame.nonBlackFraction > 0.5,
    `${frame.distinct} distinct colours, ${(frame.nonBlackFraction * 100).toFixed(0)}% lit`);

  // ---- drive
  // Software rendering runs the simulation well below real time, so every wait below is
  // on simulated state rather than on the wall clock.
  await waitForSim(page, (s) => s.state === 'RUNNING', { label: 'the countdown to finish' });
  await page.keyboard.down('KeyW');
  const moving = await waitForSim(page, (s) => s.speed > 12, { label: 'the car to get going' });

  const speedMid = Number(await page.textContent('[data-el="speed"]'));
  const clockMid = await page.textContent('[data-el="clock"]');
  await analyseFrame(page, `${SHOTS}/03-driving.png`);

  check('FR-UIX-01', 'HUD speed rises under throttle', speedMid > 30, `${speedMid} km/h`);
  check('FR-UIX-02', 'stage clock is running', clockMid !== '0:00.000', clockMid);
  check('FR-GPL-10', 'the W key accelerates the car', moving.speed > 12,
    `${(moving.speed * 3.6).toFixed(0)} km/h`);
  check('M6', 'the car is on the road surface', moving.onTrack, `surface ${moving.surface}`);
  check('FR-VEH-10', 'the car is riding on its wheels', moving.grounded >= 3,
    `${moving.grounded} wheels grounded`);

  const gearText = await page.textContent('[data-el="gear"]');
  check('FR-UIX-04', 'gear indicator is populated', /^[1-6R]$/.test(gearText.trim()), gearText);

  // ---- steering direction: D must turn the car right
  const before = await page.evaluate(() => window.__rg.heading);
  await page.keyboard.down('KeyD');
  const after = await waitForSim(
    page,
    (s) => {
      let d = s.heading - before;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      return Math.abs(d) > 0.25;
    },
    { label: 'the car to change heading', timeout: 60000 },
  );
  await page.keyboard.up('KeyD');
  let delta = after.heading - before;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  // heading is atan2(forward.x, -forward.z): facing -Z reads 0 and turning toward +X
  // (the driver's right) increases it, so a right turn is a positive delta.
  check('FR-GPL-13', 'the D key steers right', delta > 0, `heading change ${delta.toFixed(3)} rad`);
  await analyseFrame(page, `${SHOTS}/04-cornering.png`);
  await page.keyboard.up('KeyW');

  // ---- camera toggle
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(1500);
  const bonnet = await analyseFrame(page, `${SHOTS}/05-bonnet-camera.png`);
  check('FR-RND-44', 'bonnet camera renders', bonnet.nonBlackFraction > 0.5,
    `${bonnet.distinct} distinct colours`);
  await page.keyboard.press('KeyC');

  // ---- pause
  await page.keyboard.press('Escape');
  await page.waitForSelector('.overlay-pause', { timeout: 4000 });
  const clockA = await page.textContent('[data-el="clock"]');
  await page.waitForTimeout(2000);
  const clockB = await page.textContent('[data-el="clock"]');
  check('FR-GPL-06', 'clock is frozen while paused', clockA === clockB, `${clockA} -> ${clockB}`);
  await page.screenshot({ path: `${SHOTS}/06-paused.png` });

  // ---- back to menu, verify no errors so far
  await page.click('[data-action="menu"]');
  await page.waitForSelector('.stage-card', { timeout: 20000 });
  check('FR-UIX-13', 'pause menu returns to the stage list', true);

  // ---- persistence across a reload
  await page.evaluate(() => {
    localStorage.setItem(
      'rallygame.v1.record.pine-ridge',
      JSON.stringify({
        version: 1,
        stageId: 'pine-ridge',
        totalTime: 123.456,
        splits: [30, 60, 90, 123.456],
        valid: true,
        gameVersion: '0.1.0',
        date: '2026-11-28',
      }),
    );
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.stage-card', { timeout: 20000 });
  const bestText = await page.textContent('.stage-card[data-stage="pine-ridge"] .stage-card-best');
  check('FR-PER-01', 'records survive a reload', bestText.includes('2:03.456'), bestText.trim());
  await page.screenshot({ path: `${SHOTS}/07-menu-with-record.png` });

  // ---- clear records, with confirmation
  await page.click('[data-action="clear"]');
  await page.waitForSelector('[data-action="clear-confirm"]', { timeout: 4000 });
  check('FR-PER-06', 'clearing records asks for confirmation first', true);
  await page.click('[data-action="clear-confirm"]');
  await page.waitForTimeout(400);
  const afterClear = await page.textContent('.stage-card[data-stage="pine-ridge"] .stage-card-best');
  check('FR-PER-06', 'records are cleared', afterClear.includes('no time set'), afterClear.trim());

  check('M1', 'no console errors during the session', consoleErrors.length === 0,
    consoleErrors.slice(0, 3).join(' | '));
} catch (err) {
  check('FATAL', 'smoke test ran to completion', false, String(err?.message ?? err));
  await page.screenshot({ path: `${SHOTS}/99-failure.png` }).catch(() => {});
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} browser checks passed`);
console.log(`screenshots in ${SHOTS}/`);
process.exit(failed.length === 0 ? 0 : 1);
