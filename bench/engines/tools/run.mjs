// Runs the whole matrix, engines interleaved within each repeat, every timed run under the shared GPU lock.
// Usage: node tools/run.mjs [outDir]
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const outDir = process.argv[2] ?? '/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/raw';
mkdirSync(outDir, { recursive: true });
const lock = '/home/ankit-chauhan/Projects/Games/.gpu.lock';
const engines = ['three', 'babylon', 'playcanvas'];
const plan = [
  ...['free', 'sync', 'uncapped'].flatMap((mode) => [1, 4].map((throttle) => ({ mode, throttle, repeats: 3 }))),
  { mode: 'count', throttle: 1, repeats: 3 },
];
for (const { mode, throttle, repeats } of plan) {
  for (let r = 0; r < repeats; r += 1) {
    for (const engine of engines) {
      const args = [lock, 'node', new URL('./one.mjs', import.meta.url).pathname, engine, mode, String(throttle), String(r), outDir];
      if (r === 0 && mode === 'free' && throttle === 1) args.push('--shot');
      const p = spawnSync('flock', args, { stdio: 'inherit' });
      if (p.status !== 0) console.log('FAILED', engine, mode, throttle, r);
    }
  }
}
