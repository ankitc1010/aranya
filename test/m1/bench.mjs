// The clip source's and the animator's cost per tick in headless Chrome at 844x390, unthrottled and under 4x CPU
// throttle. Builds test/m1/bench with the repo's vite, serves it on 4210, and closes Chrome and the server by PID.
//   node test/m1/bench.mjs [--rounds 4]

import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { launch, phone, sleep } from '../browser/cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const config = join(root, 'test', 'm1', 'bench', 'vite.config.ts');
const { values: arg } = parseArgs({ options: { rounds: { type: 'string', default: '4' } } });
const vite = join(root, 'node_modules', '.bin', 'vite');

const built = spawnSync(vite, ['build', '--config', config, '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status ?? 1);
const server = spawn(vite, ['preview', '--config', config], { cwd: root, stdio: 'ignore' });
const chrome = await launch({ width: 844, height: 390 });
try {
  for (let i = 0; i < 50; i += 1) {
    if (await fetch('http://localhost:4210/').then((r) => r.ok, () => false)) break;
    await sleep(200);
  }
  const { page } = chrome;
  await phone(page, { width: 844, height: 390, dpr: 2 });
  await page.send('Page.navigate', { url: 'http://localhost:4210/' });
  for (let i = 0; i < 100; i += 1) {
    const r = await page.send('Runtime.evaluate', { expression: 'window.__ready === true', returnByValue: true });
    if (r.result.value) break;
    await sleep(100);
  }
  const once = async (rate) => {
    await page.send('Emulation.setCPUThrottlingRate', { rate });
    const r = await page.send('Runtime.evaluate', { expression: `__bench(${Number(arg.rounds)})`, awaitPromise: true, returnByValue: true });
    await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const report = { unthrottled: await once(1), throttled4x: await once(4) };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await chrome.close();
  process.kill(server.pid);
}
