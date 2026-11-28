import type { Radians, Seconds, Vec3 } from '../math';
import type { Rig } from '../character';
import type { ModelPose, Pose } from '../pose';
import type { AnimDrive } from './animator';

/* Lean and look-at: procedural layers on top of the inertialized pose. Each owns its springs; the animator owns each. */

export interface LeanTuning {
  /** Fraction of the physical lean, atan(a / g), the body takes. */
  readonly k: number;
  readonly maxRoll: Radians;
  readonly maxPitch: Radians;
  readonly halflife: Seconds;
  /** Raw physics acceleration is noisy on terrain; it is smoothed this much first. */
  readonly accelHalflife: Seconds;
  /** Share of the roll the spine takes back, so the head stays nearer level, as a runner's does. */
  readonly counter: number;
}

export const LEAN: LeanTuning = { k: 0.9, maxRoll: 0.31, maxPitch: 0.17, halflife: 0.08, accelHalflife: 0.05, counter: 0.3 };

export interface LeanState {
  roll: number;
  rollVel: number;
  pitch: number;
  pitchVel: number;
  ax: number;
  az: number;
  lastVel: Vec3;
}

/** What the probe compares: the roll applied against the physical lean for the same acceleration, in degrees. */
export interface LeanSample {
  readonly appliedDeg: number;
  readonly physicalDeg: number;
}

export function applyLean(s: LeanState, rig: Rig, d: AnimDrive, pose: Pose, t: LeanTuning, dt: Seconds): LeanSample {
  // a = (vel - lastVel) / dt, smoothed with accelHalflife; aLat = a · right(facing); aFwd = a · forward(facing)
  // roll* = clamp(k · atan(aLat / g), ±maxRoll); pitch* = clamp(k · atan(aFwd / g), ±maxPitch); spring both.
  // Rotate the hips about the model's forward (roll) and right (pitch) axes through a pivot on the ground between
  // the feet, so the body tilts whole over its support; the feet layer runs later and re-plants the soles.
  // Spread -counter · roll over every spine joint but the last, which the look layer owns.
  throw new Error('not implemented');
}

export interface LookTuning {
  readonly maxYaw: Radians;
  readonly pitch: readonly [down: Radians, up: Radians];
  /** Beyond this the target is behind him: the weight fades rather than snap the head through his back. */
  readonly behind: Radians;
  readonly halflife: Seconds;
  readonly weightHalflife: Seconds;
  /** Shares of the turn for the chest, neck and head. */
  readonly share: readonly [chest: number, neck: number, head: number];
}

export const LOOK: LookTuning = { maxYaw: 1.3, pitch: [-0.52, 0.7], behind: 1.92, halflife: 0.1, weightHalflife: 0.15, share: [0.15, 0.35, 0.5] };

export interface LookState {
  yaw: number;
  yawVel: number;
  pitch: number;
  pitchVel: number;
  weight: number;
  weightVel: number;
}

export function applyLook(s: LookState, rig: Rig, d: AnimDrive, model: ModelPose, pose: Pose, t: LookTuning, dt: Seconds): void {
  // goal: d.look in the chest's frame → yaw, pitch; past `behind` the weight goal is 0.
  // No target while turning: look into the turn, yaw goal = 0.5 · wrap(intent heading - facing). The head leads the body.
  // Clamp, spring yaw, pitch and weight, then add rotations about the model's up and right axes to the last spine
  // joint, the neck and the head by `share`, times the weight.
  throw new Error('not implemented');
}
