// One timed run: fresh Chrome, CDP viewport and CPU throttle, navigate, wait for window.__result, write JSON.
// Usage: node one.mjs <engine> <mode:free|sync|count> <throttle:1|4> <runIndex> <outDir> [--shot] [--dpr=2]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, sleep } from './cdp.mjs';

const [engine, mode, throttle, run, outDir, ...rest] = process.argv.slice(2);
const shot = rest.includes('--shot');
const dpr = Number(rest.find((a) => a.startsWith('--dpr='))?.slice(6) ?? 2);
const pageMode = ['uncapped', 'noanim', 'tuned'].includes(mode) ? 'free' : mode;
const url = `http://127.0.0.1:4290/${engine}/${engine}.html?mode=${pageMode}${mode === 'noanim' ? '&noanim=1' : ''}${mode === 'tuned' ? '&tuned=1' : ''}`;
mkdirSync(outDir, { recursive: true });

const chrome = await launch({ width: 844, height: 390, extraFlags: mode === 'uncapped' ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [] });
const out = { engine, mode, throttle: Number(throttle), run: Number(run), dprRequested: dpr, chromePid: chrome.pid };
try {
  const { page } = chrome;
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: dpr, mobile: false });
  await page.send('Emulation.setCPUThrottlingRate', { rate: Number(throttle) });
  out.uptimeLoad = (await import('node:os')).loadavg();
  // The first WebGL context in a fresh headless Chrome is lost while the GPU process starts. Burn it on a throwaway page so the timed page gets a stable one.
  await page.send('Page.navigate', { url: 'data:text/html,<canvas id=c></canvas><script>window.__ok=!!document.getElementById("c").getContext("webgl2")</script>' });
  await sleep(2500);
  await page.send('Page.navigate', { url });
  const deadline = Date.now() + 90000;
  let shotDone = false;
  let result = null;
  while (Date.now() < deadline) {
    await sleep(500);
    if (shot && !shotDone && (await page.js('window.__glCount === undefined && performance.now() > 5000 && !!document.querySelector("canvas")'))) {
      const s = await page.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(outDir, `shot-${engine}.png`), Buffer.from(s.data, 'base64'));
      shotDone = true;
    }
    result = await page.js('window.__result ?? null');
    if (result) break;
  }
  if (!result) throw new Error('timeout waiting for __result');
  out.result = result;
  out.jsFetched = await page.js("performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((n) => n.endsWith('.js'))");
  out.innerSize = await page.js('[innerWidth, innerHeight, devicePixelRatio]');
  // JS speed probe on the idle page, to show whether the throttle took effect.
  out.probeMs = await page.js('(() => { const a = performance.now(); let x = 0; for (let i = 0; i < 2e7; i++) x += Math.sqrt(i); return [performance.now() - a, x > 0]; })()');
} catch (e) {
  out.error = String(e.stack ?? e);
} finally {
  await chrome.close();
}
writeFileSync(join(outDir, `${engine}-${mode}-t${throttle}-r${run}.json`), JSON.stringify(out));
console.log(engine, mode, `t${throttle}`, `r${run}`, out.error ?? out.result?.error ?? `median ${out.result?.interval?.median?.toFixed(2)} p95 ${out.result?.interval?.p95?.toFixed(2)} cost ${out.result?.cost?.median?.toFixed(2)} first ${out.result?.timeToFirstFrameMs?.toFixed(0)} probe ${out.probeMs?.[0]?.toFixed(0)}`);
