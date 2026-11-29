import { damp2, DT, wrapAngle, type Radians, type Seconds, type Vec2 } from './math';

/** The controller's numbers. The hero tests pin what they imply: time to run speed, stop distance, turn time. */
export interface MoveTuning {
  readonly walk: number;
  readonly run: number;
  readonly sprint: number;
  /** Stick length where walking becomes running. Below it speed scales with the stick. */
  readonly runFrom: number;
  /** Velocity damper halflives. Small is snappy, large is heavy. */
  readonly accelHalflife: Seconds;
  readonly brakeHalflife: Seconds;
  /**
   * The most his feet can push sideways or back, m/s²: about what a body sells with planted feet and a lean. A turn
   * at speed widens and a stop lengthens to stay inside them; a slow one feels neither.
   */
  readonly maxTurn: number;
  readonly maxBrake: number;
  /** The least he brakes by while slowing, m/s², so a stop ends instead of creeping on. */
  readonly minBrake: number;
  /** Facing spring halflife, lerped by speed from standing to running. */
  readonly turnHalflife: { readonly still: Seconds; readonly run: Seconds };
  /** How fast a moving hero's heading swings toward the stick. The speed damps on its own, so a curve keeps its pace. */
  readonly steerHalflife: Seconds;
  /**
   * A stick further than this off his heading is a reversal: he plants and brakes along his heading, then pivots
   * where he stops and runs back, instead of carving round.
   */
  readonly pivotFrom: Radians;
  /**
   * Slow, with the stick further than pivotHold off his facing, he turns on his planted feet before he pushes off,
   * creeping toward the stick at no more than pivotCreep so the stick still moves him on its tick.
   */
  readonly pivotHold: Radians;
  readonly pivotCreep: number;
  readonly gravity: number;
  readonly airControl: number;
}

const G = 9.81;

export const MOVE: MoveTuning = {
  walk: 1.7,
  run: 5.6,
  sprint: 7.8,
  runFrom: 0.55,
  accelHalflife: 0.07,
  brakeHalflife: 0.05,
  maxTurn: 2.5 * G,
  maxBrake: 2.5 * G,
  minBrake: 1 * G,
  turnHalflife: { still: 0.05, run: 0.05 },
  steerHalflife: 0.05,
  pivotFrom: 2,
  pivotHold: 1.05,
  pivotCreep: 0.15,
  gravity: 24,
  airControl: 0.35,
};

/** Below this ground speed there is no heading to steer, so the velocity damps straight to the goal. */
const STEER_FROM = 0.5;
/** Below this length the stick counts as centred. The input latch has already cut its deadzone. */
export const CENTRED = 0.02;

/** The share of the way a first-order damper with this halflife covers in one step of `dt`, as damp2 does. */
const gain = (halflife: Seconds, dt: Seconds) => 1 - Math.exp((-Math.LN2 * dt) / Math.max(halflife, 1e-5));

/** The speed one step of slowing toward `to` leaves: the damper's step, held between minBrake and maxBrake. */
function brakeStep(m: MoveTuning, speed: number, to: number, aloft: number, dt: Seconds): number {
  const step = (speed - to) * gain(m.brakeHalflife / aloft, dt);
  return Math.max(to, speed - Math.min(Math.max(step, m.minBrake * aloft * dt), m.maxBrake * aloft * dt));
}

/**
 * The locomotion velocity law, one step of `dt` (the actor's body dt, so slow motion slows it). The velocity answers
 * the stick on this step, inside the caps.
 *   stopping   the stick centred: brake along the heading
 *   reversal   the stick past pivotFrom off the heading: brake along the heading, as stopping does; once he is slower
 *              than STEER_FROM he pivots, the velocity damping straight to the new goal
 *   carving    speed and heading converge on the stick, the heading turning no faster than maxTurn allows at speed
 *   pivoting   below STEER_FROM with the stick past pivotHold off his facing: he creeps toward it while he turns
 *   slow       below STEER_FROM there is no heading to keep: the velocity damps straight to the goal
 *   strafing   the body faces an aim, not the way it goes: the velocity damps straight to the goal at any speed, with
 *              no pivot and no reversal, as a strafe has no heading of its own
 */
export function moveVelocity(m: MoveTuning, vel: Vec2, wish: Vec2, asked: number, facing: Radians, aloft = 1, dt: Seconds = DT, strafe = false): Vec2 {
  if (strafe) return damp2(vel, [wish[0] * asked, wish[1] * asked], m.accelHalflife / aloft, dt);
  const speed = Math.hypot(vel[0], vel[1]);
  const now = Math.atan2(vel[0], vel[1]);
  const along = (v: number): Vec2 => [Math.sin(now) * v, Math.cos(now) * v];
  if (asked <= 0) return speed > 0 ? along(brakeStep(m, speed, 0, aloft, dt)) : [0, 0];
  const off = wrapAngle(Math.atan2(wish[0], wish[1]) - now);
  if (speed > STEER_FROM && Math.abs(off) > m.pivotFrom) return along(brakeStep(m, speed, 0, aloft, dt));
  if (speed <= STEER_FROM && Math.abs(wrapAngle(Math.atan2(wish[0], wish[1]) - facing)) > m.pivotHold) {
    const creep = Math.min(asked, m.pivotCreep);
    return [wish[0] * creep, wish[1] * creep];
  }
  if (speed <= STEER_FROM) return damp2(vel, [wish[0] * asked, wish[1] * asked], m.accelHalflife / aloft, dt);
  const v = asked > speed ? speed + (asked - speed) * gain(m.accelHalflife / aloft, dt) : brakeStep(m, speed, asked, aloft, dt);
  const turn = Math.min(Math.abs(off) * gain(m.steerHalflife / aloft, dt), (m.maxTurn * aloft * dt) / speed);
  const h = now + Math.sign(off) * turn;
  return [Math.sin(h) * v, Math.cos(h) * v];
}

/** How far braking carries him from `speed` to a halt on the ground, tick by tick as moveVelocity moves him. */
export function coastDistance(m: MoveTuning, speed: number): number {
  let v = speed, d = 0;
  while (v > 0) {
    v = brakeStep(m, v, 0, 1, DT);
    d += v * DT;
  }
  return d;
}

/** The speed a stick length asks for: walking below runFrom, then running, or sprinting when asked. */
export function speedFor(m: MoveTuning, push: number, sprint: boolean): number {
  if (push <= CENTRED) return 0;
  return push < m.runFrom ? (m.walk * push) / m.runFrom : sprint ? m.sprint : m.run;
}
