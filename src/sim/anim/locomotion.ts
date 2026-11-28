import type { Radians, Seconds, Vec3 } from '../math';
import type { Character, Clip } from '../character';
import type { Pose } from '../pose';
import type { AnimDrive } from './animator';

/**
 * What the body shows while the action machine says "move". The capsule has already moved this tick; locomotion
 * only chooses which frames of which clips match that motion. It never holds the capsule back.
 */
export type Loco =
  | { readonly kind: 'cycle' }
  | { readonly kind: 'start'; readonly t: Seconds; readonly from: Vec3 }
  | { readonly kind: 'stop'; readonly t: Seconds }
  | { readonly kind: 'turn'; readonly clip: Clip; readonly t: Seconds; readonly fromYaw: Radians; readonly total: Radians };

/** Gait state shared by every cycle clip. Owned by the animator. */
export interface Gait {
  /** 0..1, where 0 is the left foot landing in every gait clip (each is offset by its own `phase0`). */
  phase: number;
  /** Weights over idle, walk, run, sprint. */
  readonly weights: Float32Array;
  /** Idle plays on its own clock: it has no gait. */
  idleT: Seconds;
}

/** Per-foot contact weight in 0..1 from the source at its sample time. Planting and the probe read it. */
export interface Contact {
  readonly l: number;
  readonly r: number;
}

export interface LocoTuning {
  /** A start begins when he was below this speed last tick and the stick now asks for running. */
  readonly startBelow: number;
  /** A stop begins when the stick lets go above this speed. */
  readonly stopAbove: number;
  /** A turn clip plays when the stick asks for more than this off his facing while he is slower than `turnBelow`. */
  readonly turnFrom: Radians;
  readonly turnBelow: number;
  /** Matching never moves clip time slower or faster than these multiples of real time: no freezes, no leaps. */
  readonly rateClamp: readonly [min: number, max: number];
}

export const LOCO: LocoTuning = { startBelow: 0.3, stopAbove: 2.5, turnFrom: 1.75, turnBelow: 1.5, rateClamp: [0.5, 2] };

/** Chooses the next locomotion source. A change of `kind` (or of turn clip) is a new source, which the animator inertializes. */
export function nextLoco(prev: Loco, d: AnimDrive, clips: Character['clips'], lastSpeed: number, t: LocoTuning): Loco {
  // cycle → start  lastSpeed < startBelow, intent asks to run, clips.run_start exists
  // cycle → stop   intent speed 0, speed > stopAbove, clips.run_stop exists
  // cycle → turn   speed < turnBelow, |wrap(intent heading - facing)| > turnFrom, turn_l / turn_r by sign exists
  // start → cycle  the start clip's own speed has reached the capsule's, or t passed 85% of it
  // start → stop   the stick lets go
  // stop  → cycle  speed < 0.05 and t reached the clip's last contact, or the stick asks again
  // turn  → cycle  the capsule's facing has turned `total`, or the clip ended
  throw new Error('not implemented');
}

/**
 * Writes the locomotion pose for this tick into `out` and returns the contact it implies.
 *
 * Cycle, by stride matching.
 *   weights: piecewise linear in the capsule's speed v between neighbouring clip speeds
 *            (idle 0, walk, run, sprint); above the top clip all weight is on it.
 *   L(v)   = Σ w_c · stride_c over the gait clips (renormalized without idle).
 *   phase += v · dt / L(v)
 *            Phase advances by distance, not time: one cycle per stride travelled, so a planted foot slides back
 *            under him exactly as fast as the capsule moves forward, whatever the speed.
 *   t_c    = frac(phase + phase0_c) · duration_c; sample each clip with weight, blend.
 *            As v → 0 phase stops and idle takes the weight, so the feet do not paddle on the spot.
 *            Sprint falling back to run simply plays run faster through the same phase.
 *   contact = Σ w_c · planted_c(t_c), per foot.
 *
 * Start, by distance matching.
 *   travelled = |pos.xz - from.xz|; t = travel⁻¹(travelled) by binary search on the monotonic curve,
 *   clamped to [t_prev + min·dt, t_prev + max·dt]. An in-place clip (flat travel) runs at real time.
 *   On hand-off the phase is set from the start clip's last landing foot, so the cycle begins on the right foot.
 *
 * Stop, by distance matching.
 *   remaining = stopDistance(|vel.xz|, d.brakeHalflife, DT)   (math.ts: the capsule's own damper, summed per tick)
 *   t = travel⁻¹(travel[end] - remaining), same clamps. The clip lands its final plant where the capsule halts.
 *
 * Turn, by angle matching.
 *   turned = |wrap(facing - fromYaw)|; t = turn⁻¹(turned · |turn[end]| / total).
 *   The facing spring owns the yaw; the clip only picks which frame of the turn shows.
 */
export function evalLoco(loco: Loco, gait: Gait, d: AnimDrive, clips: Character['clips'], out: Pose, dt: Seconds): Contact {
  throw new Error('not implemented');
}
