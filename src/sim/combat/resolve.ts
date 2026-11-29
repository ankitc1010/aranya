import type { Seconds, Vec3 } from '../math';
import type { ActorId, Body, BoneRole, Faction, HurtZone, Intent, Vitals } from './actor';
import type { ActOut, HitSpec, Kit, MoveRef, Reaction } from './moves';
import type { CombatSpace } from './space';

/**
 * Each tick resolve places every live hit shape (bone shapes from the final pose, root shapes from the body), steps
 * every projectile with gravity and sweeps it, tests both against hostile hurtboxes placed from the final pose, and
 * logs a Hit per landing. Iframes and armour are this tick's, from the act step.
 *
 * A Hit changes the victim's vitals now and its body next tick: the act step reads it as an Incoming reaction.
 */

export interface ProjectileSpec {
  /** An art key: the hero's renderer draws the hero's arrows, `render/encounter.ts` draws the rest by this key, and an unknown key draws a plain dart. */
  readonly kind: string;
  readonly speed: number;
  /** Downward acceleration, m/s². */
  readonly gravity: number;
  readonly radius: number;
  readonly life: Seconds;
  /** Pierces this many bodies before it stops. */
  readonly pierce: number;
}

export interface Projectile {
  readonly id: number;
  readonly owner: ActorId;
  readonly faction: Faction;
  readonly spec: ProjectileSpec;
  readonly hit: HitSpec;
  readonly ref: MoveRef;
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly age: Seconds;
  readonly struck: readonly ActorId[];
}

/** A landed hit. `dir` is the direction it travelled, unit. */
export interface Hit {
  readonly by: MoveRef;
  readonly to: ActorId;
  readonly zone: HurtZone;
  readonly at: Vec3;
  readonly dir: Vec3;
  readonly damage: number;
  readonly poise: number;
  readonly reaction: Reaction;
  readonly push: number;
  /** The victim's health reached zero on this hit. */
  readonly lethal: boolean;
}

/** One hurtbox in the world this tick. */
export interface PlacedHurtbox {
  readonly actor: ActorId;
  readonly zone: HurtZone;
  readonly a: Vec3;
  readonly b: Vec3;
  readonly radius: number;
}

export interface ResolveIn {
  readonly time: Seconds;
  readonly dt: Seconds;
  /**
   * `kit` gives the vitals' limits, poise regen and whether this actor goes down into a last stand; `intent` gives
   * where a missile aims (the hero's aim point, a demon's target).
   */
  readonly actors: readonly { readonly id: ActorId; readonly faction: Faction; readonly body: Body; readonly vitals: Vitals; readonly act: ActOut<string>; readonly kit: Kit<string>; readonly intent: Intent<string> }[];
  readonly hurtboxes: readonly PlacedHurtbox[];
  readonly projectiles: readonly Projectile[];
  readonly space: CombatSpace;
  /** A point in a bone's own space, in the world, from this tick's final pose or last tick's: blades sweep between them, missiles spawn at now. */
  bone(actor: ActorId, bone: BoneRole, local: Vec3, when: 'now' | 'last'): Vec3;
  /** The demon whose death ends the encounter, which the kill cam watches; null without one. */
  readonly last: ActorId | null;
}

export interface ResolveOut {
  readonly vitals: ReadonlyMap<ActorId, Vitals>;
  readonly projectiles: readonly Projectile[];
  readonly hits: readonly Hit[];
  /** Hits that met a victim inside its iframes: the perfect dodges the meter rewards. */
  readonly dodges: readonly { readonly by: MoveRef; readonly to: ActorId }[];
  /** A projectile that will land a lethal hit on the encounter's last demon within KILLCAM_LEAD. */
  readonly finishing: { readonly projectile: number; readonly victim: ActorId; readonly eta: Seconds } | null;
}

export function resolve(i: ResolveIn): ResolveOut {
  throw new Error('not implemented: P1');
}

/** Damage after the zone and armour. */
export function damageOf(hit: HitSpec, zone: HurtZone, armour: number): { readonly damage: number; readonly poise: number } {
  throw new Error('not implemented: P1');
}

/** The reaction after poise: a hit that breaks poise escalates one step (flinch, stagger, knockdown). */
export function reactionOf(hit: HitSpec, poiseLeft: number): Reaction {
  throw new Error('not implemented: P1');
}

/** The kill cam starts when the finishing projectile is this far out, world time. */
export const KILLCAM_LEAD: Seconds = 0.35;
