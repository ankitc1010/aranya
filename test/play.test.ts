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

/** The browser driver's script (test/browser/drive.mjs) as ticks: what a thumb does, in order. */
const TAP_TICKS = 4;
type Beat = { readonly name: string; readonly ticks: number; readonly stick?: Vec2; readonly tap?: Button; readonly hold?: Button; readonly drag?: Vec2 };
/** The slice's orbit, 2.6 rad/s, as a look drag a tick at the default 150 degrees per screen height. */
const ORBIT_DRAG = 2.6 / 60 / ((150 * Math.PI) / 180);
const SCRIPT: readonly Beat[] = [
  { name: 'stand', ticks: 30 },
  { name: 'run', ticks: 90, stick: [0, 0.9] },
  { name: 'swerve right', ticks: 42, stick: [0.8, 0.5] },
  { name: 'swerve left', ticks: 42, stick: [-0.8, 0.5] },
  { name: 'roll', ticks: 6, stick: [0, 0.9], tap: 'dodge' },
  { name: 'run on', ticks: 54, stick: [0, 0.9] },
  { name: 'reverse', ticks: 54, stick: [0, -0.9] },
  { name: 'stop', ticks: 54 },
  { name: 'quick-draw', ticks: 7, tap: 'fire' },
  { name: 'roll out of the shot', ticks: 36, tap: 'dodge' },
  { name: 'turn the view', ticks: 30, drag: [ORBIT_DRAG, 0] },
  { name: 'stand', ticks: 60 },
];

async function play(dir: string) {
  const glb = readFileSync(resolve(dir, 'rama.glb'));
  const sidecar = JSON.parse(readFileSync(resolve(dir, 'rama.json'), 'utf8'));
  const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), sidecar, clearing.hero.clips);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  records.length = 0;
  const game = await createGame(clearing, parsed.value, parsed.warnings);
  const latch = createLatch();
  const beats: string[] = [];
  const at: number[][] = [];
  let tick = 0;
  for (const beat of SCRIPT) {
    latch.stick('touch', beat.stick ?? [0, 0]);
    if (beat.hold) latch.press('touch', beat.hold);
    for (let i = 0; i < beat.ticks; i += 1) {
      // A thumb's tap holds the button about 70 ms, as the browser driver's does: four ticks, not one.
      if (beat.tap && i === 0) latch.press('touch', beat.tap);
      if (beat.tap && i === TAP_TICKS) latch.release('touch', beat.tap);
      if (beat.drag) latch.drag(beat.drag[0], beat.drag[1]);
      game.tick(latch.frame(tick++));
      beats.push(beat.name);
      at.push([...heroOf(game.frames.cur).pos]);
    }
    if (beat.hold) latch.release('touch', beat.hold);
  }
  return { metrics: game.probe.read(), records: [...records], beats, at, ground: (x: number, z: number) => heightAt(game.world.ground, x, z), ankle: parsed.value.rig.legs.l.ankle };
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Every contact, with where it happened, so the probe's groups can be read back to the script. */
function contacts(recs: readonly TickRecord[], beats: readonly string[]) {
  const out: { foot: string; from: number; to: number; cm: number; doing: string; beat: string; speed: number }[] = [];
  for (const foot of ['l', 'r'] as const) {
    let open: { from: number; at: [number, number]; cm: number; doing: Set<string> } | null = null;
    const close = (to: number) => {
      const doing = [...open!.doing].join('+');
      const v = recs[open!.from]!.vel;
      out.push({ foot, from: open!.from, to, cm: r1(open!.cm * 100), doing, beat: beats[open!.from]!, speed: r1(Math.hypot(v[0], v[2])) });
    };
    recs.forEach((r, t) => {
      const f = r.anim.feet[foot];
      if (f.planted && !open) open = { from: t, at: [f.at[0], f.at[2]], cm: 0, doing: new Set() };
      if (f.planted && open) {
        open.cm = Math.max(open.cm, Math.hypot(f.at[0] - open.at[0], f.at[2] - open.at[1]));
        open.doing.add(r.doing);
      }
      if (!f.planted && open) { close(t - 1); open = null; }
    });
    if (open) close(recs.length - 1);
  }
  return out.sort((a, b) => b.cm - a.cm);
}

/** What the capsule did in each beat: speeds, the largest lateral and braking accelerations in g. */
function motion(recs: readonly TickRecord[], beats: readonly string[]) {
  const rows: Record<string, { maxSpeed: number; latG: number; brakeG: number }> = {};
  recs.forEach((r, t) => {
    const v = r.vel, u = r.lastVel;
    const speed = Math.hypot(v[0], v[2]);
    const ax = (v[0] - u[0]) * 60, az = (v[2] - u[2]) * 60;
    const along = speed > 0.1 ? (ax * v[0] + az * v[2]) / speed : 0;
    const lat = speed > 0.1 ? Math.abs(ax * v[2] - az * v[0]) / speed : 0;
    const row = (rows[`${beats[t]} (${r.doing})`] ??= { maxSpeed: 0, latG: 0, brakeG: 0 });
    row.maxSpeed = Math.max(row.maxSpeed, r1(speed));
    row.latG = Math.max(row.latG, r1(lat / 9.81));
    row.brakeG = Math.max(row.brakeG, r1(-along / 9.81));
  });
  return rows;
}

const C1_DIR = process.env.ARANYA_C1_DIR ?? '/home/ankit-chauhan/Projects/Games/aranya-chars/assets/chars';
const CHARACTERS = [
  { name: 'placeholder', dir: process.env.ARANYA_PLAY_DIR ?? resolve(import.meta.dirname, '..', 'public', 'chars') },
  { name: 'C1 Ram', dir: C1_DIR },
];

/** The slice's bar for the body, on the driver's script (FRAME.md, the AAA bar; sim/probe.ts defines each number). */
const GATES = { slideMaxCm: 5, slideP95Cm: 2, jumpRatio: 1.5, inputTicks: 0, leanRmsDeg: 3, leanLagTicks: 6 };

describe.each(CHARACTERS)('a scripted session on the $name', ({ name, dir }) => {
  const present = existsSync(resolve(dir, 'rama.glb')) && existsSync(resolve(dir, 'rama.json'));
  if (!present) console.log(`skipping ${name}: no rama.glb and rama.json in ${dir} (set ARANYA_C1_DIR to point elsewhere)`);
  let session: Awaited<ReturnType<typeof play>>;
  beforeAll(async () => {
    if (present) session = await play(dir);
  });

  it.skipIf(!present)('reports where each number comes from', () => {
    const { metrics, records: recs, beats, at, ground, ankle } = session;
    const glb = statSync(resolve(dir, 'rama.glb'));
    const jumps = recs
      .map((r, t) => ({ t, beat: beats[t], from: r.anim.from, to: r.anim.source, blending: r.anim.blending, joint: r.anim.jumpJoint, jump: r1(r.anim.jumpDeg), natural: r1(r.anim.naturalDeg), last: r1(recs[t - 1]?.anim.jumpDeg ?? 0), ratio: r1(r.anim.jumpDeg / Math.max(r.anim.naturalDeg, recs[t - 1]?.anim.jumpDeg ?? 0)) }))
      .filter((j) => j.ratio > 1.2);
    const report = {
      character: `${name}: ${dir}/rama.glb, ${glb.size} bytes, modified ${glb.mtime.toISOString()}`,
      metrics,
      motion: motion(recs, beats),
      contacts: contacts(recs, beats).filter((c) => c.cm > 1),
      jumps,
    };
    mkdirSync(resolve(import.meta.dirname, '..', 'out'), { recursive: true });
    writeFileSync(resolve(import.meta.dirname, '..', 'out', `play-${name.replace(/\W+/g, '-').toLowerCase()}.json`), JSON.stringify({ ...report, ticks: recs.map((r, t) => ({ t, beat: beats[t], action: r.action, doing: r.doing, pos: at[t], vel: r.vel, anim: r.anim, sole: (['l', 'r'] as const).map((f) => r.anim.feet[f].at[1] - ankle - ground(r.anim.feet[f].at[0], r.anim.feet[f].at[2])) })) }));
    console.log(JSON.stringify(report, null, 1));
    expect(recs.length).toBe(SCRIPT.reduce((n, b) => n + b.ticks, 0));
  });

  it.skipIf(!present)(`keeps planted feet within ${GATES.slideMaxCm} cm (p95 ${GATES.slideP95Cm} cm) through locomotion, and reports the acts' contacts beside it`, () => {
    const s = session.metrics.footSlideCm;
    console.log(`${name} foot slide cm: ${JSON.stringify(s)}; slack steps ${session.metrics.footSteps}`);
    expect(s.loco.contacts).toBeGreaterThan(20);
    expect(s.loco.max).toBeLessThanOrEqual(GATES.slideMaxCm);
    expect(s.loco.p95).toBeLessThanOrEqual(GATES.slideP95Cm);
  });

  it.skipIf(!present)(`never moves a body joint more than ${GATES.jumpRatio}x the motion its clips and the screen already show`, () => {
    const j = session.metrics.poseJumpDeg;
    console.log(`${name} pose jump: ${JSON.stringify(j)}`);
    expect(j.blendTicks).toBeGreaterThan(100);
    expect(j.worstRatio).toBeLessThanOrEqual(GATES.jumpRatio);
  });

  it.skipIf(!present)(`answers every input within ${GATES.inputTicks} ticks`, () => {
    const i = session.metrics.inputToMotion;
    console.log(`${name} input to motion: ${JSON.stringify(i)}`);
    expect(i.samples).toBeGreaterThanOrEqual(6);
    expect(i.max).toBeLessThanOrEqual(GATES.inputTicks);
  });

  it.skipIf(!present)(`leans as its acceleration asks, within ${GATES.leanRmsDeg} deg RMS and ${GATES.leanLagTicks} ticks of lag`, () => {
    const l = session.metrics.lean;
    console.log(`${name} lean: ${JSON.stringify(l)}`);
    expect(l.rmsErrorDeg).toBeLessThanOrEqual(GATES.leanRmsDeg);
    expect(l.lagTicks).toBeLessThanOrEqual(GATES.leanLagTicks);
  });
});
