import type { Vec3 } from '../sim/math';
import type { CastPose } from '../render/story-cast';

/**
 * A story actor: a film model moved only by direction. One task at a time drives it (a walk, a flight, a clip); the
 * locomotion clip follows its speed. Pure and stepped on the story's clock, so a skipped scene can run every actor to
 * the end of its task in one call.
 */

export interface ClipInfo {
  readonly seconds: number;
  readonly loop: boolean;
}

/** The sidecar's clip table: name to length and loop. */
export type ClipTable = ReadonlyMap<string, ClipInfo>;

type Task =
  | { readonly kind: 'move'; readonly path: Vec3[]; readonly speed: number; readonly within: number; readonly clip: string; readonly face: Vec3 | null; done: boolean; left: number }
  | { readonly kind: 'fly'; readonly path: readonly Vec3[]; readonly seconds: number; t: number; readonly clip: string; readonly bank: boolean; done: boolean }
  | { readonly kind: 'act'; readonly clip: string; readonly hold: boolean; readonly loop: boolean; readonly speed: number; done: boolean };

export interface StoryActor {
  readonly name: string;
  readonly base: string;
  readonly clips: ClipTable;
  pos: Vec3;
  yaw: number;
  /** Where the body turns to, eased over a short turn. */
  goalYaw: number;
  scale: number;
  visible: boolean;
  /** The head's target, resolved each tick by the runtime. */
  look: Vec3 | null;
  face: string;
  talking: boolean;
  clip: string;
  time: number;
  speed: number;
  from: { clip: string; time: number; weight: number } | null;
  blend: number;
  task: Task | null;
  /** True while a fly task holds the actor off the ground. */
  airborne: boolean;
}

export const WALK = 1.4;
export const RUN = 4.5;
const TURN_RATE = 5;

/** The idle, walk and run each model plays, picked from the clips it has. */
export function locomotion(clips: ClipTable): { readonly idle: string; readonly walk: string; readonly run: string } {
  const has = (n: string) => clips.has(n);
  const first = clips.keys().next().value ?? 'idle';
  const idle = ['idle', 'glide', 'fly', 'cry'].find(has) ?? first;
  const walk = ['walk', 'flap', 'fly', 'run'].find(has) ?? idle;
  const run = ['run', 'flap', 'fly', 'walk'].find(has) ?? walk;
  return { idle, walk, run };
}

export function createActor(o: { readonly name: string; readonly base: string; readonly clips: ClipTable; readonly at: Vec3; readonly yaw: number; readonly scale?: number; readonly visible?: boolean }): StoryActor {
  const loco = locomotion(o.clips);
  return {
    name: o.name, base: o.base, clips: o.clips, pos: o.at, yaw: o.yaw, goalYaw: o.yaw, scale: o.scale ?? 1, visible: o.visible ?? true,
    look: null, face: 'neutral', talking: false, clip: loco.idle, time: Math.random() * 2, speed: 1, from: null, blend: 0.2, task: null, airborne: false,
  };
}

function play(a: StoryActor, clip: string, blend: number, speed = 1): void {
  if (a.clip === clip) {
    a.speed = speed;
    return;
  }
  a.from = blend > 0 ? { clip: a.clip, time: a.time, weight: 1 } : null;
  a.blend = Math.max(blend, 1e-3);
  a.clip = clip;
  a.time = 0;
  a.speed = speed;
}

const wrap = (d: number) => {
  let x = d;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
};

export const yawTo = (from: Vec3, to: Vec3): number => Math.atan2(to[0] - from[0], to[2] - from[2]);

export function startMove(a: StoryActor, path: readonly Vec3[], o: { readonly speed: number; readonly within: number; readonly run: boolean; readonly face: Vec3 | null }): void {
  const loco = locomotion(a.clips);
  a.airborne = false;
  // A walk always ends: by its length at its speed, twice over and three seconds more, it is done wherever it stands.
  let length = 0;
  let from = a.pos;
  for (const p of path) {
    length += Math.hypot(p[0] - from[0], p[2] - from[2]);
    from = p;
  }
  a.task = { kind: 'move', path: [...path], speed: o.speed, within: o.within, clip: o.run ? loco.run : loco.walk, face: o.face, done: false, left: (length / Math.max(o.speed, 0.1)) * 2 + 3 };
}

export function startFly(a: StoryActor, path: readonly Vec3[], seconds: number, clip: string | null, bank: boolean): void {
  const c = clip !== null && a.clips.has(clip) ? clip : locomotion(a.clips).run;
  a.airborne = true;
  a.task = { kind: 'fly', path: [a.pos, ...path], seconds: Math.max(0.1, seconds), t: 0, clip: c, bank, done: false };
  play(a, c, 0.3);
}

export function startAct(a: StoryActor, clip: string, o: { readonly hold: boolean; readonly loop: boolean; readonly speed: number; readonly blend: number }): void {
  a.task = { kind: 'act', clip, hold: o.hold, loop: o.loop, speed: o.speed, done: o.loop };
  play(a, clip, o.blend, o.speed);
}

export function taskDone(a: StoryActor): boolean {
  return a.task === null || a.task.done;
}

/** Catmull-Rom through the points, by arc share t in 0..1. */
function along(path: readonly Vec3[], t: number): Vec3 {
  const n = path.length - 1;
  if (n <= 0) return path[0]!;
  const f = Math.max(0, Math.min(1, t)) * n;
  const i = Math.min(n - 1, Math.floor(f));
  const u = f - i;
  const p0 = path[Math.max(0, i - 1)]!, p1 = path[i]!, p2 = path[i + 1]!, p3 = path[Math.min(n, i + 2)]!;
  const c = (k: number) => {
    const a0 = p0[k]!, a1 = p1[k]!, a2 = p2[k]!, a3 = p3[k]!;
    return 0.5 * (2 * a1 + (-a0 + a2) * u + (2 * a0 - 5 * a1 + 4 * a2 - a3) * u * u + (-a0 + 3 * a1 - 3 * a2 + a3) * u * u * u);
  };
  return [c(0), c(1), c(2)];
}

/** One tick. `ground` gives the height under a point. */
export function stepActor(a: StoryActor, dt: number, ground: (x: number, z: number) => number): void {
  const loco = locomotion(a.clips);
  const task = a.task;
  if (task?.kind === 'move' && !task.done) {
    task.left -= dt;
    if (task.left <= 0) task.path.length = 0;
    const next = task.path[0];
    if (next === undefined) {
      task.done = true;
    } else {
      const dx = next[0] - a.pos[0], dz = next[2] - a.pos[2];
      const d = Math.hypot(dx, dz);
      const last = task.path.length === 1;
      const stop = last ? task.within : 0.3;
      if (d <= stop) {
        task.path.shift();
        if (task.path.length === 0) {
          task.done = true;
          if (task.face) a.goalYaw = yawTo(a.pos, task.face);
        }
      } else {
        const step = Math.min(task.speed * dt, d - stop + 1e-3);
        const x = a.pos[0] + (dx / d) * step, z = a.pos[2] + (dz / d) * step;
        a.pos = [x, ground(x, z), z];
        a.goalYaw = Math.atan2(dx, dz);
        play(a, task.clip, 0.25, task.speed / (task.clip === loco.run ? RUN : WALK));
      }
    }
    if (task.done) play(a, loco.idle, 0.3);
  } else if (task?.kind === 'fly' && !task.done) {
    task.t += dt;
    const k = task.t / task.seconds;
    const s = k * k * (3 - 2 * k);
    const before = a.pos;
    a.pos = along(task.path, s);
    if (Math.hypot(a.pos[0] - before[0], a.pos[2] - before[2]) > 1e-4) a.goalYaw = Math.atan2(a.pos[0] - before[0], a.pos[2] - before[2]);
    if (k >= 1) task.done = true;
  } else if (task?.kind === 'act' && !task.done) {
    const info = a.clips.get(task.clip);
    if (!info || (!task.loop && a.time >= info.seconds)) {
      task.done = true;
      if (!task.hold) play(a, loco.idle, 0.3);
    }
  }

  const turn = wrap(a.goalYaw - a.yaw);
  const most = TURN_RATE * dt;
  a.yaw = wrap(a.yaw + Math.max(-most, Math.min(most, turn)));

  const info = a.clips.get(a.clip);
  const holding = a.task?.kind === 'act' && a.task.done && a.task.hold;
  a.time += holding ? 0 : dt * a.speed;
  if (info && !info.loop && !holding) a.time = Math.min(a.time, info.seconds);
  if (a.from) {
    a.from.weight -= dt / a.blend;
    if (a.from.weight <= 0) a.from = null;
  }
}

/** Runs the actor's task to its end at once: a skipped scene leaves everyone where the scene would have. */
export function finish(a: StoryActor, ground: (x: number, z: number) => number): void {
  const task = a.task;
  if (task === null || task.done) return;
  if (task.kind === 'move') {
    const end = task.path[task.path.length - 1];
    if (end) {
      const before = task.path.length > 1 ? task.path[task.path.length - 2]! : a.pos;
      a.pos = [end[0], ground(end[0], end[2]), end[2]];
      a.yaw = a.goalYaw = task.face ? yawTo(a.pos, task.face) : yawTo(before, end);
    }
    task.done = true;
    play(a, locomotion(a.clips).idle, 0);
  } else if (task.kind === 'fly') {
    a.pos = task.path[task.path.length - 1]!;
    task.done = true;
  } else {
    task.done = true;
    if (!task.hold && !task.loop) play(a, locomotion(a.clips).idle, 0);
  }
  a.from = null;
}

export function poseOf(a: StoryActor): CastPose {
  return { name: a.name, base: a.base, visible: a.visible, pos: a.pos, yaw: a.yaw, scale: a.scale, clip: a.clip, time: a.time, from: a.from ? { ...a.from } : null, look: a.look, face: a.face, talking: a.talking };
}

/** Reads a sidecar's clip table: the one part of the wire shape a story actor needs. */
export function clipTable(sidecar: unknown): ClipTable {
  const clips = (sidecar as { clips?: Record<string, { seconds?: number; loop?: boolean }> }).clips ?? {};
  return new Map(Object.entries(clips).map(([name, c]) => [name, { seconds: typeof c.seconds === 'number' ? c.seconds : 1, loop: c.loop === true }]));
}
