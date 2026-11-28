// Frame-interval and draw() cost of look.html under a 4x CPU throttle. Usage: flock <lock> node test/browser/look-perf.mjs [port] [runs] [seconds] [path]
import { launch, phone, sleep, watchProblems } from './cdp.mjs';

const port = process.argv[2] ?? '5202';
const runs = Number(process.argv[3] ?? 3);
const seconds = Number(process.argv[4] ?? 10);
const path = process.argv[5] ?? 'look.html';
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

const chrome = await launch({ width: 844, height: 390 });
try {
  const problems = watchProblems(chrome.page);
  await chrome.page.send('Runtime.enable');
  await phone(chrome.page, { width: 844, height: 390, dpr: 3 });
  const out = [];
  for (let r = 0; r < runs; r += 1) {
    await chrome.page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await chrome.page.send('Page.navigate', { url: `http://localhost:${port}/${path}?manual&game` });
    for (let i = 0; i < 300; i += 1) {
      if (await chrome.page.js('window.__ready === true').catch(() => false)) break;
      await sleep(200);
    }
    await chrome.page.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.RATE ?? 4) });
    await chrome.page.js(`for (let i = 0; i < 20; i++) window.__look.draw(); 1`);
    const m = await chrome.page.js(`new Promise((res) => {
      const iv = [], dr = []; let last = performance.now(); const end = last + ${seconds * 1000};
      const f = () => { const n = performance.now(); iv.push(n - last); last = n; const a = performance.now(); window.__look.draw(); dr.push(performance.now() - a);
        if (n < end) requestAnimationFrame(f); else res({ iv: iv.slice(5), dr: dr.slice(5) }); };
      requestAnimationFrame(f); })`);
    const stats = await chrome.page.js('window.__look.stats()');
    out.push({
      frames: m.iv.length,
      intervalMedian: +pct(m.iv, 0.5).toFixed(2),
      intervalP95: +pct(m.iv, 0.95).toFixed(2),
      drawMedian: +pct(m.dr, 0.5).toFixed(2),
      drawP95: +pct(m.dr, 0.95).toFixed(2),
      ...stats,
    });
    console.log(JSON.stringify(out.at(-1)));
  }
  await chrome.page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log(problems.length ? problems.join('\n') : 'no problems');
} finally {
  await chrome.close();
}
