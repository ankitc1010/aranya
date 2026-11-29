import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TickRecord } from '../src/sim/probe';

const records = vi.hoisted(() => [] as TickRecord[]);
vi.mock('../src/sim/probe', async (orig) => {
  const real = await orig<typeof import('../src/sim/probe')>();
  return {
    ...real,
    createProbe: () => {
      const p = real.createProbe();
      return { ...p, record: (r: TickRecord) => { records.push(structuredClone(r)); p.record(r); }, read: () => p.read(), reset: () => p.reset() };
    },
  };
});

import clearing from '../src/stages/01-clearing';
import { parseCharacter } from '../src/sim/character';
import { createGame, heroOf } from '../src/sim/game';
import { createLatch, type Button } from '../src/sim/input';
import type { Vec2 } from '../src/sim/math';
import { heightAt } from '../src/sim/stage';


async function sweep(dir: string) {
  const glb = readFileSync(resolve(dir, 'rama.glb'));
  const sidecar = JSON.parse(readFileSync(resolve(dir, 'rama.json'), 'utf8'));
  const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), sidecar, clearing.heroes[0].clips);
  if (!parsed.ok) throw new Error('bad');
  records.length = 0;
  const game = await createGame(clearing, parsed.value, parsed.warnings);
  const latch = createLatch();
  let tick = 0;
  const steps: number[] = [];
  const actions: string[] = [];
  const run = (n: number, f?: (i: number) => void) => { for (let i = 0; i < n; i += 1) { f?.(i); game.tick(latch.frame(tick++)); actions.push(heroOf(game.frames.cur).move); } };
  latch.stick('touch', [0, 1]);
  run(120);
  game.probe.reset();
  for (let k = 0; k < 25; k += 1) {
    const x = 0.8 * Math.sin(0.7 * k) / 0.75, z = 0.7 / 0.75, l = Math.max(1, Math.hypot(x, z));
    latch.stick('touch', [x / l, z / l]);
    steps.push(tick);
    run(24, (i) => { if (k % 6 === 5 && i === 0) latch.press('touch', 'dodge'); if (k % 6 === 5 && i === 1) latch.release('touch', 'dodge'); });
  }
  return { metrics: game.probe.read(), recs: [...records], steps, actions };
}

describe('the driver\'s thumb sweep at full run', () => {
  it('answers every stick move on its own tick, and turns toward each new direction within one tick', async () => {
    const { metrics, recs, steps, actions } = await sweep(resolve(import.meta.dirname, '..', 'public', 'chars'));
    const off = (t: number) => {
      const r = recs[t]!;
      const d = Math.atan2(r.vel[0], r.vel[2]) - Math.atan2(r.wish[0], r.wish[1]);
      return (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI;
    };
    const free = steps.filter((s) => actions[s] === 'loco' && actions[s + 1] === 'loco');
    // 3 degrees is the probe's own "already runs where it points" (ALIGNED in src/sim/probe.ts).
    const late = free.filter((s) => off(s + 1) > 3 && off(s + 1) >= off(s) - 0.2);
    expect(metrics.inputToMotion.max).toBe(0);
    expect(free.length).toBeGreaterThan(15);
    expect(late).toEqual([]);
  });
});

