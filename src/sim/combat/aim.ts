import { wrapAngle } from '../math';
import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { ActorId, Faction, HurtZone } from './actor';
import type { ControlSettings, LookInput } from './controls';
import type { PlacedHurtbox } from './resolve';
import type { CombatSpace } from './space';

export interface AimView {
  readonly yaw: Radians;
  readonly pitch: Radians;
  readonly eye: Vec3;
  /** The view's vertical field of view: assist angles are judged against it. */
  readonly fovY: Radians;
}

/** A hostile the crosshair can pull toward, reduced to what assist needs: its angular offset from the crosshair. */
export interface AimTarget {
  readonly id: ActorId;
  /** Yaw and pitch from the crosshair to the target's centre (chest), radians, positive left and up. */
  readonly off: Vec2;
  /** Angular radius of its torso hurtbox from the eye. */
  readonly size: Radians;
  readonly dist: number;
  /** The head's offset, for the headshot snap when assist is strong. */
  readonly head: Vec2;
  readonly zone: HurtZone;
}

export interface AssistTuning {
  /** Inside this many target radii the crosshair slows (friction) and is pulled (magnetism). */
  readonly reach: number;
  /** Look delta kept at the target's centre, 0..1: 1 is no friction. */
  readonly friction: number;
  /** Share of the player's own look movement turned toward the target: rotational. */
  readonly magnet: number;
  /** On pressing Aim, snap this share of the way to the nearest target inside `snapCone`. */
  readonly snap: number;
  readonly snapCone: Radians;
  /** Assist also bends the look while the hero moves and the target crosses: the strafe pull. */
  readonly strafe: number;
}

export const ASSIST: { readonly [K in ControlSettings['aimAssist']]: AssistTuning | null } = {
  off: null,
  low: { reach: 1.5, friction: 0.75, magnet: 0.1, snap: 0, snapCone: 0, strafe: 0.05 },
  moderate: { reach: 2, friction: 0.55, magnet: 0.25, snap: 0.6, snapCone: 0.14, strafe: 0.15 },
  strong: { reach: 2.6, friction: 0.4, magnet: 0.4, snap: 0.9, snapCone: 0.22, strafe: 0.3 },
};

/**
 * Aim assist, pure. Takes the player's look delta for this tick (after sensitivity) and returns the delta to apply.
 *   friction   the delta shrinks toward `friction` × itself as the crosshair nears a target's centre
 *   magnet     a share of |delta| (or of the hero's own strafe) turns toward the nearest target
 *   snap       on the tick Aim is pressed, part of the way to the nearest target in the cone
 * It never moves the aim when the player and the hero are both still.
 */
export function assistAim(delta: Vec2, targets: readonly AimTarget[], t: AssistTuning | null, o: { readonly aimPressed: boolean; readonly heroStrafe: number }): Vec2 {
  if (t === null) return delta;
  const nearest = nearestTarget(targets);
  if (nearest === null) return delta;
  const d = Math.hypot(nearest.off[0], nearest.off[1]);
  let out: Vec2 = delta;
  if (d <= t.reach * nearest.size) {
    const keep = t.friction + (1 - t.friction) * Math.min(1, d / (t.reach * nearest.size));
    out = [delta[0] * keep, delta[1] * keep];
    const budget = t.magnet * Math.hypot(delta[0], delta[1]) + t.strafe * Math.abs(o.heroStrafe);
    if (budget > 0 && d > 0) out = turnToward(out, nearest.off, budget);
  }
  if (o.aimPressed && t.snap > 0 && d <= t.snapCone) {
    const goal = t.snap >= STRONG_SNAP ? nearest.head : nearest.off;
    out = [out[0] + (goal[0] - out[0]) * t.snap, out[1] + (goal[1] - out[1]) * t.snap];
  }
  return [out[0] + 0, out[1] + 0];
}

/** The head row's snap share: at or above it the snap goes to the head, not the chest. */
const STRONG_SNAP = 0.9;

function nearestTarget(targets: readonly AimTarget[]): AimTarget | null {
  let best: AimTarget | null = null;
  let bestD = Infinity;
  for (const x of targets) {
    const d = Math.hypot(x.off[0], x.off[1]);
    if (d < bestD) {
      best = x;
      bestD = d;
    }
  }
  return best;
}

/** Adds up to `budget` radians of turn toward `goal`, never more than the progress still missing along it. */
function turnToward(applied: Vec2, goal: Vec2, budget: number): Vec2 {
  const len = Math.hypot(goal[0], goal[1]);
  const ux = goal[0] / len;
  const uy = goal[1] / len;
  const missing = len - (applied[0] * ux + applied[1] * uy);
  const pull = Math.min(budget, Math.max(0, missing));
  return [applied[0] + ux * pull, applied[1] + uy * pull];
}

/** The hostiles the crosshair can pull toward: each placed torso and head hurtbox with a clear ray from the eye, as offsets from the crosshair. */
export function aimTargets(view: AimView, hurtboxes: readonly PlacedHurtbox[], hero: Faction, space: CombatSpace): readonly AimTarget[] {
  const byActor = new Map<ActorId, PlacedHurtbox[]>();
  for (const h of hurtboxes) {
    const list = byActor.get(h.actor);
    if (list) list.push(h);
    else byActor.set(h.actor, [h]);
  }
  const out: AimTarget[] = [];
  for (const boxes of byActor.values()) {
    const torso = biggest(boxes, 'torso');
    if (torso === null) continue;
    const chest = mid(torso);
    const off = offsetTo(view, chest);
    if (Math.abs(off[0]) > Math.PI / 2) continue;
    if (space.ray(view.eye, chest) !== null) continue;
    const head = biggest(boxes, 'head');
    const dist = Math.hypot(chest[0] - view.eye[0], chest[1] - view.eye[1], chest[2] - view.eye[2]);
    out.push({
      id: torso.actor,
      off,
      size: Math.atan2(torso.radius, dist),
      dist,
      head: head === null ? off : offsetTo(view, mid(head)),
      zone: 'torso',
    });
  }
  return out.sort((a, b) => Math.hypot(a.off[0], a.off[1]) - Math.hypot(b.off[0], b.off[1]));
}

function biggest(boxes: readonly PlacedHurtbox[], zone: HurtZone): PlacedHurtbox | null {
  let best: PlacedHurtbox | null = null;
  for (const b of boxes) if (b.zone === zone && (best === null || b.radius > best.radius)) best = b;
  return best;
}

function mid(b: PlacedHurtbox): Vec3 {
  return [(b.a[0] + b.b[0]) / 2, (b.a[1] + b.b[1]) / 2, (b.a[2] + b.b[2]) / 2];
}

/** Yaw is positive left, as a camera yawed +a looks toward (sin a, cos a); the offset is the target's yaw minus the view's. */
function offsetTo(view: AimView, p: Vec3): Vec2 {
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

/** Where the crosshair ray meets the world, and the ray the arrow flies from the bow toward it. */
export interface AimSolution {
  readonly point: Vec3;
  readonly target: ActorId | null;
  readonly zone: HurtZone | null;
}
