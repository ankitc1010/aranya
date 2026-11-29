import { wrapAngle } from '../math';
import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { ActorId, HurtZone } from './actor';
import type { ControlSettings, LookInput } from './controls';
import { bowPoint, LOFT, type PlacedHurtbox } from './resolve';
import type { CombatSpace } from './space';

export interface AimView {
  readonly yaw: Radians;
  readonly pitch: Radians;
  readonly eye: Vec3;
  /** The view's vertical field of view. */
  readonly fovY: Radians;
}

/**
 * What the next arrow may fly at. `actor` is a hostile Ram can see; `prop` is a mechanic's look point (a training
 * post), which an arrow takes only when the crosshair is on it and no hostile is in sight.
 */
export interface AimTarget {
  readonly id: ActorId;
  readonly kind: 'actor' | 'prop';
  /** The middle of its largest torso hurtbox, and of its head's (the torso's when it has none), now. */
  readonly chest: Vec3;
  readonly head: Vec3;
  /** Ground distance from Ram. */
  readonly dist: number;
  /** Yaw and pitch from the crosshair to the chest, radians, positive left and up. */
  readonly off: Vec2;
}

/** Ram sees a hostile this far away. */
export const SIGHT_RANGE = 60;
/** The next arrow moves to a nearer hostile only once it is this much nearer than the one it is on, so two demons side by side do not trade it every tick. */
export const SWITCH = 0.5;
/** The sight line is the arrow's own arc swept this wide: the arrow, and the tick he moves between looking and loosing. */
const SIGHT_WIDTH = 0.12;

/**
 * The hostiles the next arrow may be for, nearest to him first: the nearest he can see, and any other he can see
 * within SWITCH of it. Each has a torso hurtbox whose middle lies within SIGHT_RANGE of him, wherever the camera looks,
 * so a demon on his heels is the next arrow's even while he runs from it. He sees one when an arrow could reach it: the
 * arc a guided arrow flies from his bow point (`bowPoint` from his `feet`) to its chest, swept SIGHT_WIDTH wide, meets
 * no wall, rock, tree or ground. Other actors do not block it. Sight is tested in order of distance and stops past the
 * margin, so a crowd costs the sweeps of its few nearest. Ties go to the lower id, so the order never depends on the
 * roster's.
 */
export function aimTargets(view: AimView, feet: Vec3, hurtboxes: readonly PlacedHurtbox[], space: Pick<CombatSpace, 'sweep'>): readonly AimTarget[] {
  const byActor = new Map<ActorId, PlacedHurtbox[]>();
  for (const h of hurtboxes) {
    const list = byActor.get(h.actor);
    if (list) list.push(h);
    else byActor.set(h.actor, [h]);
  }
  const near: AimTarget[] = [];
  for (const boxes of byActor.values()) {
    const torso = biggest(boxes, 'torso');
    if (torso === null) continue;
    const chest = mid(torso);
    const dist = Math.hypot(chest[0] - feet[0], chest[2] - feet[2]);
    if (dist > SIGHT_RANGE) continue;
    const head = biggest(boxes, 'head');
    near.push({ id: torso.actor, kind: 'actor', chest, head: head === null ? chest : mid(head), dist, off: offsetTo(view, chest) });
  }
  near.sort((a, b) => a.dist - b.dist || a.id - b.id);
  const out: AimTarget[] = [];
  for (const t of near) {
    if (out.length > 0 && t.dist > out[0]!.dist + SWITCH) break;
    if (clearArc(bowPoint(feet, t.chest), t.chest, space)) out.push(t);
  }
  return out;
}

/** Whether the guided arrow's arc from `a` to `b` is clear, swept in ARC_SEGMENTS straight pieces. */
function clearArc(a: Vec3, b: Vec3, space: Pick<CombatSpace, 'sweep'>): boolean {
  const lift = LOFT * Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const at = (u: number): Vec3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + 4 * lift * u * (1 - u), a[2] + (b[2] - a[2]) * u];
  for (let k = 0; k < ARC_SEGMENTS; k += 1) if (space.sweep(at(k / ARC_SEGMENTS), at((k + 1) / ARC_SEGMENTS), SIGHT_WIDTH) !== null) return false;
  return true;
}
const ARC_SEGMENTS = 4;

function biggest(boxes: readonly PlacedHurtbox[], zone: HurtZone): PlacedHurtbox | null {
  let best: PlacedHurtbox | null = null;
  for (const b of boxes) if (b.zone === zone && (best === null || b.radius > best.radius)) best = b;
  return best;
}

function mid(b: PlacedHurtbox): Vec3 {
  return [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2, (b.a[2] + b.b[2]) / 2];
}

/** Yaw is positive left, as a camera yawed +a looks toward (sin a, cos a); the offset is the point's yaw minus the view's. */
export function offsetTo(view: Pick<AimView, 'yaw' | 'pitch' | 'eye'>, p: Vec3): Vec2 {
  const dx = p[0] - view.eye[0];
  const dz = p[2] - view.eye[2];
  const pitchTo = Math.atan2(p[1] - view.eye[1], Math.hypot(dx, dz));
  return [wrapAngle(Math.atan2(dx, dz) - view.yaw), pitchTo - view.pitch];
}

/**
 * The look drag to a yaw and pitch delta, pure. Drag is CSS px over the viewport height; the pad's right stick is a
 * rate. Sensitivity is degrees per screen height, separately for hip and aimed look.
 */
export function lookDelta(look: LookInput, s: ControlSettings, aiming: boolean, realDt: Seconds): Vec2 {
  const sign = s.invertY ? -1 : 1;
  const perHeight = RAD * (aiming ? s.aimLook : s.look);
  const rate = RAD * (aiming ? PAD_RATE.aim : PAD_RATE.hip) * realDt;
  return [-(look.drag[0] * perHeight + look.rate[0] * rate) + 0, sign * (-look.drag[1] * perHeight + look.rate[1] * rate) + 0];
}

const RAD = Math.PI / 180;

/** The pad's right stick at full deflection, degrees per second. */
export const PAD_RATE = { hip: 220, aim: 110 } as const;
