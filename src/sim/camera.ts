import { spring, springAngle, wrapAngle, type Radians, type Seconds, type Vec2, type Vec3 } from './math';
import { hasVerb, type InputFrame } from './input';
import type { Sweep } from './physics';

/**
 * The spring-arm camera. It runs in the fixed tick, not the render loop, so "a wall never comes between" is a unit
 * test against a wall, and camera-relative movement reads a yaw that does not depend on the display's frame rate.
 * The renderer only interpolates between the last two views.
 *
 * Framing from the owner's clip: low and close behind, a little above his head, looking down, the hero in the lower
 * middle of a 60%-wide view (about 1.3:1).
 *
 * Yaw is the way the camera looks. Positive yaw turns left (math.ts), so R, which turns the view right, lowers it.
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
  readonly orbit: { readonly rate: number; readonly halflife: Seconds };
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
  orbit: { rate: 2.6, halflife: 0.08 },
  collide: { radius: 0.22, margin: 0.08, outHalflife: 0.3 },
};

export interface CameraRig {
  readonly yaw: Radians;
  readonly yawVel: number;
  readonly orbitVel: number;
  /** The smoothed pivot the view follows. */
  readonly pivot: Vec3;
  readonly pivotVel: Vec3;
  /** The hero's shoulder this tick, unsmoothed: the arm is swept from here. */
  readonly shoulder: Vec3;
  readonly ahead: Vec2;
  readonly aheadVel: Vec2;
  /** How much of the way from the shoulder to the wanted eye is clear, 0..1, after collision. */
  readonly reach: number;
  readonly reachVel: number;
  readonly sinceOrbit: Seconds;
  /** Where Select asked the camera to swing to, until it gets there or the player orbits. */
  readonly snap: Radians | null;
}

export interface CameraSubject {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly facing: Radians;
  readonly height: number;
}

export interface CameraView {
  readonly eye: Vec3;
  readonly target: Vec3;
  readonly fovY: Radians;
}

const SNAP_HALFLIFE: Seconds = 0.08;
const SNAP_DONE: Radians = 0.02;
/** How fast a swing the camera was making settles once nothing drives it. */
const COAST_HALFLIFE: Seconds = 0.1;

export function initCamera(s: CameraSubject, t: CameraTuning): CameraRig {
  const shoulder = shoulderOf(s, t);
  return {
    yaw: s.facing,
    yawVel: 0,
    orbitVel: 0,
    pivot: shoulder,
    pivotVel: [0, 0, 0],
    shoulder,
    ahead: [0, 0],
    aheadVel: [0, 0],
    reach: 1,
    reachVel: 0,
    sinceOrbit: Infinity,
    snap: null,
  };
}

export function stepCamera(rig: CameraRig, s: CameraSubject, input: InputFrame, sweep: Sweep, t: CameraTuning, dt: Seconds): CameraRig {
  const shoulder = shoulderOf(s, t);

  // Pivot: y follows slower than x and z, so hills and steps do not bob the view.
  const [px, pvx] = spring(rig.pivot[0], rig.pivotVel[0], shoulder[0], t.follow.xz, dt);
  const [py, pvy] = spring(rig.pivot[1], rig.pivotVel[1], shoulder[1], t.follow.y, dt);
  const [pz, pvz] = spring(rig.pivot[2], rig.pivotVel[2], shoulder[2], t.follow.xz, dt);

  // Yaw: the player's orbit first, then Select's snap or the auto-recentre, else the last swing coasts out.
  const o = (hasVerb(input.held, 'orbitLeft') ? 1 : 0) - (hasVerb(input.held, 'orbitRight') ? 1 : 0) - input.look;
  const orbiting = Math.abs(o) > 0.1;
  const orbitVel = rig.orbitVel + (o * t.orbit.rate - rig.orbitVel) * (1 - Math.exp((-Math.LN2 * dt) / t.orbit.halflife));
  let yaw = wrapAngle(rig.yaw + orbitVel * dt);
  let yawVel = rig.yawVel;
  const sinceOrbit = orbiting ? 0 : rig.sinceOrbit + dt;
  let snap = orbiting ? null : hasVerb(input.pressed, 'recentre') ? s.facing : rig.snap;

  const speed = Math.hypot(s.vel[0], s.vel[2]);
  const heading = Math.atan2(s.vel[0], s.vel[2]);
  if (snap !== null) {
    [yaw, yawVel] = springAngle(yaw, yawVel, snap, SNAP_HALFLIFE, dt);
    if (Math.abs(wrapAngle(snap - yaw)) < SNAP_DONE) snap = null;
  } else if (sinceOrbit > t.recentre.after && speed > t.recentre.minSpeed && Math.abs(wrapAngle(heading - yaw)) < t.recentre.ignoreBeyond) {
    [yaw, yawVel] = springAngle(yaw, yawVel, heading, (t.recentre.halflife * t.recentre.atSpeed) / speed, dt);
  } else {
    // Aiming the spring where the swing would carry it leaves it nothing to correct, so it glides to a stop.
    [yaw, yawVel] = springAngle(yaw, yawVel, yaw + (yawVel * COAST_HALFLIFE) / (2 * Math.LN2), COAST_HALFLIFE, dt);
  }

  // Ahead: the sideways part of his velocity, seen from the camera, leads the view.
  const rx = -Math.cos(yaw), rz = Math.sin(yaw);
  const across = Math.max(-t.ahead.max, Math.min(t.ahead.max, (s.vel[0] * rx + s.vel[2] * rz) * t.ahead.time));
  const [ax, avx] = spring(rig.ahead[0], rig.aheadVel[0], rx * across, t.ahead.halflife, dt);
  const [az, avz] = spring(rig.ahead[1], rig.aheadVel[1], rz * across, t.ahead.halflife, dt);

  const next = { ...rig, yaw, yawVel, orbitVel, pivot: [px, py, pz] as Vec3, pivotVel: [pvx, pvy, pvz] as Vec3, shoulder, ahead: [ax, az] as Vec2, aheadVel: [avx, avz] as Vec2, sinceOrbit, snap };

  // Collision: sweep from his own shoulder to the eye we want. In at once when something is in the way, so no tick
  // ever has a wall between him and the lens; out gently, so the view never pumps.
  const want = wantedEye(next, t);
  const len = Math.hypot(want[0] - shoulder[0], want[1] - shoulder[1], want[2] - shoulder[2]);
  const hit = sweep.sweep(shoulder, want, t.collide.radius);
  const allowed = hit === null || len === 0 ? 1 : Math.max(0, (hit * len - t.collide.margin) / len);
  const [reach, reachVel] = allowed < rig.reach ? [allowed, 0] : spring(rig.reach, rig.reachVel, allowed, t.collide.outHalflife, dt);
  return { ...next, reach: Math.min(reach, allowed), reachVel };
}

/**
 * eye = shoulder + (wanted eye - shoulder) * reach. The view looks where the full arm would, from the wanted eye to
 * pivot + ahead + up * frame, and the target is an arm's length along that line from the eye, so an arm pulled all
 * the way in still has a direction to look.
 */
export function viewOf(rig: CameraRig, t: CameraTuning): CameraView {
  const want = wantedEye(rig, t);
  const k = rig.reach, sh = rig.shoulder;
  const eye: Vec3 = [sh[0] + (want[0] - sh[0]) * k, sh[1] + (want[1] - sh[1]) * k, sh[2] + (want[2] - sh[2]) * k];
  const look = [rig.pivot[0] + rig.ahead[0] - want[0], rig.pivot[1] + t.frame - want[1], rig.pivot[2] + rig.ahead[1] - want[2]];
  const n = t.arm / Math.hypot(look[0]!, look[1]!, look[2]!);
  return { eye, target: [eye[0] + look[0]! * n, eye[1] + look[1]! * n, eye[2] + look[2]! * n], fovY: t.fovY };
}

function shoulderOf(s: CameraSubject, t: CameraTuning): Vec3 {
  return [s.pos[0], s.pos[1] + t.pivot * s.height, s.pos[2]];
}

/** pivot + ahead - dir * arm, where dir points from the camera to the pivot along the yaw, tilted down by the pitch. */
function wantedEye(rig: CameraRig, t: CameraTuning): Vec3 {
  const c = Math.cos(t.pitch);
  return [
    rig.pivot[0] + rig.ahead[0] - c * Math.sin(rig.yaw) * t.arm,
    rig.pivot[1] - Math.sin(t.pitch) * t.arm,
    rig.pivot[2] + rig.ahead[1] - c * Math.cos(rig.yaw) * t.arm,
  ];
}
