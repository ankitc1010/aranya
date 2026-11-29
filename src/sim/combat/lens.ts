import type { Radians, Seconds, Vec3 } from '../math';
import type { CameraRig, CameraTuning } from '../camera';
import type { Sweep } from '../physics';
import type { ActorId } from './actor';
import type { FocusMode } from './time';

/**
 * The combat camera: the slice's spring arm (sim/camera.ts) with modes. It runs in the tick on real dt, so slow
 * motion never makes the view sluggish. In `shoulder` the camera's yaw and pitch are the hero brain's aim, applied on
 * the same tick, so the crosshair answers the drag with no lag; the arm tightens, the pivot moves over his right
 * shoulder and the field of view narrows, each on its own spring.
 *
 *   mode       arm    shoulder   fov    entered by
 *   follow     4.6    0          0.96   default: auto-recentre and drag look, as the slice
 *   shoulder   2.2    0.45 R     0.72   Aim held, or the upper track drawing
 *   cover      2.8    edge side  0.85   in cover; the shoulder swaps to the side he peeks
 *   killcam    1.2    -          0.6    focus mode killcam: rides behind the projectile, then orbits the victim
 *   lastStand  1.6    0.3 R      0.8    focus mode lastStand: low, over him on the ground
 */

export type LensMode =
  | { readonly kind: 'follow' }
  | { readonly kind: 'shoulder'; readonly side: 1 | -1 }
  | { readonly kind: 'cover'; readonly side: 1 | -1 }
  | { readonly kind: 'killcam'; readonly projectile: number; readonly victim: ActorId; readonly phase: 'ride' | 'orbit' }
  | { readonly kind: 'lastStand' };

export interface LensTuning {
  readonly modes: { readonly [K in LensMode['kind']]: { readonly arm: number; readonly shoulder: number; readonly fovY: Radians; readonly halflife: Seconds } };
  readonly base: CameraTuning;
}

export interface LensIn {
  readonly hero: { readonly pos: Vec3; readonly vel: Vec3; readonly facing: Radians; readonly height: number };
  /** The hero brain's aim this tick: the camera's yaw and pitch while aiming. */
  readonly aim: { readonly yaw: Radians; readonly pitch: Radians } | null;
  readonly aiming: boolean;
  readonly cover: { readonly side: 1 | -1 } | null;
  readonly focus: FocusMode;
  /** The followed projectile's position, while a kill cam rides it. */
  readonly projectile: Vec3 | null;
  readonly victim: Vec3 | null;
}

export interface LensState {
  readonly rig: CameraRig;
  readonly mode: LensMode;
  /** Each mode's blend weight, eased: the arm, shoulder and fov are the weighted sum. */
  readonly blend: { readonly arm: number; readonly shoulder: number; readonly fovY: Radians };
}

export function stepLens(s: LensState, i: LensIn, sweep: Sweep, t: LensTuning, realDt: Seconds): LensState {
  void s;
  void i;
  void sweep;
  void t;
  void realDt;
  throw new Error('not implemented: P1');
}
