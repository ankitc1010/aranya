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
  throw new Error('not implemented: P1');
}

/** The hostiles the crosshair can pull toward: each placed torso and head hurtbox with a clear ray from the eye, as offsets from the crosshair. */
export function aimTargets(view: AimView, hurtboxes: readonly PlacedHurtbox[], hero: Faction, space: CombatSpace): readonly AimTarget[] {
  throw new Error('not implemented: P1');
}

/**
 * The look drag to a yaw and pitch delta, pure. Drag is CSS px over the viewport height; the pad's right stick is a
 * rate. Sensitivity is degrees per screen height, separately for hip and aimed look.
 */
export function lookDelta(look: LookInput, s: ControlSettings, aiming: boolean, realDt: Seconds): Vec2 {
  throw new Error('not implemented: P1');
}

/** Where the crosshair ray meets the world, and the ray the arrow flies from the bow toward it. */
export interface AimSolution {
  readonly point: Vec3;
  readonly target: ActorId | null;
  readonly zone: HurtZone | null;
}
