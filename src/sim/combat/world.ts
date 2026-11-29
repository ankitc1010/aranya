import type { Radians, Seconds, Vec3 } from '../math';
import type { InputFrame } from '../input';
import type { Pose } from '../pose';
import type { Cue } from '../mechanic';
import type { ActorId, ActorSpec, Body, Faction, HurtZone, Intent, Orders, Percept, Vitals } from './actor';
import type { ActOut, ActState, Incoming, MoveRef } from './moves';
import type { CombatButton, ControlSettings } from './controls';
import type { CoverId, CoverMap } from './cover';
import type { ArenaDef } from './arena';
import type { EncounterDef, EncounterState } from './encounter';
import type { Hit, Projectile } from './resolve';
import type { FocusState } from './time';
import type { LensState } from './lens';
import type { Role, SquadState } from './squad';
import type { CameraView } from '../camera';

/**
 * The combat world: every actor, and the fixed order of systems that runs over all of them once a tick. This file
 * is the order and the state's shape, nothing else; each system lives in its own file with one owner. P1 wires
 * `createWorld` into game.ts in place of the slice's hero step, once, and the slice's stepHero is deleted in the
 * same wave.
 *
 *   #   system     file               owner  writes          reads (as last written)
 *   0   encounter  encounter.ts       F1     roster, waves   vitals (deaths), hero body
 *   1   perceive   perceive.ts        F1     percepts        bodies, acts (attacks started), projectiles
 *   2   direct     squad.ts           F1     squad, orders   percepts, cover, hero body
 *   3   decide     each Brain         P1/F1  intents         input, settings, last lens (hero); percept, orders
 *   4   focus      time.ts            P1     focus, scales   hero intent, last tick's world events (real dt)
 *   5   act        moves.ts           P1     acts, ActOut    intents, incoming (last tick's hits), vitals (scaled dt)
 *   6   move       physics.ts         P1     bodies          ActOut.want, facing (scaled dt)
 *   7   pose       anim/ + motion.ts  P1/M1  poses           ActOut.motion, bodies, aim point (scaled dt)
 *   8   resolve    resolve.ts         P1     vitals, hits,   ActOut.live, iframes, armour, poses, projectiles
 *                                            projectiles
 *   9   lens       lens.ts            P1     lens            hero body, aim, focus mode (real dt)
 *   10  frame      world.ts           P1     the frame       everything (D1 froze this order and the shapes)
 *
 * Hits from 8 reach their victims at 5 next tick, as Incoming reactions; vitals change at 8 on the hit's own tick.
 * Iframes are this tick's, from 5, so a dodge started this tick protects this tick.
 */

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

/** The state each system owns, keyed by actor. Maps keep insertion order, which is spawn order: iteration is deterministic. */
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
  | { readonly kind: 'telegraph'; readonly actor: ActorId; readonly move: string; readonly cue: string }
  | { readonly kind: 'heroDown'; readonly by: ActorId }
  | { readonly kind: 'checkpoint'; readonly name: string }
  /** An attack began: F1's per-category gate counts these. */
  | { readonly kind: 'attack'; readonly actor: ActorId; readonly move: string; readonly instance: number }
  /** A move instance with hits ended without landing one. */
  | { readonly kind: 'miss'; readonly ref: MoveRef }
  | { readonly kind: 'role'; readonly actor: ActorId; readonly role: Role }
  /** F1's flank gate. */
  | { readonly kind: 'flank'; readonly actor: ActorId; readonly cover: CoverId }
  | { readonly kind: 'wave'; readonly name: string };

/** What the renderer reads for one actor. Its pose buffer is written in place, as the slice's hero pose is. */
export interface ActorFrame {
  readonly id: ActorId;
  readonly faction: Faction;
  readonly file: string;
  readonly pos: Vec3;
  readonly yaw: Radians;
  readonly pose: Pose;
  readonly face: string;
  /** The body move playing, for the overlay and the probe. */
  readonly move: string;
  readonly health: number;
}

export interface WorldFrame {
  readonly tick: number;
  readonly actors: readonly ActorFrame[];
  readonly projectiles: readonly { readonly id: number; readonly kind: Projectile['spec']['kind']; readonly pos: Vec3; readonly vel: Vec3 }[];
  readonly camera: CameraView;
  /** For the slow-motion look (trails, tint) and the meter ring. */
  readonly focus: { readonly scale: number; readonly meter: number; readonly mode: FocusState['mode']['kind'] };
  readonly cues: readonly (Cue | CombatCue)[];
  /** This tick's world events; a headless gate collects them across ticks. */
  readonly events: readonly WorldEvent[];
  readonly hud: Hud;
}

/** What the on-screen controls and the HUD show. Written by the frame step from the tables; the shell only draws it. */
export interface Hud {
  readonly health: number;
  readonly maxHealth: number;
  /** Divya Drishti's meter, 0..1. */
  readonly meter: number;
  /** Real seconds left in a last stand, or null. */
  readonly lastStand: Seconds | null;
  /** Per button, the share of its cooldown done: 1 is ready. A button absent here is always ready. */
  readonly ready: { readonly [K in CombatButton]?: number };
  /** What each contextual button does now, so its icon can change. */
  readonly label: {
    readonly fire: 'fire' | 'quickDraw' | 'staff';
    readonly dodge: 'roll' | 'dive' | 'slide';
    readonly jump: 'jump' | 'vault';
    readonly crouch: 'crouch' | 'stand' | 'slide';
  };
  /** The reticle: whether he aims, and what it is over. */
  readonly reticle: { readonly aiming: boolean; readonly target: ActorId | null; readonly zone: HurtZone | null };
}

/** Cues the combat world adds to the slice's. Listed now so P1 and F1 never both edit one union. */
export type CombatCue =
  | { readonly kind: 'telegraph'; readonly actor: ActorId; readonly cue: string; readonly at: Vec3 }
  | { readonly kind: 'hitmark'; readonly zone: 'head' | 'body'; readonly at: Vec3 }
  | { readonly kind: 'focus'; readonly on: boolean }
  | { readonly kind: 'killcam'; readonly on: boolean };

export interface World {
  tick(input: InputFrame): void;
  configure(settings: ControlSettings): void;
  readonly frames: { readonly prev: WorldFrame; readonly cur: WorldFrame };
  readonly cover: CoverMap;
}

export interface WorldSetup {
  readonly hero: ActorSpec;
  readonly spawn: { readonly at: Vec3; readonly yaw: Radians };
  readonly arena: ArenaDef | null;
  readonly encounter: EncounterDef | null;
  readonly settings: ControlSettings;
}

/** Builds the world and runs the order above. The per-actor ActOut of step 5 lives only inside one tick. */
export function createWorld(setup: WorldSetup): Promise<World> {
  throw new Error('not implemented: P1');
}

/** The act output of every actor this tick: steps 6 to 8 read it; nothing keeps it past the tick. */
export type TickActs = ReadonlyMap<ActorId, ActOut<string>>;
