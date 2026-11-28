import type { Seconds, Vec3 } from '../math';
import type { Leg, Rig } from '../character';
import type { Ground } from '../physics';
import type { ModelPose, Pose } from '../pose';
import type { Contact } from './locomotion';
import type { AnimDrive } from './animator';

/**
 * Foot planting and ground IK, the last layer. A foot the clip says is planted is locked where it landed in the world
 * until the clip lifts it, so stride error, lean and terrain never show as a sliding sole.
 */
export interface FeetTuning {
  /** A lock is let go early when the animated foot strays this far from it (a turn on the spot outran the plant). */
  readonly maxSlack: number;
  /** How long a released foot takes to rejoin the clip's foot. */
  readonly release: Seconds;
  readonly pelvisHalflife: Seconds;
  /** Soft IK starts at this fraction of full reach, so the knee never snaps straight. */
  readonly soft: number;
  /** Feet tilt to the ground's slope by at most this much. */
  readonly maxTilt: number;
}

export const FEET: FeetTuning = { maxSlack: 0.25, release: 0.12, pelvisHalflife: 0.06, soft: 0.97, maxTilt: 0.52 };

export interface FootLock {
  active: boolean;
  /** World position of the lock. */
  at: [number, number, number];
  /** 1 while locked, falling to 0 over `release` after the lift. */
  blend: number;
}

export interface FeetState {
  readonly l: FootLock;
  readonly r: FootLock;
  pelvis: number;
  pelvisVel: number;
}

/** Final world positions of both foot joints and whether the source calls them planted. The probe's foot slide. */
export interface FeetSample {
  readonly l: { readonly at: Vec3; readonly planted: boolean };
  readonly r: { readonly at: Vec3; readonly planted: boolean };
}

export function applyFeet(s: FeetState, rig: Rig, d: AnimDrive, contact: Contact, ground: Ground, pose: Pose, model: ModelPose, t: FeetTuning, dt: Seconds): FeetSample {
  // for each foot f:
  //   anim = world position of f's foot joint after the earlier layers (forward(), then the capsule's transform)
  //   planted = contact[f] > 0.5
  //   planted and no lock     → lock at anim (x, z), active, blend 1
  //   not planted and locked  → active = false; blend falls 1 → 0 over `release`
  //   locked and |anim.xz - lock.xz| > maxSlack → let go now (the probe counts what it slid)
  //   goal = lerp(anim, lock.at, blend)
  //   g = ground.ground(goal.x, goal.z, goal.y + 0.6)
  //   goal.y += g.y - d.root.pos.y      clips assume flat ground at the capsule base: lift or drop by the terrain
  //                                     under this foot, which keeps a swinging foot's clearance on a slope
  //   sole up = slerp(up, g.normal) clamped to maxTilt
  // pelvis:
  //   need = max over feet of (|goal - hip| - soft · (upper + lower))
  //   pelvis springs toward -max(0, need); hips.y += pelvis      the longer leg drops the hips instead of popping straight
  // legs: twoBoneIk on each, then turn the foot so its sole meets `sole up`, keeping the clip's yaw and toe roll.
  // sample: the final foot positions (after IK) and `planted`.
  throw new Error('not implemented');
}

/**
 * Analytic two-bone IK by the law of cosines, with the knee's bend plane taken from the animated pose (its pole),
 * and soft IK near full reach so the knee eases straight instead of snapping. Writes the thigh and shin rotations.
 */
export function twoBoneIk(leg: Leg, goal: Vec3, pole: Vec3, soft: number, pose: Pose, model: ModelPose): void {
  throw new Error('not implemented');
}
