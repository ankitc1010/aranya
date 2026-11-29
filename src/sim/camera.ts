import { spring, springAngle, wrapAngle, type Radians, type Seconds, type Vec2, type Vec3 } from './math';
import type { Sweep } from './physics';

/**
 * The spring-arm camera. It runs in the fixed tick, not the render loop, so "a wall never comes between" is a unit
 * test against a wall, and camera-relative movement reads a yaw that does not depend on the display's frame rate.
 * The renderer only interpolates between the last two views.
 *
 * Framing from the owner's clip: low and close behind, a little above his head, looking down, the hero in the lower
 * part of the view.
 *
 * Yaw is the way the camera looks. Positive yaw turns left (math.ts), so a drag to the right lowers it. Pitch is the
 * view's angle above the horizontal: at rest the tuning's, looking down at him; the player's look drag moves it.
 */
export interface CameraTuning {
  /** Pivot above the capsule base, as a fraction of the hero's height: the shoulder. */
  readonly pivot: number;
  readonly arm: number;
  /** The arm's angle below the horizontal, negative: the camera sits above the pivot and looks down. */
  readonly pitch: Radians;
  readonly fovY: Radians;
  /** The look point sits this far above the pivot, which sets where the hero lands in the frame. */
  readonly frame: number;
  readonly follow: { readonly xz: Seconds; readonly y: Seconds };
  /** Sideways look-ahead: the view slides toward where he runs across it. Running into the screen needs none. */
  readonly ahead: { readonly time: Seconds; readonly max: number; readonly halflife: Seconds };
  /** `halflife` applies at `atSpeed`; a faster run swings in sooner. */
  readonly recentre: { readonly after: Seconds; readonly minSpeed: number; readonly halflife: Seconds; readonly atSpeed: number; readonly ignoreBeyond: Radians };
  readonly collide: { readonly radius: number; readonly margin: number; readonly outHalflife: Seconds };
}

/**
 * Arm, pitch and look point put a standing Ram's feet 78% of the way down the view, his head at 43% and the horizon
 * at 26%: the composition of the owner's frames (docs/ref/amiko, feet near 76%, horizon near 28%), with the hero at
 * 35% of the view height rather than Amiko's 20%, because the view is 390 px tall on a phone. The camera test pins it.
 */
export const CAMERA: CameraTuning = {
  pivot: 0.82,
  arm: 4.6,
  pitch: -0.24,
  fovY: 0.96,
  frame: 0,
  follow: { xz: 0.05, y: 0.16 },
  ahead: { time: 0.3, max: 1.4, halflife: 0.35 },
  recentre: { after: 0.8, minSpeed: 2.5, halflife: 0.35, atSpeed: 5.6, ignoreBeyond: 2.4 },
  collide: { radius: 0.22, margin: 0.08, outHalflife: 0.3 },
};

export interface CameraRig {
  readonly yaw: Radians;
  readonly yawVel: number;
  /** The view's pitch: the tuning's at rest, wherever the player last steered it otherwise. */
  readonly pitch: Radians;
  /** The smoothed pivot the view follows. */
  readonly pivot: Vec3;
  readonly pivotVel: Vec3;
  /** The subject's shoulder this tick, unsmoothed: the arm is swept from here. */
  readonly shoulder: Vec3;
  readonly ahead: Vec2;
  readonly aheadVel: Vec2;
  /** How much of the way from the shoulder to the wanted eye is clear, 0..1, after collision. */
  readonly reach: number;
  readonly reachVel: number;
  /** Seconds since the player last steered the view: the recentre waits `recentre.after` of them. */
  readonly sinceLook: Seconds;
}

export interface CameraSubject {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly facing: Radians;
  readonly height: number;
}

/** What steers the arm this tick: the view the player set (a drag, the pad or the aim), or null to let it follow. */
export interface CameraControl {
  readonly look: { readonly yaw: Radians; readonly pitch: Radians } | null;
  /** The pivot sits exactly on the subject, with no follow spring: a camera riding an arrow cannot lag it. */
  readonly snap?: boolean;
}

/** The lens's eased shape: the arm's length, the shoulder offset to the view's right, the share of the sideways look-ahead, and the field of view. */
export interface CameraShape {
  readonly arm: number;
  readonly shoulder: number;
  readonly lead: number;
  readonly fovY: Radians;
}

export interface CameraView {
  readonly eye: Vec3;
  readonly target: Vec3;
  readonly fovY: Radians;
}

/** How fast a swing the camera was making settles once nothing drives it. */
const COAST_HALFLIFE: Seconds = 0.1;
/** The steepest the view may pitch down or up. */
const PITCH_LIMIT: readonly [Radians, Radians] = [-1.2, 0.9];

export const shapeOf = (t: CameraTuning): CameraShape => ({ arm: t.arm, shoulder: 0, lead: 1, fovY: t.fovY });

export function initCamera(s: CameraSubject, t: CameraTuning): CameraRig {
  const shoulder = shoulderOf(s, t);
  return {
    yaw: s.facing,
    yawVel: 0,
    pitch: t.pitch,
    pivot: shoulder,
    pivotVel: [0, 0, 0],
    shoulder,
    ahead: [0, 0],
    aheadVel: [0, 0],
    reach: 1,
    reachVel: 0,
    sinceLook: Infinity,
  };
}

export function stepCamera(rig: CameraRig, s: CameraSubject, c: CameraControl, sweep: Sweep, t: CameraTuning, shape: CameraShape, dt: Seconds): CameraRig {
  const shoulder = shoulderOf(s, t);

  // Pivot: y follows slower than x and z, so hills and steps do not bob the view.
  const [px, pvx] = c.snap ? [shoulder[0], 0] : spring(rig.pivot[0], rig.pivotVel[0], shoulder[0], t.follow.xz, dt);
  const [py, pvy] = c.snap ? [shoulder[1], 0] : spring(rig.pivot[1], rig.pivotVel[1], shoulder[1], t.follow.y, dt);
  const [pz, pvz] = c.snap ? [shoulder[2], 0] : spring(rig.pivot[2], rig.pivotVel[2], shoulder[2], t.follow.xz, dt);

  // Yaw and pitch: where the player put them, else the auto-recentre behind a runner, else the last swing coasts out.
  let yaw = rig.yaw, yawVel = rig.yawVel, pitch = rig.pitch;
  const sinceLook = c.look !== null ? 0 : rig.sinceLook + dt;
  const speed = Math.hypot(s.vel[0], s.vel[2]);
  const heading = Math.atan2(s.vel[0], s.vel[2]);
  if (c.look !== null) {
    yawVel = wrapAngle(c.look.yaw - rig.yaw) / dt;
    yaw = wrapAngle(c.look.yaw);
    pitch = Math.max(PITCH_LIMIT[0], Math.min(PITCH_LIMIT[1], c.look.pitch));
  } else if (sinceLook > t.recentre.after && speed > t.recentre.minSpeed && Math.abs(wrapAngle(heading - yaw)) < t.recentre.ignoreBeyond) {
    [yaw, yawVel] = springAngle(yaw, yawVel, heading, (t.recentre.halflife * t.recentre.atSpeed) / speed, dt);
  } else {
    // Aiming the spring where the swing would carry it leaves it nothing to correct, so it glides to a stop.
    [yaw, yawVel] = springAngle(yaw, yawVel, yaw + (yawVel * COAST_HALFLIFE) / (2 * Math.LN2), COAST_HALFLIFE, dt);
  }

  // Ahead: the sideways part of his velocity, seen from the camera, leads the view by the shape's share.
  const rx = -Math.cos(yaw), rz = Math.sin(yaw);
  const across = shape.lead * Math.max(-t.ahead.max, Math.min(t.ahead.max, (s.vel[0] * rx + s.vel[2] * rz) * t.ahead.time));
  const [ax, avx] = spring(rig.ahead[0], rig.aheadVel[0], rx * across, t.ahead.halflife, dt);
  const [az, avz] = spring(rig.ahead[1], rig.aheadVel[1], rz * across, t.ahead.halflife, dt);

  const next: CameraRig = { ...rig, yaw, yawVel, pitch, pivot: [px, py, pz], pivotVel: [pvx, pvy, pvz], shoulder, ahead: [ax, az], aheadVel: [avx, avz], sinceLook };

  // Collision: sweep from his own shoulder to the eye we want. In at once when something is in the way, so no tick
  // ever has a wall between him and the lens; out gently, so the view never pumps.
  const want = wantedEye(next, shape);
  const len = Math.hypot(want[0] - shoulder[0], want[1] - shoulder[1], want[2] - shoulder[2]);
  const hit = sweep.sweep(shoulder, want, t.collide.radius);
  const allowed = hit === null || len === 0 ? 1 : Math.max(0, (hit * len - t.collide.margin) / len);
  const [reach, reachVel] = allowed < rig.reach ? [allowed, 0] : spring(rig.reach, rig.reachVel, allowed, t.collide.outHalflife, dt);
  return { ...next, reach: Math.min(reach, allowed), reachVel };
}

/**
 * eye = shoulder + (wanted eye - shoulder) * reach. The view looks along its yaw and pitch from the wanted eye through
 * the pivot (plus ahead, the shoulder offset and `frame`), and the target is an arm's length along that line from the
 * eye, so an arm pulled all the way in still has a direction to look.
 */
export function viewOf(rig: CameraRig, t: CameraTuning, shape: CameraShape = shapeOf(t)): CameraView {
  const want = wantedEye(rig, shape);
  const k = rig.reach, sh = rig.shoulder;
  const eye: Vec3 = [sh[0] + (want[0] - sh[0]) * k, sh[1] + (want[1] - sh[1]) * k, sh[2] + (want[2] - sh[2]) * k];
  const c = Math.cos(rig.pitch);
  const look: Vec3 = [Math.sin(rig.yaw) * c, Math.sin(rig.pitch) + t.frame / Math.max(shape.arm, 1e-3), Math.cos(rig.yaw) * c];
  const n = Math.max(shape.arm, 1) / Math.hypot(look[0], look[1], look[2]);
  return { eye, target: [eye[0] + look[0] * n, eye[1] + look[1] * n, eye[2] + look[2] * n], fovY: shape.fovY };
}

function shoulderOf(s: CameraSubject, t: CameraTuning): Vec3 {
  return [s.pos[0], s.pos[1] + t.pivot * s.height, s.pos[2]];
}

/** pivot + ahead + shoulder · right - dir · arm, where dir looks along the yaw and the pitch. */
function wantedEye(rig: CameraRig, shape: CameraShape): Vec3 {
  const c = Math.cos(rig.pitch);
  const rx = -Math.cos(rig.yaw), rz = Math.sin(rig.yaw);
  return [
    rig.pivot[0] + rig.ahead[0] + rx * shape.shoulder - c * Math.sin(rig.yaw) * shape.arm,
    rig.pivot[1] - Math.sin(rig.pitch) * shape.arm,
    rig.pivot[2] + rig.ahead[1] + rz * shape.shoulder - c * Math.cos(rig.yaw) * shape.arm,
  ];
}
