#!/usr/bin/env node
// Stills of the full-screen overlay: each stage at each phone size and upright, then at 844x390 the controls over a
// bright sky and over dark ground with Dodge part-way through a cooldown, the shoulder camera aiming, the left-handed
// mirror, and a notched phone's safe-area insets. It presses only the on-screen controls, at the layout's rects.
//
//   flock -o ~/Projects/Games/.gpu.lock node test/browser/overlay-shots.mjs --base http://localhost:4260/ --out out/shots/overlay
//
// Exits non-zero on a console error, a failed request, or a layout that breaks its own rule on screen.

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fingers, launch, phone, sleep, watchProblems } from './cdp.mjs';

const { values: arg } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:4260/' },
    out: { type: 'string', default: 'out/shots/overlay' },
    stages: { type: 'string', default: 'gym,panchavati' },
    sizes: { type: 'string', default: '844x390,932x430,667x375,390x844' },
    only: { type: 'string', default: '' },
  },
});

const out = resolve(arg.out);
mkdirSync(out, { recursive: true });
const sizes = arg.sizes.split(',').map((s) => s.split('x').map(Number));
const { page, close, pid } = await launch({ width: 844, height: 390 });
const problems = watchProblems(page);
const files = [];
let exit = 0;
const mid = (r) => [r.x + r.w / 2, r.y + r.h / 2];

async function boot(stage, w, h, { leftHanded = false, insets = null } = {}) {
  await phone(page, { width: w, height: h, dpr: 3 });
  if (insets) await page.send('Emulation.setSafeAreaInsetsOverride', { insets }).catch((e) => console.log('no safe-area override:', e.message));
  await page.send('Page.navigate', { url: `${arg.base}?probe&stage=${stage}` });
  await sleep(300);
  await page.js(`localStorage.setItem('aranya.controls', JSON.stringify({ ...JSON.parse(localStorage.getItem('aranya.controls') ?? '{}'), leftHanded: ${leftHanded} }))`);
  await page.send('Page.reload');
  for (let i = 0; i < 300 && !(await page.js('!!window.__aranya').catch(() => false)); i += 1) await sleep(100);
  const L = await page.js('__aranya.layout()');
  if (L.kind === 'landscape') while ((await page.js('__aranya.state().tick')) < 90) await sleep(100);
  await sleep(600);
  return L;
}

async function shot(name) {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  const file = resolve(out, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  files.push(file);
  console.log('shot', file);
}

/** What the page drew against what the layout said: each control's element box and the canvas's. */
async function drawnMatchesLayout(L, label) {
  const boxes = await page.js(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
    const out = {};
    for (const e of document.querySelectorAll('#controls .ctl')) out[e.dataset.c] = r(e);
    out.canvas = r(document.querySelector('#game'));
    return out;
  })()`);
  const near = (a, b) => Math.abs(a - b) < 0.5;
  const same = (a, b) => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h);
  const bad = Object.keys(L.controls).filter((c) => c !== 'stick' && !same(boxes[c], L.controls[c]));
  if (!same(boxes.canvas, L.screen)) bad.push('canvas');
  console.log(bad.length ? `MISSED ${label}: drawn off the layout: ${bad.join(', ')}` : `ok     ${label}: every control and the canvas drawn where the layout says`);
  if (bad.length) exit = 1;
}

/** A look drag from the free look space: up is negative `dy` share of the screen height. */
async function look(f, L, dx, dy) {
  const x0 = L.lookZone.x + 0.25 * L.lookZone.w, y0 = L.lookZone.y + 0.5 * L.lookZone.h;
  await f.press(2, x0, y0);
  for (let i = 1; i <= 6; i += 1) {
    await f.move(2, x0 + (dx * L.screen.h * i) / 6, y0 + (dy * L.screen.h * i) / 6);
    await sleep(25);
  }
  await f.release(2);
}

/** Holds Dodge's sweep at a share, so a still shows a cooling button whatever the timing. */
const cooling = (share) => page.js(`document.querySelector('[data-c="dodge"]').style.setProperty('--ready', '${share}')`);

try {
  await Promise.all(['Runtime.enable', 'Page.enable', 'Network.enable'].map((m) => page.send(m)));
  for (const stage of arg.stages.split(',')) {
    if (!arg.only || arg.only === 'sizes') {
      for (const [w, h] of sizes) {
        const L = await boot(stage, w, h);
        if (L.kind === 'landscape') await drawnMatchesLayout(L, `${stage} ${w}x${h}`);
        await shot(`${stage}-${w}x${h}`);
      }
    }
    if (!arg.only || arg.only === 'states') {
      const f = fingers(page);
      let L = await boot(stage, 844, 390);
      await look(f, L, 0, 0.35);
      await sleep(400);
      await cooling(0.35);
      await shot(`${stage}-844x390-sky`);
      await look(f, L, 0, -0.7);
      await sleep(400);
      await cooling(0.35);
      await shot(`${stage}-844x390-ground`);
      await look(f, L, 0, 0.35);
      await sleep(300);
      await f.press(3, ...mid(L.controls.aim));
      await sleep(700);
      await shot(`${stage}-844x390-aim`);
      await f.release(3);
      await sleep(300);

      L = await boot(stage, 844, 390, { leftHanded: true });
      await drawnMatchesLayout(L, `${stage} left-handed`);
      await shot(`${stage}-844x390-left-handed`);
      await f.press(3, ...mid(L.controls.aim));
      await sleep(700);
      await shot(`${stage}-844x390-left-handed-aim`);
      await f.release(3);

      L = await boot(stage, 844, 390, { insets: { top: 0, left: 47, bottom: 21, right: 47 } });
      await drawnMatchesLayout(L, `${stage} notch insets`);
      await shot(`${stage}-844x390-notch`);
      await page.send('Emulation.setSafeAreaInsetsOverride', { insets: {} }).catch(() => {});
    }
  }
  await page.js(`localStorage.removeItem('aranya.controls')`);
} catch (e) {
  exit = 1;
  console.error(e);
} finally {
  if (problems.length) {
    exit = 1;
    for (const p of problems) console.log('PROBLEM', p);
  }
  writeFileSync(resolve(out, 'files.json'), JSON.stringify(files, null, 2));
  await close();
  console.log('chrome', pid, 'closed; exit', exit);
  process.exit(exit);
}
