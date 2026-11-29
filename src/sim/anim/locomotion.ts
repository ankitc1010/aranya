import { wrapAngle, type Radians, type Seconds, type Vec3 } from '../math';
import { planted, type Character, type Clip, type Rig } from '../character';
import { blendInto, sampleClip, type Pose } from '../pose';
import type { AnimDrive } from './animator';

/**
 * What the body shows while the action machine says "move". The capsule has already moved this tick; locomotion
 * only chooses which frames of which clips match that motion. It never holds the capsule back.
 *
 * A start, stop or turn's `t` is the clip time shown last tick; `evalLoco` advances it by matching.
 */
export type Loco =
  | { readonly kind: 'cycle' }
  | { readonly kind: 'start'; t: Seconds; readonly from: Vec3 }
  | { readonly kind: 'stop'; readonly clip: Clip; t: Seconds }
  | { readonly kind: 'turn'; readonly clip: Clip; t: Seconds; readonly fromYaw: Radians; readonly total: Radians };

/** Gait state shared by every cycle clip. Owned by the animator. */
export interface Gait {
  /** 0..1, where 0 is the left foot landing in every gait clip (each is offset by its own `phase0`). */
  phase: number;
  /** Weights over `Gaits.clips`. */
  readonly weights: Float32Array;
  /** Idle plays on its own clock: it has no gait. */
  idleT: Seconds;
}

/** Per-foot contact weight in 0..1 from the source at its sample time. Planting and the probe read it. */
export interface Contact {
  l: number;
  r: number;
  /** The weight of the playing clips that let the body pin their feet (Clip.locksFeet). */
  locks: number;
}

export interface LocoTuning {
  /** A start begins when he was below this speed last tick and the stick now asks for running. */
  readonly startBelow: number;
  /** The stick asks for running at this speed or more: a walk never plays the run start. */
  readonly startAsk: number;
  /** A start hands over to the cycle once this share of it has played. */
  readonly startHandOff: number;
  /** A stop begins when the stick lets go above this speed, or asks for a reversal. */
  readonly stopAbove: number;
  /**
   * A stick further than this from his velocity asks for a reversal (the hero's MoveTuning.pivotFrom): the capsule
   * brakes along its heading as a stop does, so the stop clip plays, and it holds its planted end while he pivots
   * where he halts, until he faces within `pivotDone` of the stick. The stop's feet may be pinned, so the pivot turns
   * on them and steps them round; the turn clips' may not, and theirs are authored for a slower quarter turn.
   */
  readonly reverseFrom: Radians;
  readonly pivotDone: Radians;
  /**
   * Physics took this much more off the capsule's velocity than his feet pushed for (he ran into a tree), m/s: the
   * gait's weights would jump with the speed, so the cycle restarts as a new source and the blend carries it.
   */
  readonly bump: number;
  /** A turn clip plays when the stick asks for more than this off his facing while he is slower than `turnBelow`. */
  readonly turnFrom: Radians;
  readonly turnBelow: number;
  /** Matching never moves clip time slower or faster than these multiples of real time: no freezes, no leaps. */
  readonly rateClamp: readonly [min: number, max: number];
  /**
   * The capsule speed at which the run clip shows pure. Every gait clip is anchored at its own speed times
   * runAt / run.speed, so the hero's walk, run and sprint land near walk, run and sprint.
   */
  readonly runAt: number;
  /**
   * The capsule outruns the clips by a ratio r (runAt / run.speed, about 1.8 for C1). Cadence takes r^share of it:
   * the clips play that much faster. The stride takes the rest, r^(1 - share): the feet layer widens each foot's
   * offset along the travel by that much. A planted foot then moves back at the clip's speed times both, which is
   * the capsule's speed. C1's run already reaches 99.6% of the leg at toe-off, so any stride share there costs
   * reach: on a 15 degree climb Ram's planted foot slides 3.7 cm at 0.9 and 1.5 cm at 1. Lower it when the clips
   * gain headroom (a bent knee at toe-off, or a faster authored run).
   */
  readonly cadenceShare: number;
}

export const LOCO: LocoTuning = {
  startBelow: 0.3, startAsk: 3, startHandOff: 0.85, stopAbove: 2.5, reverseFrom: 2, pivotDone: 0.8, bump: 0.3, turnFrom: 1.75, turnBelow: 0.75, rateClamp: [0.5, 2],
  runAt: 5.6, cadenceShare: 1,
};

/** The clips locomotion plays, read once from the character. */
export interface Gaits {
  /** Idle first, then the gait clips by rising speed. A fallback that repeats a clip is dropped. */
  readonly clips: readonly Clip[];
  /** The capsule speed at which each clip plays pure. */
  readonly anchors: Float32Array;
  /** How much faster the capsule moves than the clips at the anchors. */
  readonly ratio: number;
  /** The stride warp at the anchors, ratio^(1 - cadenceShare). Starts and stops are matched against it. */
  readonly warp: number;
  readonly run: Clip;
  readonly start: Clip | null;
  /** The stop clip and its mirror image, so a stop's next landing is on the foot the cycle lands next. */
  readonly stop: { readonly clip: Clip; readonly mirror: Clip | null } | null;
  readonly turnL: Clip | null;
  readonly turnR: Clip | null;
}

export function gaits(clips: Character['clips'], rig: Rig, t: LocoTuning): Gaits {
  const ratio = t.runAt / clips.run.speed;
  const list: Clip[] = [clips.idle];
  for (const c of [clips.walk, clips.run, clips.sprint]) {
    if (list.includes(c) || c.speed <= list[list.length - 1]!.speed + 1e-3) continue;
    list.push(c);
  }
  return {
    clips: list, anchors: Float32Array.from(list, (c) => c.speed * ratio), ratio, warp: ratio ** (1 - t.cadenceShare),
    run: clips.run, start: clips.run_start, turnL: clips.turn_l, turnR: clips.turn_r,
    stop: clips.run_stop && { clip: clips.run_stop, mirror: mirrorClip(clips.run_stop, rig) },
  };
}

/** The foot that lands next in a one-shot after clip time t. */
function landsAfter(clip: Clip, t: Seconds): 'l' | 'r' {
  const at = (f: 'l' | 'r') => Math.min(...clip.contacts[f].map(([down]) => (down > t ? down : Infinity)));
  return at('l') <= at('r') ? 'l' : 'r';
}

/**
 * The clip reflected through the character's sagittal plane: each `_L` joint plays its `_R` twin's motion and the
 * reverse, with rotations (x, y, z, w) -> (x, -y, -z, w) and offsets x -> -x. That is exact when each twin pair's
 * rest frames are mirror images, which is checked; a joint with no twin whose rest is not symmetric (a prop such
 * as a bow) keeps its own local motion. Null when the rig has no twins or a pair is not mirror-symmetric.
 */
export function mirrorClip(clip: Clip, rig: Rig): Clip | null {
  const names = rig.names, J = names.length, rest = rig.rest;
  const twin = names.map((n) => names.indexOf(n.endsWith('_L') ? `${n.slice(0, -2)}_R` : n.endsWith('_R') ? `${n.slice(0, -2)}_L` : n));
  const mirrors = (j: number, k: number) => {
    const a = j * 4, b = k * 4;
    return Math.abs(rest.rot[a]! - rest.rot[b]!) + Math.abs(rest.rot[a + 1]! + rest.rot[b + 1]!) + Math.abs(rest.rot[a + 2]! + rest.rot[b + 2]!) + Math.abs(rest.rot[a + 3]! - rest.rot[b + 3]!) < 1e-3
      && Math.abs(rest.pos[j * 3]! + rest.pos[k * 3]!) + Math.abs(rest.pos[j * 3 + 1]! - rest.pos[k * 3 + 1]!) + Math.abs(rest.pos[j * 3 + 2]! - rest.pos[k * 3 + 2]!) < 1e-3;
  };
  const mirrored = new Uint8Array(J);
  let pairs = 0;
  for (let j = 0; j < J; j += 1) {
    const k = twin[j]!;
    if (k < 0) return null;
    if (k !== j) {
      if (!mirrors(j, k)) return null;
      pairs += 1;
    }
    mirrored[j] = k !== j || mirrors(j, j) ? 1 : 0;
  }
  if (pairs === 0) return null;
  const rot = new Float32Array(clip.rot.length), pos = new Float32Array(clip.pos.length), scl = new Float32Array(clip.scl.length);
  for (let f = 0; f < clip.frames; f += 1) {
    for (let j = 0; j < J; j += 1) {
      const k = mirrored[j] ? twin[j]! : j, s = mirrored[j] ? -1 : 1;
      const a = (f * J + k) * 4, b = (f * J + j) * 4, p = (f * J + k) * 3, q = (f * J + j) * 3;
      rot[b] = clip.rot[a]!; rot[b + 1] = s * clip.rot[a + 1]!; rot[b + 2] = s * clip.rot[a + 2]!; rot[b + 3] = clip.rot[a + 3]!;
      pos[q] = s * clip.pos[p]!; pos[q + 1] = clip.pos[p + 1]!; pos[q + 2] = clip.pos[p + 2]!;
      scl[q] = clip.scl[p]!; scl[q + 1] = clip.scl[p + 1]!; scl[q + 2] = clip.scl[p + 2]!;
    }
  }
  return { ...clip, name: `${clip.name}~mirror`, rot, pos, scl, turn: clip.turn.map((x) => -x), contacts: { l: clip.contacts.r, r: clip.contacts.l } };
}

/** Which foot the cycle lands next, from its phase: the left lands at 0, the right at its own landing phase. */
function nextToLand(gait: Gait, g: Gaits): 'l' | 'r' {
  const ahead = (u: number) => { const x = u - gait.phase; return x - Math.floor(x); };
  return ahead(0) <= ahead(landingPhase(g.run, 'r')) ? 'l' : 'r';
}

function enterStop(gait: Gait, d: AnimDrive, g: Gaits, dt: Seconds): Loco {
  const { clip, mirror } = g.stop!;
  const t0 = stopTime(clip, d, g, dt);
  const pick = mirror && landsAfter(clip, t0) !== nextToLand(gait, g) ? mirror : clip;
  return { kind: 'stop', clip: pick, t: t0 - dt };
}

/** One clip at one time with a weight, and how fast its time moved this tick (clip seconds per second). */
export interface Play {
  clip: Clip;
  t: Seconds;
  w: number;
  rate: number;
}

/** What the source plays this tick: one or two weighted clips, and the stride warp the feet layer applies. */
export interface Mix {
  n: 1 | 2;
  readonly plays: readonly [Play, Play];
  warp: number;
}

export function createMix(idle: Clip): Mix {
  return { n: 1, plays: [{ clip: idle, t: 0, w: 1, rate: 1 }, { clip: idle, t: 0, w: 0, rate: 1 }], warp: 1 };
}

export function playOne(mix: Mix, clip: Clip, t: Seconds, rate: number, warp: number): void {
  const p = mix.plays[0];
  p.clip = clip; p.t = t; p.w = 1; p.rate = rate;
  mix.n = 1;
  mix.warp = warp;
}

/** Samples the mix into `out`, `back` ticks earlier along each clip's own rate. */
export function sampleMix(mix: Mix, back: number, dt: Seconds, out: Pose, scratch: Pose): void {
  const a = mix.plays[0];
  sampleClip(a.clip, a.t - back * a.rate * dt, out);
  if (mix.n === 1) return;
  const b = mix.plays[1];
  sampleClip(b.clip, b.t - back * b.rate * dt, scratch);
  blendInto(out, scratch, b.w / (a.w + b.w), out);
}

export function contactOf(mix: Mix, out: Contact): void {
  let l = 0, r = 0, locks = 0, w = 0;
  for (let i = 0; i < mix.n; i += 1) {
    const p = mix.plays[i]!;
    if (planted(p.clip, 'l', p.t)) l += p.w;
    if (planted(p.clip, 'r', p.t)) r += p.w;
    if (p.clip.locksFeet) locks += p.w;
    w += p.w;
  }
  out.l = l / w;
  out.r = r / w;
  out.locks = locks / w;
}

/** The clip carrying the most weight this tick: the one whose expression the face shows. */
export function dominantOf(mix: Mix): Clip {
  return mix.n === 2 && mix.plays[1].w > mix.plays[0].w ? mix.plays[1].clip : mix.plays[0].clip;
}

/** The playing clips' own largest per-tick joint change at the rate and stride they are shown at, degrees. */
export function naturalOf(mix: Mix): number {
  let n = 0;
  for (let i = 0; i < mix.n; i += 1) {
    const p = mix.plays[i]!;
    if (p.w >= 0.05) n = Math.max(n, p.clip.maxStepDeg * Math.abs(p.rate));
  }
  return n * mix.warp;
}

/* ---------------------------------------------------------------------------------------------------------------- */

const CYCLE: Loco = { kind: 'cycle' };
const speedOf = (d: AnimDrive) => Math.hypot(d.root.vel[0], d.root.vel[2]);
const asking = (d: AnimDrive) => d.intent.speed > 1e-3;
const headingOf = (d: AnimDrive) => Math.atan2(d.intent.dir[0], d.intent.dir[1]);

/** Clip time at which a monotonic per-frame curve reaches `v`, by binary search and a linear step. */
function inverse(curve: Float32Array, v: number, abs: boolean): Seconds {
  const at = (i: number) => (abs ? Math.abs(curve[i]!) : curve[i]!);
  const n = curve.length;
  if (v <= at(0)) return 0;
  if (v >= at(n - 1)) return (n - 1) / 60;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (at(mid) <= v) lo = mid; else hi = mid;
  }
  const span = at(hi) - at(lo);
  return (lo + (span > 1e-9 ? (v - at(lo)) / span : 0)) / 60;
}

function lastLanding(clip: Clip): Seconds {
  let t = 0;
  for (const f of ['l', 'r'] as const) for (const [down] of clip.contacts[f]) t = Math.max(t, down);
  return t;
}

/** Where a gait clip's foot lands, as a fraction of the cycle after the left foot's landing. */
function landingPhase(clip: Clip, foot: 'l' | 'r'): number {
  const down = clip.contacts[foot][0]?.[0] ?? 0;
  const u = down / clip.duration - clip.phase0;
  return u - Math.floor(u);
}

/** After a lunge, the cycle picks up on the foot the act's clip lands on last, at the moment that foot lands. */
export function landFrom(gait: Gait, act: Clip, g: Gaits): void {
  let best = -1, foot: 'l' | 'r' = 'l';
  for (const f of ['l', 'r'] as const) for (const [down] of act.contacts[f]) if (down > best) { best = down; foot = f; }
  if (best >= 0) gait.phase = landingPhase(g.run, foot);
}

/** The cycle phase that continues a start: the foot that landed last in it is the one the cycle shows planted. */
function phaseAfterStart(start: Clip, t: Seconds, g: Gaits): number {
  let best = -1, foot: 'l' | 'r' = 'l';
  for (const f of ['l', 'r'] as const) for (const [down] of start.contacts[f]) if (down <= t && down > best) { best = down; foot = f; }
  if (best < 0) return 0;
  const travelAt = (s: Seconds) => start.travel[Math.min(start.frames - 1, Math.round(s * 60))]!;
  const u = (travelAt(t) - travelAt(best)) / (g.run.stride ?? 1) + landingPhase(g.run, foot);
  return u - Math.floor(u);
}

/** The stick asks for the way he came from: the capsule is braking to pivot, not carving. */
function reversing(d: AnimDrive, t: LocoTuning): boolean {
  const v = speedOf(d);
  return asking(d) && v > 1e-3 && (d.intent.dir[0] * d.root.vel[0] + d.intent.dir[1] * d.root.vel[2]) / v < Math.cos(t.reverseFrom);
}

/**
 * He is still turning to face the stick after a stop: further than pivotDone off it, and his facing moving its way. A
 * held facing (aiming, guarding) never turns, so its reversal leaves the stop for the strafes once the capsule stops
 * braking along its heading.
 */
function pivoting(d: AnimDrive, t: LocoTuning): boolean {
  const off = wrapAngle(headingOf(d) - d.root.facing);
  return Math.abs(off) > t.pivotDone && d.root.facingVel * off > 0.5;
}

/** A turn clip when the stick asks him to turn on the spot: slow, and far enough off his facing. */
function enterTurn(d: AnimDrive, g: Gaits, t: LocoTuning): Loco | null {
  if (!asking(d) || speedOf(d) >= t.turnBelow) return null;
  const off = wrapAngle(headingOf(d) - d.root.facing);
  const clip = off > 0 ? g.turnL : g.turnR;
  return clip && Math.abs(off) > t.turnFrom ? { kind: 'turn', clip, t: -1 / 60, fromYaw: d.root.facing, total: Math.abs(off) } : null;
}

/** Chooses the next locomotion source. A new object is a new source, which the animator inertializes. */
export function nextLoco(prev: Loco, gait: Gait, d: AnimDrive, g: Gaits, lastSpeed: number, dt: Seconds, t: LocoTuning): Loco {
  const v = speedOf(d);
  switch (prev.kind) {
    case 'cycle': {
      if (g.start && lastSpeed < t.startBelow && d.intent.speed >= t.startAsk) {
        const from: Vec3 = [d.root.pos[0] - d.root.vel[0] * dt, d.root.pos[1], d.root.pos[2] - d.root.vel[2] * dt];
        return { kind: 'start', t: -dt, from };
      }
      if (g.stop && (!asking(d) || reversing(d, t)) && v > t.stopAbove) return enterStop(gait, d, g, dt);
      if (Math.hypot(d.root.vel[0] - d.root.push[0], d.root.vel[2] - d.root.push[1]) > t.bump) return { kind: 'cycle' };
      return enterTurn(d, g, t) ?? prev;
    }
    case 'start': {
      if (!asking(d)) return g.stop && v > t.stopAbove ? enterStop(gait, d, g, dt) : CYCLE;
      if (prev.t >= t.startHandOff * g.start!.duration) {
        gait.phase = phaseAfterStart(g.start!, prev.t, g);
        return CYCLE;
      }
      return prev;
    }
    case 'stop':
      if (asking(d)) return reversing(d, t) || pivoting(d, t) ? prev : CYCLE;
      if (v < 0.05 && prev.t >= lastLanding(prev.clip)) return CYCLE;
      return prev;
    case 'turn': {
      const turned = Math.abs(wrapAngle(d.root.facing - prev.fromYaw));
      // A turn shows feet stepping in place: once he pushes off faster than turnBelow, the gait takes over.
      if (!asking(d) || turned >= prev.total - 0.02 || prev.t >= prev.clip.duration || v > t.turnBelow) return CYCLE;
      return prev;
    }
  }
}

/** The stop clip's time whose remaining travel, widened by the stride warp, is where the capsule will halt. */
function stopTime(clip: Clip, d: AnimDrive, g: Gaits, dt: Seconds): Seconds {
  const remaining = d.stopDistance / g.warp;
  return inverse(clip.travel, clip.travel[clip.frames - 1]! - remaining, false);
}

/** Moves a matched clip's time toward `want`, within the rate clamp, and returns the rate it moved at. */
function advance(loco: { t: Seconds }, want: Seconds, duration: Seconds, dt: Seconds, t: LocoTuning): number {
  const from = loco.t;
  const base = Math.max(0, from);
  const next = Math.min(duration, Math.max(base + t.rateClamp[0] * dt, Math.min(base + t.rateClamp[1] * dt, want)));
  loco.t = next;
  return Math.max(0, (next - from) / dt);
}

/**
 * Fills `mix` with this tick's locomotion source and advances its clocks.
 *
 * Cycle, by stride matching.
 *   weights: piecewise linear in the capsule's speed v between neighbouring anchors (idle 0, walk, run, sprint);
 *            above the top anchor all weight is on it.
 *   r      = v / Σ w_c · speed_c, the ratio the capsule outruns the blend by (constant between anchors)
 *   warp   = r^(1 - cadenceShare), applied by the feet layer
 *   L      = Σ w_c · stride_c over the gait clips (renormalized without idle)
 *   phase += v · dt / (L · warp)
 *            Phase advances by distance: one cycle per warped stride travelled, so the clips play r^cadenceShare
 *            faster and a planted foot moves back under him exactly as fast as the capsule moves forward.
 *   t_c    = frac(phase + phase0_c) · duration_c
 *
 * Start and stop, by distance matching against the warped travel. Turn, by angle matching.
 */
export function evalLoco(loco: Loco, gait: Gait, d: AnimDrive, g: Gaits, mix: Mix, dt: Seconds, t: LocoTuning): void {
  switch (loco.kind) {
    case 'cycle':
      return cycle(gait, speedOf(d), g, mix, dt, t);
    case 'start': {
      const clip = g.start!;
      const travelled = Math.hypot(d.root.pos[0] - loco.from[0], d.root.pos[2] - loco.from[2]) / g.warp;
      const rate = advance(loco, inverse(clip.travel, travelled, false), clip.duration, dt, t);
      return playOne(mix, clip, loco.t, rate, g.warp);
    }
    case 'stop': {
      const clip = loco.clip;
      const rate = advance(loco, stopTime(clip, d, g, dt), clip.duration, dt, t);
      return playOne(mix, clip, loco.t, rate, g.warp);
    }
    case 'turn': {
      const turned = Math.abs(wrapAngle(d.root.facing - loco.fromYaw));
      const end = Math.abs(loco.clip.turn[loco.clip.frames - 1]!);
      const rate = advance(loco, inverse(loco.clip.turn, (turned * end) / loco.total, true), loco.clip.duration, dt, t);
      return playOne(mix, loco.clip, loco.t, rate, 1);
    }
  }
}

function cycle(gait: Gait, v: number, g: Gaits, mix: Mix, dt: Seconds, t: LocoTuning): void {
  const a = g.anchors, n = a.length, w = gait.weights;
  let i = 0;
  while (i < n - 1 && v >= a[i + 1]!) i += 1;
  w.fill(0);
  const f = i === n - 1 ? 0 : (v - a[i]!) / (a[i + 1]! - a[i]!);
  w[i] = 1 - f;
  if (i < n - 1) w[i + 1] = f;

  let vc = 0, stride = 0, gw = 0;
  for (let k = 0; k < n; k += 1) {
    vc += w[k]! * g.clips[k]!.speed;
    if (k > 0) { stride += w[k]! * g.clips[k]!.stride!; gw += w[k]!; }
  }
  const r = vc > 1e-6 ? v / vc : g.ratio;
  const warp = r ** (1 - t.cadenceShare);
  const L = gw > 1e-6 ? stride / gw : g.clips[1]?.stride ?? 1;
  const dphase = (v * dt) / (L * warp);
  gait.phase = (gait.phase + dphase) % 1;
  gait.idleT += dt;

  mix.n = f > 0 && i < n - 1 ? 2 : 1;
  mix.warp = warp;
  for (let k = 0; k < mix.n; k += 1) {
    const c = i + k, clip = g.clips[c]!, p = mix.plays[k]!;
    p.clip = clip;
    p.w = w[c]!;
    if (c === 0) {
      p.t = gait.idleT;
      p.rate = 1;
    } else {
      const u = gait.phase + clip.phase0;
      p.t = (u - Math.floor(u)) * clip.duration;
      p.rate = (dphase * clip.duration) / dt;
    }
  }
}
