import type { Radians, Seconds, Vec3 } from '../math';
import { CAMERA, initCamera, stepCamera, viewOf, type CameraControl, type CameraRig, type CameraSubject, type CameraTuning, type CameraView } from '../camera';
import type { Sweep } from '../physics';
import type { ActorId } from './actor';
import type { FocusMode, KillcamBy } from './time';

export type LensMode =
  | { readonly kind: 'follow' }
  | { readonly kind: 'shoulder' }
  | { readonly kind: 'killcam'; readonly by: KillcamBy; readonly victim: ActorId; readonly phase: 'ride' | 'orbit' }
  /** The finisher's kill cam: it orbits the pair from `yaw`, the look's yaw now. */
  | { readonly kind: 'finisher'; readonly yaw: Radians }
  | { readonly kind: 'lastStand' };

export interface LensTuning {
  readonly modes: { readonly [K in LensMode['kind']]: { readonly arm: number; readonly shoulder: number; readonly lead: number; readonly fovY: Radians; readonly halflife: Seconds } };
  readonly base: CameraTuning;
}

export const LENS: LensTuning = {
  modes: {
    follow: { arm: 4.6, shoulder: 0.55, lead: 1, fovY: 0.96, halflife: 0.12 },
    shoulder: { arm: 2.2, shoulder: 0.6, lead: 0, fovY: 0.72, halflife: 0.12 },
    killcam: { arm: 1.2, shoulder: 0, lead: 0, fovY: 0.6, halflife: 0.12 },
    finisher: { arm: 2.6, shoulder: 0, lead: 0, fovY: 0.62, halflife: 0.12 },
    lastStand: { arm: 1.6, shoulder: 0.3, lead: 0, fovY: 0.8, halflife: 0.12 },
  },
  base: CAMERA,
};

export interface LensIn {
  readonly hero: { readonly pos: Vec3; readonly vel: Vec3; readonly facing: Radians; readonly height: number };
  /** The hero brain's aim this tick: the camera's yaw and pitch while aiming. */
  readonly aim: { readonly yaw: Radians; readonly pitch: Radians } | null;
  readonly aiming: boolean;
  readonly focus: FocusMode;
  /** The followed projectile's position and velocity, while a kill cam rides it. */
  readonly projectile: Vec3 | null;
  readonly projectileVel?: Vec3 | null;
  readonly victim: Vec3 | null;
  /** The finisher's pair, Laxman and his demon at their feet, and whether the cut's hold is on; null otherwise. */
  readonly pair?: { readonly hero: Vec3; readonly victim: Vec3; readonly hold: boolean } | null;
}

export interface LensState {
  readonly rig: CameraRig;
  readonly mode: LensMode;
  readonly eased: { readonly arm: number; readonly shoulder: number; readonly lead: number; readonly fovY: Radians };
}

/** How fast the kill cam's orbit turns round the victim, radians per real second. */
const ORBIT_RATE = 0.55;
/** The kill cam rides this far above the arrow, looking a little down along it. */
const RIDE_PITCH: Radians = -0.12;
/**
 * And this far round from straight behind it: it sees the arrow and its trail from the side with the victim ahead in
 * frame, and at the loose it sits off the bow arm, not behind it.
 */
const RIDE_SIDE: Radians = 0.35;
const LAST_STAND_PITCH: Radians = -0.5;
/**
 * The finisher's camera: it pivots on the pair's chests at PAIR_CHEST m, starts PAIR_SIDE round from behind Laxman to
 * his sword side, looks up from PAIR_PITCH below eye level, and orbits PAIR_ORBIT over PAIR_ORBIT_S real seconds.
 */
const PAIR_CHEST = 1.2;
const PAIR_SIDE: Radians = (70 * Math.PI) / 180;
const PAIR_PITCH: Radians = (10 * Math.PI) / 180;
const PAIR_ORBIT: Radians = (35 * Math.PI) / 180;
const PAIR_ORBIT_S: Seconds = 2;

/** The mode the focus state and the hero ask for, in that priority: kill cam, last stand, shoulder, follow. */
function modeOf(i: LensIn, s: LensState, realDt: Seconds): LensMode {
  const f = i.focus;
  if (f.kind === 'killcam' && 'instance' in f.by && i.pair) {
    if (s.mode.kind !== 'finisher') return { kind: 'finisher', yaw: Math.atan2(i.pair.victim[0] - i.pair.hero[0], i.pair.victim[2] - i.pair.hero[2]) + PAIR_SIDE };
    return { kind: 'finisher', yaw: s.mode.yaw + (i.pair.hold ? 0 : (PAIR_ORBIT / PAIR_ORBIT_S) * realDt) };
  }
  if (f.kind === 'killcam') return { kind: 'killcam', by: f.by, victim: f.victim, phase: i.projectile !== null ? 'ride' : 'orbit' };
  if (f.kind === 'lastStand') return { kind: 'lastStand' };
  if (i.aiming) return { kind: 'shoulder' };
  return { kind: 'follow' };
}

/**
 * The camera, one real tick. The mode picks the arm, shoulder, look-ahead and field of view the eased shape springs
 * toward on its own halflife, so tightening never pops; the spring arm (camera.ts) does the rest. Shoulder
 * takes the brain's aim exactly, so the crosshair has no lag. The kill cam rides the arrow with the pivot on it, then
 * orbits the victim.
 */
export function stepLens(s: LensState, i: LensIn, sweep: Sweep, t: LensTuning, realDt: Seconds): LensState {
  const mode = modeOf(i, s, realDt);
  const m = t.modes[mode.kind];
  const ease = (x: number, goal: number) => x + (goal - x) * (1 - Math.exp((-Math.LN2 * realDt) / m.halflife));
  const eased = { arm: ease(s.eased.arm, m.arm), shoulder: ease(s.eased.shoulder, m.shoulder), lead: ease(s.eased.lead, m.lead), fovY: ease(s.eased.fovY, m.fovY) };

  let subject: CameraSubject = { pos: i.hero.pos, vel: i.hero.vel, facing: i.hero.facing, height: i.hero.height };
  let control: CameraControl = { look: i.aim };
  if (mode.kind === 'killcam' && mode.phase === 'ride' && i.projectile !== null) {
    const v = i.projectileVel ?? [0, 0, 1];
    subject = { pos: [i.projectile[0], i.projectile[1] - t.base.pivot, i.projectile[2]], vel: [0, 0, 0], facing: 0, height: 1 };
    control = { look: { yaw: Math.atan2(v[0], v[2]) + RIDE_SIDE, pitch: RIDE_PITCH }, snap: true };
  } else if (mode.kind === 'killcam' && i.victim !== null) {
    subject = { pos: i.victim, vel: [0, 0, 0], facing: 0, height: 1.5 };
    control = { look: { yaw: s.rig.yaw + ORBIT_RATE * realDt, pitch: -0.2 } };
  } else if (mode.kind === 'finisher' && i.pair) {
    const [a, b] = [i.pair.hero, i.pair.victim];
    const h = PAIR_CHEST / t.base.pivot;
    subject = { pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], vel: [0, 0, 0], facing: 0, height: h };
    control = { look: { yaw: mode.yaw, pitch: PAIR_PITCH } };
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
