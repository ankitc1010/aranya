// Stills, one per shot. By default the encounter view on synthetic frames (test/f1/view.html) into .cache/f1/stills/;
// with WORLD=1 the real world and renderer stepped to the moment (test/f1/world.html) into .cache/f1/world-stills/.
// Needs the dev server on 5240 (npx vite --port 5240 --strictPort). Usage: [WORLD=1] node test/f1/stills.mjs [shot ...]
// With no shots it takes every attack's telegraph and active moments, plus the lineup and arena, or the flank.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, watchProblems } from '../browser/cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, '.cache', 'f1', process.env.WORLD === '1' ? 'world-stills' : 'stills');
mkdirSync(out, { recursive: true });

const ATTACKS = {
  brute: ['slam', 'sweep', 'charge', 'grab', 'stamp'],
  archer: ['aimedShot', 'volley', 'fireArrow', 'pinShot', 'kick'],
  spear: ['thrust', 'lunge', 'sweep', 'throw', 'vaultStrike'],
  sword: ['slash', 'stab', 'spin', 'cleave', 'leap'],
};
const world = process.env.WORLD === '1';
const all = [...(world ? ['flank'] : ['lineup', 'arena']), ...Object.entries(ATTACKS).flatMap(([c, as]) => as.flatMap((a) => [`${c}.${a}.telegraph`, `${c}.${a}.active`]))];
const shots = process.argv.length > 2 ? process.argv.slice(2) : all;

const chrome = await launch({ width: 844, height: 390 });
const problems = watchProblems(chrome.page);
await chrome.page.send('Runtime.enable');
await chrome.page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: false });
const light = process.env.LIGHT ? `&light=${process.env.LIGHT}` : '';
const results = [];
try {
  for (const shot of shots) {
    await chrome.page.send('Page.navigate', { url: `http://localhost:5240/test/f1/${world ? 'world' : 'view'}.html?shot=${shot}${light}` });
    let r = null;
    for (let i = 0; i < (world ? 1200 : 200) && !r; i += 1) {
      await sleep(100);
      r = await chrome.page.js('window.__shot ?? null').catch(() => null);
    }
    if (!r?.ok) {
      results.push({ shot, failed: r?.error?.split('\n')[0] ?? 'never drew' });
      continue;
    }
    const png = await chrome.page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 844, height: 390, scale: 1 } });
    const file = join(out, `${shot}.png`);
    writeFileSync(file, Buffer.from(png.data, 'base64'));
    results.push(world ? { shot, file, ...r } : { shot, file, calls: r.calls, triangles: r.triangles, gpuMB: +(r.gpuBytes / 2 ** 20).toFixed(1), ...(process.env.DEBUG ? { sprites: r.sprites } : {}) });
  }
} finally {
  await chrome.close();
}
for (const r of results) console.log(JSON.stringify(r));
if (problems.length) console.log(problems.join('\n'));
