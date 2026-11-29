import type { Seconds } from '../math';
import type { MoveTuning } from '../hero';
import type { MotionNeed } from '../anim/motion';
import type { BrainCtx, HurtboxDef, Intent, Senses, VitalsDef } from './actor';
import type { Counter, Drive, HitSpec, Kit, Phase, Reaction, Telegraph, Window } from './moves';
import type { Role, TokenKind } from './squad';

/**
 * A demon category is one file in src/foes/ that default-exports `defineCategory({...})`. The owner adds a category by
 * copying a file. The file is all data: the model, vitals, hurtboxes, senses, locomotion, at least five attacks, and
 * the moves every kit must answer (reactions, death). `kitOf` turns it into the same Kit the hero runs on, so the
 * act interpreter, resolve and the pose stack treat a demon exactly as they treat Ram.
 *
 * An attack's timing is the attack convention's three phases, `windup`, `active`, `recover`, in seconds of actor
 * time. The telegraph fires `lead` seconds before `active` begins. `range` is where the brain may start it from.
 *
 * Uniqueness is checked, not promised: `checkCategory` refuses a category in which two attacks share a telegraph
 * cue, a hit shape kind with the same reach band, or a counter, naming the file and both attacks. The type refuses
 * fewer than five attacks.
 */

export interface AttackDef {
  readonly id: string;
  /** Distance band, metres, from which the brain may start it. */
  readonly range: readonly [min: number, max: number];
  readonly telegraph: Telegraph;
  readonly windup: Seconds;
  readonly active: Seconds;
  readonly recover: Seconds;
  readonly hit: Omit<HitSpec, 'live'>;
  readonly counter: Counter;
  readonly cooldown: Seconds;
  /** The director token it needs. Absent: none (a roar, a stamp that only staggers). */
  readonly token?: TokenKind;
  readonly drive?: Drive;
  /** Turn rate toward the target through the windup, rad/s. Zero once active: that is what makes it dodgeable. */
  readonly tracking: number;
  /** Poise damage scale while winding up: below 1 resists interrupts, above 1 invites them (`interrupt` counters). */
  readonly windupPoise?: number;
  readonly armour?: { readonly window: Window; readonly scale: number };
  /** Utility: the base desire, and the roles that raise it. */
  readonly weight: number;
  readonly favours?: readonly Role[];
  readonly motion: MotionNeed;
}

type Five<T> = readonly [T, T, T, T, T, ...T[]];

export interface CategoryDef<Id extends string> {
  readonly id: Id;
  /** The film's model: public/chars/<model>.glb and <model>.json. */
  readonly model: string;
  readonly vitals: VitalsDef;
  readonly hurtboxes: readonly HurtboxDef[];
  readonly senses: Senses;
  readonly locomotion: Partial<MoveTuning>;
  /** Roles the director may give it. A category without a ranged attack never gets `suppress` or `hold`. */
  readonly roles: readonly Role[];
  /** How close it likes to stand when not attacking, metres. */
  readonly spacing: readonly [min: number, max: number];
  readonly attacks: Five<AttackDef>;
  /** Hit reactions and death, as moves with their own phases and motion needs. */
  readonly reactions: { readonly [R in Reaction]: { readonly phases: readonly [Phase, ...Phase[]]; readonly motion: MotionNeed } };
  readonly death: { readonly phases: readonly [Phase, ...Phase[]]; readonly motion: MotionNeed };
}

export function defineCategory<Id extends string>(def: CategoryDef<Id>): CategoryDef<Id> {
  return def;
}

/** Load-time check: five or more attacks, pairwise distinct in telegraph, in shape and reach, and in counter. */
export type CategoryError =
  | { readonly kind: 'sharedTelegraph'; readonly category: string; readonly attacks: readonly [string, string] }
  | { readonly kind: 'sharedShape'; readonly category: string; readonly attacks: readonly [string, string] }
  | { readonly kind: 'sharedCounter'; readonly category: string; readonly attacks: readonly [string, string] }
  | { readonly kind: 'unknownBone'; readonly category: string; readonly bone: string };

export function checkCategory(def: CategoryDef<string>): readonly CategoryError[] {
  void def;
  throw new Error('not implemented: F1');
}

/** A category's Kit: each attack becomes a body move with windup, active and recover phases; cancels into its reactions. */
export function kitOf<Id extends string>(def: CategoryDef<Id>): Kit<string> {
  void def;
  throw new Error('not implemented: F1');
}

/**
 * The decision model: utility over the category's options, every tick, pure. Options are each attack (when in range,
 * off cooldown, and holding its token if it needs one), plus `approach`, `strafe`, `takeCover`, `flank`, `retreat`.
 * Each scores base weight times considerations (distance against the band, line of sight, role, health, the hero's
 * stance and cover), with a small bonus for the option chosen last tick so it does not dither.
 */
export function decideFoe(def: CategoryDef<string>, ctx: BrainCtx): Intent<string> {
  void def;
  void ctx;
  throw new Error('not implemented: F1');
}
