// Proves the on-screen controls in headless Chrome, with no game: the page in ?controls mode publishes the
// InputFrame the latch produced, and this driver touches only the controls, at the rects the layout rule gave.
// Usage: node test/browser/controls.mjs [baseUrl]   (default http://localhost:4230). Exits non-zero on any failure.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingers, launch, phone, sleep, watchProblems } from './cdp.mjs';

const base = process.argv[2] ?? 'http://localhost:4230';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const shots = join(root, 'out', 'shots', 'controls');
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
  if (method === 'Log.entryAdded' && !p.entry.text.includes('CONTEXT_LOST_WEBGL') && (p.entry.level === 'error' || p.entry.level === 'warning')) problems.push(`log.${p.entry.level}: ${p.entry.text}`);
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

  const BUTTONS = ['fire', 'aim', 'dodge', 'jump', 'special1', 'special2', 'focus', 'crouch', 'pause'];
  const closePanel = async () => {
    if (await page.js('!document.querySelector("#panel").hidden')) {
      await page.js('document.querySelector("#panel .done").click()');
      await sleep(80);
    }
  };

  for (const b of BUTTONS) {
    await clear();
    const [x, y] = mid(layout.controls[b]);
    await touch.tap(1, x, y, 90);
    await sleep(120);
    if (b === 'pause') {
      check(await page.js('!document.querySelector("#panel").hidden'), 'Pause opens the settings panel');
      await closePanel();
      await sleep(120);
      check(await page.js('document.querySelector("#panel").hidden'), 'Resume closes it');
    }
    const rows = await log();
    const pressed = rows.filter((f) => f.pressed.length);
    check(pressed.length === 1 && same(pressed[0].pressed, [b]), `tap ${b} gives one press of ${b}`, JSON.stringify(rows));
    check(rows.some((f) => same(f.held, [b])), `${b} is held while down`);
    check(rows.some((f) => same(f.released, [b])), `${b} releases on lift`);
    check(same((await frame()).held, []), `${b} is not held after lift`);
    check(rows.every((f) => f.look.drag[0] === 0 && f.look.drag[1] === 0) || b === 'fire' || b === 'aim', `a still tap on ${b} turns nothing`);
    if (b === 'pause') {
      await clear();
      await sleep(150);
      check(await page.js('document.querySelector("#panel").hidden'), 'the closing press does not reopen the panel');
    }
  }

  for (const b of BUTTONS) {
    await clear();
    const [x, y] = mid(layout.controls[b]);
    await touch.tap(1, x, y, 0);
    await sleep(120);
    const rows = await log();
    check(rows.filter((f) => f.pressed.includes(b)).length === 1, `a zero-length tap on ${b} is still a press`, JSON.stringify(rows));
    await closePanel();
  }

  const dragSum = (rows) => rows.reduce((s, f) => [s[0] + f.look.drag[0], s[1] + f.look.drag[1]], [0, 0]);
  const H = 390;

  {
    const sr = layout.controls.stick;
    const R = sr.w / 2;
    const [cx, cy] = mid(sr);
    await clear();
    await touch.press(1, cx, cy + 20);
    await sleep(70);
    const landed = await frame();
    check(Math.hypot(...landed.stick) === 0 && landed.sprint === 'off', 'a thumb landing in the stick zone reads zero where it landed', JSON.stringify(landed));
    await touch.move(1, cx, cy + 20 - 0.45 * R);
    await sleep(70);
    const part = await frame();
    check(part.stick[1] > 0.3 && part.stick[1] < 0.9 && part.sprint === 'off', 'a part push reads a part stick, forward', JSON.stringify(part));
    await touch.move(1, cx + 6, cy + 20 - 1.5 * R);
    await sleep(70);
    const run = await frame();
    check(run.sprint === 'held' && near(Math.hypot(...run.stick), 1, 0.01), 'a push past the ring sprints at full stick', JSON.stringify(run));
    await touch.release(1);
    await sleep(120);
    const locked = await frame();
    check(locked.sprint === 'locked' && near(locked.stick[1], 1, 0.001), 'lifting the thumb past the ring holds the sprint lock', JSON.stringify(locked));
    await sleep(300);
    check((await frame()).sprint === 'locked', 'the lock holds with the thumb off');
    await touch.tap(2, ...mid(layout.controls.aim), 60);
    await sleep(120);
    const broken = await frame();
    check(broken.sprint === 'off' && Math.hypot(...broken.stick) === 0, 'pressing Aim breaks the lock', JSON.stringify(broken));

    await touch.press(1, cx, cy);
    await touch.move(1, cx, cy - 1.5 * R);
    await sleep(70);
    await touch.release(1);
    await sleep(100);
    check((await frame()).sprint === 'locked', 'the lock comes back for the next test');
    await touch.tap(1, cx - 10, cy, 60);
    await sleep(120);
    check((await frame()).sprint === 'off', 'touching the stick again breaks the lock', JSON.stringify(await frame()));

    const zone = layout.stickZone;
    for (const [what, x, y] of [
      ['the zone\'s bottom-left corner, outside the idle ring', 4, zone.y + zone.h - 4],
      ['the top left beside Pause', layout.hit.pause.x + layout.hit.pause.w + 12, layout.hit.pause.y + layout.hit.pause.h / 2],
    ]) {
      await touch.press(1, x, y);
      await sleep(60);
      await touch.move(1, x + 0.5 * R, y);
      await sleep(70);
      const landed = await frame();
      check(landed.stick[0] > 0.2 && landed.stick[1] === 0, `a thumb landing in ${what} still steers`, JSON.stringify(landed));
      await touch.release(1);
      await sleep(70);
    }
  }

  {
    await clear();
    const lz = layout.lookZone;
    const x0 = lz.x + lz.w * 0.25;
    await touch.press(1, x0, 195);
    for (let i = 1; i <= 5; i += 1) await touch.move(1, x0 + i * 10, 195 + i * 6);
    await sleep(80);
    const rows = await log();
    const d = dragSum(rows);
    check(near(d[0], 50 / H, 0.003) && near(d[1], 30 / H, 0.003), 'a drag in the look zone turns the look by its share of the screen height', d.join(','));
    check(rows.every((f) => f.held.length === 0 && f.pressed.length === 0), 'a look drag presses no button');
    await touch.release(1);
    await sleep(60);

    await clear();
    await touch.press(1, layout.stickZone.w * 0.5, 195);
    await touch.move(1, layout.stickZone.w * 0.5 + 40, 195);
    await sleep(80);
    check(dragSum(await log()).every((n) => n === 0) && (await frame()).stick[0] > 0, 'a drag in the stick\'s half steers and does not look');
    await touch.release(1);

    await clear();
    await touch.press(1, layout.hit.fire.x + layout.hit.fire.w / 2, layout.hit.fire.y + layout.hit.fire.h / 2);
    await touch.move(1, layout.hit.fire.x + layout.hit.fire.w / 2 - 60, layout.hit.fire.y + layout.hit.fire.h / 2 - 60);
    await sleep(80);
    const fire = await frame();
    const dd = dragSum(await log());
    check(same(fire.held, ['fire']) && dd[0] < 0 && dd[1] < 0, 'a drag that starts on Fire keeps Fire held and also looks', JSON.stringify([fire.held, dd]));
    await touch.release(1);
    await sleep(60);

    await clear();
    const edge = lz.x + lz.w - 4;
    await touch.press(1, edge, lz.h / 2 + 30);
    await touch.move(1, edge, lz.h / 2 + 30 + 39);
    await sleep(80);
    check(near(dragSum(await log())[1], 39 / H, 0.003), 'a drag at the look zone\'s far edge, between the buttons, looks too');
    await touch.release(1);
    await sleep(60);
  }

  {
    await clear();
    await touch.press(1, ...mid(layout.controls.dodge));
    await sleep(60);
    await touch.press(2, layout.lookZone.x + layout.lookZone.w * 0.25, 150);
    await touch.move(2, layout.lookZone.x + layout.lookZone.w * 0.25 + 20, 150);
    await touch.press(3, ...mid(layout.controls.stick));
    await touch.move(3, mid(layout.controls.stick)[0], mid(layout.controls.stick)[1] - 40);
    await sleep(100);
    const f = await frame();
    check(same(f.held, ['dodge']) && f.stick[1] > 0, 'a button, a look drag and the stick work at once', JSON.stringify(f));
    await touch.release(1);
    await touch.release(2);
    await touch.release(3);
    await sleep(80);
  }

  {
    const key = (type, k, c) => page.send('Input.dispatchKeyEvent', { type, key: k, code: c, windowsVirtualKeyCode: 0 });
    await clear();
    await touch.press(1, ...mid(layout.controls.fire));
    await sleep(60);
    await key('rawKeyDown', 'l', 'KeyL');
    await key('keyUp', 'l', 'KeyL');
    await sleep(60);
    check(same((await frame()).held, ['fire']), 'a key bound to Fire let go does not release a thumb still holding Fire', JSON.stringify(await frame()));
    await touch.release(1);
    await sleep(60);
    check(same((await frame()).held, []), 'Fire releases once the thumb lifts');
    await key('rawKeyDown', 'w', 'KeyW');
    await key('rawKeyDown', 'd', 'KeyD');
    await sleep(60);
    const s = (await frame()).stick;
    check(near(Math.hypot(...s), 1, 0.001) && s[0] > 0 && s[1] > 0, 'keys W and D make a diagonal of length 1', s.join(','));
    await key('rawKeyDown', 'Shift', 'ShiftLeft');
    await sleep(60);
    check((await frame()).sprint === 'held', 'Shift holds the sprint');
    await key('keyUp', 'Shift', 'ShiftLeft');
    await key('keyUp', 'w', 'KeyW');
    await key('keyUp', 'd', 'KeyD');
    await sleep(60);
    check((await frame()).sprint === 'off', 'Shift let go ends it');
  }

  {
    const mouse = (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, ...extra });
    const gx = layout.lookZone.x + layout.lookZone.w * 0.25;
    await clear();
    await mouse('mousePressed', gx, 200, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseMoved', gx + 39, 200, { button: 'left', buttons: 1 });
    await sleep(80);
    const down = await frame();
    check(same(down.held, ['fire']), 'the left mouse button over the free screen is Fire', JSON.stringify(down));
    check(near(dragSum(await log())[0], 39 / H, 0.003), 'moving the mouse with a button held drags the look');
    await mouse('mouseMoved', gx + 80, 200, { button: 'none', buttons: 3 });
    await mouse('mouseMoved', gx + 80, 200, { button: 'right', buttons: 3 });
    await sleep(60);
    check(same((await frame()).held, ['fire', 'aim']), 'the right mouse button adds Aim', JSON.stringify(await frame()));
    await mouse('mouseReleased', gx + 80, 200, { button: 'left', buttons: 0 });
    await sleep(60);
    check(same((await frame()).held, []), 'letting go of the mouse releases both');
    await clear();
    await mouse('mouseMoved', gx + 10, 200, { button: 'none', buttons: 0 });
    await mouse('mouseMoved', gx + 60, 200, { button: 'none', buttons: 0 });
    await sleep(60);
    check(dragSum(await log()).every((n) => n === 0), 'moving the mouse with no button held looks nowhere');
    await mouse('mousePressed', 40, 100, { button: 'left', buttons: 1, clickCount: 1 });
    await sleep(60);
    check(same((await frame()).held, ['fire']), 'the left mouse button in the stick\'s half is Fire too', JSON.stringify(await frame()));
    await mouse('mouseReleased', 40, 100, { button: 'left', buttons: 0 });
    await sleep(60);
    const [ax, ay] = mid(layout.controls.aim);
    await mouse('mousePressed', ax, ay, { button: 'left', buttons: 1, clickCount: 1 });
    await sleep(60);
    check(same((await frame()).held, ['aim']), 'a mouse press on a button presses that button and not Fire', JSON.stringify(await frame()));
    await mouse('mouseReleased', ax, ay, { button: 'left', buttons: 0 });
    await sleep(60);
  }

  {
    await closePanel();
    await touch.tap(1, ...mid(layout.controls.pause), 60);
    await sleep(150);
    check(await page.js('!document.querySelector("#panel").hidden'), 'the panel opens for the settings test');
    await page.js('[...document.querySelectorAll("#panel .row")].find((r) => r.textContent.startsWith("Left-handed")).querySelector("input").click()');
    await sleep(100);
    const lh = await L();
    check(mid(lh.controls.stick)[0] > lh.screen.w / 2 && mid(lh.controls.fire)[0] < lh.screen.w / 2 && lh.stickZone.x === lh.screen.w / 2, 'left-handed swaps the thumbs\' sides at once');
    check((await page.js('localStorage.getItem("aranya.controls")')).includes('"leftHanded":true'), 'the setting is stored');
    await page.js('document.querySelector("#panel .done").click()');
    await sleep(80);
    await page.send('Page.reload');
    for (let i = 0; i < 100 && !(await page.js('typeof window.__aranya === "object"')); i += 1) await sleep(100);
    await sleep(300);
    check(mid((await L()).controls.stick)[0] > 600, 'left-handed survives a reload');
    await touch.tap(1, ...mid((await L()).controls.pause), 60);
    await sleep(150);
    await page.js('[...document.querySelectorAll("#panel .row")].find((r) => r.textContent.startsWith("Left-handed")).querySelector("input").click()');
    await sleep(80);
    await page.js('document.querySelector("#panel .done").click()');
    await sleep(100);
    check(mid((await L()).controls.stick)[0] < 422, 'and turns back off');
  }

  const sizes = [[844, 390], [932, 430], [667, 375], [390, 844]];
  for (const [w, h] of sizes) {
    await phone(page, { width: w, height: h, dpr: 2 });
    await sleep(350);
    const l = await L();
    if (l.kind === 'landscape') {
      const [sx, sy] = mid(l.controls.stick);
      await touch.press(1, sx - 10, sy + 20);
      await touch.move(1, sx + 8, sy + 20 - 0.7 * l.controls.stick.w / 2);
      await touch.press(2, ...mid(l.controls.fire));
      await touch.press(3, ...mid(l.controls.dodge));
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
