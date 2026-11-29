import { spring, wrapAngle, type Radians, type Seconds } from '../math';
import type { Joint, Rig } from '../character';
import type { ModelPose, Pose } from '../pose';
import { mulQuat } from '../pose';
import type { AnimDrive } from './animator';
import { axisAngle, expQuat, logQuat, refresh, turnJoint } from './quat';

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
  /** How far the layer has gone over from looking to aiming, 0..1: the shares blend by it, so the switch never pops. */
  aim: number;
  aimVel: number;
  /** The body's facing last tick: an aimed turn is carried across the body's own turning, so the bow holds still in the world. */
  facing: number;
  /** The bow's axis last measured while aiming: when the aim ends it fades out with the aim's weight, never at once. */
  axisYaw: number;
  axisPitch: number;
  readonly joints: readonly Joint[];
  /** The bow hand and the string hand, when the rig names them: the bow's axis runs from the second to the first. */
  readonly hands: readonly [Joint, Joint] | null;
}

/**
 * The aim layer's numbers, apart from LookTuning so the animator's tuning table keeps its shape. While aiming, the
 * chest carries the whole turn, so the arms and the bow ride it onto the aim ray, on a halflife short enough to
 * settle a new aim within 3 degrees inside 150 ms.
 */
export const AIM = {
  halflife: 0.03,
  /** Look to aim, quick so a new aim settles in time. */
  blend: 0.06,
  /** Aim back to look, as the clip source eases the ended upper clip out (CLIPS.upperEase): the chest unwinds with the arms. */
  ease: 0.16,
  share: [1, 0, 0] as const,
  maxYaw: 1.45,
  pitch: [-1.05, 0.95] as const,
  /** Hands at least this far apart are holding a drawn bow, and their line is the bow's axis; closer, the chest's forward is. */
  drawn: 0.4,
};

/** The joints whose rotation look writes: the last spine joint, the neck and the head. */
export const lookJoints = (rig: Rig): readonly Joint[] => [rig.spine[rig.spine.length - 1]!, rig.neck, rig.head];

export function createLook(rig: Rig): LookState {
  const l = rig.roles.hand_L, r = rig.roles.hand_R;
  return { yaw: 0, yawVel: 0, pitch: 0, pitchVel: 0, weight: 1, weightVel: 0, aim: 0, aimVel: 0, facing: 0, axisYaw: 0, axisPitch: 0, joints: lookJoints(rig), hands: l !== undefined && r !== undefined ? [l, r] : null };
}

/**
 * The aim layer (P1), on the look layer's three joints. While `d.aim` is set, it turns the chest by the residual
 * between the bow's axis in the source pose and the ray from the chest to the aim point, so the bow lands on the aim
 * whatever the legs do. Otherwise it is the slice's look:
 *
 * Turns the chest, neck and head toward `d.look`, or into the turn the stick asks for when there is no target. The
 * goal is the yaw and pitch from the head to the target in character space, clamped; a target behind him fades the
 * weight instead. The total turn Q = yaw about +Y then pitch about his right is split by `share` along Q's own
 * axis, so the three shares compose to exactly Q at the head. `model` must be current for `pose`.
 */
export function applyLook(s: LookState, rig: Rig, d: AnimDrive, model: ModelPose, pose: Pose, t: LookTuning, dt: Seconds): void {
  let yawGoal = 0, pitchGoal = 0, weightGoal = 1;
  const aiming = d.aim !== undefined && d.aim !== null;
  [s.aim, s.aimVel] = spring(s.aim, s.aimVel, aiming ? 1 : 0, aiming ? AIM.blend : AIM.ease, dt);
  const k = Math.max(0, Math.min(1, s.aim));
  // Aiming, last tick's turn is re-expressed in this tick's body frame: as the body turns toward the aim, the chest
  // turns back by as much, so the spring answers only the aim's own moves and not the body's.
  s.yaw -= k * wrapAngle(d.root.facing - s.facing);
  s.facing = d.root.facing;
  const halflife = t.halflife + (AIM.halflife - t.halflife) * k;
  // The heading of what is being pitched, in character space: the bow's axis while aiming, his forward otherwise; and
  // that axis's own yaw and pitch, which the turn takes off.
  let heading = 0;
  const maxYaw = t.maxYaw + (AIM.maxYaw - t.maxYaw) * k;
  const pitchLo = t.pitch[0] + (AIM.pitch[0] - t.pitch[0]) * k, pitchHi = t.pitch[1] + (AIM.pitch[1] - t.pitch[1]) * k;
  if (aiming) {
    // The residual between where the bow points now (its hands' line, or the chest's forward) and the ray from the
    // chest to the aim point, in character space, before this layer turns anything.
    const c = Math.cos(d.root.facing), sn = Math.sin(d.root.facing);
    const ch = s.joints[0]! * 3;
    const wx = d.aim![0] - d.root.pos[0], wz = d.aim![2] - d.root.pos[2];
    const x = wx * c - wz * sn - model.pos[ch]!, y = d.aim![1] - d.root.pos[1] - model.pos[ch + 1]!, z = wx * sn + wz * c - model.pos[ch + 2]!;
    let axisYaw = 0, axisPitch = 0;
    if (s.hands !== null) {
      const [b, h] = s.hands;
      const ax = model.pos[b * 3]! - model.pos[h * 3]!, ay = model.pos[b * 3 + 1]! - model.pos[h * 3 + 1]!, az = model.pos[b * 3 + 2]! - model.pos[h * 3 + 2]!;
      if (Math.hypot(ax, ay, az) >= AIM.drawn) {
        axisYaw = Math.atan2(ax, az);
        axisPitch = Math.atan2(ay, Math.hypot(ax, az));
      }
    }
    // The spring follows where the bow should point; the bow's own axis comes off unsprung below, so whatever the
    // legs, the lean or the clip do to it this tick is answered this tick.
    yawGoal = Math.atan2(x, z);
    pitchGoal = Math.atan2(y, Math.hypot(x, z));
    s.axisYaw = axisYaw;
    s.axisPitch = axisPitch;
  } else if (d.look) {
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
  if (!aiming) {
    yawGoal = Math.max(-maxYaw, Math.min(maxYaw, yawGoal));
    pitchGoal = Math.max(pitchLo, Math.min(pitchHi, pitchGoal));
  }
  [s.yaw, s.yawVel] = spring(s.yaw, s.yawVel, yawGoal, halflife, dt);
  [s.pitch, s.pitchVel] = spring(s.pitch, s.pitchVel, pitchGoal, halflife, dt);
  heading = s.axisYaw;
  const yaw = Math.max(-maxYaw, Math.min(maxYaw, wrapAngle(s.yaw - k * s.axisYaw)));
  const pitch = Math.max(pitchLo, Math.min(pitchHi, s.pitch - k * s.axisPitch));
  [s.weight, s.weightVel] = spring(s.weight, s.weightVel, weightGoal, t.weightHalflife, dt);

  // Pitch up is a turn about the right of whatever is pitched (his right, -X, when it faces forward), then the yaw,
  // so a bow held off his forward tilts up without swinging sideways.
  axisAngle(0, 1, 0, yaw, q, 0);
  axisAngle(-Math.cos(heading * k), 0, Math.sin(heading * k), pitch, q, 4);
  mulQuat(q, 0, q, 4, q, 0);
  logQuat(q, 0, v, 0);
  const joints = s.joints;
  const w = Math.max(0, Math.min(1, s.weight));
  for (let i = 0; i < 3; i += 1) {
    const share = t.share[i]! + (AIM.share[i]! - t.share[i]!) * k;
    const kk = w * share;
    ONE[0] = joints[i]!;
    refresh(rig, ONE, pose, model);
    expQuat(v[0]! * kk, v[1]! * kk, v[2]! * kk, q, 4);
    turnJoint(rig, joints[i]!, q, 4, pose, model);
  }
}
