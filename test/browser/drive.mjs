#!/usr/bin/env node
// Plays the built game the way a thumb does: CDP touch points on the floating stick, the look area and the buttons,
// at the rects `__aranya.layout()` reports. It runs the gym's kit end to end, steering by `__aranya.state()`, then
// reads `__aranya.metrics()` for the numbers the owner's gates name.
//
//   npm run build && node node_modules/vite/bin/vite.js preview --port 4230 --strictPort &
//   flock ~/Projects/Games/.gpu.lock node test/browser/drive.mjs --base http://localhost:4230/ --query '&stage=gym' \
//     --out out/drive/kit-844x390.json --shots out/shots/kit
//   ... --only shots   boots the gym and screenshots the plain view at --res
//
// Exits non-zero on a missed step, a console error, or a failed request.
// World frame: yaw 0 faces +z and a positive yaw turns toward +x; the stick's right is -x for a hero facing +z.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fingers, launch, phone, sleep, watchProblems } from './cdp.mjs';

const { values: arg } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:4230/' },
    res: { type: 'string', default: '844x390' },
    dpr: { type: 'string', default: '3' },
    throttle: { type: 'string', default: '4' },
    measure: { type: 'string', default: '10' },
    out: { type: 'string', default: '' },
    shots: { type: 'string', default: '' },
    only: { type: 'string', default: '' },
    query: { type: 'string', default: '&stage=gym' },
    headed: { type: 'boolean', default: false },
  },
});

const [W, H] = arg.res.split('x').map(Number);
const { page, close, pid } = await launch({ width: W, height: H, headed: arg.headed });
const problems = watchProblems(page);
const log = (...a) => console.log(`[${arg.res}]`, ...a);
let exit = 0;

const RAD = Math.PI / 180;
// Measured on the build: a drag of one viewport height turns a running hero 6.5 rad at the hip (the brief says 150 degrees).
const HIP_RAD_PER_H = 6.5;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const on = (...names) => !arg.only || arg.only.split(',').some((o) => names.includes(o));
const fx = (n, d = 2) => (typeof n === 'number' ? n.toFixed(d) : String(n));

async function shot(name) {
  if (!arg.shots) return null;
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  const file = resolve(arg.shots, `${arg.res}-${name}.png`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(data, 'base64'));
  log('shot', file);
  return file;
}

async function boot() {
  await Promise.all(['Runtime.enable', 'Page.enable', 'Network.enable'].map((m) => page.send(m)));
  await phone(page, { width: W, height: H, dpr: Number(arg.dpr) });
  await page.send('Page.navigate', { url: `${arg.base}?probe${arg.query}` });
  for (let i = 0; i < 300 && !(await page.js('!!window.__aranya').catch(() => false)); i += 1) await sleep(100);
  return page.js('__aranya.layout()');
}

async function renderer() {
  return page.js(`(() => { const c = document.querySelector('canvas'); const gl = c && (c.getContext('webgl2') || c.getContext('webgl')); const x = gl && gl.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()`);
}

async function main() {
  const L = await boot();
  if (L.kind === 'portrait') {
    await sleep(800);
    await shot('portrait');
    log('portrait layout shown');
    return;
  }
  while ((await page.js('__aranya.state().tick')) < 90) await sleep(100);
  const gpu = await renderer();
  log('renderer', gpu);
  if (arg.only === 'shots') {
    await sleep(600);
    await shot('plain');
    return;
  }
  await drive(L, gpu);
}

async function drive(L, gpu) {
  const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const f = fingers(page);
  const state = () => page.js('__aranya.state()');
  const metrics = () => page.js('__aranya.metrics()');
  const [sx, sy] = mid(L.hit.stick);
  const R = L.controls.stick.w / 2;
  const [lookX, lookY] = [L.lookZone.x + 0.25 * L.lookZone.w, L.lookZone.y + 0.4 * L.lookZone.h];
  const checks = [];
  const numbers = {};
  const num = (name, value, gate = null) => {
    const pass = gate === null ? null : gate(value);
    numbers[name] = { value, pass };
    log(`${name} = ${typeof value === 'object' ? JSON.stringify(value) : fx(value, 3)}${pass === null ? '' : pass ? ' [gate ok]' : ' [GATE MISSED]'}`);
    if (pass === false) exit = 1;
  };
  const check = (what, ok, s, extra = '') => {
    checks.push({ what, ok, extra, state: s && { tick: s.tick, action: s.action, upper: s.upper, speed: s.speed, pos: s.pos, yaw: s.yaw, focus: s.focus, hud: s.hud } });
    log(ok ? 'ok    ' : 'MISSED', what, ok ? extra : `${extra} ${JSON.stringify(s && { action: s.action, upper: s.upper, speed: +fx(s.speed), pos: s.pos.map((v) => +fx(v, 1)), focus: s.focus, health: s.hud.health })}`);
    if (!ok) exit = 1;
  };

  // The stick: 0 degrees is straight up, positive is right; `mag` is in stick radii. Fingers: 1 stick, 2 look,
  // 3 Aim held, 4 a tapped button.
  let stickDown = false;
  const push = async (deg, mag = 0.8) => {
    const x = sx + Math.sin(deg * RAD) * mag * R, y = sy - Math.cos(deg * RAD) * mag * R;
    if (!stickDown) { await f.press(1, sx, sy); stickDown = true; }
    await f.move(1, x, y);
  };
  const stickOff = async () => {
    if (!stickDown) return;
    await f.move(1, sx, sy);
    await f.release(1);
    stickDown = false;
  };
  const tap = (b, ms = 70) => f.tap(4, ...mid(L.controls[b]), ms);
  const aimDown = () => f.press(3, ...mid(L.controls.aim));
  const aimUp = () => f.release(3);
  const drag = async (frac, ms = 90) => {
    const dx = frac * H;
    const x0 = lookX - dx / 2;
    const y0 = lookY;
    await f.press(2, x0, y0);
    const n = 6;
    for (let i = 1; i <= n; i += 1) { await f.move(2, x0 + (dx * i) / n, y0); await sleep(ms / n); }
    await f.release(2);
  };
  const until = async (pred, ms = 2000, step = 20) => {
    const t0 = Date.now();
    for (;;) {
      const s = await state();
      if (pred(s)) return s;
      if (Date.now() - t0 > ms) return null;
      await sleep(step);
    }
  };

  // Steers the view until the hero's yaw is within `tol` of `target`: positive yaw is toward +x, a drag right turns toward -x.
  const turnTo = async (target, aiming = false, tol = 4 * RAD) => {
    const perH = aiming ? 70 * RAD : HIP_RAD_PER_H;
    for (let i = 0; i < 25; i += 1) {
      const s = await state();
      const err = wrap(target - s.yaw);
      if (Math.abs(err) < tol) return s;
      await drag(clamp((-err / perH) * 0.8, -0.45, 0.45), 60);
      await sleep(80);
    }
    return state();
  };
  // Runs at the jog toward (x, z), turning the view as he goes, and walks the last 2.5 m. `stop` false leaves him running.
  // A hero at rest turns nowhere, so every heading is set by running into it: approach along the line you want to face.
  const goto = async (x, z, tol = 0.8, stop = true, ms = 20000) => {
    const t0 = Date.now();
    await push(0, 0.3);
    let slow = false, watch = null, turning = true;
    for (;;) {
      const s = await state();
      const dx = x - s.pos[0], dz = z - s.pos[2];
      const d = Math.hypot(dx, dz);
      const done = d < tol || Date.now() - t0 > ms;
      if (done) {
        if (stop) { await stickOff(); await sleep(450); }
        const e = await state();
        log(`goto ${x},${z} ${d < tol ? 'reached' : 'TIMED OUT at'} ${e.pos.map((v) => fx(v, 1))} yaw ${fx(e.yaw)} in ${Date.now() - t0} ms`);
        return e;
      }
      if (!watch || Math.hypot(s.pos[0] - watch.x, s.pos[2] - watch.z) > 0.4) watch = { x: s.pos[0], z: s.pos[2], at: Date.now() };
      else if (Date.now() - watch.at > 1500) { await push(180, 0.8); await sleep(700); await push(0, 0.8); watch = null; continue; }
      if (stop && !slow && !turning && d < 2.5) { slow = true; await push(0, 0.35); }
      const err = wrap(Math.atan2(dx, dz) - s.yaw);
      if (turning && Math.abs(err) < 0.3) { turning = false; await push(0, 0.8); }
      if (Math.abs(err) > 0.12) { await drag(clamp((-err / HIP_RAD_PER_H) * 0.9, -0.3, 0.3), 50); await sleep(120); }
      else await sleep(40);
    }
  };
  // Runs along `psi`, steering as he goes, until `done(state)` or `ms`; stick magnitude `mag`. Leaves him running.
  const runAlong = async (psi, done, mag = 0.8, ms = 8000) => {
    const t0 = Date.now();
    await push(0, mag);
    for (;;) {
      const s = await state();
      if (done(s) || Date.now() - t0 > ms) return s;
      const err = wrap(psi - s.yaw);
      if (Math.abs(err) > 0.05) { await drag(clamp((-err / HIP_RAD_PER_H) * 0.9, -0.3, 0.3), 40); await sleep(60); }
      else await sleep(15);
    }
  };
  const via = async (pts, last = {}) => {
    for (const [x, z] of pts.slice(0, -1)) await goto(x, z, 1.2, false);
    const [x, z] = pts.at(-1);
    return goto(x, z, last.tol ?? 0.7, last.stop ?? true);
  };
  const flick = async (frac) => {
    const y0 = lookY, x0 = lookX - (frac * H) / 2;
    await f.press(2, x0, y0);
    await f.move(2, x0 + frac * H, y0);
    await f.release(2);
  };

  await page.js('__aranya.reset()');

  if (arg.only === 'spar') {
    await via([[-5.9, 2.7]]);
    for (let i = 0; i < 100; i += 1) {
      const x = await state();
      log('spar', fx(i * 0.25), x.action, x.upper, x.focus.mode, 'health', fx(x.hud.health, 1), 'lastStand', x.hud.lastStand, 'target', x.others.find((o) => o.id === 6).move);
      await sleep(250);
    }
    return;
  }

  // 2. run, strafe right, strafe left
  let s;
  const slides = [];
  if (on('move')) {
  await push(0);
  await sleep(1000);
  s = await state();
  check('run forward', s.speed > 4, s, `speed ${fx(s.speed)}`);
  await push(90);
  await sleep(1000);
  s = await state();
  check('strafe right', s.speed > 4, s, `speed ${fx(s.speed)}`);
  await push(-90);
  await sleep(1000);
  s = await state();
  check('strafe left', s.speed > 4, s, `speed ${fx(s.speed)}`);
  await stickOff();
  await sleep(500);

  // 3. sprint lock, south, away from the ruin
  await goto(0, -3, 1, false);
  await stickOff();
  await push(0, 1.3);
  await sleep(1100);
  s = await state();
  check('sprint held past the ring', s.speed > 7, s, `speed ${fx(s.speed)}`);
  await f.release(1);
  stickDown = false;
  await sleep(500);
  s = await state();
  check('sprint locked with no finger on the stick', s.speed > 7, s, `speed ${fx(s.speed)}`);
  await f.tap(1, sx, sy, 60);
  await sleep(700);
  s = await state();
  check('touching the stick breaks the lock', s.speed < 1, s, `speed ${fx(s.speed)}`);

  // 4. slides, from a short sprint and a full one
  for (const [label, lead] of [['short', 350], ['full', 1500]]) {
    await via([[4.5, -17], [4.5, -12]]);
    const t1 = Date.now();
    await runAlong(0, () => Date.now() - t1 >= lead, 1.3);
    const before = await state();
    await tap('dodge');
    const t0 = Date.now();
    const into = await until((x) => x.action === 'slide', 600, 15);
    check(`${label} sprint then Dodge slides`, !!into, into ?? (await state()), `entry ${fx(before.speed)} m/s`);
    let end = into;
    if (into) end = (await until((x) => x.action !== 'slide', 3000, 15)) ?? (await state());
    await stickOff();
    const d = dist(before.pos, end.pos);
    slides.push({ label, entrySpeed: before.speed, distance: d, ms: Date.now() - t0 });
    num(`slide ${label} entry m/s`, before.speed);
    num(`slide ${label} distance m`, d);
    await sleep(600);
  }
  num('slide distance grows with entry speed', slides[1].distance > slides[0].distance && slides[1].entrySpeed > slides[0].entrySpeed, (v) => v);

  }

  const leaps = [];
  if (on('leap')) {
  // 5. Leaps. Over the log on a slant, at a run and then at a sprint; a plain jump at the high wall, too tall to leap;
  // at a run north over the ruin, which leaves him running north for the roll. `across` is how far past the
  // obstacle's centre line he is, along the way he runs.
  // Steering polls about every 150 ms, a metre at a run, so it stops 1.5 m short of the press, which a tight poll times.
  const leap = async (label, { psi, at, across, mag = 0.8, still = null }) => {
    await runAlong(psi, (x) => across(x) > at - 1.5, mag, 6000);
    let near = await state();
    while (across(near) <= at) near = await state();
    await tap('jump');
    const go = await until((x) => x.action === 'leap' || x.action === 'jump', 400, 10);
    let apex = near, file = null, crossed = Infinity;
    const t0 = Date.now();
    for (;;) {
      const x = await state();
      if (x.pos[1] > apex.pos[1]) apex = x;
      if (Math.abs(across(x)) < 0.3) crossed = Math.min(crossed, x.pos[1]);
      if (still && !file && x.action === 'leap' && across(x) > -0.25) file = await frozenShot(still, across);
      if ((x.action !== 'leap' && x.action !== 'jump') || Date.now() - t0 > 2500) break;
      await sleep(10);
    }
    await sleep(250);
    const end = await state();
    const r = { label, move: go?.action ?? null, takeoffSpeed: near.speed, takeoffFrom: across(near), apex: apex.pos[1], heightOverCentre: Number.isFinite(crossed) ? crossed : null, endSpeed: end.speed, endAcross: across(end), endY: end.pos[1] };
    leaps.push(r);
    log('leap', JSON.stringify(r));
    return r;
  };
  const along = (c, n) => (x) => (x.pos[0] - c[0]) * n[0] + (x.pos[2] - c[1]) * n[1];
  // A screenshot lands about half a second after it is asked for, a whole leap at a run. The loop stops ticking (and
  // drawing) while the page reads as hidden, so this freezes the sim on the frame he is in; sim time does not pass.
  const frozenShot = async (name, across) => {
    await page.js(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })`);
    await sleep(60);
    const at = await state();
    const file = await shot(name);
    const after = await state();
    await page.js('delete document.hidden');
    log('frozen', name, JSON.stringify({ tick: at.tick, ticksDuringShot: after.tick - at.tick, action: at.action, across: +fx(across(at)), height: +fx(at.pos[1]) }));
    return file;
  };

  // The log at (-8, 14), yaw 0.3: its face normal is (sin 0.3, cos 0.3). He crosses 1 m east of its middle, clear of
  // the tree at (-7.4, 18.6), from a stop 9 m out on the crossing line, so the run in has room to square up.
  const logN = [Math.sin(0.3), Math.cos(0.3)];
  const logAcross = along([-8 + Math.cos(0.3), 14 - Math.sin(0.3)], logN);
  await via([[-6, -2], [-10.59, 2.24], [-9.7, 5.1]]);
  const lg = await leap('log', { psi: 0.3, at: -1.75, across: logAcross, still: 'leap-log' });
  check('Jump running at the log leaps', lg.move === 'leap', await state(), JSON.stringify(lg));
  check('the leap carries him over the log and he lands running', lg.endAcross > 0.9 && lg.endY < 0.3 && lg.endSpeed > 4, await state(), `past ${fx(lg.endAcross)} m at ${fx(lg.endSpeed)} m/s`);
  await stickOff();

  // Back round the log's east end and the ruin's west end, then the first run-up's own route, which keeps 2.5 m from
  // the sparring target at (-7, 3), and over the log at a sprint.
  await via([[-4, 12], [-4, 4], [-6, -2], [-10.59, 2.24], [-9.7, 5.1]]);
  const sp = await leap('sprint, log', { psi: 0.3, at: -2.3, across: logAcross, mag: 1.3 });
  check('a sprint takes off at sprint speed', sp.takeoffSpeed > 7, await state(), `${fx(sp.takeoffSpeed)} m/s`);
  check('Jump from a sprint at the log leaps', sp.move === 'leap', await state(), JSON.stringify(sp));
  check('the sprint leap clears the log and lands sprinting', sp.endAcross > 0.9 && sp.endY < 0.3 && sp.endSpeed > 6.5, await state(), `past ${fx(sp.endAcross)} m at ${fx(sp.endSpeed)} m/s`);
  await stickOff();

  // The high wall, 2.4 m, x 6 to 10, its south face at z 12.65.
  await via([[0, 11], [8, 7.5], [8, 9.5]]);
  const wallZ = (x) => x.pos[2] - 13;
  const hw = await leap('high wall', { psi: 0, at: -2.1, across: wallZ });
  check('Jump at the too-tall wall jumps and does not leap', hw.move === 'jump' && !leaps.some((l) => l.label === 'high wall' && l.move === 'leap'), await state(), JSON.stringify(hw));
  check('he does not go over the high wall', hw.apex < 1 && (hw.heightOverCentre === null || hw.heightOverCentre < 0.3), await state(), `apex ${fx(hw.apex)} m, at its line ${fx(hw.heightOverCentre)} m up`);
  await stickOff();
  await push(180, 0.8);
  await sleep(500);
  await stickOff();

  // At a run, north over the ruin, as the vault went.
  await via([[4.5, -6], [0, -4], [0, 0.8]]);
  const ruinNorth = (x) => x.pos[2] - 8;
  const rn = await leap('run, ruin', { psi: 0, at: -1.7, across: ruinNorth, still: 'leap-wall' });
  check('Jump running at the ruin leaps', rn.move === 'leap', await state(), JSON.stringify(rn));
  check('the leap carries him over the ruin and he lands running', rn.endAcross > 0.9 && rn.endY < 0.3 && rn.endSpeed > 4, await state(), `past ${fx(rn.endAcross)} m at ${fx(rn.endSpeed)} m/s`);
  }

  if (on('roll')) {
  // 6. roll with the stick held
  await push(0, 0.8);
  await sleep(250);
  await tap('dodge');
  const roll = await until((x) => x.action === 'roll', 300, 15);
  check('Dodge with the stick held rolls', !!roll, roll ?? (await state()));
  await until((x) => x.action !== 'roll', 2000, 20);

  // 7 and 8. draw while running, loose, quick-draw. Still running north from the roll.
  await aimDown();
  const dr = await until((x) => x.upper === 'draw' && x.speed > 4, 1200, 20);
  check('Aim while running draws at speed', !!dr, dr ?? (await state()), `speed ${fx(dr?.speed ?? 0)}`);
  // The draw takes 0.47 s to come to full; the still shows the drawn bow over the running legs.
  await sleep(500);
  await shot('draw-run');
  await stickOff();
  await sleep(600);
  await tap('fire');
  const rel = await until((x) => x.upper === 'release', 400, 15);
  check('Fire while drawn looses', !!rel, rel ?? (await state()));
  await sleep(700);
  await aimUp();
  await stickOff();
  await goto(0, 13);
  await tap('fire');
  const qd = await until((x) => x.upper === 'quickDraw', 400, 15);
  check('Fire without Aim quick-draws', !!qd, qd ?? (await state()));
  await sleep(900);

  }

  if (on('dive')) {
  // 9. dive with a shot
  await aimDown();
  await sleep(500);
  await push(90, 0.8);
  await sleep(350);
  await tap('dodge');
  await sleep(150);
  await tap('fire');
  const dv = await until((x) => x.action === 'dive', 400, 10);
  check('Dodge while aiming dives', !!dv, dv ?? (await state()));
  const dm = await until((x) => x.focus.mode === 'dive', 500, 10);
  check('the dive slows time to about 0.45', !!dm && Math.abs(dm.focus.scale - 0.45) < 0.1, dm ?? (await state()), `scale ${fx(dm?.focus.scale)}`);
  await sleep(150);
  await shot('dive-shot');
  await until((x) => x.action !== 'dive', 3000, 30);
  await stickOff();
  await aimUp();
  await sleep(800);

  }

  if (on('focus')) {
  // 10. Divya Drishti, from open ground south of the ruin, where the cover step used to leave him. The dive can land
  // him north of the high wall (x 6 to 10, z 13), so the route goes round its east end first.
  const from = await state();
  const round = from.pos[2] > 12 && from.pos[0] > 5 ? [[11.5, from.pos[2] + 1], [11.5, 9]] : [];
  await via([...round, [4.5, 3], [0, 1]]);
  await tap('focus');
  const dd = await until((x) => x.focus.mode === 'focus', 1000, 15);
  check('Focus enters Divya Drishti at about 0.3', !!dd && Math.abs(dd.focus.scale - 0.3) < 0.08, dd ?? (await state()), `scale ${fx(dd?.focus.scale)}`);
  await sleep(300);
  await shot('divya-drishti');
  await tap('focus');
  const rl = await until((x) => x.focus.mode === 'real', 2000, 20);
  check('Focus again returns to real time', !!rl, rl ?? (await state()));
  await push(180, 0.8);
  await sleep(1800);
  await stickOff();

  }

  const scripted = await metrics();
  num('input to motion max ticks', scripted.inputToMotion.max, (v) => v <= 1);
  num('input to motion mean ticks', scripted.inputToMotion.mean);
  num('input to motion samples', scripted.inputToMotion.samples);
  num('foot slide loco max cm', scripted.footSlideCm.loco.max, (v) => v <= 2);
  num('foot slide loco p95 cm', scripted.footSlideCm.loco.p95);
  num('pose jump worst ratio', scripted.poseJumpDeg.worstRatio, (v) => v <= 1.5);
  log('worst pose jump', JSON.stringify(scripted.poseJumpDeg.worst), 'foot steps', scripted.footSteps);
  num('lean rms error deg', scripted.lean.rmsErrorDeg);

  const settle = [];
  if (on('settle')) {
  // 12. aim settle in eight directions, camera facing south from open ground
  await via([[4.4, 2], [4.4, -9]]);
  await aimDown();
  await sleep(400);
  for (let k = 0; k < 8; k += 1) {
    const deg = k * 45;
    await page.js('__aranya.reset()');
    await push(deg, 0.8);
    await sleep(500);
    await flick(30 / 70);
    await sleep(500);
    await flick(-30 / 70);
    await sleep(500);
    const m = (await metrics()).aimSettle;
    settle.push({ deg, ...m });
    num(`aim settle ${deg} deg max ms`, m.maxMs, (v) => v <= 150);
    num(`aim settle ${deg} deg settled deg`, m.settledDeg, (v) => v <= 3);
    num(`aim settle ${deg} deg samples`, m.samples);
  }
  await stickOff();
  await aimUp();
  await sleep(500);

  }

  if (on('staff')) {
  // 13. the staff
  await via([[4.2, 5], [4.2, 17], [0, 19], [0, 22]], { tol: 1.3 });
  await tap('fire');
  const st = await until((x) => x.upper === 'staff', 400, 10);
  check('Fire within reach, no Aim, swings the staff', !!st, st ?? (await state()), `d ${fx(dist((await state()).pos, [0, 0, 22]))}`);
  await sleep(1200);

  }

  if (on('kill')) {
  // 14. kill cam and last stand
  const hostiles = () => state().then((x) => x.others.filter((o) => o.id !== 6));
  await via([[0, 15]]);
  const killed = [];
  for (let round = 0; round < 9; round += 1) {
    s = await state();
    const alive = s.others.filter((o) => o.id !== 6 && o.health > 0).sort((a, b) => dist(s.pos, a.pos) - dist(s.pos, b.pos));
    if (alive.length === 0) break;
    const t = alive[0];
    if (dist(s.pos, t.pos) > 14) { await goto(t.pos[0], t.pos[2], 13, true); s = await state(); }
    await aimDown();
    const bearing = () => state().then((x) => Math.atan2(t.pos[0] - x.pos[0], t.pos[2] - x.pos[2]));
    await turnTo(await bearing(), true, 3 * RAD);
    // A player fires when the reticle marks the target: at 12 m a degree off is the torso's radius, and assist only
    // bends a moving drag, so the last degrees are fine drags until the reticle names it.
    for (let i = 0; i < 12; i += 1) {
      const x = await state();
      if (x.hud.reticle.target === t.id) break;
      await drag(clamp(-wrap((await bearing()) - x.yaw) / (70 * RAD), -0.05, 0.05), 40);
      await sleep(120);
    }
    await sleep(400);
    log(`aim at target ${t.id}: yaw error ${fx(wrap((await bearing()) - (await state()).yaw) / RAD, 1)} deg, reticle on ${(await state()).hud.reticle.target}`);
    let used = 0;
    for (; used < 12; used += 1) {
      await tap('fire');
      await sleep(900);
      const sn = await state();
      const now = sn.others.find((o) => o.id === t.id);
      if (used < 3) log(`  arrow ${used}: upper ${sn.upper} yaw ${fx(sn.yaw)} target ${now.move} health ${now.health}`);
      if (now.health <= 0) { killed.push(t.id); break; }
      if (used >= 2 && now.health >= t.health) break;
    }
    log(`target ${t.id} from ${fx(dist(s.pos, t.pos), 1)} m: ${used + 1} arrows, health ${(await state()).others.find((o) => o.id === t.id).health}`);
    await aimUp();
    await sleep(500);
  }
  s = await state();
  check('four far targets down by aimed arrows', s.others.filter((o) => o.id !== 6 && o.health <= 0).length === 4, s, `killed ${killed.join(',')}`);

  // Stands where the sparring target swats him, facing it: a quick-draw from the ground flies along the view.
  const faceSpar = async () => {
    await via([[-5.5, 10], [-2.5, 3]]);
    await runAlong(-Math.PI / 2, (x) => x.pos[0] < -5.5, 0.5);
    await stickOff();
    await sleep(300);
  };
  await faceSpar();
  let ls = null;
  for (const t0 = Date.now(); !ls && Date.now() - t0 < 60000; ) {
    // The swat's arc reaches 1.9 m and pushes him 3: a hit can leave him out of reach of the next, so he steps back in.
    ls = await until((x) => x.action === 'lastStand' || (x.action === 'loco' && dist(x.pos, [-7, 0, 3]) > 1.7), 4000, 40);
    if (!ls) { const x = await state(); const sp = x.others.find((o) => o.id === 6); log(`waiting for the swats: hero ${x.pos.map((v) => fx(v, 1))} health ${fx(x.hud.health, 0)}, target ${sp.pos.map((v) => fx(v, 1))} ${sp.move}`); }
    if (ls && ls.action !== 'lastStand') { ls = null; await faceSpar(); }
  }
  check('three swats down him into last stand', !!ls, ls ?? (await state()));
  if (ls) {
    check('last stand sets focus.mode', ls.focus.mode === 'lastStand', ls, `mode ${ls.focus.mode}`);
    await shot('last-stand');
    let kc = null;
    // Down on one elbow he fires along the view, at a hostile within HIP_CONE of it: a player turns the view onto the
    // swatter first, wherever the swats left him. His yaw follows the look at once (the camera's lags on its spring),
    // and the window is 3.5 s, so one full drag and at most one correction.
    for (let i = 0; i < 3; i += 1) {
      const x = await state();
      const sp = x.others.find((o) => o.id === 6);
      const err = wrap(Math.atan2(sp.pos[0] - x.pos[0], sp.pos[2] - x.pos[2]) - x.yaw);
      log(`last stand: facing off the swatter by ${fx(err / RAD, 1)} deg, view ${fx(x.view.yaw)}, swatter health ${sp.health}, window ${fx(x.hud.lastStand ?? 0)} s`);
      if (Math.abs(err) < 4 * RAD) break;
      await drag(clamp(-err / HIP_RAD_PER_H, -0.45, 0.45), 40);
    }
    // The window is 3.5 s and the swatter takes three arrows: a thumb taps as fast as the bow comes round, and the
    // act system buffers a press made early.
    for (let i = 0; i < 12 && !kc; i += 1) {
      await tap('fire');
      kc = await until((x) => x.focus.mode === 'killcam', 350, 15);
      if (!kc) { const x = await state(); log(`  last-stand arrow ${i}: ${x.action}/${x.upper} swatter health ${x.others.find((o) => o.id === 6).health} lastStand ${x.hud.lastStand}`); }
    }
    check('the last hostile\'s death rides the kill cam', !!kc, kc ?? (await state()));
    if (kc) await shot('kill-cam');
    const up = await until((x) => x.hud.health > 0 && x.action !== 'lastStand' && x.action !== 'down', 15000, 100);
    check('he gets up with health above 0', !!up, up ?? (await state()), `health ${up?.hud.health}`);
  }
  const fin = await state();
  log('after step 14', JSON.stringify({ action: fin.action, focus: fin.focus, health: fin.hud.health, others: fin.others.map((o) => [o.id, o.health, o.move]) }));

  }

  let perf = null;
  if (on('sweep')) {
  // 15. throttled sweep
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await sleep(1500);
  await via([[-5, 8], [0, -6], [0, -12]], { tol: 1.5 });
  await page.send('Emulation.setCPUThrottlingRate', { rate: Number(arg.throttle) });
  await page.js('__aranya.reset()');
  const t0 = Date.now();
  await push(0, 0.8);
  for (let k = 0; Date.now() - t0 < Number(arg.measure) * 1000; k += 1) {
    await push(Math.sin(k * 0.7) * 60, 0.8);
    await drag(-0.07, 60);
    if (k % 6 === 5) await tap('dodge');
    await sleep(300);
  }
  perf = await metrics();
  await stickOff();
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  num('frame ms median under throttle', perf.frameMs.median, (v) => v <= 17);
  num('frame ms p95 under throttle', perf.frameMs.p95);
  num('work ms median under throttle', perf.workMs.median);
  num('work ms p95 under throttle', perf.workMs.p95);
  num('draw calls', perf.render.drawCalls ?? perf.render);
  log('render', JSON.stringify(perf.render));
  }

  const warnings = (await state()).warnings;
  if (arg.out) {
    mkdirSync(dirname(resolve(arg.out)), { recursive: true });
    writeFileSync(resolve(arg.out.replace(/\.json$/, '-inputs.json')), JSON.stringify(await page.js('__aranya.inputs()')));
    const report = { res: arg.res, dpr: Number(arg.dpr), throttle: Number(arg.throttle), renderer: gpu, checks, numbers, scripted, aimSettle: settle, slides, leaps, throttled: perf, warnings };
    writeFileSync(resolve(arg.out), JSON.stringify(report, null, 2));
    log('wrote', resolve(arg.out));
  }
}

try {
  await main();
} catch (e) {
  exit = 1;
  console.error(e);
} finally {
  if (problems.length) { exit = 1; for (const p of problems) log('PROBLEM', p); }
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
  await close();
  log('chrome', pid, 'closed; exit', exit);
  process.exit(exit);
}
