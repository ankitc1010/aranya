import type { Seconds } from '../math';
import type { MoveTuning } from '../move';
import type { MotionNeed } from '../anim/motion';
import type { ClipNeed } from '../character';
import type { BrainCtx, HurtboxDef, Intent, Senses, VitalsDef } from './actor';
import type { Drive, HitSpec, Kit, Phase, Reaction, Window } from './moves';
import type { Role, TokenKind } from './squad';

/**
 * A demon category is one file in src/foes/ that default-exports `defineCategory({...})`.
 *
 * An attack's timing is the attack convention's three phases, `windup`, `active`, `recover`, in seconds of actor
 * time. The telegraph fires `lead` seconds before `active` begins.
 */

/**
 * The counter that beats an attack.
 *   dodgeThrough  roll through it: the roll's iframes cover its live window
 *   dodgeOut      leave its area: it lingers past any iframes (a ring, a sweep)
 *   interrupt     hit the user during the windup: low poise while winding up, it staggers
 *   cover         break line of sight: a ranged attack that cover stops
 *   headshot      a weak spot opens during the windup
 *   sidestep      strafe off its line: fast and straight, it cannot turn once live
 *   jump          a low sweep a jump or vault clears
 *   close         get inside its reach: a long weapon's dead zone
 */
export type Counter = 'dodgeThrough' | 'dodgeOut' | 'interrupt' | 'cover' | 'headshot' | 'sidestep' | 'jump' | 'close';

export type TelegraphCue = 'glint' | 'roar' | 'groundRing' | 'windBack' | 'redFlash' | 'chant' | 'stamp' | 'crouch';

/** Absent `live`: the whole `active` phase. */
export type AttackHit = Omit<HitSpec, 'live'> & { readonly live?: Window };

export interface AttackDef {
  readonly id: string;
  /** Distance band, metres, from which the brain may start it. */
  readonly range: readonly [min: number, max: number];
  readonly telegraph: { readonly cue: TelegraphCue; readonly lead: Seconds };
  readonly windup: Seconds;
  readonly active: Seconds;
  readonly recover: Seconds;
  readonly hits: readonly [AttackHit, ...AttackHit[]];
  readonly counter: Counter;
  readonly cooldown: Seconds;
  /** The director token it needs. Absent: none (a roar, a stamp that only staggers). */
  readonly token?: TokenKind;
  readonly drive?: Drive;
  /** Default body. An upper-track attack runs over locomotion, as an archer that shoots while it strafes. */
  readonly track?: 'body' | 'upper';
  /** Turn rate toward the target through the windup, rad/s. Zero once active. */
  readonly tracking: number;
  /** Poise damage scale while winding up: below 1 resists interrupts, above 1 invites them (`interrupt` counters). */
  readonly windupPoise?: number;
  readonly armour?: { readonly window: Window; readonly scale: number };
  /** Utility: the base desire, and the roles that raise it. */
  readonly weight: number;
  readonly favours?: readonly Role[];
  readonly motion: MotionNeed;
}

/** The clips a demon's model is loaded with, beyond the core set: the film's one attack and its fall. */
export const FOE_CLIPS = { attack: { need: 'required' }, fall: { need: 'required' } } as const satisfies Readonly<Record<string, ClipNeed>>;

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
  | { readonly kind: 'duplicateId'; readonly category: string; readonly attack: string }
  | { readonly kind: 'unknownBone'; readonly category: string; readonly bone: string };

export function checkCategory(def: CategoryDef<string>): readonly CategoryError[] {
  throw new Error('not implemented: F1');
}

/** A category's Kit: each attack becomes a body move with windup, active and recover phases; cancels into its reactions. */
export function kitOf<Id extends string>(def: CategoryDef<Id>): Kit<string> {
  throw new Error('not implemented: F1');
}

/**
 * The decision model: utility over the category's options, every tick, pure. Options are each attack (when in range,
 * off cooldown, and holding its token if it needs one), plus `approach`, `strafe`, `takeCover`, `flank`, `retreat`.
 * Each scores base weight times considerations (distance against the band, line of sight, role, health, the hero's
 * stance and cover), with a small bonus for the option chosen last tick.
 */
export function decideFoe(def: CategoryDef<string>, ctx: BrainCtx): Intent<string> {
  throw new Error('not implemented: F1');
}
