import type { Radians, Seconds, Vec2 } from '../math';
import type { ActorId, ActorSpec } from './actor';
import type { Role } from './squad';
import type { CategoryDef } from './foe';

/**
 * What a stage adds for demons: its waves and its checkpoints. The combat geometry (blocks, cover, vaults) is the
 * stage's `arena` (arena.ts), which P1 owns. A stage file holds one `encounter` beside its scatter and mechanics
 * (StageDef.encounter); the encounter system is the only writer of the roster, and it spawns each wave's demons when the wave's trigger holds.
 *
 * Categories are named by importing their file, as a stage names its hero, so the imports are the list of what the
 * encounter uses and a typo fails tsc.
 */

export interface SpawnSpec {
  readonly category: CategoryDef<string>;
  readonly at: Vec2;
  readonly yaw?: Radians;
  /** A role to start in; the director takes over at its first beat. */
  readonly role?: Role;
}

export type WaveTrigger =
  | { readonly kind: 'start' }
  /** The previous wave is down to `left` demons or fewer. */
  | { readonly kind: 'cleared'; readonly left: number }
  /** The hero crossed into a circle. */
  | { readonly kind: 'enter'; readonly at: Vec2; readonly radius: number }
  | { readonly kind: 'after'; readonly seconds: Seconds };

export interface WaveDef {
  readonly name: string;
  readonly trigger: WaveTrigger;
  readonly spawns: readonly SpawnSpec[];
}

/** Reached after `wave` is cleared: the hero respawns here at full health with the meter as it was. */
export interface CheckpointDef {
  readonly after: string;
  readonly at: Vec2;
  readonly yaw: Radians;
}

export interface EncounterDef {
  readonly waves: readonly [WaveDef, ...WaveDef[]];
  readonly checkpoints: readonly CheckpointDef[];
}

/** Written only by the encounter system. */
export interface EncounterState {
  readonly wave: number;
  readonly started: Seconds;
  readonly alive: readonly ActorId[];
  readonly checkpoint: CheckpointDef | null;
  readonly done: boolean;
}

export interface EncounterOut {
  readonly state: EncounterState;
  readonly spawn: readonly ActorSpec[];
  readonly despawn: readonly ActorId[];
  /** The demon whose death ends the encounter, when one is left: the kill cam watches for it. */
  readonly last: ActorId | null;
}

export function stepEncounter(def: EncounterDef, s: EncounterState, time: Seconds, hero: Vec2, dead: readonly ActorId[]): EncounterOut {
  void def;
  void s;
  void time;
  void hero;
  void dead;
  throw new Error('not implemented: F1');
}

export function defineEncounter(def: EncounterDef): EncounterDef {
  return def;
}
