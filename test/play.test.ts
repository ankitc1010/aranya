import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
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
import { createGame } from '../src/sim/game';
import { createLatch, type Button } from '../src/sim/input';
import type { Vec2 } from '../src/sim/math';

/** The browser driver's script (test/browser/drive.mjs) as ticks: what a thumb does, in order. */
type Beat = { readonly ticks: number; readonly stick?: Vec2; readonly tap?: Button; readonly hold?: Button };
const SCRIPT: readonly Beat[] = [
  { ticks: 30 },
  { ticks: 90, stick: [0, 0.9] },
  { ticks: 42, stick: [0.8, 0.5] },
  { ticks: 42, stick: [-0.8, 0.5] },
  { ticks: 6, stick: [0, 0.9], tap: 'b' },
  { ticks: 54, stick: [0, 0.9] },
  { ticks: 54, stick: [0, -0.9] },
  { ticks: 54 },
  { ticks: 7, tap: 'a' },
  { ticks: 36, tap: 'b' },
  { ticks: 30, hold: 'r' },
  { ticks: 60 },
];

async function play(dir: string) {
  const glb = readFileSync(resolve(dir, 'rama.glb'));
  const sidecar = JSON.parse(readFileSync(resolve(dir, 'rama.json'), 'utf8'));
  const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), sidecar, clearing.hero.clips);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  records.length = 0;
  const game = await createGame(clearing, parsed.value, parsed.warnings);
  const latch = createLatch();
  const actions: string[] = [];
  let tick = 0;
  for (const beat of SCRIPT) {
    latch.stick('touch', beat.stick ?? [0, 0]);
    if (beat.hold) latch.press('touch', beat.hold);
    for (let i = 0; i < beat.ticks; i += 1) {
      if (beat.tap && i === 0) latch.press('touch', beat.tap);
      if (beat.tap && i === 1) latch.release('touch', beat.tap);
      game.tick(latch.frame(tick++));
      actions.push(game.frames.cur.hero.action);
    }
    if (beat.hold) latch.release('touch', beat.hold);
  }
  return { metrics: game.probe.read(), records: [...records], actions };
}

/** Per contact, the farthest a planted foot travelled, grouped by the action on the contact's first tick. */
function slideByAction(recs: readonly TickRecord[], actions: readonly string[]) {
  const out: Record<string, number[]> = {};
  const big: { side: string; kind: string; end: number; cm: number; speed: number; locked: boolean }[] = [];
  for (const side of ['l', 'r'] as const) {
    let from: [number, number] | null = null, worst = 0, kind = '';
    recs.forEach((r, t) => {
      const f = r.anim.feet[side];
      if (f.planted && !from) { from = [f.at[0], f.at[2]]; worst = 0; kind = actions[t]!; }
      else if (f.planted && from) worst = Math.max(worst, Math.hypot(f.at[0] - from[0], f.at[2] - from[1]));
      else if (!f.planted && from) { (out[kind] ??= []).push(+(worst * 100).toFixed(2)); if (worst > 0.1) big.push({ side, kind, end: t, cm: +(worst * 100).toFixed(1), speed: +Math.hypot(r.vel[0], r.vel[2]).toFixed(2), locked: f.locked }); from = null; }
    });
  }
  return { out, big };
}

const DIRS = [process.env.ARANYA_PLAY_DIR ?? resolve(import.meta.dirname, '..', 'public', 'chars')];

describe.each(DIRS)('a scripted session on %s', (dir) => {
  it('reports where each number comes from', async () => {
    const { metrics, records: recs, actions } = await play(dir);
    const jumps = recs
      .map((r, t) => ({ t, action: actions[t], ratio: r.anim.blending ? r.anim.jumpDeg / r.anim.naturalDeg : 0, jump: r.anim.jumpDeg, natural: r.anim.naturalDeg }))
      .filter((j) => j.ratio > 1.5);
    const lean = recs.map((r, t) => ({ t, action: actions[t], applied: r.anim.lean.appliedDeg, physical: r.anim.lean.physicalDeg })).filter((l) => Math.abs(l.applied - l.physical) > 10);
    console.log(JSON.stringify({ metrics, slideByAction: slideByAction(recs, actions), jumps: jumps.slice(0, 20), jumpCount: jumps.length, lean: lean.slice(0, 12), leanCount: lean.length }, null, 1));
    expect(recs.length).toBe(SCRIPT.reduce((n, b) => n + b.ticks, 0));
  });
});
