import type { Radians, Seconds, Vec2 } from '../math';
import type { ActorId, ActorSpec, Brain } from './actor';
import type { Role } from './squad';
import { decideFoe, kitOf, type CategoryDef } from './foe';
import type { WorldEvent } from './world';

export interface SpawnSpec {
  readonly category: CategoryDef<string>;
  readonly at: Vec2;
  /** Absent: facing the hero. */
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

/** The hero respawns here at full health with the meter as it was. Reached when the wave it follows is cleared. */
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

/** One demon the encounter spawned: its wave, and when it died. */
interface Member {
  readonly id: ActorId;
  readonly wave: number;
  readonly died: Seconds | null;
}

export type EncounterEvent = Extract<WorldEvent, { readonly kind: 'wave' | 'checkpoint' }>;

interface EncounterFields {
  /** The index of the last wave spawned, -1 before the first. */
  readonly wave: number;
  /** World time that wave spawned. */
  readonly started: Seconds;
  readonly alive: readonly ActorId[];
  readonly checkpoint: CheckpointDef | null;
  readonly done: boolean;
  readonly members: readonly Member[];
  readonly nextId: number;
  /** The wave and checkpoint events of the step that made this state. */
  readonly events: readonly EncounterEvent[];
}

export type EncounterState = EncounterFields & { readonly __encounter: unique symbol };

export interface EncounterOut {
  readonly state: EncounterState;
  readonly spawn: readonly Spawn[];
  readonly despawn: readonly ActorId[];
  /** The demon whose death ends the encounter, when one is left. */
  readonly last: ActorId | null;
}

/** Demons take ids from here up, clear of the hero's. */
export const FIRST_FOE_ID = 100;
/** A dead demon's body stays this long before it is despawned. */
export const CORPSE: Seconds = 4;

const BRAINS = new WeakMap<CategoryDef<string>, Brain>();

/** One brain per category: `decideFoe` over that category's file. */
export function brainOf(def: CategoryDef<string>): Brain {
  let b = BRAINS.get(def);
  if (!b) {
    b = { kind: 'foe', decide: (ctx) => decideFoe(def, ctx) };
    BRAINS.set(def, b);
  }
  return b;
}

const make = (f: EncounterFields) => f as EncounterState;

export function initEncounter(def: EncounterDef): EncounterState {
  return make({ wave: -1, started: 0, alive: [], checkpoint: null, done: false, members: [], nextId: FIRST_FOE_ID, events: [] });
}

/** The wave and checkpoint events of the step that made `s`, for the frame. */
export function encounterEvents(s: EncounterState): readonly EncounterEvent[] {
  return s.events;
}

function triggered(t: WaveTrigger, s: EncounterFields, time: Seconds, hero: Vec2): boolean {
  switch (t.kind) {
    case 'start': return true;
    case 'cleared': return s.members.filter((m) => m.wave === s.wave && m.died === null).length <= t.left;
    case 'enter': return Math.hypot(hero[0] - t.at[0], hero[1] - t.at[1]) <= t.radius;
    case 'after': return time - s.started >= t.seconds;
  }
}

/**
 * One tick: marks the newly dead, despawns bodies CORPSE after death, reaches a checkpoint once the wave it follows is
 * cleared, and spawns at most one wave whose trigger holds. `dead` may list every dead actor or only this tick's; both
 * give the same states. Pure.
 */
export function stepEncounter(def: EncounterDef, s: EncounterState, time: Seconds, hero: Vec2, dead: readonly ActorId[]): EncounterOut {
  const gone = new Set(dead);
  const events: EncounterEvent[] = [];
  const marked = s.members.map((m) => (m.died === null && gone.has(m.id) ? { ...m, died: time } : m));
  const despawn = marked.filter((m) => m.died !== null && time - m.died >= CORPSE).map((m) => m.id);
  let members: readonly Member[] = marked.filter((m) => !despawn.includes(m.id));
  let { wave, started, nextId, checkpoint } = s;

  const cleared = (w: number) => w <= wave && !marked.some((m) => m.wave === w && m.died === null);
  for (const c of def.checkpoints) {
    const w = def.waves.findIndex((x) => x.name === c.after);
    const reachedBefore = checkpoint !== null && def.waves.findIndex((x) => x.name === checkpoint!.after) >= w;
    if (w >= 0 && !reachedBefore && cleared(w)) {
      checkpoint = c;
      events.push({ kind: 'checkpoint', name: c.after });
    }
  }

  const spawn: Spawn[] = [];
  const next = def.waves[wave + 1];
  if (next && triggered(next.trigger, { ...s, members }, time, hero)) {
    wave += 1;
    started = time;
    const added: Member[] = [];
    for (const sp of next.spawns) {
      const who = nextId as ActorId;
      nextId += 1;
      const yaw = sp.yaw ?? Math.atan2(hero[0] - sp.at[0], hero[1] - sp.at[1]);
      spawn.push({ spec: { id: who, faction: 'rakshasa', file: sp.category.model, kit: kitOf(sp.category), brain: brainOf(sp.category) }, at: sp.at, yaw, role: sp.role ?? null });
      added.push({ id: who, wave, died: null });
    }
    members = [...members, ...added];
    events.push({ kind: 'wave', name: next.name });
  }

  const alive = members.filter((m) => m.died === null).map((m) => m.id);
  const final = wave === def.waves.length - 1;
  const state = make({ wave, started, alive, checkpoint, done: final && alive.length === 0, members, nextId, events });
  return { state, spawn, despawn, last: final && alive.length === 1 ? alive[0]! : null };
}

/**
 * The hero died: every demon is despawned and the encounter rewinds to its checkpoint, so the waves after it run again
 * (from the first wave without one). The world puts the hero at the checkpoint.
 */
export function restartEncounter(def: EncounterDef, s: EncounterState, time: Seconds): EncounterOut {
  const wave = s.checkpoint === null ? -1 : def.waves.findIndex((x) => x.name === s.checkpoint!.after);
  const state = make({ ...s, wave, started: time, alive: [], done: false, members: [], events: [] });
  return { state, spawn: [], despawn: s.members.map((m) => m.id), last: null };
}

export function defineEncounter(def: EncounterDef): EncounterDef {
  return def;
}
