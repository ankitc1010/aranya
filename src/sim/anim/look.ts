import { spring, wrapAngle, type Radians, type Seconds } from '../math';
import type { Joint, Rig } from '../character';
import type { ModelPose, Pose } from '../pose';
import { mulQuat } from '../pose';
import type { AnimDrive } from './animator';
import { axisAngle, expQuat, logQuat, refresh, turnJoint } from './quat';

/* Look-at: a procedural layer on top of the inertialized pose. Owner: P1. P1's aim layer replaces this layer on the same
   three joints (last spine joint, neck, head) and reads `AnimDrive.aim`. The animator owns its state. */

const q = new Float32Array(8);
const ONE = new Uint16Array(1);
const v = new Float32Array(3);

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
