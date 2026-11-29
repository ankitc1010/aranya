import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { MoveTuning } from '../move';
import type { MotionNeed, MotionRequest } from '../anim/motion';
import type { ActorId, Body, HurtboxDef, Intent, Senses, Vitals, VitalsDef } from './actor';
import type { ProjectileSpec } from './resolve';
import type { TokenKind } from './squad';

/**
 * Moves as data, and the one interpreter that runs them for every actor. Ram's fire and a brute's overhead slam are
 * the same kind of thing: a named timeline of phases, the windows in which other moves may cut it, what it hits and
 * when, what protects its user, and the motion it needs. A hero file and a category file each hold a Kit; the act
 * system reads only the Kit, so a new demon attack is a data edit and never an edit here.
 *
 * Two tracks per actor. The body track always runs exactly one body move (locomotion when nothing else). The upper
 * track runs at most one upper move (the bow's draw, hold, release). A body move declares whether it frees the upper
 * track: the shoot-dodge dive does, so Ram aims and looses mid-air; a roll does not. That one flag is how "aim while
 * running, sliding, diving or lying in a last stand" falls out of the table instead of special cases.
 *
 * Locomotion is the body track with nothing running (`ActState.body` null), and anything may start from it, cooldowns
 * and tokens allowing. Two transitions are not cancels but forced by vitals: `lastStand` when the hero's health first
 * reaches zero, `death` when an actor dies. Incoming reactions cut any move whose iframes do not cover the tick.
 *
 * Gameplay owns time. Phase lengths are seconds of actor time in the Kit. The motion source is told the phase and
 * the progress through it and fits its motion to that (motion.ts), so F1 tunes an attack before M1 has its motion.
 */

/** A phase's name. The windup, active and recover triple is the attack convention; other moves name their own. */
export type PhaseName = string;

export interface Phase {
  readonly name: PhaseName;
  readonly dur: Seconds;
}

/** A point in a move: a phase and a share of it, 0..1. `[phase, 0]` is the phase's first tick. */
export type Mark = readonly [phase: PhaseName, u: number];

/** A window from one mark to another, inclusive; `'end'` runs to the move's end. `'any'` is the whole move. */
export type Window = readonly [from: Mark, to: Mark | 'end'] | 'any';

/* ---------------------------------------------------------------------------------------------------------------
 * Hits. A hit shape is placed by resolve each tick it is active: bone shapes from the final pose, root shapes from
 * the body. A missile spawns a projectile instead, which resolve owns from then on.
 * -------------------------------------------------------------------------------------------------------------- */

export type HitShape =
  /** A capsule on a bone, swept from last tick's place to this one's, so a fast swing never tunnels. */
  | { readonly kind: 'blade'; readonly bone: HurtboxDef['bone']; readonly from: Vec3; readonly to: Vec3; readonly radius: number }
  /** A horizontal arc in front, `angle` its full width, between two heights above the feet. */
  | { readonly kind: 'arc'; readonly radius: number; readonly angle: Radians; readonly height: readonly [lo: number, hi: number] }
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
  /** When it is live. A missile spawns on the window's first tick. */
  readonly live: Window;
  readonly damage: number;
  readonly poise: number;
  readonly reaction: Reaction;
  /** Knockback speed along the hit's direction, m/s. */
  readonly push: number;
  /** Unblockable attacks cannot be stopped by cover; their telegraph says so (a red flash). */
  readonly throughCover?: boolean;
}

/**
 * The counter that beats an attack. Each names the player skill it rewards, and the probe logs which one landed.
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

/** How an attack warns. Each is a cue the renderer and the audio draw; `lead` is seconds before the hit goes live. */
export interface Telegraph {
  readonly cue: 'glint' | 'roar' | 'groundRing' | 'windBack' | 'redFlash' | 'chant' | 'stamp' | 'crouch';
  readonly lead: Seconds;
}

/* ---------------------------------------------------------------------------------------------------------------
 * A move.
 * -------------------------------------------------------------------------------------------------------------- */

export interface MoveDef<M extends string> {
  readonly track: 'body' | 'upper';
  readonly phases: readonly [Phase, ...Phase[]];
  /** Body moves only: whether the upper track stays free for aiming and firing during it. */
  readonly upper?: 'free' | 'claimed';
  /** The moves that may cut this one, and when. A move absent here cannot cut it. */
  readonly cancels: { readonly [K in NoInfer<M>]?: Window };
  /** Where it goes on its own when its last phase ends. Absent: locomotion (body) or nothing (upper). */
  readonly then?: NoInfer<M>;
  /** From here on the stick takes the body back to locomotion: the slice's moveCancel. Absent: only at the end. */
  readonly free?: Mark;
  /** This phase lasts while the brain holds (a full draw) or until something cuts it (cover, a last stand). */
  readonly holds?: PhaseName;
  /** Invulnerable inside this window: the dodge's iframes. */
  readonly iframes?: Window;
  /** Poise damage taken is scaled by `scale` inside `window`: hyper armour on a brute's charge. */
  readonly armour?: { readonly window: Window; readonly scale: number };
  readonly hits?: readonly HitSpec[];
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
  /** Slide: speed decays from the entry speed by `friction` m/s², so its distance grows with how fast he came in. */
  | { readonly kind: 'slide'; readonly friction: number; readonly minEntry: number }
  | { readonly kind: 'vault'; readonly over: number; readonly height: number }
  | { readonly kind: 'jump'; readonly up: number }
  | { readonly kind: 'rooted' };

/**
 * Everything an actor brings to the world: its moves, its vitals, its hurtboxes, its senses and its locomotion law.
 * A hero file and a category file each build one. `M` is the kit's own move ids, so a cancel table naming a move the
 * kit lacks fails to compile.
 */
export interface Kit<M extends string = string> {
  /** The kit's move ids are inferred from these keys alone; every other mention of a move is checked against them. */
  readonly moves: { readonly [K in M]: MoveDef<M> };
  readonly vitals: VitalsDef;
  readonly hurtboxes: readonly HurtboxDef[];
  readonly senses: Senses;
  readonly locomotion: Partial<MoveTuning>;
  /** Which move each reaction plays. Every kit must answer every reaction, so a new reaction fails every kit. */
  readonly reactions: { readonly [R in Reaction]: NoInfer<M> };
  readonly death: NoInfer<M>;
  /** The hero's only: the move vitals force when health first reaches zero. */
  readonly lastStand?: NoInfer<M>;
}

/** A move of some actor, for percepts and logs. */
export interface MoveRef {
  readonly actor: ActorId;
  readonly move: string;
  readonly instance: number;
}

/* ---------------------------------------------------------------------------------------------------------------
 * The interpreter's state and output.
 * -------------------------------------------------------------------------------------------------------------- */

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

/** Written only by the act system. */
export interface ActState<M extends string> {
  readonly body: Running<M> | null;
  readonly upper: Running<M> | null;
  /** A want that could not start, and the real-time tick it expires on. */
  readonly buffered: { readonly want: M; readonly until: number } | null;
  /** World time each move may start again. */
  readonly ready: { readonly [K in M]?: Seconds };
  readonly nextInstance: number;
}

/** What this tick's act step hands the rest of the tick. */
export interface ActOut<M extends string> {
  readonly state: ActState<M>;
  /** The velocity the actor's feet ask for, before collision. The move system integrates it. */
  readonly want: Vec3;
  readonly facing: { readonly goal: Radians | null; readonly halflife: Seconds };
  readonly invulnerable: boolean;
  /** Poise damage scale this tick (armour), 1 without. */
  readonly armour: number;
  /** Hits live this tick, for resolve to place and test. */
  readonly live: readonly { readonly ref: MoveRef; readonly hit: HitSpec; readonly first: boolean }[];
  /** What the body and the upper body should show, for the motion source. */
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
  /** Real ticks, for the input buffer, which stays real time so a press's timing feels the same in slow motion. */
  readonly tick: number;
}

/**
 * One tick of one actor's moves, pure. Order inside: advance clocks, end finished phases, take incoming reactions
 * (they cancel anything, iframes aside), take the buffered want then this tick's want by the cancel table, then
 * drive, facing, live hits and the motion request. Running twice on the same inputs gives the same output.
 */
export function stepAct<M extends string>(s: ActState<M>, ctx: ActCtx<M>): ActOut<M> {
  void s;
  void ctx;
  throw new Error('not implemented: P1');
}

export function initAct<M extends string>(): ActState<M> {
  return { body: null, upper: null, buffered: null, ready: {}, nextInstance: 1 };
}

/** The phase and its share at actor time `t`, or null once the last phase is over. */
export function phaseAt(phases: readonly Phase[], t: Seconds): Mark | null {
  void phases;
  void t;
  throw new Error('not implemented: P1');
}

/** Whether `t` lies inside `w` on this move's timeline. */
export function inWindow(phases: readonly Phase[], w: Window, t: Seconds): boolean {
  void phases;
  void w;
  void t;
  throw new Error('not implemented: P1');
}

/** Input presses wait this long, real time, for the move they ask for to become legal: the slice's 9 ticks. */
export const BUFFER: Seconds = 0.15;

/** Identity, so a kit file reads as a declaration and its cancel table is checked against its own move ids. */
export function defineKit<M extends string>(kit: Kit<M>): Kit<M> {
  return kit;
}
