import { GRAVITY, spring, wrapAngle, type Radians, type Seconds } from '../math';
import type { Joint, Rig } from '../character';
import type { ModelPose, Pose } from '../pose';
import { mulQuat } from '../pose';
import type { AnimDrive } from './animator';
import { axisAngle, expQuat, logQuat, orientJoint, placeJoint, refresh, turnJoint } from './quat';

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

export const LEAN: LeanTuning = { k: 1, maxRoll: 0.31, maxPitch: 0.17, halflife: 0.04, accelHalflife: 0.02, counter: 0.3 };

export interface LeanState {
  roll: number;
  rollVel: number;
  pitch: number;
  pitchVel: number;
  ax: number;
  az: number;
  readonly lastVel: Float64Array;
  primed: boolean;
}

export function createLean(): LeanState {
  return { roll: 0, rollVel: 0, pitch: 0, pitchVel: 0, ax: 0, az: 0, lastVel: new Float64Array(2), primed: false };
}

/**
 * What the probe compares, in degrees, positive leaning to his right: the roll applied, the physical lean atan(a / g)
 * for the lateral acceleration his own feet push for this tick, and the lean the body is meant to show, that lean
 * clamped to the limit (`LeanTuning.maxRoll`).
 */
export interface LeanSample {
  readonly appliedDeg: number;
  readonly physicalDeg: number;
  readonly targetDeg: number;
  readonly limitDeg: number;
  /** In the air (an act's flight): no ground pushes him, so nothing asks for a lean, and the body eases upright. */
  readonly airborne: boolean;
}

/** The joints whose rotation lean writes: the hips and every spine joint but the last, which look owns. */
export const leanJoints = (rig: Rig): readonly Joint[] => [rig.hips, ...rig.spine.slice(0, -1)];

const q = new Float32Array(8);
const DEG = 180 / Math.PI;

/**
 * Tilts the whole body over its support: the hips turn about a pivot on the ground between the feet, by a roll from
 * lateral acceleration and a pitch from forward acceleration, and the spine takes back `counter` of the roll. The
 * acceleration is his own feet's: the push this tick (AnimDrive.root.push) against the velocity he had last tick, so
 * a collision's jolt is not read as a lean. The feet layer runs later and re-plants the soles. `model` must be
 * current for `pose`; on return only the hips and the lean's spine joints are.
 */
export function applyLean(s: LeanState, rig: Rig, d: AnimDrive, model: ModelPose, pose: Pose, t: LeanTuning, dt: Seconds, out: { -readonly [K in keyof LeanSample]: LeanSample[K] }): void {
  if (!s.primed) { s.lastVel[0] = d.root.vel[0]; s.lastVel[1] = d.root.vel[2]; s.primed = true; }
  const rx = (d.root.push[0] - s.lastVel[0]!) / dt, rz = (d.root.push[1] - s.lastVel[1]!) / dt;
  s.lastVel[0] = d.root.vel[0]; s.lastVel[1] = d.root.vel[2];
  const keep = Math.exp((-Math.LN2 * dt) / t.accelHalflife);
  s.ax = rx + (s.ax - rx) * keep;
  s.az = rz + (s.az - rz) * keep;
  // Character right is -X: at facing f it is (-cos f, sin f) in the world; forward is (sin f, cos f).
  const c = Math.cos(d.root.facing), sn = Math.sin(d.root.facing);
  const lat = -s.ax * c + s.az * sn, fwd = s.ax * sn + s.az * c;
  const air = d.act?.flight !== undefined;
  const rollGoal = air ? 0 : clamp(t.k * Math.atan(lat / GRAVITY), t.maxRoll);
  const pitchGoal = air ? 0 : clamp(t.k * Math.atan(fwd / GRAVITY), t.maxPitch);
  [s.roll, s.rollVel] = spring(s.roll, s.rollVel, rollGoal, t.halflife, dt);
  [s.pitch, s.pitchVel] = spring(s.pitch, s.pitchVel, pitchGoal, t.halflife, dt);

  // A positive roll about +Z carries the head toward -X, his right; a positive pitch about +X carries it forward.
  axisAngle(0, 0, 1, s.roll, q, 0);
  axisAngle(1, 0, 0, s.pitch, q, 4);
  mulQuat(q, 0, q, 4, q, 0);
  const l = rig.legs.l.foot * 3, r = rig.legs.r.foot * 3, h = rig.hips * 3;
  const ox = (model.pos[l]! + model.pos[r]!) / 2, oz = (model.pos[l + 2]! + model.pos[r + 2]!) / 2;
  const hx = model.pos[h]! - ox, hy = model.pos[h + 1]!, hz = model.pos[h + 2]! - oz;
  mulQuat(q, 0, model.rot, rig.hips * 4, q, 4);
  orientJoint(rig, rig.hips, q, 4, pose, model);
  // The hips' new position is the pivot plus the old offset turned by the lean.
  const qx = q[0]!, qy = q[1]!, qz = q[2]!, qw = q[3]!;
  const tx = 2 * (qy * hz - qz * hy), ty = 2 * (qz * hx - qx * hz), tz = 2 * (qx * hy - qy * hx);
  placeJoint(rig, rig.hips, ox + hx + qw * tx + (qy * tz - qz * ty), hy + qw * ty + (qz * tx - qx * tz), oz + hz + qw * tz + (qx * ty - qy * tx), pose, model);

  const spine = rig.spine;
  const share = spine.length > 1 ? (-t.counter * s.roll) / (spine.length - 1) : 0;
  for (let i = 0; i < spine.length - 1; i += 1) {
    ONE[0] = spine[i]!;
    refresh(rig, ONE, pose, model);
    axisAngle(0, 0, 1, share, q, 0);
    turnJoint(rig, spine[i]!, q, 0, pose, model);
  }
  out.appliedDeg = s.roll * DEG;
  out.physicalDeg = Math.atan((-rx * c + rz * sn) / GRAVITY) * DEG;
  out.limitDeg = t.maxRoll * DEG;
  out.targetDeg = clamp(out.physicalDeg, out.limitDeg);
  out.airborne = air;
}

const ONE = new Uint16Array(1);
const clamp = (x: number, m: number) => Math.max(-m, Math.min(m, x));

/* ---------------------------------------------------------------------------------------------------------------- */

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
  readonly joints: readonly Joint[];
}

/** The joints whose rotation look writes: the last spine joint, the neck and the head. */
export const lookJoints = (rig: Rig): readonly Joint[] => [rig.spine[rig.spine.length - 1]!, rig.neck, rig.head];

export function createLook(rig: Rig): LookState {
  return { yaw: 0, yawVel: 0, pitch: 0, pitchVel: 0, weight: 1, weightVel: 0, joints: lookJoints(rig) };
}

const v = new Float32Array(3);

/**
 * Turns the chest, neck and head toward `d.look`, or into the turn the stick asks for when there is no target. The
 * goal is the yaw and pitch from the head to the target in character space, clamped; a target behind him fades the
 * weight instead. The total turn Q = yaw about +Y then pitch about his right is split by `share` along Q's own
 * axis, so the three shares compose to exactly Q at the head. `model` must be current for `pose`.
 */
export function applyLook(s: LookState, rig: Rig, d: AnimDrive, model: ModelPose, pose: Pose, t: LookTuning, dt: Seconds): void {
  let yawGoal = 0, pitchGoal = 0, weightGoal = 1;
  if (d.look) {
    const c = Math.cos(d.root.facing), sn = Math.sin(d.root.facing);
    const wx = d.look[0] - d.root.pos[0], wz = d.look[2] - d.root.pos[2];
    const h = rig.head * 3;
    const x = wx * c - wz * sn - model.pos[h]!, y = d.look[1] - d.root.pos[1] - model.pos[h + 1]!, z = wx * sn + wz * c - model.pos[h + 2]!;
    yawGoal = Math.atan2(x, z);
    pitchGoal = Math.atan2(y, Math.hypot(x, z));
    if (Math.abs(yawGoal) > t.behind) { weightGoal = 0; yawGoal = s.yaw; pitchGoal = s.pitch; }
  } else if (d.intent.speed > 1e-3) {
    yawGoal = 0.5 * wrapAngle(Math.atan2(d.intent.dir[0], d.intent.dir[1]) - d.root.facing);
  }
  yawGoal = Math.max(-t.maxYaw, Math.min(t.maxYaw, yawGoal));
  pitchGoal = Math.max(t.pitch[0], Math.min(t.pitch[1], pitchGoal));
  [s.yaw, s.yawVel] = spring(s.yaw, s.yawVel, yawGoal, t.halflife, dt);
  [s.pitch, s.pitchVel] = spring(s.pitch, s.pitchVel, pitchGoal, t.halflife, dt);
  [s.weight, s.weightVel] = spring(s.weight, s.weightVel, weightGoal, t.weightHalflife, dt);

  // Pitch up is a turn about his right, -X.
  axisAngle(0, 1, 0, s.yaw, q, 0);
  axisAngle(-1, 0, 0, s.pitch, q, 4);
  mulQuat(q, 0, q, 4, q, 0);
  logQuat(q, 0, v, 0);
  const joints = s.joints;
  const w = Math.max(0, Math.min(1, s.weight));
  for (let i = 0; i < 3; i += 1) {
    const k = w * t.share[i]!;
    ONE[0] = joints[i]!;
    refresh(rig, ONE, pose, model);
    expQuat(v[0]! * k, v[1]! * k, v[2]! * k, q, 4);
    turnJoint(rig, joints[i]!, q, 4, pose, model);
  }
}
