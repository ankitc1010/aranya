// The frame-rate gate: the built game on the horde stage (eight demons from the first tick) at 844x390, a phone's dpr 3,
// under Chrome's 4x CPU throttle, read from the shell's own probe (`?probe`): frame interval and our work per frame in JS,
// draw calls, triangles, GPU memory and download. The hero stands still, so a Node run with no input replays the same world
// (test/f1/perf-replay.test.ts counts the demons alive over the measured ticks).
//
//   npm run build && node node_modules/vite/bin/vite.js preview --port 4230 --strictPort &
//   flock ~/Projects/Games/.gpu.lock node test/f1/perf.mjs [runs] [seconds] [base]
//
// Its settle and measured seconds come from perf-window.mjs, which the Node replay reads too.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, phone, sleep, watchProblems } from '../browser/cdp.mjs';
import { PERF } from './perf-window.mjs';

const runs = Number(process.argv[2] ?? 3);
const seconds = Number(process.argv[3] ?? PERF.measure);
const base = process.argv[4] ?? 'http://localhost:4230/';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = [];
const chrome = await launch({ width: 844, height: 390 });
try {
  const problems = watchProblems(chrome.page);
  await chrome.page.send('Runtime.enable');
  await chrome.page.send('Network.enable');
  await phone(chrome.page, { width: 844, height: 390, dpr: 3 });
  for (let r = 0; r < runs; r += 1) {
    await chrome.page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await chrome.page.send('Page.navigate', { url: `${base}?stage=horde&probe&heroHealth=${PERF.heroHealth}` });
    for (let i = 0; i < 300; i += 1) {
      if (await chrome.page.js('Boolean(window.__aranya && window.__aranya.state)').catch(() => false)) break;
      await sleep(100);
    }
    await sleep(PERF.settle * 1000);
    await chrome.page.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await sleep(PERF.throttleSettle * 1000);
    await chrome.page.js('__aranya.reset()');
    const from = await chrome.page.js('__aranya.state().tick');
    await sleep(seconds * 1000);
    const m = await chrome.page.js('__aranya.metrics()');
    const to = await chrome.page.js('__aranya.state().tick');
    // After the window, still throttled: the picture at the scale dynamic resolution settled on (render.scale).
    const still = join(root, '.cache', 'f1', `perf-run${r}-scale${m.render.scale ?? 1}.png`);
    mkdirSync(dirname(still), { recursive: true });
    writeFileSync(still, Buffer.from((await chrome.page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await chrome.page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const row = { run: r, ticks: [from, to], frameMs: m.frameMs, workMs: m.workMs, render: m.render, still };
    out.push(row);
    console.log(JSON.stringify(row));
  }
  console.log(problems.length ? problems.join('\n') : 'no problems');
} finally {
  await chrome.close();
}
const file = join(root, '.cache', 'f1', 'perf.json');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out, null, 2));
console.log('wrote', file);
