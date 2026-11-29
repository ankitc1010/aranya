import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { TickRecord } from '../../src/sim/probe';

const records = vi.hoisted(() => [] as TickRecord[]);
vi.mock('../../src/sim/probe', async (orig) => {
  const real = await orig<typeof import('../../src/sim/probe')>();
  return { ...real, createProbe: () => { const p = real.createProbe(); return { ...p, record: (r: TickRecord) => { records.push(structuredClone(r)); p.record(r); }, read: () => p.read(), reset: () => p.reset() }; } };
});

import { pickStage } from '../../src/shell/stages';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import { parseCharacter, type Character } from '../../src/sim/character';
import { createGame, heroOf } from '../../src/sim/game';
import type { InputFrame } from '../../src/sim/input';

/**
 * Replays a browser drive in Node: the InputFrames the page ticked on (test/browser/drive.mjs writes them beside its
 * report as *-inputs.json), fed to the same world, with the probe reset and read where the page did. The sim is
 * deterministic, so the numbers must match the browser's; then the per-tick records say where each one comes from.
 * The stage is the drive's own (ARANYA_STAGE, as its ?stage=), with every model it names parsed as main.ts parses them.
 *   ARANYA_REPLAY=out/drive/p10c [ARANYA_STAGE=gym] npx vitest run test/p1/replay.test.ts
 */
const base = process.env.ARANYA_REPLAY;
const { stage } = pickStage(process.env.ARANYA_STAGE === undefined ? '' : `?stage=${process.env.ARANYA_STAGE}`);
const chars = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
const load = async (file: string, needs: Parameters<typeof parseCharacter>[2]) => {
  const glb = readFileSync(resolve(chars, `${file}.glb`));
  const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), JSON.parse(readFileSync(resolve(chars, `${file}.json`), 'utf8')), needs);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed;
};

describe.skipIf(base === undefined)('a browser drive, replayed in Node', () => {
  it('reproduces the browser numbers and reports the worst lean ticks', async () => {
    const run = JSON.parse(readFileSync(resolve(`${base}-inputs.json`), 'utf8')) as { frames: InputFrame[]; resets: number[]; reads: number[] };
    const report = JSON.parse(readFileSync(resolve(`${base}.json`), 'utf8'));
    expect(existsSync(resolve(chars, `${stage.heroes[0].file}.glb`))).toBe(true);
    const parsed = await load(stage.heroes[0].file, stage.heroes[0].clips);
    const models = [...new Set([
      ...(stage.encounter?.waves.flatMap((w) => w.spawns.map((s) => s.category.model)) ?? []),
      ...stage.mechanics.flatMap((m) => (m.actors ?? []).map((a) => a.file)),
    ])].filter((m) => m !== stage.heroes[0].file);
    const others = new Map<string, Character>();
    for (const m of models) others.set(m, (await load(m, FOE_CLIPS)).value as unknown as Character);
    records.length = 0;
    const game = await createGame(stage, parsed.value, parsed.warnings, others);
    const read: ReturnType<typeof game.probe.read>[] = [];
    let segment = 0;
    const yaws: number[] = [];
    run.frames.forEach((f, i) => {
      if (run.resets.includes(i)) { game.probe.reset(); segment = i; }
      if (run.reads.includes(i)) read.push(game.probe.read());
      game.tick(f);
      yaws.push(heroOf(game.frames.cur).yaw);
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

    // The pose jump: the worst ticks by ratio to the clips' own step, and by size.
    const ticks = records.slice(from, to).map((r, k) => ({ t: from + k, doing: r.doing, action: r.action, src: `${r.anim.from} -> ${r.anim.source}`, joint: r.anim.jumpJoint, deg: +r.anim.jumpDeg.toFixed(2), natural: +r.anim.naturalDeg.toFixed(2), ratio: +(r.anim.jumpDeg / r.anim.naturalDeg).toFixed(2) }));
    console.log('worst pose-jump ratios', JSON.stringify([...ticks].sort((a, b) => b.ratio - a.ratio).slice(0, 10)));
    console.log('largest pose jumps', JSON.stringify([...ticks].sort((a, b) => b.deg - a.deg).slice(0, 6)));

    // Foot slide: each planted contact's horizontal drift from where it planted, the worst ones with their ticks.
    const contacts: { foot: string; t0: number; t1: number; cm: number; doing: string; action: string }[] = [];
    for (const side of ['l', 'r'] as const) {
      let open: { t0: number; at: readonly number[]; cm: number; doing: string; action: string } | null = null;
      records.slice(from, to).forEach((r, k) => {
        const f = r.anim.feet[side];
        if (f.planted && !f.stepping) {
          open ??= { t0: from + k, at: [...f.at], cm: 0, doing: r.doing, action: r.action };
          open.cm = Math.max(open.cm, 100 * Math.hypot(f.at[0] - open.at[0]!, f.at[2] - open.at[2]!));
        } else if (open !== null) { contacts.push({ foot: side, t0: open.t0, t1: from + k, cm: +open.cm.toFixed(2), doing: open.doing, action: open.action }); open = null; }
      });
    }
    // ARANYA_TICKS=a-b prints those ticks whole enough to say which layer moved what.
    const span = process.env.ARANYA_TICKS?.split('-').map(Number);
    if (span !== undefined) {
      for (let t = span[0]!; t <= span[1]!; t += 1) {
        const r = records[t]!;
        console.log(t, JSON.stringify({ yawStepDeg: +(((yaws[t]! - (yaws[t - 1] ?? yaws[t]!)) * 180) / Math.PI).toFixed(2), doing: r.doing, action: r.action, wish: r.wish.map((v) => +v.toFixed(2)), speed: +Math.hypot(r.vel[0], r.vel[2]).toFixed(2), lean: [+r.anim.lean.appliedDeg.toFixed(2), +r.anim.lean.targetDeg.toFixed(2)], jump: [r.anim.jumpJoint, +r.anim.jumpDeg.toFixed(2)], src: r.anim.source }));
      }
    }
    console.log('worst foot contacts', JSON.stringify([...contacts].sort((a, b) => b.cm - a.cm).slice(0, 10)));
    expect(scripted.lean.rmsErrorDeg).toBeCloseTo(report.scripted.lean.rmsErrorDeg, 6);
  });
});
