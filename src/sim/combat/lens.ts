import type { Radians, Seconds, Vec3 } from '../math';
import type { CameraRig, CameraTuning } from '../camera';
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
  readonly blend: { readonly arm: number; readonly shoulder: number; readonly fovY: Radians };
}

export function stepLens(s: LensState, i: LensIn, sweep: Sweep, t: LensTuning, realDt: Seconds): LensState {
  throw new Error('not implemented: P1');
}
