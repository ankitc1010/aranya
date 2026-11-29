import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clipSource, createAnimator, type AnimSample, type PoseAnimator } from '../../src/sim/anim/animator';
import type { BodyMotion, MotionNeed, MotionRequest, Stance, UpperMotion } from '../../src/sim/anim/motion';
import { parseCharacter, type Character } from '../../src/sim/character';
import type { Drive, MoveDef } from '../../src/sim/combat/moves';
import { coastDistance, moveVelocity, type HeroStep } from '../../src/sim/hero';
import type { InputFrame } from '../../src/sim/input';
import { DT, springAngle, type Radians, type Vec2, type Vec3 } from '../../src/sim/math';
import { MOVE } from '../../src/sim/move';
import type { Ground } from '../../src/sim/physics';
import { createProbe, type Probe } from '../../src/sim/probe';
import ram from '../../src/heroes/ram';
import kit from '../../src/heroes/ram-combat';

/*
 * Ram's real file through the real door: clipSource behind createAnimator, stepped with a PoseDrive each tick, and
 * measured by the slice's own probe (src/sim/probe.ts). The capsule is P1's law (hero.ts moveVelocity) with the
 * harness's own cap on speed; moves follow the kit's phases and D1's drive laws (combat/moves.ts Drive).
 */

export type MoveId = keyof typeof kit.moves;

export const NEEDS: readonly MotionNeed[] = Object.values(kit.moves).map((m) => m.motion);
export const flat: Ground = { ground: () => ({ y: 0, normal: [0, 1, 0] }) };

let cached: Character | null = null;
export async function loadRam(): Promise<Character> {
  if (cached) return cached;
  const dir = join(import.meta.dirname, '..', '..', 'public', 'chars');
  const b = readFileSync(join(dir, 'rama.glb'));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(join(dir, 'rama.json'), 'utf8')), ram.clips);
  if (!r.ok) throw new Error(`rama does not load: ${JSON.stringify(r.errors)}`);
  cached = r.value;
  return cached;
}

export function body(ch: Character): PoseAnimator {
  return createAnimator(ch, clipSource(ch, NEEDS));
}

/** What the player does on a tick. */
export interface Cue {
  /** World ground direction the stick points, unit, or [0, 0] centred. */
  readonly stick: Vec2;
  /** The speed the stick asks for; the run speed by default. */
  readonly speed?: number;
  readonly stance?: Stance;
  /** Facing held at this world yaw (aim strafing); absent, facing follows the heading as the slice's does. */
  readonly aim?: Radians;
  readonly pitch?: Radians;
  /** A body move to start on this tick, toward `toward` (world) or the stick, at `entry` speed for a slide. */
  readonly start?: MoveId;
  readonly toward?: Vec2;
  /** Phase lengths scaled to this many seconds in all (a slide warped to its own length). */
  readonly lasts?: number;
  /** An upper move to start on this tick. */
  readonly upper?: MoveId;
}

export type Script = (t: number, i: number) => Cue;

interface Running {
  readonly id: MoveId;
  readonly def: MoveDef<MoveId>;
  readonly instance: number;
  readonly dir: Vec2;
  readonly scale: number;
  readonly entry: Vec2;
  t: number;
}

/** The phase and share at time t, a `holds` phase holding at its start; null once the last phase is over. */
export function markAt(r: Running): { phase: string; u: number } | null {
  let at = 0;
  for (const p of r.def.phases) {
    const dur = p.dur * r.scale;
    if (r.def.holds === p.name && p.dur === 0 && r.t >= at) return { phase: p.name, u: 0 };
    if (r.t < at + dur) return { phase: p.name, u: (r.t - at) / dur };
    at += dur;
  }
  return null;
}

const total = (r: Pick<Running, 'def' | 'scale'>) => r.def.phases.reduce((s, p) => s + p.dur, 0) * r.scale;
const norm = (v: Vec2): Vec2 => {
  const m = Math.hypot(v[0], v[1]);
  return m > 1e-6 ? [v[0] / m, v[1] / m] : [0, 0];
};

export interface Tick {
  readonly i: number;
  readonly req: MotionRequest;
  readonly anim: PoseAnimator;
  readonly sample: AnimSample;
}

export interface Ran {
  readonly probe: Probe;
  /** World ground distance the capsule covered while each started body move ran, metres, by instance. */
  readonly moveDistance: ReadonlyMap<number, number>;
}

/**
 * Steps `anim` for `seconds` under `script`. The capsule moves first by P1's law; the body follows it.
 * `cap` limits the capsule's asked speed (aim strafing is capped near 3 m/s in P1's tuning).
 */
export function run(ch: Character, anim: PoseAnimator, script: Script, seconds: number, opts: { cap?: number; onTick?: (t: Tick) => void; probe?: Probe } = {}): Ran {
  const probe = opts.probe ?? createProbe();
  let pos: Vec3 = [0, 0, 0];
  let vel: Vec2 = [0, 0], lastVel: Vec3 = [0, 0, 0];
  let facing = 0, facingVel = 0;
  let move: Running | null = null, upper: Running | null = null;
  let instance = 1;
  const moveDistance = new Map<number, number>();
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i += 1) {
    const cue = script(i * DT, i);
    const stick = norm(cue.stick);
    const asked = Math.hypot(stick[0], stick[1]) > 0 ? Math.min(cue.speed ?? MOVE.run, opts.cap ?? Infinity) : 0;
    const start = (id: MoveId, scale = 1): Running => ({
      id, def: kit.moves[id] as MoveDef<MoveId>, instance: instance++, scale,
      dir: norm(cue.toward ?? (Math.hypot(stick[0], stick[1]) > 0 ? stick : [Math.sin(facing), Math.cos(facing)])), entry: vel, t: 0,
    });
    if (cue.start) {
      const def = kit.moves[cue.start] as MoveDef<MoveId>;
      move = start(cue.start, cue.lasts ? cue.lasts / def.phases.reduce((s, p) => s + p.dur, 0) : 1);
    }
    if (cue.upper) upper = start(cue.upper);

    let bodyMotion: BodyMotion | null = null;
    let y = 0;
    if (move) {
      let mark = markAt(move);
      if (!mark && move.def.then) {
        move = start(move.def.then);
        mark = markAt(move);
      }
      if (!mark) move = null;
      else {
        const v = driveVelocity(move, move.def.drive, vel, stick, asked, facing);
        vel = v;
        y = riseAt(ch, move);
        const air = move.def.drive?.kind === 'lunge' ? move.def.drive.air ?? null : null;
        bodyMotion = { kind: 'move', tag: move.def.motion.tag, instance: move.instance, phase: mark.phase, u: mark.u, t: move.t, dir: move.dir, flight: air };
        moveDistance.set(move.instance, (moveDistance.get(move.instance) ?? 0) + Math.hypot(v[0], v[1]) * DT);
        move.t += DT;
      }
    }
    if (!bodyMotion) {
      // An aiming hero does not pivot on the spot: the stick's own direction stands in for his facing in the law.
      vel = moveVelocity(MOVE, vel, stick, asked, cue.aim === undefined ? facing : Math.atan2(stick[0], stick[1]));
      bodyMotion = { kind: 'loco', stance: cue.stance ?? 'stand', intent: { dir: stick, speed: asked }, stopDistance: coastDistance(MOVE, Math.hypot(vel[0], vel[1])) };
    }
    pos = [pos[0] + vel[0] * DT, y, pos[2] + vel[1] * DT];
    const speed = Math.hypot(vel[0], vel[1]);
    if (cue.aim !== undefined) [facing, facingVel] = [cue.aim, 0];
    else if (bodyMotion.kind === 'loco') {
      const heading = speed > 0.3 ? Math.atan2(vel[0], vel[1]) : Math.hypot(stick[0], stick[1]) > 0 ? Math.atan2(stick[0], stick[1]) : facing;
      const hl = MOVE.turnHalflife.still + (MOVE.turnHalflife.run - MOVE.turnHalflife.still) * Math.min(1, speed / MOVE.run);
      [facing, facingVel] = springAngle(facing, facingVel, heading, hl, DT);
    } else facingVel = 0;

    let upperMotion: UpperMotion | null = null;
    if (upper) {
      const mark = markAt(upper);
      if (!mark) upper = null;
      else {
        upperMotion = { tag: upper.def.motion.tag, instance: upper.instance, phase: mark.phase, u: mark.u, pitch: cue.pitch ?? 0, draw: upper.def.holds === mark.phase ? 1 : 0 };
        upper.t += DT;
      }
    }

    const v3: Vec3 = [vel[0], 0, vel[1]];
    const req: MotionRequest = { body: bodyMotion, upper: upperMotion, root: { pos, vel: v3, facing, facingVel, grounded: y < 0.01 }, future: [], dt: DT };
    anim.step({ motion: req, look: null, aim: null }, flat, DT);
    const kind = bodyMotion.kind === 'loco' ? 'move' : REACTIONS.has(move!.id) ? 'hurt' : 'dash';
    const input = { tick: i, stick, look: 0, held: 0, pressed: 0, released: 0 } as unknown as InputFrame;
    const hero = { state: { action: { kind, id: bodyMotion.kind === 'move' ? bodyMotion.instance : 0 } }, events: [] } as unknown as HeroStep;
    probe.record({ input, wish: stick, hero, vel: v3, lastVel, anim: anim.sample });
    opts.onTick?.({ i, req, anim, sample: anim.sample });
    lastVel = v3;
  }
  return { probe, moveDistance };
}

const REACTIONS: ReadonlySet<MoveId> = new Set(['hurt', 'stagger', 'knockdown', 'getUp', 'grabbed', 'lastStand', 'death']);

/** D1's drive laws (combat/moves.ts Drive): the ground velocity a move imposes this tick. */
function driveVelocity(r: Running, d: Drive | undefined, vel: Vec2, stick: Vec2, asked: number, facing: Radians): Vec2 {
  if (!d) return moveVelocity(MOVE, vel, stick, Math.min(asked, MOVE.run), facing);
  switch (d.kind) {
    case 'stick': return moveVelocity(MOVE, vel, stick, Math.min(asked, d.maxSpeed), Math.atan2(stick[0], stick[1]));
    case 'lunge': {
      const T = total(r), v = (d.distance / T) * 2 * Math.max(0, 1 - r.t / T);
      return [r.dir[0] * v, r.dir[1] * v];
    }
    case 'slide': {
      const v0 = Math.hypot(r.entry[0], r.entry[1]), v = Math.max(0, v0 - d.friction * r.t), h = norm(r.entry);
      return [h[0] * v, h[1] * v];
    }
    case 'vault': return [(r.dir[0] * d.over) / total(r), (r.dir[1] * d.over) / total(r)];
    case 'jump': return vel;
    case 'rooted': return [0, 0];
  }
}

/** A jump or vault's capsule carries the height the bake lifted out of the hips (Clip.rise), at the move's share of its clip. */
function riseAt(ch: Character, r: Running): number {
  const clip = ch.clips[r.def.motion.tag.slice(4).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)];
  if (!clip?.rise) return 0;
  return clip.rise[Math.min(clip.frames - 1, Math.floor((r.t / total(r)) * clip.frames))]!;
}

/* ---------------------------------------------------------------------------------------------------------------- */

export const deg = (r: number) => (r * 180) / Math.PI;
export const rad = (d: number) => (d * Math.PI) / 180;
/** World ground direction at `a` radians from +Z toward +X, the game's yaw. */
export const dirAt = (a: Radians): Vec2 => [Math.sin(a), Math.cos(a)];

export function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]!;
}

/** Segments of held cues; a segment's `start` and `upper` fire on its first tick only. */
export function seq(...segs: readonly (readonly [seconds: number, cue: Cue])[]): { readonly script: Script; readonly seconds: number } {
  const ends: number[] = [];
  let at = 0;
  for (const [s] of segs) ends.push(Math.round((at += s) / DT));
  const script: Script = (_, i) => {
    const k = ends.findIndex((e) => i < e);
    const [, cue] = segs[k < 0 ? segs.length - 1 : k]!;
    const first = i === (k <= 0 ? 0 : ends[k - 1]!);
    if (first) return cue;
    const { start: _s, upper: _u, ...held } = cue;
    return held;
  };
  return { script, seconds: at };
}
