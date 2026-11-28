/**
 * Numbers, vectors and the one smoothing law. Content files write vectors as literals (`[12, 6]`); the per-joint
 * loops in anim/ work on Float32Arrays and do not allocate.
 */

/** A ground-plane point or direction: x right, z forward. Height never rides in a Vec2. */
export type Vec2 = readonly [x: number, z: number];
export type Vec3 = readonly [x: number, y: number, z: number];

/** Seconds. Every smoothing constant in a tuning table is a halflife in seconds. */
export type Seconds = number;
/** Yaw about +Y. Zero faces +Z, glTF's forward; positive turns toward +X. */
export type Radians = number;

export const TICK_HZ = 60;
export const DT: Seconds = 1 / TICK_HZ;
export const GRAVITY = 9.81;

/**
 * Critically damped spring toward `goal`, after Daniel Holden's "Spring-It-On". The camera, facing, lean, look-at
 * and pelvis drop all use it, so every "how smooth" in the game is a halflife and nothing overshoots.
 */
export function spring(x: number, v: number, goal: number, halflife: Seconds, dt: Seconds): readonly [x: number, v: number] {
  const y = (2 * Math.LN2) / Math.max(halflife, 1e-5);
  const j0 = x - goal;
  const j1 = v + j0 * y;
  const e = Math.exp(-y * dt);
  return [e * (j0 + j1 * dt) + goal, e * (v - j1 * y * dt)];
}

/** `spring` on an angle, toward the shortest arc. */
export function springAngle(a: Radians, v: number, goal: Radians, halflife: Seconds, dt: Seconds): readonly [a: Radians, v: number] {
  const [x, nv] = spring(a, v, a + wrapAngle(goal - a), halflife, dt);
  return [wrapAngle(x), nv];
}

/**
 * First-order damper on a ground velocity. It moves on the tick the goal changes and never overshoots, where a
 * spring's first tick barely moves. This is the capsule's velocity law. `stopDistance` is how far it coasts, which
 * stop distance-matching reads.
 */
export function damp2(x: Vec2, goal: Vec2, halflife: Seconds, dt: Seconds): Vec2 {
  const k = 1 - Math.exp((-Math.LN2 * dt) / Math.max(halflife, 1e-5));
  return [x[0] + (goal[0] - x[0]) * k, x[1] + (goal[1] - x[1]) * k];
}

export function wrapAngle(a: Radians): Radians {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t <= 0 ? t + 2 * Math.PI : t) - Math.PI;
}

/**
 * How far `damp2` toward zero carries a body moving at `speed`, summed tick by tick: speed * dt * keep / (1 - keep).
 * The continuous form speed * halflife / ln 2 overstates it by about 5 cm from 6 m/s at 60 Hz.
 */
export function stopDistance(speed: number, halflife: Seconds, dt: Seconds): number {
  const keep = Math.exp((-Math.LN2 * dt) / Math.max(halflife, 1e-5));
  return (speed * dt * keep) / (1 - keep);
}
