import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { MoveTuning } from '../move';
import type { MotionNeed, MotionRequest } from '../anim/motion';
import type { ActorId, Body, HurtboxDef, Intent, Senses, Vitals, VitalsDef } from './actor';
import type { TelegraphCue } from './foe';
import type { Hit, ProjectileSpec } from './resolve';
import type { TokenKind } from './squad';

/**
 * Locomotion is the body track with nothing running (`ActState.body` null), and anything may start from it, cooldowns
 * and tokens allowing. Two transitions are not cancels but forced by vitals: `lastStand` when the hero's health first
 * reaches zero, `death` when an actor dies. Incoming reactions cut any move whose iframes do not cover the tick.
 *
 * Phase lengths are seconds of actor time in the Kit.
 */

export type PhaseName = string;

export interface Phase {
  readonly name: PhaseName;
  readonly dur: Seconds;
}

/** A point in a move: a phase and a share of it, 0..1. `[phase, 0]` is the phase's first tick. */
export type Mark = readonly [phase: PhaseName, u: number];

/** A window from one mark to another, inclusive; `'end'` runs to the move's end. `'any'` is the whole move. */
export type Window = readonly [from: Mark, to: Mark | 'end'] | 'any';

export type HitShape =
  /** A capsule on a bone, swept from last tick's place to this one's. */
  | { readonly kind: 'blade'; readonly bone: HurtboxDef['bone']; readonly from: Vec3; readonly to: Vec3; readonly radius: number }
  /** A horizontal arc in front, `angle` its full width, between two heights above the feet; `inner` is a dead zone inside it, 0 for none. */
  | { readonly kind: 'arc'; readonly inner: number; readonly radius: number; readonly angle: Radians; readonly height: readonly [lo: number, hi: number] }
  /** A straight thrust: a box `length` long and `width` wide along the facing. */
  | { readonly kind: 'line'; readonly length: number; readonly width: number; readonly height: readonly [lo: number, hi: number] }
  /** A ring on the ground around a point ahead of the user: slams and stamps. `inner` > 0 leaves a safe centre. */
  | { readonly kind: 'ring'; readonly ahead: number; readonly inner: number; readonly outer: number; readonly height: number }
  /** A projectile, spawned at the bone, aimed by `aim`. */
  | { readonly kind: 'missile'; readonly bone: HurtboxDef['bone']; readonly projectile: ProjectileSpec; readonly aim: 'direct' | 'lead' | 'lob'; readonly count?: number; readonly spread?: Radians };

/** What a landed hit does to the victim's body, before poise escalates it. */
export type Reaction = 'flinch' | 'stagger' | 'knockdown' | 'launch' | 'grab';

export interface HitSpec {
  readonly shape: HitShape;
  /** A missile spawns on the window's first tick. */
  readonly live: Window;
  readonly damage: number;
  readonly poise: number;
  readonly reaction: Reaction;
  /** Knockback speed along the hit's direction, m/s. */
  readonly push: number;
  /** Unblockable attacks cannot be stopped by cover. */
  readonly throughCover?: boolean;
}

/** `lead` is seconds before the hit goes live. */
export interface Telegraph {
  readonly cue: TelegraphCue;
  readonly lead: Seconds;
}

export interface MoveDef<M extends string> {
  readonly track: 'body' | 'upper';
  readonly phases: readonly [Phase, ...Phase[]];
  /** Body moves only: whether the upper track stays free for aiming and firing during it. */
  readonly upper?: 'free' | 'claimed';
  /** The moves that may cut this one, and when. A move absent here cannot cut it. */
  readonly cancels: { readonly [K in NoInfer<M>]?: Window };
  /** Where it goes on its own when its last phase ends. Absent: locomotion (body) or nothing (upper). */
  readonly then?: NoInfer<M>;
  /** From here on the stick takes the body back to locomotion. Absent: only at the end. */
  readonly free?: Mark;
  /** This phase lasts while the brain holds (a full draw) or until something cuts it (cover, a last stand). */
  readonly holds?: PhaseName;
  /** Invulnerable inside this window: the dodge's iframes. */
  readonly iframes?: Window;
  /** Poise damage taken is scaled by `scale` inside `window`: hyper armour on a brute's charge. */
  readonly armour?: { readonly window: Window; readonly scale: number };
  readonly hits?: readonly HitSpec[];
  /** An attack's warning, carried into the `started` event. */
  readonly telegraph?: Telegraph;
  /** Ground motion the move imposes, in its own frame: a dodge's lunge, a charge, a slide's decay. */
  readonly drive?: Drive;
  /** Turn rate toward the target or aim while it runs: tracking during a windup, none once live. */
  readonly tracking?: { readonly window: Window; readonly rate: number };
  readonly cooldown?: Seconds;
  readonly token?: TokenKind;
  readonly motion: MotionNeed;
}

/** How a move moves the capsule. `stick` keeps the locomotion law with a speed cap; the rest ignore the stick. */
export type Drive =
  | { readonly kind: 'stick'; readonly maxSpeed: number }
  | { readonly kind: 'lunge'; readonly distance: number; readonly dir: 'stick' | 'facing' | 'target'; readonly air?: Seconds }
  /** Slide: speed decays from the entry speed by `friction` m/s². */
  | { readonly kind: 'slide'; readonly friction: number; readonly minEntry: number }
  | { readonly kind: 'vault'; readonly over: number; readonly height: number }
  | { readonly kind: 'jump'; readonly up: number }
  | { readonly kind: 'rooted' };

export interface Kit<M extends string = string> {
  /** The kit's move ids are inferred from these keys alone; every other mention of a move is checked against them. */
  readonly moves: { readonly [K in M]: MoveDef<M> };
  readonly vitals: VitalsDef;
  readonly hurtboxes: readonly HurtboxDef[];
  readonly senses: Senses;
  readonly locomotion: Partial<MoveTuning>;
  /** The moves that may start from locomotion, and when. A move absent here never starts from locomotion: a release needs a draw. */
  readonly fromLocomotion: { readonly [K in NoInfer<M>]?: 'any' | 'sprinting' };
  /** Which move each reaction plays. */
  readonly reactions: { readonly [R in Reaction]: NoInfer<M> };
  readonly death: NoInfer<M>;
  /** The hero's only: the move vitals force when health first reaches zero. */
  readonly lastStand?: NoInfer<M>;
}

export interface MoveRef {
  readonly actor: ActorId;
  readonly move: string;
  readonly instance: number;
}

/** A running move. `t` is actor time since it began; the phase and its share derive from the kit's phases. */
export interface Running<M extends string> {
  readonly move: M;
  readonly t: Seconds;
  /** A fresh number per start, so a second slam is a new motion source and a new hit. */
  readonly instance: number;
  /** The direction it was started toward, for lunges and directional rolls. */
  readonly dir: Vec2;
  /** Hits of this instance already landed, by victim, so one swing hits each victim once. */
  readonly struck: readonly ActorId[];
}

export interface ActState<M extends string> {
  readonly body: Running<M> | null;
  readonly upper: Running<M> | null;
  /** A want that could not start, and the real-time tick it expires on. */
  readonly buffered: { readonly want: M; readonly until: number } | null;
  /** World time each move may start again. */
  readonly ready: { readonly [K in M]?: Seconds };
  readonly nextInstance: number;
}

export interface ActOut<M extends string> {
  readonly state: ActState<M>;
  /** The velocity the actor's feet ask for, before collision. The move system integrates it. */
  readonly want: Vec3;
  readonly facing: { readonly goal: Radians | null; readonly halflife: Seconds };
  readonly invulnerable: boolean;
  /** Poise damage scale this tick (armour), 1 without. */
  readonly armour: number;
  /** Hits live this tick. */
  readonly live: readonly { readonly ref: MoveRef; readonly hit: HitSpec; readonly first: boolean }[];
  readonly motion: Omit<MotionRequest, 'root' | 'dt'>;
  readonly events: readonly ActEvent[];
}

export type ActEvent =
  | { readonly kind: 'started'; readonly ref: MoveRef; readonly telegraph: Telegraph | null }
  | { readonly kind: 'buffered'; readonly want: string }
  | { readonly kind: 'cancelled'; readonly ref: MoveRef; readonly by: string }
  | { readonly kind: 'dodged'; readonly ref: MoveRef };

/** A reaction the victim takes this tick, from a hit resolve logged last tick. */
export interface Incoming {
  readonly reaction: Reaction;
  /** World direction the hit travelled, unit: the reaction plays from the side it came from. */
  readonly dir: Vec3;
  readonly push: number;
}

export interface ActCtx<M extends string> {
  readonly kit: Kit<M>;
  readonly intent: Intent<M>;
  readonly incoming: readonly Incoming[];
  readonly vitals: Vitals;
  readonly body: Body;
  /** This actor's dt for each track, time scale applied (time.ts). */
  readonly dt: { readonly body: Seconds; readonly upper: Seconds };
  readonly time: Seconds;
  /** Real ticks, for the input buffer. */
  readonly tick: number;
  /** The body of `intent.target`, for tracking through a windup and a lunge toward it; null without a target. */
  readonly target: { readonly pos: Vec3; readonly vel: Vec3 } | null;
  /** The hits this actor landed last tick: the act step adds their victims to `Running.struck`, and resolve skips a victim already struck by that instance. */
  readonly landed: readonly Hit[];
}

/**
 * One tick of one actor's moves, pure. Order inside: advance clocks, end finished phases, take incoming reactions
 * (they cancel anything, iframes aside), take the buffered want then this tick's want by the cancel table, then
 * drive, facing, live hits and the motion request. Running twice on the same inputs gives the same output.
 */
export function stepAct<M extends string>(s: ActState<M>, ctx: ActCtx<M>): ActOut<M> {
  throw new Error('not implemented: P1');
}

export function initAct<M extends string>(): ActState<M> {
  return { body: null, upper: null, buffered: null, ready: {}, nextInstance: 1 };
}

/** The phase and its share at actor time `t`, or null once the last phase is over. */
export function phaseAt(phases: readonly Phase[], t: Seconds): Mark | null {
  throw new Error('not implemented: P1');
}

/** Whether `t` lies inside `w` on this move's timeline. */
export function inWindow(phases: readonly Phase[], w: Window, t: Seconds): boolean {
  throw new Error('not implemented: P1');
}

/** Input presses wait this long, real time, for the move they ask for to become legal. */
export const BUFFER: Seconds = 0.15;

export type KitError =
  | { readonly kind: 'unknownPhase'; readonly move: string; readonly phase: string }
  | { readonly kind: 'badDuration'; readonly move: string; readonly phase: string };

/** A window, `holds` or `free` naming a phase the move lacks; a negative duration, or a zero one outside `holds`. */
export function checkKit(kit: Kit<string>, file: string): readonly KitError[] {
  throw new Error('not implemented: P1');
}

export function defineKit<M extends string>(kit: Kit<M>): Kit<M> {
  return kit;
}
