// Where the main thread's time goes with eight demons under the 4x throttle: a CPU profile of the dev build (one module
// per file, so time is attributed by file), self time summed by file and by the top functions.
//   npx vite --port 5240 --strictPort &   then   flock ~/Projects/Games/.gpu.lock node test/f1/profile.mjs [seconds]

import { launch, phone, sleep } from '../browser/cdp.mjs';

const seconds = Number(process.argv[2] ?? 5);
const chrome = await launch({ width: 844, height: 390 });
try {
  const page = chrome.page;
  await page.send('Runtime.enable');
  await phone(page, { width: 844, height: 390, dpr: 3 });
  await page.send('Page.navigate', { url: 'http://localhost:5240/?stage=horde&probe' });
  for (let i = 0; i < 300; i += 1) {
    if (await page.js('Boolean(window.__aranya && window.__aranya.state)').catch(() => false)) break;
    await sleep(100);
  }
  await sleep(2000);
  await page.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.send('Profiler.enable');
  await page.send('Profiler.setSamplingInterval', { interval: 200 });
  await page.send('Profiler.start');
  await sleep(seconds * 1000);
  const { profile } = await page.send('Profiler.stop');
  await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas;
  profile.samples.forEach((id, k) => self.set(id, (self.get(id) ?? 0) + (dt[k] ?? 0)));
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  const byFile = new Map(), byFn = new Map();
  for (const [id, us] of self) {
    const n = byId.get(id);
    const url = n.callFrame.url.replace(/^.*?\/(src|node_modules)\//, '$1/').replace(/\?.*$/, '') || `(${n.callFrame.functionName || 'native'})`;
    byFile.set(url, (byFile.get(url) ?? 0) + us);
    const fn = `${url}:${n.callFrame.functionName || '(anon)'}`;
    byFn.set(fn, (byFn.get(fn) ?? 0) + us);
  }
  const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([name, us]) => `${((100 * us) / total).toFixed(1).padStart(5)}%  ${name}`);
  console.log(`total ${(total / 1000).toFixed(0)} ms sampled over ${seconds} s\nby file:\n${top(byFile, 22).join('\n')}\nby function:\n${top(byFn, 25).join('\n')}`);
} finally {
  await chrome.close();
}
