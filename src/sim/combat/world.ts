import type { Radians, Seconds, Vec3 } from '../math';
import type { InputFrame } from '../input';
import type { Pose } from '../pose';
import type { Cue } from '../mechanic';
import type { ActorId, ActorSpec, Body, Faction, HurtZone, Intent, Orders, Percept, Vitals } from './actor';
import type { ActOut, ActState, Incoming, MoveRef } from './moves';
import type { CombatButton, ControlSettings } from './controls';
import type { CoverId, CoverMap } from './cover';
import type { ArenaDef } from './arena';
import type { TelegraphCue } from './foe';
import type { EncounterDef, EncounterState } from './encounter';
import type { Hit, Projectile } from './resolve';
import type { FocusState } from './time';
import type { LensState } from './lens';
import type { Role, SquadState } from './squad';
import type { CameraView } from '../camera';
import type { Character, SeamWarning } from '../character';
import type { MechanicSpec, PropPose } from '../mechanic';
import type { Heightfield, Placement } from '../stage';
import type { Probe } from '../probe';

export interface Clock {
  /** Real ticks since the stage began. */
  readonly tick: number;
  readonly realDt: Seconds;
  /** World time, the sum of scaled dts. */
  readonly time: Seconds;
  readonly worldDt: Seconds;
  /** Each actor's dt per track: the hero's from FocusState.scales, everyone else's the world's. */
  dtOf(actor: ActorId, track: 'body' | 'upper'): Seconds;
}

/** Maps keep insertion order, which is spawn order: iteration is deterministic. */
export interface WorldState {
  readonly roster: ReadonlyMap<ActorId, ActorSpec>;
  readonly hero: ActorId;
  readonly bodies: ReadonlyMap<ActorId, Body>;
  readonly vitals: ReadonlyMap<ActorId, Vitals>;
  readonly acts: ReadonlyMap<ActorId, ActState<string>>;
  readonly percepts: ReadonlyMap<ActorId, Percept>;
  readonly orders: ReadonlyMap<ActorId, Orders>;
  readonly intents: ReadonlyMap<ActorId, Intent<string>>;
  readonly incoming: ReadonlyMap<ActorId, readonly Incoming[]>;
  readonly projectiles: readonly Projectile[];
  readonly squad: SquadState;
  readonly focus: FocusState;
  readonly lens: LensState;
  readonly encounter: EncounterState | null;
  readonly events: readonly WorldEvent[];
}

/** Facts one system leaves for another's next tick, and for cues and the probe. */
export type WorldEvent =
  | { readonly kind: 'hit'; readonly hit: Hit }
  | { readonly kind: 'kill'; readonly victim: ActorId; readonly by: ActorId; readonly last: boolean }
  | { readonly kind: 'perfectDodge'; readonly actor: ActorId }
  | { readonly kind: 'telegraph'; readonly actor: ActorId; readonly move: string; readonly cue: TelegraphCue }
  | { readonly kind: 'heroDown'; readonly by: ActorId }
  | { readonly kind: 'checkpoint'; readonly name: string }
  | { readonly kind: 'attack'; readonly actor: ActorId; readonly move: string; readonly instance: number }
  /** A move instance with hits ended without landing one. */
  | { readonly kind: 'miss'; readonly ref: MoveRef }
  | { readonly kind: 'role'; readonly actor: ActorId; readonly role: Role }
  | { readonly kind: 'flank'; readonly actor: ActorId; readonly cover: CoverId }
  | { readonly kind: 'wave'; readonly name: string };

/** Its pose buffer is written in place. */
export interface ActorFrame {
  readonly id: ActorId;
  readonly faction: Faction;
  readonly file: string;
  readonly pos: Vec3;
  readonly yaw: Radians;
  readonly pose: Pose;
  readonly face: string;
  /** The body move playing, or `loco`. */
  readonly move: string;
  /** The upper-track move playing over it, or null. */
  readonly upper: string | null;
  readonly health: number;
}

export interface WorldFrame {
  readonly tick: number;
  readonly hero: ActorId;
  readonly actors: readonly ActorFrame[];
  readonly projectiles: readonly { readonly id: number; readonly owner: ActorId; readonly faction: Faction; readonly kind: Projectile['spec']['kind']; readonly pos: Vec3; readonly vel: Vec3 }[];
  readonly camera: CameraView;
  readonly focus: { readonly scale: number; readonly meter: number; readonly mode: FocusState['mode']['kind'] };
  readonly cues: readonly (Cue | CombatCue)[];
  /** Mechanics' prop poses, by placement index. */
  readonly props: ReadonlyMap<number, PropPose>;
  /** This tick's world events. */
  readonly events: readonly WorldEvent[];
  readonly hud: Hud;
}

export interface Hud {
  readonly health: number;
  readonly maxHealth: number;
  /** Divya Drishti's meter, 0..1. */
  readonly meter: number;
  /** Real seconds left in a last stand, or null. */
  readonly lastStand: Seconds | null;
  /** Per button, the share of its cooldown done: 1 is ready. A button absent here is always ready. */
  readonly ready: { readonly [K in CombatButton]?: number };
  /** What each contextual button does now. */
  readonly label: {
    readonly fire: 'fire' | 'quickDraw' | 'staff';
    readonly dodge: 'roll' | 'dive' | 'slide';
    readonly jump: 'jump' | 'vault';
    readonly crouch: 'crouch' | 'stand' | 'slide';
  };
  readonly reticle: { readonly aiming: boolean; readonly target: ActorId | null; readonly zone: HurtZone | null };
}

export type CombatCue =
  | { readonly kind: 'telegraph'; readonly actor: ActorId; readonly cue: TelegraphCue; readonly at: Vec3 }
  | { readonly kind: 'hitmark'; readonly zone: 'head' | 'body'; readonly at: Vec3 }
  | { readonly kind: 'focus'; readonly on: boolean }
  | { readonly kind: 'killcam'; readonly on: boolean };

export interface World {
  tick(input: InputFrame): void;
  configure(settings: ControlSettings): void;
  readonly frames: { readonly prev: WorldFrame; readonly cur: WorldFrame };
  readonly cover: CoverMap;
  /** The hero's animation and input measurements, tick by tick. */
  readonly probe: Probe;
  /** Load-time warnings: a missing optional clip, an unmet motion need. */
  readonly warnings: readonly SeamWarning[];
}

export interface WorldSetup {
  readonly hero: ActorSpec;
  readonly spawn: { readonly at: Vec3; readonly yaw: Radians };
  readonly arena: ArenaDef | null;
  readonly encounter: EncounterDef | null;
  readonly settings: ControlSettings;
  /** The stage's terrain, its placed props and the mechanics that own some of them; `seed` seeds each mechanic. */
  readonly scene: { readonly ground: Heightfield; readonly placements: readonly Placement[]; readonly mechanics: readonly MechanicSpec[]; readonly seed: number };
  /** Every character the roster can name, by file, parsed at the boundary: the hero's and each category's model. */
  readonly characters: ReadonlyMap<string, Character>;
}

export function createWorld(setup: WorldSetup): Promise<World> {
  throw new Error('not implemented: P1');
}

/** The order createWorld runs its systems in, once a tick. */
export const SYSTEMS = ['encounter', 'perceive', 'direct', 'decide', 'focus', 'act', 'move', 'pose', 'resolve', 'lens', 'frame'] as const;
export type System = (typeof SYSTEMS)[number];

export type TickActs = ReadonlyMap<ActorId, ActOut<string>>;
