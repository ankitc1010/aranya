import type { Vec3 } from '../sim/math';
import type { Ease } from './api';

/**
 * The cutscene camera. Each order is a function of time that returns where the eye is and what it looks at, read
 * fresh every tick, so a shot that names an actor keeps him framed as he walks. A glide blends from wherever the view
 * was when the order came in. Pure: the runtime resolves places and actors and hands them in as functions.
 */
export interface View {
  readonly eye: Vec3;
  readonly at: Vec3;
  /** Degrees, vertical. */
  readonly fov: number;
}

/** A shot: where it frames now, given the seconds since it was ordered. */
export type Framer = (t: number) => View;

export interface Director {
  /** Replaces the order. `seconds` > 0 glides from the current view into it. */
  order(shot: Framer, seconds: number, ease?: Ease): void;
  /** Advance by real seconds; returns the view for this tick. */
  step(dt: number): View;
  readonly view: View;
  settled(): boolean;
}

export const DEFAULT_FOV = 40;

export function ease(kind: Ease, t: number): number {
  const x = Math.max(0, Math.min(1, t));
  switch (kind) {
    case 'linear': return x;
    case 'in': return x * x;
    case 'out': return 1 - (1 - x) * (1 - x);
    case 'inOut': return x * x * (3 - 2 * x);
  }
}

const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export function blendView(a: View, b: View, k: number): View {
  return { eye: lerp3(a.eye, b.eye, k), at: lerp3(a.at, b.at, k), fov: a.fov + (b.fov - a.fov) * k };
}

export function createDirector(start: View): Director {
  let view = start;
  let shot: Framer = () => start;
  let from: View = start;
  let glide = 0;
  let curve: Ease = 'inOut';
  let t = 0;
  let total = 0;
  return {
    order(next, seconds, e = 'inOut') {
      from = view;
      shot = next;
      glide = Math.max(0, seconds);
      curve = e;
      t = 0;
    },
    step(dt) {
      t += dt;
      total += dt;
      const target = shot(t);
      const v = glide > 0 && t < glide ? blendView(from, target, ease(curve, t / glide)) : target;
      view = v;
      return breathe(v, total);
    },
    get view() {
      return view;
    },
    settled: () => glide === 0 || t >= glide,
  };
}

/**
 * A held camera is never quite still: a slow drift of a couple of centimetres, as a camera on a body breathes. The
 * look point drifts less, so the frame floats without the subject sliding.
 */
export function breathe(v: View, t: number): View {
  const e: Vec3 = [Math.sin(t * 0.37) * 0.028, Math.sin(t * 0.53 + 1.1) * 0.02, Math.cos(t * 0.41 + 0.4) * 0.028];
  return { eye: [v.eye[0] + e[0], v.eye[1] + e[1], v.eye[2] + e[2]], at: [v.at[0] + e[0] * 0.3, v.at[1] + e[1] * 0.3, v.at[2] + e[2] * 0.3], fov: v.fov };
}

// ------------------------------------------------------------------ framing math

export const UP_HEAD = 0.12;

/** Forward on the ground for a yaw measured from +Z toward +X, the sim's convention. */
export const forwardOf = (yaw: number): Vec3 => [Math.sin(yaw), 0, Math.cos(yaw)];
/** The camera's right when looking along `f`: f × up. */
export const rightOf = (f: Vec3): Vec3 => [-f[2], 0, f[0]];

function flatNorm(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[2]);
  return n < 1e-6 ? [0, 0, 1] : [v[0] / n, 0, v[2] / n];
}

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** On the face: `side` degrees round from straight on, at `distance`, the eye a touch above the eyes. */
export function closeUp(head: Vec3, yaw: number, side: number, distance: number): { eye: Vec3; at: Vec3 } {
  const f = forwardOf(yaw + (side * Math.PI) / 180);
  // The look point sits under the chin, so the face rides in the frame's upper half, clear of the dialogue box.
  return { eye: add(add(head, f, distance), [0, 0.02, 0]), at: add(head, [0, -0.16, 0]) };
}

/** Both heads in frame, side on to the line between them, far enough back to hold both at `fov`. */
export function twoShot(a: Vec3, b: Vec3, side: 1 | -1, distance: number | undefined, height: number, fov: number): { eye: Vec3; at: Vec3 } {
  const mid: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const line = flatNorm(sub(b, a));
  const perp: Vec3 = [line[2] * side, 0, -line[0] * side];
  const span = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const fit = (span * 0.62) / Math.tan(((fov * Math.PI) / 180) * 0.62) + 0.8;
  const d = Math.max(distance ?? 0, fit, 2.2);
  return { eye: add(add(mid, perp, d), [0, height, 0]), at: add(mid, [0, -0.15, 0]) };
}

/** Behind `over`'s head and off his shoulder, looking past him at the target. */
export function overShoulder(overHead: Vec3, target: Vec3, side: 1 | -1): { eye: Vec3; at: Vec3 } {
  const dir = flatNorm(sub(target, overHead));
  const right = rightOf(dir);
  return { eye: add(add(add(overHead, dir, -1.9), right, 0.8 * side), [0, 0.22, 0]), at: target };
}

/** Circling `centre` at `radius`: the angle 0 looks north (+z), so the eye stands south of the centre. */
export function orbit(centre: Vec3, angleDeg: number, radius: number, height: number): { eye: Vec3; at: Vec3 } {
  const f = forwardOf((angleDeg * Math.PI) / 180);
  return { eye: add(add(centre, f, -radius), [0, height, 0]), at: add(centre, [0, 1.1, 0]) };
}

/** From high and far, looking down the heading at the place. */
export function wide(at: Vec3, headingDeg: number, distance: number, height: number): { eye: Vec3; at: Vec3 } {
  const f = forwardOf((headingDeg * Math.PI) / 180);
  return { eye: add(add(at, f, -distance), [0, height, 0]), at: add(at, [0, 1, 0]) };
}

/** A fixed offset in the actor's own frame (x right, y up, z ahead), looking at his head. */
export function track(pos: Vec3, yaw: number, head: Vec3, offset: Vec3): { eye: Vec3; at: Vec3 } {
  const f = forwardOf(yaw), r = rightOf(f);
  return { eye: [pos[0] + r[0] * offset[0] + f[0] * offset[2], pos[1] + offset[1], pos[2] + r[2] * offset[0] + f[2] * offset[2]], at: head };
}

/** The archived pan's eye: `distance` back along the current heading and `height` up from the look point. */
export function panEye(look: Vec3, heading: Vec3, distance: number, height: number): Vec3 {
  return add(add(look, flatNorm(heading), -distance), [0, height, 0]);
}
