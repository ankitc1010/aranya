#!/usr/bin/env node
// Plays the built slice the way a thumb does: CDP touch points on the on-screen controls only, at the rects
// `__aranya.layout()` reports. Runs, turns, dashes, attacks, cancels, reverses and swings the camera, then reads
// `__aranya.metrics()`: frame interval in JS, render counts, and the simulation's animation numbers.
//
//   npm run build && npx vite preview --port 4200 --strictPort &
//   flock ~/Projects/Games/.gpu.lock node test/browser/drive.mjs --out out/drive/844x390.json --shots out/shots
//
// Exits non-zero on a console error, a failed request, or a touch the latch never saw.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fingers, launch, phone, sleep, watchProblems } from './cdp.mjs';

const { values: arg } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:4200/' },
    res: { type: 'string', default: '844x390' },
    dpr: { type: 'string', default: '3' },
    throttle: { type: 'string', default: '4' },
    measure: { type: 'string', default: '10' },
    out: { type: 'string', default: '' },
    shots: { type: 'string', default: '' },
    only: { type: 'string', default: '' },
    query: { type: 'string', default: '' },
    headed: { type: 'boolean', default: false },
  },
});

const [W, H] = arg.res.split('x').map(Number);
const { page, close, pid } = await launch({ width: W, height: H, headed: arg.headed });
const problems = watchProblems(page);
const log = (...a) => console.log(`[${arg.res}]`, ...a);
let exit = 0;

async function shot(name) {
  if (!arg.shots) return null;
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  const file = resolve(arg.shots, `${arg.res}-${name}.png`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(data, 'base64'));
  log('shot', file);
  return file;
}

try {
  await Promise.all(['Runtime.enable', 'Page.enable', 'Network.enable'].map((m) => page.send(m)));
  await phone(page, { width: W, height: H, dpr: Number(arg.dpr) });
  await page.send('Page.navigate', { url: `${arg.base}?probe${arg.query}` });
  for (let i = 0; i < 300 && !(await page.js('!!window.__aranya').catch(() => false)); i += 1) await sleep(100);
  const L = await page.js('__aranya.layout()');
  if (L.kind === 'portrait') {
    await sleep(800);
    await shot('portrait');
    log('portrait layout shown');
  } else {
    while ((await page.js('__aranya.state().tick')) < 90) await sleep(100);
    const gpu = await page.js(`(() => { const c = document.querySelector('canvas'); const gl = c && (c.getContext('webgl2') || c.getContext('webgl')); const x = gl && gl.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()`);
    log('renderer', gpu);
    const c = L.controls;
    const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    const pad = mid(c.dpad);
    const reach = c.dpad.w / 2;
    const f = fingers(page);
    const thumb = (dx, dy) => f.move(1, pad.x + dx * reach, pad.y + dy * reach);
    const tap = async (b, ms = 70) => { const p = mid(c[b]); await f.tap(2, p.x, p.y, ms); };
    const state = () => page.js('__aranya.state()');
    const seen = [];
    const expect = async (what, ok) => { const s = await state(); seen.push({ what, ...s }); if (!ok(s)) { exit = 1; log('MISSED', what, JSON.stringify(s)); } };

    if (arg.only === 'shot') {
      await f.press(1, pad.x, pad.y);
      await thumb(0, -0.9);
      await sleep(1200);
      await shot('run');
      await f.release(1);
    } else {
      await page.js('__aranya.reset()');
      await f.press(1, pad.x, pad.y);
      await thumb(0, -0.9);
      await sleep(1500);
      await expect('run', (s) => s.speed > 3);
      await shot('run');
      await thumb(0.8, -0.5);
      await sleep(700);
      await thumb(-0.8, -0.5);
      await sleep(700);
      await thumb(0, -0.9);
      await tap('b');
      await sleep(90);
      await expect('roll', (s) => s.action === 'roll');
      await shot('dash');
      await sleep(900);
      await thumb(0, 0.9);
      await sleep(900);
      await expect('reversal', (s) => s.speed > 2);
      await f.release(1);
      await sleep(900);
      await expect('stop', (s) => s.speed < 0.3);
      await tap('a');
      await sleep(120);
      await expect('quick-draw', (s) => s.upper === 'quickDraw');
      await shot('attack');
      await sleep(60);
      await tap('b');
      await sleep(60);
      await expect('roll cuts the quick-draw', (s) => s.action === 'roll' && s.upper === null);
      await sleep(600);
      const p = mid(c.r);
      await f.press(3, p.x, p.y);
      await sleep(500);
      await f.release(3);
      await shot('orbit');
      const anim = await page.js('__aranya.metrics()');

      await page.send('Emulation.setCPUThrottlingRate', { rate: Number(arg.throttle) });
      await f.press(1, pad.x, pad.y);
      await thumb(0, -0.9);
      await sleep(2000);
      await page.js('__aranya.reset()');
      const t0 = Date.now();
      for (let k = 0; Date.now() - t0 < Number(arg.measure) * 1000; k += 1) {
        await thumb(Math.sin(k * 0.7) * 0.8, -0.7);
        if (k % 6 === 5) await tap('b');
        await sleep(400);
      }
      const perf = await page.js('__aranya.metrics()');
      await f.release(1);
      await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });

      if (arg.out) writeFileSync(resolve(arg.out.replace(/\.json$/, '-inputs.json')), JSON.stringify(await page.js('__aranya.inputs()')));
      const report = { res: arg.res, dpr: Number(arg.dpr), throttle: Number(arg.throttle), renderer: gpu, scripted: anim, throttled: perf, checks: seen, warnings: (await state()).warnings };
      if (arg.out) { mkdirSync(dirname(resolve(arg.out)), { recursive: true }); writeFileSync(resolve(arg.out), JSON.stringify(report, null, 2)); log('wrote', resolve(arg.out)); }
      log('frame ms (4x throttle)', JSON.stringify(perf.frameMs), 'work ms', JSON.stringify(perf.workMs), 'render', JSON.stringify(perf.render));
      log('foot slide cm', JSON.stringify(anim.footSlideCm), 'pose jump', JSON.stringify(anim.poseJumpDeg));
      log('input to motion', JSON.stringify(anim.inputToMotion), 'lean', JSON.stringify(anim.lean));
    }
  }
} catch (e) {
  exit = 1;
  console.error(e);
} finally {
  if (problems.length) { exit = 1; for (const p of problems) log('PROBLEM', p); }
  await close();
  log('chrome', pid, 'closed; exit', exit);
  process.exit(exit);
}
