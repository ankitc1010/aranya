// Stills of the hero's arrows (test/p1/arrows.html) into .cache/a1/stills/<shot>.png, one JSON line per shot.
// Needs the dev server on 4280 (npx vite --port 4280 --strictPort). Usage: node test/browser/arrow-stills.mjs [shot ...]
// Shots: flight flight.side impact stuck marker dodge killcam.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, watchProblems } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, '.cache', 'a1', 'stills');
mkdirSync(out, { recursive: true });
const shots = process.argv.length > 2 ? process.argv.slice(2) : ['flight', 'flight.side', 'impact', 'stuck', 'marker', 'dodge', 'killcam'];

const chrome = await launch({ width: 844, height: 390 });
const problems = watchProblems(chrome.page);
await chrome.page.send('Runtime.enable');
await chrome.page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: false });
const results = [];
try {
  for (const shot of shots) {
    await chrome.page.send('Page.navigate', { url: `http://localhost:4280/test/p1/arrows.html?shot=${shot}` });
    let r = null;
    for (let i = 0; i < 1200 && !r; i += 1) {
      await sleep(100);
      r = await chrome.page.js('window.__shot ?? null').catch(() => null);
    }
    if (!r?.ok) {
      results.push({ shot, ok: false, failed: r?.error?.split('\n')[0] ?? 'never drew' });
      continue;
    }
    const png = await chrome.page.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 844, height: 390, scale: 1 } });
    const file = join(out, `${shot}.png`);
    writeFileSync(file, Buffer.from(png.data, 'base64'));
    results.push({ shot, file, ...r });
  }
} finally {
  await chrome.close();
}
for (const r of results) console.log(JSON.stringify(r));
if (problems.length) console.log(problems.join('\n'));
