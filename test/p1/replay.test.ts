import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { TickRecord } from '../../src/sim/probe';

const records = vi.hoisted(() => [] as TickRecord[]);
vi.mock('../../src/sim/probe', async (orig) => {
  const real = await orig<typeof import('../../src/sim/probe')>();
  return { ...real, createProbe: () => { const p = real.createProbe(); return { ...p, record: (r: TickRecord) => { records.push(structuredClone(r)); p.record(r); }, read: () => p.read(), reset: () => p.reset() }; } };
});

import clearing from '../../src/stages/01-clearing';
import { parseCharacter } from '../../src/sim/character';
import { createGame } from '../../src/sim/game';
import type { InputFrame } from '../../src/sim/input';

/**
 * Replays a browser drive in Node: the InputFrames the page ticked on (test/browser/drive.mjs writes them beside its
 * report as *-inputs.json), fed to the same world, with the probe reset and read where the page did. The sim is
 * deterministic, so the numbers must match the browser's; then the per-tick records say where each one comes from.
 *   ARANYA_REPLAY=out/drive/p10c npx vitest run test/p1/replay.test.ts
 */
const base = process.env.ARANYA_REPLAY;

describe.skipIf(base === undefined)('a browser drive, replayed in Node', () => {
  it('reproduces the browser numbers and reports the worst lean ticks', async () => {
    const run = JSON.parse(readFileSync(resolve(`${base}-inputs.json`), 'utf8')) as { frames: InputFrame[]; resets: number[]; reads: number[] };
    const report = JSON.parse(readFileSync(resolve(`${base}.json`), 'utf8'));
    const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
    expect(existsSync(resolve(dir, 'rama.glb'))).toBe(true);
    const glb = readFileSync(resolve(dir, 'rama.glb'));
    const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), JSON.parse(readFileSync(resolve(dir, 'rama.json'), 'utf8')), clearing.hero.clips);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    records.length = 0;
    const game = await createGame(clearing, parsed.value, parsed.warnings);
    const read: ReturnType<typeof game.probe.read>[] = [];
    let segment = 0;
    run.frames.forEach((f, i) => {
      if (run.resets.includes(i)) { game.probe.reset(); segment = i; }
      if (run.reads.includes(i)) read.push(game.probe.read());
      game.tick(f);
    });
    if (run.reads.includes(run.frames.length)) read.push(game.probe.read());
    const scripted = read[0]!;
    console.log('browser scripted lean', JSON.stringify(report.scripted.lean), '\nnode    scripted lean', JSON.stringify(scripted.lean));
    const from = run.resets[0]!, to = run.reads[0]!;
    const seg = records.slice(from, to).map((r, k) => ({ t: from + k, doing: r.doing, action: r.action, applied: r.anim.lean.appliedDeg, target: r.anim.lean.targetDeg, air: r.anim.lean.airborne, speed: Math.hypot(r.vel[0], r.vel[2]) }));
    const lag = scripted.lean.lagTicks;
    const err = seg.slice(0, seg.length - lag).map((s, k) => ({ ...s, err: seg[k + lag]!.applied - s.target, skip: s.air || seg[k + lag]!.air })).filter((s) => !s.skip);
    const worst = [...err].sort((a, b) => Math.abs(b.err) - Math.abs(a.err)).slice(0, 12);
    console.log('worst lean ticks', JSON.stringify(worst.map((w) => ({ t: w.t, doing: w.doing, action: w.action, err: +w.err.toFixed(1), target: +w.target.toFixed(1), speed: +w.speed.toFixed(1) }))));
    void segment;
    expect(scripted.lean.rmsErrorDeg).toBeCloseTo(report.scripted.lean.rmsErrorDeg, 6);
  });
});
