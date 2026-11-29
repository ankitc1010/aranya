import type { Radians, Seconds, Vec2 } from '../math';
import type { ActorId, ActorSpec } from './actor';
import type { Role } from './squad';
import type { CategoryDef } from './foe';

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

/** The hero respawns here at full health with the meter as it was. */
export interface CheckpointDef {
  readonly after: string;
  readonly at: Vec2;
  readonly yaw: Radians;
}

export interface EncounterDef {
  readonly waves: readonly [WaveDef, ...WaveDef[]];
  readonly checkpoints: readonly CheckpointDef[];
}

export interface Spawn {
  readonly spec: ActorSpec;
  readonly at: Vec2;
  readonly yaw: Radians;
  readonly role: Role | null;
}

interface EncounterFields {
  readonly wave: number;
  readonly started: Seconds;
  readonly alive: readonly ActorId[];
  readonly checkpoint: CheckpointDef | null;
  readonly done: boolean;
}

export type EncounterState = EncounterFields & { readonly __encounter: unique symbol };

export interface EncounterOut {
  readonly state: EncounterState;
  readonly spawn: readonly Spawn[];
  readonly despawn: readonly ActorId[];
  /** The demon whose death ends the encounter, when one is left. */
  readonly last: ActorId | null;
}

export function initEncounter(def: EncounterDef): EncounterState {
  throw new Error('not implemented: F1');
}

export function stepEncounter(def: EncounterDef, s: EncounterState, time: Seconds, hero: Vec2, dead: readonly ActorId[]): EncounterOut {
  throw new Error('not implemented: F1');
}

export function defineEncounter(def: EncounterDef): EncounterDef {
  return def;
}
