import type { Radians, Seconds, Vec2, Vec3 } from './math';
import type { InputFrame } from './input';
import type { Sweep } from './physics';

/**
 * The spring-arm camera. It runs in the fixed tick, not the render loop, so "a wall never comes between" is a unit
 * test against a wall, and camera-relative movement reads a yaw that does not depend on the display's frame rate.
 * The renderer only interpolates between the last two views.
 *
 * Framing from the owner's clip: low and close behind, about shoulder height, looking slightly down, the hero in the
 * lower middle third of a 60%-wide view (about 1.3:1).
 */
export interface CameraTuning {
  /** Pivot above the capsule base, as a fraction of the hero's height: the shoulder. */
  readonly pivot: number;
  readonly arm: number;
  readonly pitch: Radians;
  readonly fovY: Radians;
  /** The look point sits this far above the pivot, so the hero lands in the lower third. */
  readonly frame: number;
  readonly follow: { readonly xz: Seconds; readonly y: Seconds };
  readonly ahead: { readonly time: Seconds; readonly max: number; readonly halflife: Seconds };
  readonly recentre: { readonly after: Seconds; readonly minSpeed: number; readonly halflife: Seconds; readonly ignoreBeyond: Radians };
  readonly orbit: { readonly rate: number; readonly halflife: Seconds };
  readonly collide: { readonly radius: number; readonly margin: number; readonly minArm: number; readonly outHalflife: Seconds };
}

export const CAMERA: CameraTuning = {
  pivot: 0.82,
  arm: 3.1,
  pitch: -0.17,
  fovY: 0.96,
  frame: 0.35,
  follow: { xz: 0.05, y: 0.16 },
  ahead: { time: 0.3, max: 1.4, halflife: 0.35 },
  recentre: { after: 0.8, minSpeed: 2.5, halflife: 0.6, ignoreBeyond: 2.4 },
  orbit: { rate: 2.6, halflife: 0.08 },
  collide: { radius: 0.22, margin: 0.08, minArm: 0.6, outHalflife: 0.3 },
};

export interface CameraRig {
  readonly yaw: Radians;
  readonly yawVel: number;
  readonly orbitVel: number;
  readonly pivot: Vec3;
  readonly pivotVel: Vec3;
  readonly ahead: Vec2;
  readonly aheadVel: Vec2;
  /** The arm's length now, after collision. */
  readonly arm: number;
  readonly armVel: number;
  readonly sinceOrbit: Seconds;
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

export function initCamera(s: CameraSubject, t: CameraTuning): CameraRig {
  throw new Error('not implemented');
}

export function stepCamera(rig: CameraRig, s: CameraSubject, input: InputFrame, sweep: Sweep, t: CameraTuning, dt: Seconds): CameraRig {
  // P = s.pos + up * pivot * height
  // pivot: spring toward P per axis; xz with follow.xz, y with follow.y (slower, so hills and steps do not bob).
  // ahead: spring toward clampLength(s.vel.xz * ahead.time, ahead.max). It shifts both eye and target, so the view
  //        slides toward where he runs and he drifts back from centre, without the camera turning.
  // yaw:
  //   o = (held r ? 1 : 0) - (held l ? 1 : 0) + input.look
  //   orbitVel springs toward o * orbit.rate; yaw += orbitVel * dt; sinceOrbit = 0 while |o| > 0.1
  //   recentre when sinceOrbit > recentre.after and speed > recentre.minSpeed and
  //     |wrap(heading - yaw)| < recentre.ignoreBeyond: yaw springs toward the movement heading with
  //     halflife recentre.halflife * run / speed, so a faster run swings in sooner.
  //     Running at the camera (beyond ignoreBeyond) never recentres: the camera does not whip round him.
  //   select pressed: yaw springs to facing with a 0.1 s halflife.
  // arm (collision):
  //   dir = unit vector from yaw and pitch, pointing from the camera to the pivot
  //   want = pivot + ahead - dir * arm
  //   hit = sweep(P, want, collide.radius)        from the hero's own shoulder, so nothing between him and the lens hides
  //   allowed = hit === null ? arm : max(collide.minArm, hit * |want - P| - collide.margin)
  //   allowed < rig.arm  → rig.arm = allowed, armVel = 0     in at once: no frame ever has a wall in between
  //   otherwise           → spring rig.arm toward allowed with collide.outHalflife: out gently, so the view never pumps
  throw new Error('not implemented');
}

/** eye = pivot + ahead - dir * arm; target = pivot + ahead + up * frame. */
export function viewOf(rig: CameraRig, t: CameraTuning): CameraView {
  throw new Error('not implemented');
}
