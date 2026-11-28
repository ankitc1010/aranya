// Tuned variants of three and Babylon at 4x and 1x (PlayCanvas has no tuned variant).
import { spawnSync } from 'node:child_process';
const outDir = '/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/raw';
const lock = '/home/ankit-chauhan/Projects/Games/.gpu.lock';
for (const throttle of [4, 1]) for (let r = 0; r < 3; r += 1) for (const engine of ['three', 'babylon']) spawnSync('flock', [lock, 'node', new URL('./one.mjs', import.meta.url).pathname, engine, 'tuned', String(throttle), String(r), outDir], { stdio: 'inherit' });
for (const engine of ['three', 'babylon', 'playcanvas']) spawnSync('flock', [lock, 'node', new URL('./one.mjs', import.meta.url).pathname, engine, 'count', '1', '0', outDir], { stdio: 'inherit' });
console.log('done3');
