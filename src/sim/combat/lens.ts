import type { Radians, Seconds, Vec3 } from '../math';
import { CAMERA, initCamera, stepCamera, viewOf, type CameraControl, type CameraRig, type CameraSubject, type CameraTuning, type CameraView } from '../camera';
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
  readonly modes: { readonly [K in LensMode['kind']]: { readonly arm: number; readonly shoulder: number; readonly lead: number; readonly fovY: Radians; readonly halflife: Seconds } };
  readonly base: CameraTuning;
}

export const LENS: LensTuning = {
  modes: {
    follow: { arm: 4.6, shoulder: 0.55, lead: 1, fovY: 0.96, halflife: 0.12 },
    shoulder: { arm: 2.2, shoulder: 0.6, lead: 0, fovY: 0.72, halflife: 0.12 },
    cover: { arm: 2.8, shoulder: 0.55, lead: 0, fovY: 0.85, halflife: 0.12 },
    killcam: { arm: 1.2, shoulder: 0, lead: 0, fovY: 0.6, halflife: 0.12 },
    lastStand: { arm: 1.6, shoulder: 0.3, lead: 0, fovY: 0.8, halflife: 0.12 },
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
  /** The followed projectile's position and velocity, while a kill cam rides it. */
  readonly projectile: Vec3 | null;
  readonly projectileVel?: Vec3 | null;
  readonly victim: Vec3 | null;
}

export interface LensState {
  readonly rig: CameraRig;
  readonly mode: LensMode;
  /** The current eased arm, shoulder, lead and fovY. */
  readonly eased: { readonly arm: number; readonly shoulder: number; readonly lead: number; readonly fovY: Radians };
}

/** How fast the kill cam's orbit turns round the victim, radians per real second. */
const ORBIT_RATE = 0.55;
/** The kill cam rides this far above the arrow, looking a little down along it. */
const RIDE_PITCH: Radians = -0.12;
const LAST_STAND_PITCH: Radians = -0.5;

/** The mode the focus state and the hero ask for, in that priority: kill cam, last stand, cover, shoulder, follow. */
function modeOf(i: LensIn, prev: LensMode): LensMode {
  const f = i.focus;
  if (f.kind === 'killcam') return { kind: 'killcam', projectile: f.projectile, victim: f.victim, phase: i.projectile !== null ? 'ride' : 'orbit' };
  if (f.kind === 'lastStand') return { kind: 'lastStand' };
  if (i.cover !== null) return { kind: 'cover', side: i.cover.side };
  if (i.aiming) return { kind: 'shoulder', side: prev.kind === 'cover' ? prev.side : 1 };
  return { kind: 'follow' };
}

/**
 * The camera, one real tick. The mode picks the arm, shoulder, look-ahead and field of view the eased shape springs toward on its
 * own halflife, so tightening never pops; the spring arm (camera.ts) does the rest. Shoulder and cover take the brain's
 * aim exactly, so the crosshair has no lag. The kill cam rides the arrow with the pivot on it, then orbits the victim.
 */
export function stepLens(s: LensState, i: LensIn, sweep: Sweep, t: LensTuning, realDt: Seconds): LensState {
  const mode = modeOf(i, s.mode);
  const m = t.modes[mode.kind];
  const side = mode.kind === 'shoulder' || mode.kind === 'cover' ? mode.side : 1;
  const ease = (x: number, goal: number) => x + (goal - x) * (1 - Math.exp((-Math.LN2 * realDt) / m.halflife));
  const eased = { arm: ease(s.eased.arm, m.arm), shoulder: ease(s.eased.shoulder, side * m.shoulder), lead: ease(s.eased.lead, m.lead), fovY: ease(s.eased.fovY, m.fovY) };

  let subject: CameraSubject = { pos: i.hero.pos, vel: i.hero.vel, facing: i.hero.facing, height: i.hero.height };
  let control: CameraControl = { look: i.aim };
  if (mode.kind === 'killcam' && mode.phase === 'ride' && i.projectile !== null) {
    const v = i.projectileVel ?? [0, 0, 1];
    subject = { pos: [i.projectile[0], i.projectile[1] - t.base.pivot, i.projectile[2]], vel: [0, 0, 0], facing: 0, height: 1 };
    control = { look: { yaw: Math.atan2(v[0], v[2]), pitch: RIDE_PITCH }, snap: true };
  } else if (mode.kind === 'killcam' && i.victim !== null) {
    subject = { pos: i.victim, vel: [0, 0, 0], facing: 0, height: 1.5 };
    control = { look: { yaw: s.rig.yaw + ORBIT_RATE * realDt, pitch: -0.2 } };
  } else if (mode.kind === 'lastStand') {
    control = { look: i.aim ?? { yaw: s.rig.yaw, pitch: LAST_STAND_PITCH } };
  }
  const rig = stepCamera(s.rig, subject, control, sweep, t.base, eased, realDt);
  return { rig, mode, eased };
}

export function initLens(subject: CameraSubject, t: LensTuning = LENS): LensState {
  const f = t.modes.follow;
  return { rig: initCamera(subject, t.base), mode: { kind: 'follow' }, eased: { arm: f.arm, shoulder: f.shoulder, lead: f.lead, fovY: f.fovY } };
}

/** The view the renderer draws and the aim reads. */
export function lensView(s: LensState, t: LensTuning = LENS): CameraView {
  return viewOf(s.rig, t.base, s.eased);
}
