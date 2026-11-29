import type { Radians, Seconds, Vec3 } from '../math';
import { CAMERA, type CameraRig, type CameraTuning } from '../camera';
import type { Sweep } from '../physics';
import type { ActorId } from './actor';
import type { FocusMode } from './time';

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

export const LENS: LensTuning = {
  modes: {
    follow: { arm: 4.6, shoulder: 0, fovY: 0.96, halflife: 0.12 },
    shoulder: { arm: 2.2, shoulder: 0.45, fovY: 0.72, halflife: 0.12 },
    cover: { arm: 2.8, shoulder: 0.45, fovY: 0.85, halflife: 0.12 },
    killcam: { arm: 1.2, shoulder: 0, fovY: 0.6, halflife: 0.12 },
    lastStand: { arm: 1.6, shoulder: 0.3, fovY: 0.8, halflife: 0.12 },
  },
  base: CAMERA,
};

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
  /** The current eased arm, shoulder and fovY. */
  readonly eased: { readonly arm: number; readonly shoulder: number; readonly fovY: Radians };
}

export function stepLens(s: LensState, i: LensIn, sweep: Sweep, t: LensTuning, realDt: Seconds): LensState {
  throw new Error('not implemented: P1');
}
