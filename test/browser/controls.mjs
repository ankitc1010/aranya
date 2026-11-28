// Proves the on-screen controls in headless Chrome, with no game: the page in ?controls mode publishes the
// InputFrame the latch produced, and this driver touches only the controls, at the rects the layout rule gave.
// Usage: node test/browser/controls.mjs [baseUrl]   (default http://localhost:5201). Exits non-zero on any failure.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingers, launch, phone, sleep, watchProblems } from './cdp.mjs';

const base = process.argv[2] ?? 'http://localhost:5201';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const shots = join(root, 'out', 'shots');
mkdirSync(shots, { recursive: true });

const failures = [];
const check = (ok, what, detail = '') => {
  if (!ok) failures.push(`${what} ${detail}`.trim());
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${detail}`}`);
};
const near = (a, b, tol = 0.03) => Math.abs(a - b) <= tol;
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

const chrome = await launch({ width: 844, height: 390 });
const { page } = chrome;
const problems = watchProblems(page);
page.on((method, p) => {
  if (method === 'Log.entryAdded' && (p.entry.level === 'error' || p.entry.level === 'warning')) problems.push(`log.${p.entry.level}: ${p.entry.text}`);
});
let code = 0;

try {
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Log.enable');
  await page.send('Page.enable');
  await phone(page, { width: 844, height: 390, dpr: 3 });
  await page.send('Page.navigate', { url: `${base}/?controls` });
  for (let i = 0; i < 100 && !(await page.js('typeof window.__aranya === "object"')); i += 1) await sleep(100);
  await sleep(300);

  const L = () => page.js('window.__aranya.layout()');
  const clear = () => page.js('window.__aranya.clear()');
  const log = () => page.js('window.__aranya.log()');
  const frame = () => page.js('window.__aranya.frame()');
  const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const touch = fingers(page);
  const layout = await L();
  check(layout.kind === 'landscape', 'landscape layout at 844x390');

  for (const b of ['a', 'b', 'x', 'y', 'l', 'r', 'start', 'select']) {
    await clear();
    const [x, y] = mid(layout.controls[b]);
    await touch.tap(1, x, y, 90);
    await sleep(120);
    const rows = await log();
    const pressed = rows.filter((f) => f.pressed.length);
    check(pressed.length === 1 && same(pressed[0].pressed, [b]), `tap ${b} gives one press of ${b}`, JSON.stringify(rows));
    check(rows.some((f) => same(f.held, [b])), `${b} is held while down`);
    check(rows.some((f) => same(f.released, [b])), `${b} releases on lift`);
    check(same((await frame()).held, []), `${b} is not held after lift`);
  }

  for (const b of ['a', 'b']) {
    await clear();
    const [x, y] = mid(layout.controls[b]);
    await touch.tap(1, x, y, 0);
    await sleep(120);
    const rows = await log();
    check(rows.filter((f) => f.pressed.includes(b)).length === 1, `a zero-length tap on ${b} is still a press`, JSON.stringify(rows));
  }

  await clear();
  {
    const [bx, by] = mid(layout.controls.b);
    const [ax, ay] = mid(layout.controls.a);
    await touch.press(1, bx, by);
    await sleep(60);
    await touch.move(1, (bx + ax) / 2, (by + ay) / 2);
    await touch.move(1, ax, ay);
    await sleep(60);
    const held = (await frame()).held;
    check(same(held, ['a']), 'a thumb rolled from B onto A lets go of B and holds A', JSON.stringify(held));
    await touch.release(1);
    await sleep(60);
    const rows = await log();
    check(rows.some((f) => f.released.includes('b')) && rows.some((f) => f.pressed.includes('a')), 'the roll logged B released and A pressed');
  }

  const pad = layout.controls.dpad;
  const [cx, cy] = mid(pad);
  const R = pad.w / 2;
  const expectLen = (r) => {
    const m = Math.min(1, r / 0.75);
    return m < 0.15 ? 0 : (m - 0.15) / 0.85;
  };
  const offsets = [
    ['up, short of full', 0, -0.4, 0, expectLen(0.4)],
    ['up, past full', 0, -0.95, 0, 1],
    ['right, half', 0.5, 0, expectLen(0.5), 0],
    ['down, half', 0, 0.5, 0, -expectLen(0.5)],
    ['left, past full', -0.9, 0, -1, 0],
    ['up-right', 0.5, -0.5, expectLen(Math.SQRT1_2) * Math.SQRT1_2, expectLen(Math.SQRT1_2) * Math.SQRT1_2],
    ['inside the deadzone', 0.05, -0.05, 0, 0],
  ];
  for (const [name, dx, dy, ex, ez] of offsets) {
    await touch.press(1, cx + dx * R, cy + dy * R);
    await sleep(70);
    const s = (await frame()).stick;
    check(near(s[0], ex) && near(s[1], ez), `D-pad ${name}`, `got ${s.map((n) => n.toFixed(3))} want ${ex.toFixed(3)},${ez.toFixed(3)}`);
    await touch.release(1);
    await sleep(70);
    check(same((await frame()).stick.map(String), ['0', '0']), `D-pad ${name} returns to zero`);
  }

  {
    await touch.press(1, 4, layout.hit.dpad.y + 6);
    await sleep(70);
    const s = (await frame()).stick;
    check(Math.hypot(...s) > 0.99 && s[1] > 0 && s[0] < 0, 'a thumb far up the column, outside the drawn pad, still steers (full, up and left)', s.join(','));
    await touch.move(1, cx, cy - 0.9 * R);
    await touch.move(1, cx + 0.9 * R, cy - 0.9 * R);
    await sleep(70);
    check(Math.hypot(...(await frame()).stick) > 0.99, 'a drag keeps the stick at full beyond the rim');
    await touch.release(1);
    await sleep(70);
  }

  {
    await clear();
    await touch.press(1, cx, cy - 0.9 * R);
    await sleep(80);
    const [ax, ay] = mid(layout.controls.a);
    await touch.press(2, ax, ay);
    await sleep(80);
    const withA = await frame();
    check(near(withA.stick[1], 1) && same(withA.held, ['a']), 'D-pad held and A pressed together (multi-touch)', JSON.stringify(withA));
    await touch.release(2);
    await sleep(80);
    const after = await frame();
    check(near(after.stick[1], 1) && same(after.held, []), 'lifting A leaves the D-pad held', JSON.stringify(after));
    await touch.tap(2, ...mid(layout.controls.b), 50);
    await sleep(80);
    const rows = await log();
    check(rows.filter((f) => f.pressed.includes('b')).length === 1, 'B tapped while the D-pad is held is one press');
    check(rows.every((f) => near(f.stick[1], 1) || f.stick[1] === 0), 'the stick never dropped while the buttons came and went');
    await touch.release(1);
    await sleep(80);
    check(same((await frame()).stick.map(String), ['0', '0']), 'lifting the D-pad zeroes the stick');
  }

  {
    const key = (type, k, c) => page.send('Input.dispatchKeyEvent', { type, key: k, code: c, windowsVirtualKeyCode: 0 });
    await clear();
    await touch.press(1, ...mid(layout.controls.a));
    await sleep(60);
    await key('rawKeyDown', 'l', 'KeyL');
    await key('keyUp', 'l', 'KeyL');
    await sleep(60);
    check(same((await frame()).held, ['a']), 'a key bound to A let go does not release a thumb still holding A', JSON.stringify(await frame()));
    await touch.release(1);
    await sleep(60);
    check(same((await frame()).held, []), 'A releases once the thumb lifts');
    await key('rawKeyDown', 'w', 'KeyW');
    await key('rawKeyDown', 'd', 'KeyD');
    await sleep(60);
    const s = (await frame()).stick;
    check(near(Math.hypot(...s), 1, 0.001) && s[0] > 0 && s[1] > 0, 'keys W and D make a diagonal of length 1', s.join(','));
    await key('keyUp', 'w', 'KeyW');
    await key('keyUp', 'd', 'KeyD');
    await sleep(60);
  }

  const sizes = [[844, 390], [932, 430], [667, 375], [390, 844]];
  for (const [w, h] of sizes) {
    await phone(page, { width: w, height: h, dpr: 2 });
    await sleep(350);
    const l = await L();
    if (l.kind === 'landscape') {
      const p = l.controls.dpad;
      await touch.press(1, p.x + p.w / 2 + 0.4 * p.w / 2, p.y + p.h / 2 - 0.4 * p.w / 2);
      await touch.press(2, ...mid(l.controls.a));
      await touch.press(3, ...mid(l.controls.l));
      await sleep(150);
    }
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    const file = join(shots, `controls-${w}x${h}.png`);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log(`shot ${file}`);
    await touch.release(1);
    await touch.release(2);
    await touch.release(3);
    await sleep(100);
  }

  check(problems.length === 0, 'no console errors, exceptions or failed requests', problems.join(' | '));
  code = failures.length === 0 ? 0 : 1;
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  await chrome.close();
}
if (code) console.error(`\n${failures.length} failed`);
process.exit(code);
