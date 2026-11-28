// Extra runs: animation switched off (noanim), 4x and 1x throttle, free and sync.
import { spawnSync } from 'node:child_process';
const outDir = '/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/raw';
const lock = '/home/ankit-chauhan/Projects/Games/.gpu.lock';
for (const [mode, throttle] of [['noanim', 4], ['noanim', 1]]) {
  for (let r = 0; r < 3; r += 1) {
    for (const engine of ['three', 'babylon', 'playcanvas']) {
      spawnSync('flock', [lock, 'node', new URL('./one.mjs', import.meta.url).pathname, engine, mode, String(throttle), String(r), outDir], { stdio: 'inherit' });
    }
  }
}
console.log('done2');
