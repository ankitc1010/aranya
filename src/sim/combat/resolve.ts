import type { Seconds, Vec3 } from '../math';
import type { ActorId, Body, Faction, HurtZone, Vitals } from './actor';
import type { ActOut, HitSpec, MoveRef, Reaction } from './moves';
import type { CombatSpace } from './space';

/**
 * Owner: P1 (the engine). F1 reads it.
 *
 * Where hits land. Resolve is the only writer of vitals and of the projectile pool. Each tick it places every live
 * hit shape (bone shapes from the final pose, root shapes from the body), steps every projectile with gravity and
 * sweeps it, tests both against hostile hurtboxes placed from the final pose, and logs a Hit per landing. Iframes and
 * armour are this tick's, from the act step, so a dodge started on this tick already protects.
 *
 * A Hit changes the victim's vitals now and its body next tick: the act step reads it as an Incoming reaction. So no
 * system writes another's table and the order of actors never matters.
 */

export interface ProjectileSpec {
  /** An art key: the hero's renderer draws the hero's arrows, `render/encounter.ts` draws the rest by this key, and an unknown key draws a plain dart. */
  readonly kind: string;
  readonly speed: number;
  /** Downward acceleration, m/s². Arrows drop at less than g so a 40 m shot needs a readable lift, not a lob. */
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

/** A landed hit. `dir` is the direction it travelled, unit, so reactions play from the side it came from. */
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
  readonly actors: readonly { readonly id: ActorId; readonly faction: Faction; readonly body: Body; readonly vitals: Vitals; readonly act: ActOut<string> }[];
  readonly hurtboxes: readonly PlacedHurtbox[];
  readonly projectiles: readonly Projectile[];
  readonly space: CombatSpace;
}

export interface ResolveOut {
  readonly vitals: ReadonlyMap<ActorId, Vitals>;
  readonly projectiles: readonly Projectile[];
  readonly hits: readonly Hit[];
  /** A projectile that will land a lethal hit on the encounter's last demon within KILLCAM_LEAD: the kill cam's trigger. */
  readonly finishing: { readonly projectile: number; readonly victim: ActorId; readonly eta: Seconds } | null;
}

export function resolve(i: ResolveIn): ResolveOut {
  void i;
  throw new Error('not implemented: P1');
}

/** Damage after the zone and armour: one rule, so a headshot doubles on every demon alike. */
export function damageOf(hit: HitSpec, zone: HurtZone, armour: number): { readonly damage: number; readonly poise: number } {
  void hit;
  void zone;
  void armour;
  throw new Error('not implemented: P1');
}

/** The reaction after poise: a hit that breaks poise escalates one step (flinch, stagger, knockdown). */
export function reactionOf(hit: HitSpec, poiseLeft: number): Reaction {
  void hit;
  void poiseLeft;
  throw new Error('not implemented: P1');
}

/** The kill cam starts when the finishing projectile is this far out, world time. */
export const KILLCAM_LEAD: Seconds = 0.35;
