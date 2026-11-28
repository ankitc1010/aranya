import type { ActClip, AnimDrive, AnimSample, Animator } from '../../src/sim/anim/animator';
import type { Clip } from '../../src/sim/character';
import { MOVE } from '../../src/sim/hero';
import { DT, damp2, springAngle, type Vec2, type Vec3 } from '../../src/sim/math';
import type { Ground } from '../../src/sim/physics';

/* The capsule the hero would move, scripted, and the AnimDrive it would hand the body each tick (hero.ts steps 6-7). */

export const flat: Ground = { ground: () => ({ y: 0, normal: [0, 1, 0] }) };

/** A plane rising `deg` degrees toward world heading `toward` (radians, 0 = +Z). */
export function slope(deg: number, toward: number): Ground {
  const k = Math.tan((deg * Math.PI) / 180);
  const sx = Math.sin(toward), sz = Math.cos(toward);
  const l = Math.hypot(k * sx, 1, k * sz);
  const normal: Vec3 = [(-k * sx) / l, 1 / l, (-k * sz) / l];
  return { ground: (x, z) => ({ y: k * (x * sx + z * sz), normal }) };
}

/** What the player does at time t: a world-space stick (its length is how far it is pushed), and optional verbs. */
export interface Cue {
  readonly stick: Vec2;
  readonly sprint?: boolean;
  /** True on the tick B is pressed. */
  readonly dash?: boolean;
  readonly look?: Vec3 | null;
}
export type Script = (t: number) => Cue;

const DASH = { distance: 4.2, duration: 0.3 };

function speedFor(m: number, sprint: boolean): number {
  if (m < 1e-3) return 0;
  if (m < MOVE.runFrom) return (MOVE.walk * m) / MOVE.runFrom;
  return sprint ? MOVE.sprint : MOVE.run;
}

export interface Drove {
  readonly drives: readonly AnimDrive[];
  readonly ground: Ground;
}

/** Runs the capsule for `seconds` under the script and returns one drive per tick. */
export function scripted(script: Script, seconds: number, ground: Ground, dashClip: Clip, start: { facing?: number; vel?: Vec2 } = {}): Drove {
  let x = 0, z = 0;
  let vel: Vec2 = start.vel ?? [0, 0];
  let facing = start.facing ?? 0, facingVel = 0;
  let dash: { t: number; dir: Vec2; id: number } | null = null;
  let nextId = 1;
  const drives: AnimDrive[] = [];
  let y = ground.ground(0, 0, 10)!.y;
  for (let i = 0; i < Math.round(seconds / DT); i += 1) {
    const cue = script(i * DT);
    const m = Math.hypot(cue.stick[0], cue.stick[1]);
    const dir: Vec2 = m > 1e-6 ? [cue.stick[0] / m, cue.stick[1] / m] : [0, 0];
    if (cue.dash && !dash) dash = { t: 0, dir: m > 1e-6 ? dir : [Math.sin(facing), Math.cos(facing)], id: nextId++ };
    let act: ActClip | null = null;
    if (dash) {
      const v = (DASH.distance / DASH.duration) * 2 * (1 - dash.t / DASH.duration);
      vel = [dash.dir[0] * v, dash.dir[1] * v];
      act = { clip: dashClip, t: dash.t, id: dash.id };
      dash.t += DT;
      if (dash.t >= DASH.duration) dash = null;
    } else {
      const speed = speedFor(m, cue.sprint ?? false);
      const goal: Vec2 = [dir[0] * speed, dir[1] * speed];
      vel = damp2(vel, goal, speed > Math.hypot(vel[0], vel[1]) ? MOVE.accelHalflife : MOVE.brakeHalflife, DT);
    }
    x += vel[0] * DT;
    z += vel[1] * DT;
    const ny = ground.ground(x, z, y + 2)!.y;
    const vy = (ny - y) / DT;
    y = ny;
    const speed = Math.hypot(vel[0], vel[1]);
    const heading = speed > 0.3 ? Math.atan2(vel[0], vel[1]) : m > 1e-6 ? Math.atan2(dir[0], dir[1]) : facing;
    const hl = MOVE.turnHalflife.still + (MOVE.turnHalflife.run - MOVE.turnHalflife.still) * Math.min(1, speed / MOVE.run);
    [facing, facingVel] = springAngle(facing, facingVel, heading, hl, DT);
    drives.push({
      root: { pos: [x, y, z], vel: [vel[0], vy, vel[1]], facing, facingVel, grounded: true },
      intent: { dir, speed: speedFor(m, cue.sprint ?? false) },
      act, look: cue.look ?? null, brakeHalflife: MOVE.brakeHalflife,
    });
  }
  return { drives, ground };
}

/* ---------------------------------------------------------------------------------------------------------------- */

/** The probe's rules (sim/probe.ts header), computed here until the hero worker's probe lands. */
export interface Measured {
  /** Per contact, how far the final foot moved while the source called it planted, cm. */
  readonly slideCm: number[];
  /** The same for where the source alone (clip and stride warp, before locks and IK) put the planted foot. */
  readonly sourceSlideCm: number[];
  readonly blendTicks: number;
  readonly maxJumpDeg: number;
  readonly worstRatio: number;
  readonly worstTick: number;
  readonly applied: number[];
  readonly physical: number[];
  readonly samples: AnimSample[];
}

export function measure(anim: Animator, run: Drove, from = 0): Measured {
  const slideCm: number[] = [], sourceSlideCm: number[] = [];
  const open: Record<'l' | 'r', { start: Vec3; slide: number; src: Vec3; srcSlide: number } | null> = { l: null, r: null };
  let blendTicks = 0, maxJumpDeg = 0, worstRatio = 0, worstTick = -1;
  const applied: number[] = [], physical: number[] = [], samples: AnimSample[] = [];
  run.drives.forEach((d, i) => {
    anim.step(d, run.ground, DT);
    const s = anim.sample;
    if (i < from) return;
    samples.push(structuredClone(s));
    for (const f of ['l', 'r'] as const) {
      const foot = s.feet[f];
      const o = open[f];
      if (foot.planted) {
        if (!o) open[f] = { start: [...foot.at], slide: 0, src: [...foot.source], srcSlide: 0 };
        else {
          o.slide = Math.max(o.slide, Math.hypot(foot.at[0] - o.start[0], foot.at[2] - o.start[2]));
          o.srcSlide = Math.max(o.srcSlide, Math.hypot(foot.source[0] - o.src[0], foot.source[2] - o.src[2]));
        }
      } else if (o) {
        slideCm.push(o.slide * 100);
        sourceSlideCm.push(o.srcSlide * 100);
        open[f] = null;
      }
    }
    if (s.blending) {
      blendTicks += 1;
      maxJumpDeg = Math.max(maxJumpDeg, s.jumpDeg);
      const ratio = s.jumpDeg / s.naturalDeg;
      if (ratio > worstRatio) { worstRatio = ratio; worstTick = i; }
    }
    applied.push(s.lean.appliedDeg);
    physical.push(s.lean.physicalDeg);
  });
  return { slideCm, sourceSlideCm, blendTicks, maxJumpDeg, worstRatio, worstTick, applied, physical, samples };
}

/** RMS of applied minus physical lean at the lag (0..12 ticks) that fits best, and that lag. */
export function leanFit(applied: readonly number[], physical: readonly number[]): { rmsDeg: number; lagTicks: number; peakPhysicalDeg: number } {
  let best = Infinity, lag = 0;
  for (let k = 0; k <= 12; k += 1) {
    let s = 0, n = 0;
    for (let i = k; i < applied.length; i += 1) { s += (applied[i]! - physical[i - k]!) ** 2; n += 1; }
    const rms = Math.sqrt(s / n);
    if (rms < best) { best = rms; lag = k; }
  }
  return { rmsDeg: best, lagTicks: lag, peakPhysicalDeg: Math.max(...physical.map(Math.abs)) };
}

export const max = (xs: readonly number[]) => xs.reduce((a, b) => Math.max(a, b), 0);
export function p95(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))]!;
}
