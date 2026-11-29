// Stills of a chapter as it plays, at 844x390. Taps past the splash, then shoots at each given second after the beat starts and
// prints the story journal and any console problems.
// Usage: node test/s3/scene.mjs <port> <chapter> <lead> <beat> <outDir> <tag> <second,second,...> [js run before each shot]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep, watchProblems } from '../browser/cdp.mjs';

const [port, chapter, lead, beat, out, tag, times, before = ''] = process.argv.slice(2);
const W = 844, H = 390;
const chrome = await launch({ width: W, height: H });
const { page } = chrome;
let code = 0;
try {
  const problems = watchProblems(page);
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });
  // Until S2's fix lands: the story's fresh canvas has no CSS size and shows at device pixels (reported).
  if (process.env.FIX_CANVAS) {
    await page.send('Page.enable');
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'canvas#game { width: 100vw !important; height: 100vh !important; }'; document.head.append(s); });" });
  }
  await page.send('Page.navigate', { url: `http://localhost:${port}/?${chapter === "example" ? "example" : `chapter=${chapter}`}&lead=${lead}&beat=${beat}` });
  for (let i = 0; i < 60; i += 1) {
    const r = await page.js(`(() => { const e = document.querySelector('.st-splash'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`).catch(() => null);
    if (r) {
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
      break;
    }
    await sleep(200);
  }
  // Seconds count from the beat's start, not the page's: loading takes a varying while.
  for (let i = 0; i < 150; i += 1) {
    if (await page.js(`(window.__story?.journal ?? []).some((j) => j.kind === 'beat')`).catch(() => false)) break;
    await sleep(200);
  }
  const t0 = Date.now();
  mkdirSync(out, { recursive: true });
  for (const at of times.split(',').map(Number)) {
    await sleep(Math.max(0, t0 + at * 1000 - Date.now()));
    if (before) console.log("before:", JSON.stringify(await page.js(before).catch((e) => e.message)));
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    const path = join(out, `${tag}-${String(at).padStart(3, '0')}.png`);
    writeFileSync(path, Buffer.from(shot.data, 'base64'));
    console.log('still', path);
  }
  const journal = JSON.parse(await page.js('JSON.stringify(window.__story?.journal ?? [])'));
  for (const j of journal) console.log(`  ${j.t.toFixed(1)} ${j.kind} ${j.detail}`);
  console.log(problems.length ? `problems:\n  ${problems.join('\n  ')}` : 'no problems');
  code = problems.length ? 1 : 0;
} finally {
  await chrome.close();
}
process.exit(code);
