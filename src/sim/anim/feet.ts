import { spring, type Seconds, type Vec3 } from '../math';
import type { Joint, Leg, Rig } from '../character';
import type { Ground } from '../physics';
import { createPose, forward, mulQuat, rotateVec, type ModelPose, type Pose } from '../pose';
import type { Contact } from './locomotion';
import type { AnimDrive } from './animator';
import { axisAngle, diffQuat, expQuat, fromTo, logQuat, orientJoint, placeJoint, refresh, turnJoint } from './quat';

/**
 * Foot planting and ground IK, the last layer. A foot the clip says is planted is locked where it landed in the world
 * until the clip lifts it, so stride error, lean and terrain never show as a sliding sole.
 */
export interface FeetTuning {
  /** A lock steps to the clip's foot when the clip's foot strays this far from it (a turn on the spot outran the plant). */
  readonly maxSlack: number;
  /** A lock also steps when the leg missed it by more than this on the last tick: the body has moved out of its reach. */
  readonly maxMiss: number;
  /** How long a released foot takes to rejoin the clip's foot. */
  readonly release: Seconds;
  /** How high a foot lifts at the middle of a step back under the clip, and how long the step takes. */
  readonly stepLift: number;
  readonly stepTime: Seconds;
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
  /** The share of its height above the ground a swinging foot keeps when the hips drop under it. */
  readonly swingClear: number;
  /** Feet tilt to the ground's slope by at most this much. */
  readonly maxTilt: number;
  /** The stride warp follows its goal this fast, so a source change never jumps a swinging foot. */
  readonly warpHalflife: Seconds;
  /** An act's feet lock only while its clip's ground speed is within this of the capsule's, m/s. */
  readonly lockGap: number;
}

export const FEET: FeetTuning = {
  maxSlack: 0.25, maxMiss: 0.01, release: 0.12, stepLift: 0.06, stepTime: 0.3, pelvisHalflife: 0.03, pelvisRise: 0.2, pelvisReach: 0.99, pelvisMax: 0.15, pelvisLead: 0.05, swingClear: 0.6, soft: 0.97,
  maxTilt: 0.52, warpHalflife: 0.1, lockGap: 1,
};

/**
 * How the body may hold its feet this tick.
 *   lock   a foot the source plants is pinned to the ground
 *   carry  an act outruns its clip on the ground (a knockback): the feet go with the body, and a planted one slides
 *   air    the body is in the air (a dash's lunge): no foot is planted
 */
export type Hold = 'lock' | 'carry' | 'air';

/**
 * A foot's hold on the ground. A locked foot is pinned at `at` in the world. A foot locks on the tick the source
 * plants it, where it is shown, and lets go when the source lifts it. When the clip's foot strays past slack from the
 * lock, the foot steps: it lets go, lifts, and rejoins the clip's foot over `stepTime` before it may lock again.
 *
 * On letting go, the thigh's and shin's turn from the leg solved to the clip's foot to the leg as it stands at the lock
 * (or where the foot was last shown, when an act carries the feet with the body) becomes `turn`, and fades over
 * `release`, or `stepTime` for a step. It fades in joint space, not as a position offset through IK: a lock can leave the leg nearly straight to a
 * foot well behind the clip's (a turn, a reversal, a blend the lock hid), and near full reach IK bends the knee about
 * twice as fast as the clip does for the same foot motion.
 */
export interface FootLock {
  locked: boolean;
  /** From a slack release until the foot has rejoined the clip: shown lifted, and not planted. */
  stepping: boolean;
  /** World x and z of the lock. */
  readonly at: Float64Array;
  /** The thigh's then the shin's turn away from the leg solved to the clip's foot, as rotation vectors, fading after a release. */
  readonly turn: Float32Array;
  /** Last tick's foot in the character's frame: where a foot carried by the body (a dash) continues from. */
  readonly shown: Float64Array;
  /** Last tick's foot in the world: where a foot caught mid-release locks. */
  readonly seen: Float64Array;
  /** 1 while locked, falling to 0 over `release` (or `stepTime`) after it lets go. */
  blend: number;
  /** How far the leg fell short of the lock on the last tick, metres, on the ground plane. */
  miss: number;
  /**
   * How far the foot has settled into its plant: rising to 1 over `release` while the source plants it and it is not
   * stepping, falling over `release` otherwise, so a landing foot stops dropping with the hips smoothly rather than in
   * one tick.
   */
  plant: number;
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
  /** False until the first tick, which starts the springs at rest on their goals instead of easing in from zero. */
  primed: boolean;
}

export function createFeet(rig: Rig): FeetState {
  const lock = (): FootLock => ({ locked: false, stepping: false, at: new Float64Array(2), turn: new Float32Array(6), shown: new Float64Array(2), seen: new Float64Array(2), blend: 0, plant: 0, miss: 0 });
  const rest = createPose(rig.names.length);
  forward(rig, rig.rest, rest);
  // A standing character's knees point along his forward, +Z.
  const knee = (leg: Leg) => {
    const i = leg.thigh * 4;
    q[0] = -rest.rot[i]!; q[1] = -rest.rot[i + 1]!; q[2] = -rest.rot[i + 2]!; q[3] = rest.rot[i + 3]!;
    rotateVec(q, 0, 0, 0, 1, v3, 0);
    return Float64Array.from(v3);
  };
  return { l: lock(), r: lock(), knee: { l: knee(rig.legs.l), r: knee(rig.legs.r) }, pelvis: 0, pelvisVel: 0, warp: 1, warpVel: 0, primed: false };
}

const v3 = new Float32Array(3);

/**
 * Final world positions of both foot joints and whether each is planted: the source calls it planted, the body is not
 * in the air, and the foot is not stepping. The probe's foot slide reads these. `source` is where the source alone,
 * stride warp included, put the foot before locks, ground and IK: its slide while planted is the stride-matching
 * error the locks are hiding. `locked` is whether the foot is pinned now.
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
  /** Stepping back under the clip's foot after its plant could not hold (FootLock.stepping). */
  readonly stepping: boolean;
}

interface FootOut {
  readonly at: [number, number, number];
  readonly source: [number, number, number];
  planted: boolean;
  locked: boolean;
  stepping: boolean;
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
/** Per foot, the model-space orientation it is shown with: the clip's before lean, tilted to the ground. */
const shownRot = new Float32Array(8);
/** Per foot, the lowest the ankle may go in the character's frame: where its shown sole touches the ground. */
const floor = new Float64Array(2);
/** Per foot, whether it lets go this tick, and from where in the character's frame, x and z. */
const letsGo = new Uint8Array(2);
const from = new Float64Array(4);
const q = new Float32Array(8);

/**
 * Locks, steps, ground, pelvis drop and leg IK. `pre` is the model pose before lean and look. Every sole keeps its
 * orientation, so a leaning body never rolls a planted foot onto its edge, and the lean never sinks a planted foot
 * below its height in `pre`; a swinging foot leans with the body. No foot goes below
 * the height at which its sole, as shown, touches the ground, since a joint-space blend or a decaying offset can carry
 * a clip's foot through the floor. `model` must be current for `pose` on entry. Unless `hold` is `lock`, locks let go
 * and the feet follow the clip. A new lock forms only on clips that allow it (Contact.locks); `keep` lets a lock
 * already held stay while a blend would otherwise drag its foot.
 */
export function applyFeet(
  s: FeetState, rig: Rig, d: AnimDrive, contact: Contact, keep: boolean, warpGoal: number, hold: Hold, ground: Ground,
  pre: ModelPose, pose: Pose, model: ModelPose, below: Uint16Array, t: FeetTuning, dt: Seconds, out: FeetOut,
): void {
  if (!s.primed) s.warp = warpGoal;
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
    const plants = hold === 'lock' && contact[f] > 0.5;
    const holds = plants && contact.locks > 0.5;
    const was = lock.locked;
    if (!plants) {
      // A step under way finishes its own course when the clip lifts the foot, rather than drop its lift in a tick.
      lock.locked = false;
    } else if (was && (!(holds || keep) || Math.hypot(wx - lock.at[0]!, wz - lock.at[1]!) > t.maxSlack || lock.miss > t.maxMiss)) {
      // Still planted, but the plant cannot hold here (past slack, out of the leg's reach, or a clip whose feet move on
      // their own): step.
      lock.locked = false;
      lock.stepping = true;
    } else if (!was && !lock.stepping && holds) {
      // Lock where the foot is shown, so a foot caught mid-release does not jump to the clip's foot.
      lock.at[0] = lock.blend > 0 ? lock.seen[0]! : px + ax * c + az * sn;
      lock.at[1] = lock.blend > 0 ? lock.seen[1]! : pz - ax * sn + az * c;
      lock.locked = true;
    }
    // The lock in the character's frame.
    const lx = lock.at[0]! - px, lz = lock.at[1]! - pz;
    const cx = lx * c - lz * sn, cz = lx * sn + lz * c;
    // A lift lets go where the foot is in the world; an act that outruns its clip carries the foot with the body.
    letsGo[i] = was && !lock.locked ? 1 : 0;
    from[i * 2] = hold === 'lock' ? cx : lock.shown[0]!;
    from[i * 2 + 1] = hold === 'lock' ? cz : lock.shown[1]!;
    let gx: number, gz: number;
    lock.plant = !s.primed && plants ? 1 : Math.max(0, Math.min(1, lock.plant + (plants && !lock.stepping ? dt : -dt) / t.release));
    if (lock.locked) {
      lock.blend = 1;
      gx = cx;
      gz = cz;
    } else {
      lock.blend = Math.max(0, lock.blend - dt / (lock.stepping ? t.stepTime : t.release));
      gx = ax;
      gz = az;
    }
    // The lean never sinks a planted foot below its height from before the lean. It may lift the uphill one, as a body
    // tilting over one foot lifts the other: pinned there, a full lean would pull the hip out of that leg's reach. A
    // swinging foot leans with the body. A step lifts and sets down with no jerk at either end: sin² over its course.
    let gy = ay + Math.max(0, pre.pos[j + 1]! - ay) * smooth(lock.plant) + (lock.stepping ? t.stepLift * Math.sin(Math.PI * lock.blend) ** 2 : 0);
    if (lock.stepping && lock.blend <= 0) {
      // The step has landed on the clip's foot: it holds from here, on this tick, if the clip lets it.
      lock.stepping = false;
      lock.locked = holds;
      lock.at[0] = px + gx * c + gz * sn;
      lock.at[1] = pz - gx * sn + gz * c;
    }
    const g = ground.ground(px + gx * c + gz * sn, pz - gx * sn + gz * c, py + gy + 0.6);
    let wnx = 0, ny = 1, wnz = 0;
    if (g) {
      // Clips assume flat ground at the capsule's base: the terrain under this foot lifts or drops it.
      gy += g.y - py;
      [wnx, ny, wnz] = g.normal;
    }
    // The sole keeps the clip's orientation from before lean, turned toward the ground's normal by at most maxTilt, and
    // stands on the ground's plane tilted that far: a steeper face counts as that slope. A normal with no slope to
    // read (a ray that started inside a collider answers with a zero one) counts as flat.
    const nx = wnx * c - wnz * sn, nz = wnx * sn + wnz * c;
    const al = Math.hypot(nz, nx);
    const tilt = al > 1e-6 ? Math.min(Math.acos(Math.max(-1, Math.min(1, ny))), t.maxTilt) : 0;
    if (tilt > 0) axisAngle(nz / al, 0, -nx / al, tilt, q, 0);
    else q.set([0, 0, 0, 1], 0);
    mulQuat(q, 0, pre.rot, leg.foot * 4, shownRot, i * 4);
    const across = tilt > 0 ? Math.sin(tilt) / al : 0;
    floor[i] = (g ? g.y - py : 0) + clearance(leg, shownRot, i * 4, nx * across, Math.cos(tilt), nz * across);
    goal[i * 3] = gx;
    goal[i * 3 + 1] = Math.max(gy, floor[i]!);
    goal[i * 3 + 2] = gz;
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
    need = Math.max(need, Math.max(0, drop) * (hold === 'air' ? 0 : contact[f]));
  }
  const target = -Math.min(need, t.pelvisMax);
  if (!s.primed) s.pelvis = target;
  s.primed = true;
  [s.pelvis, s.pelvisVel] = spring(s.pelvis, s.pelvisVel, target, target < s.pelvis ? t.pelvisHalflife : t.pelvisRise, dt);
  const hp = rig.hips * 3;
  placeJoint(rig, rig.hips, model.pos[hp]!, model.pos[hp + 1]! + s.pelvis, model.pos[hp + 2]!, pose, model);
  refresh(rig, below, pose, model);
  // A swinging foot belongs to the body: it drops with the hips, so its knee does not fold to hold it up, but it
  // keeps `swingClear` of the height the clip lifts it above its floor, so it never drags over the ground. A planted
  // foot stays put.
  for (let i = 0; i < 2; i += 1) {
    const free = 1 - smooth(s[FEET_KEYS[i]!].plant);
    const y = goal[i * 3 + 1]!, f = floor[i]!;
    goal[i * 3 + 1] = Math.max(y + s.pelvis * free, f + (y - f) * free * t.swingClear);
  }

  for (let i = 0; i < 2; i += 1) {
    const f = FEET_KEYS[i]!, leg = rig.legs[f], lock = s[f];
    rotateVec(model.rot, leg.thigh * 4, s.knee[f][0]!, s.knee[f][1]!, s.knee[f][2]!, v3, 0);
    if (letsGo[i]) {
      // Both solves start from the clip's leg, so `turn` holds only what the lock changed.
      clipLeg.set(pose.rot.subarray(leg.thigh * 4, leg.thigh * 4 + 4), 0);
      clipLeg.set(pose.rot.subarray(leg.shin * 4, leg.shin * 4 + 4), 4);
      at3[0] = from[i * 2]!; at3[1] = goal[i * 3 + 1]!; at3[2] = from[i * 2 + 1]!;
      twoBoneIk(rig, leg, at3, 0, v3, t.soft, pose, model);
      held.set(pose.rot.subarray(leg.thigh * 4, leg.thigh * 4 + 4), 0);
      held.set(pose.rot.subarray(leg.shin * 4, leg.shin * 4 + 4), 4);
      pose.rot.set(clipLeg.subarray(0, 4), leg.thigh * 4);
      pose.rot.set(clipLeg.subarray(4, 8), leg.shin * 4);
      refreshLeg(rig, leg, pose, model);
    }
    twoBoneIk(rig, leg, goal, i * 3, v3, t.soft, pose, model);
    if (letsGo[i]) {
      diffQuat(held, 0, pose.rot, leg.thigh * 4, q, 0);
      logQuat(q, 0, lock.turn, 0);
      diffQuat(held, 4, pose.rot, leg.shin * 4, q, 0);
      logQuat(q, 0, lock.turn, 3);
    }
    if (!lock.locked && lock.blend > 0) {
      const k = smooth(lock.blend), u = lock.turn;
      expQuat(u[0]! * k, u[1]! * k, u[2]! * k, q, 0);
      mulQuat(q, 0, pose.rot, leg.thigh * 4, pose.rot, leg.thigh * 4);
      expQuat(u[3]! * k, u[4]! * k, u[5]! * k, q, 0);
      mulQuat(q, 0, pose.rot, leg.shin * 4, pose.rot, leg.shin * 4);
      refreshLeg(rig, leg, pose, model);
      // Swung in joint space, a straightened leg would sweep its foot through the ground: the ankle stops at its floor.
      if (model.pos[leg.foot * 3 + 1]! < floor[i]!) {
        at3[0] = model.pos[leg.foot * 3]!; at3[1] = floor[i]!; at3[2] = model.pos[leg.foot * 3 + 2]!;
        rotateVec(model.rot, leg.thigh * 4, s.knee[f][0]!, s.knee[f][1]!, s.knee[f][2]!, v3, 0);
        twoBoneIk(rig, leg, at3, 0, v3, t.soft, pose, model);
      }
    }
    orientJoint(rig, leg.foot, shownRot, i * 4, pose, model);

    const j = leg.foot * 3, o = out[f];
    const x = model.pos[j]!, y = model.pos[j + 1]!, z = model.pos[j + 2]!;
    o.at[0] = px + x * c + z * sn;
    o.at[1] = py + y;
    o.at[2] = pz - x * sn + z * c;
    lock.shown[0] = x;
    lock.shown[1] = z;
    lock.seen[0] = o.at[0];
    lock.seen[1] = o.at[2];
    s[f].miss = s[f].locked ? Math.hypot(x - goal[i * 3]!, z - goal[i * 3 + 2]!) : 0;
    o.planted = hold !== 'air' && contact[f] > 0.5 && !s[f].stepping;
    o.locked = s[f].locked;
    o.stepping = s[f].stepping;
  }
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/**
 * How high above the ground under it the ankle must be for no point of the sole to go below the ground's plane, with
 * the foot at model orientation `rot` and the plane's unit normal (nx, ny, nz), ny > 0, in the character's frame. A
 * rig without a sole stands on its rest ankle height.
 */
function clearance(leg: Leg, rot: Float32Array, ri: number, nx: number, ny: number, nz: number): number {
  const sole = leg.sole;
  if (!sole) return leg.ankle;
  // The normal in the foot's own frame, so each sole point costs one dot product.
  q[4] = -rot[ri]!; q[5] = -rot[ri + 1]!; q[6] = -rot[ri + 2]!; q[7] = rot[ri + 3]!;
  rotateVec(q, 4, nx, ny, nz, v3, 0);
  const mx = v3[0]!, my = v3[1]!, mz = v3[2]!;
  let lowest = Infinity;
  for (let k = 0; k < sole.length; k += 3) lowest = Math.min(lowest, mx * sole[k]! + my * sole[k + 1]! + mz * sole[k + 2]!);
  return -lowest / ny;
}

const clipLeg = new Float32Array(8);
const held = new Float32Array(8);
const at3 = new Float64Array(3);
const LEG3 = new Uint16Array(3);

function refreshLeg(rig: Rig, leg: Leg, pose: Pose, model: ModelPose): void {
  LEG3[0] = leg.thigh; LEG3[1] = leg.shin; LEG3[2] = leg.foot;
  refresh(rig, LEG3, pose, model);
}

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
