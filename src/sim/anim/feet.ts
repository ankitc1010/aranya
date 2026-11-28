import { spring, type Seconds, type Vec3 } from '../math';
import type { Joint, Leg, Rig } from '../character';
import type { Ground } from '../physics';
import { createPose, forward, mulQuat, rotateVec, type ModelPose, type Pose } from '../pose';
import type { Contact } from './locomotion';
import type { AnimDrive } from './animator';
import { axisAngle, fromTo, orientJoint, placeJoint, refresh, turnJoint } from './quat';

/**
 * Foot planting and ground IK, the last layer. A foot the clip says is planted is locked where it landed in the world
 * until the clip lifts it, so stride error, lean and terrain never show as a sliding sole.
 */
export interface FeetTuning {
  /** A lock is let go early when the animated foot strays this far from it (a turn on the spot outran the plant). */
  readonly maxSlack: number;
  /** How long a released foot takes to rejoin the clip's foot. */
  readonly release: Seconds;
  /** The hips drop this fast when a foot cannot reach, and rise back at `pelvisRise`, so a stride does not bob them. */
  readonly pelvisHalflife: Seconds;
  readonly pelvisRise: Seconds;
  /** The hips drop only for a foot beyond this share of full reach, and by at most `pelvisMax`; nearer, soft IK eases the knee. */
  readonly pelvisReach: number;
  readonly pelvisMax: number;
  /** A locked foot's reach is judged where it will be this far ahead, so the drop is in place by toe-off, not after. */
  readonly pelvisLead: Seconds;
  /** Soft IK starts at this fraction of full reach, so the knee never snaps straight. */
  readonly soft: number;
  /** Feet tilt to the ground's slope by at most this much. */
  readonly maxTilt: number;
  /** The stride warp follows its goal this fast, so a source change never jumps a swinging foot. */
  readonly warpHalflife: Seconds;
  /** An act's feet lock only while its clip's ground speed is within this of the capsule's, m/s. */
  readonly lockGap: number;
  /** A planted foot locks once the clip's foot moves over the ground slower than this, m/s. */
  readonly settle: number;
}

export const FEET: FeetTuning = {
  maxSlack: 0.25, release: 0.12, pelvisHalflife: 0.03, pelvisRise: 0.2, pelvisReach: 0.99, pelvisMax: 0.15, pelvisLead: 0.05, soft: 0.97, maxTilt: 0.52,
  warpHalflife: 0.1, lockGap: 1, settle: 2,
};

/**
 * A foot's hold on the ground. A locked foot is pinned at `at` in the world. A foot locks once the source calls it
 * planted and the foot it shows has come to rest (a blend can carry a landing foot on for a few ticks), and lets go
 * when the source lifts it or the clip's foot strays past slack. On letting go, the gap between where the foot was
 * shown and where the clip has it becomes `off`, in the character's frame, and fades over `release`: a lifting foot
 * follows the clip at once, and a dash carries its feet along instead of dragging them over the ground.
 */
export interface FootLock {
  locked: boolean;
  /** World x and z of the lock. */
  readonly at: Float64Array;
  /** Character x and z offset from the clip's foot, fading after a release. */
  readonly off: Float64Array;
  /** Last tick's world x and z of the clip's foot, for its speed. */
  readonly prev: Float64Array;
  /** Last tick's goal in the character's frame: where a foot carried by the body (a dash) continues from. */
  readonly shown: Float64Array;
  /** 1 while locked, falling to 0 over `release` after it lets go. */
  blend: number;
}

export interface FeetState {
  readonly l: FootLock;
  readonly r: FootLock;
  /** Each knee's forward, the way it bends, in its thigh's own frame: measured once from the rest pose. */
  readonly knee: { readonly l: Float64Array; readonly r: Float64Array };
  pelvis: number;
  pelvisVel: number;
  warp: number;
  warpVel: number;
}

export function createFeet(rig: Rig): FeetState {
  const lock = (): FootLock => ({ locked: false, at: new Float64Array(2), off: new Float64Array(2), prev: new Float64Array([NaN, NaN]), shown: new Float64Array(2), blend: 0 });
  const rest = createPose(rig.names.length);
  forward(rig, rig.rest, rest);
  // A standing character's knees point along his forward, +Z.
  const knee = (leg: Leg) => {
    const i = leg.thigh * 4;
    q[0] = -rest.rot[i]!; q[1] = -rest.rot[i + 1]!; q[2] = -rest.rot[i + 2]!; q[3] = rest.rot[i + 3]!;
    rotateVec(q, 0, 0, 0, 1, v3, 0);
    return Float64Array.from(v3);
  };
  return { l: lock(), r: lock(), knee: { l: knee(rig.legs.l), r: knee(rig.legs.r) }, pelvis: 0, pelvisVel: 0, warp: 1, warpVel: 0 };
}

const v3 = new Float32Array(3);

/**
 * Final world positions of both foot joints and whether the source calls them planted: the probe's foot slide.
 * `source` is where the source alone, stride warp included, put the foot before locks, ground and IK: its slide
 * while planted is the stride-matching error the locks are hiding. `locked` is whether the foot is pinned now.
 */
export interface FeetSample {
  readonly l: FootSample;
  readonly r: FootSample;
}

export interface FootSample {
  readonly at: Vec3;
  readonly source: Vec3;
  readonly planted: boolean;
  readonly locked: boolean;
}

interface FootOut {
  readonly at: [number, number, number];
  readonly source: [number, number, number];
  planted: boolean;
  locked: boolean;
}

/** The animator's own copy of the sample, written in place each tick. */
export interface FeetOut {
  readonly l: FootOut;
  readonly r: FootOut;
}

/** The joints whose rotation this layer writes. createAnimator checks no other layer claims them. */
export const feetJoints = (rig: Rig): readonly Joint[] => [rig.legs.l.thigh, rig.legs.l.shin, rig.legs.l.foot, rig.legs.r.thigh, rig.legs.r.shin, rig.legs.r.foot];

const FEET_KEYS = ['l', 'r'] as const;
const goal = new Float64Array(6);
const normal = new Float64Array(6);
const floor = new Float64Array(2);
const q = new Float32Array(8);

/**
 * Locks, ground, pelvis drop and leg IK. `pre` is the model pose before lean and look: the soles keep its orientation,
 * so a leaning body never rolls a planted foot onto its edge. `model` must be current for `pose` on entry.
 * `lockable` is false while the source's own ground speed is far from the capsule's (a dash outrunning its clip):
 * locks then let go and the feet follow the clip.
 */
export function applyFeet(
  s: FeetState, rig: Rig, d: AnimDrive, contact: Contact, warpGoal: number, lockable: boolean, ground: Ground,
  pre: ModelPose, pose: Pose, model: ModelPose, below: Uint16Array, t: FeetTuning, dt: Seconds, out: FeetOut,
): void {
  [s.warp, s.warpVel] = spring(s.warp, s.warpVel, warpGoal, t.warpHalflife, dt);
  const [px, py, pz] = d.root.pos;
  const c = Math.cos(d.root.facing), sn = Math.sin(d.root.facing);

  for (let i = 0; i < 2; i += 1) {
    const f = FEET_KEYS[i]!;
    const leg = rig.legs[f], lock = s[f];
    const j = leg.foot * 3;
    // The stride warp widens the foot's offset along the clip's travel axis, the character's forward.
    const ax = model.pos[j]!, ay = model.pos[j + 1]!, az = model.pos[j + 2]! * s.warp;
    const wx = px + ax * c + az * sn, wy = py + ay, wz = pz - ax * sn + az * c;
    out[f].source[0] = wx; out[f].source[1] = wy; out[f].source[2] = wz;
    const isPlanted = contact[f] > 0.5;
    const still = Math.hypot(wx - lock.prev[0]!, wz - lock.prev[1]!) < t.settle * dt;
    lock.prev[0] = wx; lock.prev[1] = wz;
    const was = lock.locked;
    if (!lockable || !isPlanted) {
      lock.locked = false;
    } else if (!was && still) {
      // Lock where the foot is shown, so a foot caught mid-release does not jump to the clip's foot.
      const k = smooth(lock.blend);
      const sx = ax + lock.off[0]! * k, sz = az + lock.off[1]! * k;
      lock.at[0] = px + sx * c + sz * sn;
      lock.at[1] = pz - sx * sn + sz * c;
      lock.locked = true;
    } else if (was && Math.hypot(wx - lock.at[0]!, wz - lock.at[1]!) > t.maxSlack) {
      lock.locked = false;
    }
    // The lock in the character's frame.
    const lx = lock.at[0]! - px, lz = lock.at[1]! - pz;
    const cx = lx * c - lz * sn, cz = lx * sn + lz * c;
    if (was && !lock.locked) {
      // A lift lets go where the foot is in the world; an act that outruns its clip carries the foot with the body.
      lock.off[0] = (lockable ? cx : lock.shown[0]!) - ax;
      lock.off[1] = (lockable ? cz : lock.shown[1]!) - az;
    }
    let gx: number, gz: number;
    if (lock.locked) {
      lock.blend = 1;
      gx = cx;
      gz = cz;
    } else {
      lock.blend = Math.max(0, lock.blend - dt / t.release);
      const k = smooth(lock.blend);
      gx = ax + lock.off[0]! * k;
      gz = az + lock.off[1]! * k;
    }
    let gy = ay;
    const g = ground.ground(px + gx * c + gz * sn, pz - gx * sn + gz * c, py + gy + 0.6);
    let nx = 0, ny = 1, nz = 0;
    if (g) {
      // Clips assume flat ground at the capsule's base: the terrain under this foot lifts or drops it.
      gy += g.y - py;
      [nx, ny, nz] = g.normal;
    }
    floor[i] = (g ? g.y - py : 0) + leg.ankle;
    goal[i * 3] = gx;
    goal[i * 3 + 1] = gy;
    goal[i * 3 + 2] = gz;
    lock.shown[0] = gx;
    lock.shown[1] = gz;
    normal[i * 3] = nx * c - nz * sn;
    normal[i * 3 + 1] = ny;
    normal[i * 3 + 2] = nx * sn + nz * c;
  }

  // The hips drop as far as the planted foot that is hardest to reach needs, and no further. A locked foot moves
  // back through the character's frame at the capsule's speed; its need is taken that far ahead.
  const vx = d.root.vel[0] * c - d.root.vel[2] * sn, vz = d.root.vel[0] * sn + d.root.vel[2] * c;
  let need = 0;
  for (let i = 0; i < 2; i += 1) {
    const f = FEET_KEYS[i]!, leg = rig.legs[f], h = leg.thigh * 3;
    const reach = t.pelvisReach * (leg.upper + leg.lower);
    const lead = s[f].locked ? t.pelvisLead : 0;
    const dx = goal[i * 3]! - vx * lead - model.pos[h]!, dz = goal[i * 3 + 2]! - vz * lead - model.pos[h + 2]!;
    const gap = model.pos[h + 1]! - goal[i * 3 + 1]!;
    const across = Math.min(Math.hypot(dx, dz), reach * 0.995);
    const drop = gap - Math.sqrt(reach * reach - across * across);
    need = Math.max(need, Math.max(0, drop) * contact[f]);
  }
  const target = -Math.min(need, t.pelvisMax);
  [s.pelvis, s.pelvisVel] = spring(s.pelvis, s.pelvisVel, target, target < s.pelvis ? t.pelvisHalflife : t.pelvisRise, dt);
  const hp = rig.hips * 3;
  placeJoint(rig, rig.hips, model.pos[hp]!, model.pos[hp + 1]! + s.pelvis, model.pos[hp + 2]!, pose, model);
  refresh(rig, below, pose, model);
  // A swinging foot belongs to the body: it drops with the hips, so its knee does not fold to hold it up, but it
  // never goes into the ground. A locked foot stays where it is.
  for (let i = 0; i < 2; i += 1) {
    const free = 1 - smooth(s[FEET_KEYS[i]!].blend);
    const y = goal[i * 3 + 1]!;
    goal[i * 3 + 1] = Math.max(y + s.pelvis * free, Math.min(y, floor[i]!));
  }

  for (let i = 0; i < 2; i += 1) {
    const f = FEET_KEYS[i]!, leg = rig.legs[f];
    rotateVec(model.rot, leg.thigh * 4, s.knee[f][0]!, s.knee[f][1]!, s.knee[f][2]!, v3, 0);
    twoBoneIk(rig, leg, goal, i * 3, v3, t.soft, pose, model);
    // The sole keeps the clip's orientation from before lean, turned toward the ground's normal by at most maxTilt.
    const nx = normal[i * 3]!, ny = normal[i * 3 + 1]!, nz = normal[i * 3 + 2]!;
    const tilt = Math.min(Math.acos(Math.max(-1, Math.min(1, ny))), t.maxTilt);
    const al = Math.hypot(nz, nx);
    if (al > 1e-6) axisAngle(nz / al, 0, -nx / al, tilt, q, 0);
    else q.set([0, 0, 0, 1], 0);
    mulQuat(q, 0, pre.rot, leg.foot * 4, q, 4);
    orientJoint(rig, leg.foot, q, 4, pose, model);

    const j = leg.foot * 3, o = out[f];
    const x = model.pos[j]!, y = model.pos[j + 1]!, z = model.pos[j + 2]!;
    o.at[0] = px + x * c + z * sn;
    o.at[1] = py + y;
    o.at[2] = pz - x * sn + z * c;
    o.planted = contact[f] > 0.5;
    o.locked = s[f].locked;
  }
}

const smooth = (x: number) => x * x * (3 - 2 * x);

const r = new Float32Array(4);

/**
 * Analytic two-bone IK by the law of cosines, with the knee's bend plane taken from `pole` (a model-space direction
 * the knee should point along) and soft IK near full reach, so the knee eases straight instead of snapping. Writes
 * the thigh and shin rotations and leaves `model` current for the leg.
 */
export function twoBoneIk(rig: Rig, leg: Leg, goal: ArrayLike<number>, gi: number, poleDir: ArrayLike<number>, soft: number, pose: Pose, model: ModelPose): void {
  const a = leg.thigh * 3, b = leg.shin * 3, c = leg.foot * 3;
  const l1 = leg.upper, l2 = leg.lower, L = l1 + l2;
  const ax = model.pos[a]!, ay = model.pos[a + 1]!, az = model.pos[a + 2]!;
  let dx = goal[gi]! - ax, dy = goal[gi + 1]! - ay, dz = goal[gi + 2]! - az;
  let D = Math.hypot(dx, dy, dz);
  if (D < 1e-6) { dx = 0; dy = -1; dz = 0; D = 1e-6; }
  const ux = dx / D, uy = dy / D, uz = dz / D;
  const knee = soft * L;
  if (D > knee) D = knee + (L - knee) * (1 - Math.exp(-(D - knee) / (L - knee)));
  D = Math.max(D, Math.abs(l1 - l2) + 1e-4);

  let wx = poleDir[0]!, wy = poleDir[1]!, wz = poleDir[2]!;
  const along = wx * ux + wy * uy + wz * uz;
  wx -= ux * along; wy -= uy * along; wz -= uz * along;
  let wl = Math.hypot(wx, wy, wz);
  if (wl < 1e-6) { wx = uy; wy = -ux; wz = 0; wl = Math.hypot(wx, wy) || 1; if (wl < 1e-6) { wx = 1; wl = 1; } }
  wx /= wl; wy /= wl; wz /= wl;

  const x = (l1 * l1 - l2 * l2 + D * D) / (2 * D);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const kx = ax + ux * x + wx * h, ky = ay + uy * x + wy * h, kz = az + uz * x + wz * h;

  fromTo(model.pos[b]! - ax, model.pos[b + 1]! - ay, model.pos[b + 2]! - az, kx - ax, ky - ay, kz - az, r, 0);
  turnJoint(rig, leg.thigh, r, 0, pose, model);
  LEG[0] = leg.shin; LEG[1] = leg.foot;
  refresh(rig, LEG, pose, model);
  const tx = ax + ux * D, ty = ay + uy * D, tz = az + uz * D;
  const bx = model.pos[b]!, by = model.pos[b + 1]!, bz = model.pos[b + 2]!;
  fromTo(model.pos[c]! - bx, model.pos[c + 1]! - by, model.pos[c + 2]! - bz, tx - bx, ty - by, tz - bz, r, 0);
  turnJoint(rig, leg.shin, r, 0, pose, model);
  FOOT[0] = leg.foot;
  refresh(rig, FOOT, pose, model);
}

const LEG = new Uint16Array(2);
const FOOT = new Uint16Array(1);
