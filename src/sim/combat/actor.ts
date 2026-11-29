import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { InputFrame } from '../input';
import type { Stance } from '../anim/motion';
import type { AimTarget } from './aim';
import type { Kit, MoveRef } from './moves';
import type { ControlSettings } from './controls';
import type { CoverId } from './cover';
import type { Role, TokenKind } from './squad';

/**
 * One combat world: Ram and every demon are actors of one shape. An actor is a body, vitals, hurtboxes and a brain.
 * The brain is the only thing that differs in kind: Ram's reads the InputFrame, a demon's reads its percept and its
 * squad orders. Both write the same Intent, and from there one action interpreter, one physics pass, one pose
 * pipeline and one hit resolver run over every actor alike.
 *
 * One writer per piece of state. Each table below is written by exactly one system (world.ts lists the order) and
 * read by the others as last written:
 *
 *   table      writer (file)              read by
 *   roster     encounter (encounter.ts)   everyone
 *   percept    perceive (perceive.ts)     decide, direct
 *   orders     direct (squad.ts)          decide
 *   intent     decide (each Brain)        focus, act, lens
 *   act        act (moves.ts)             move, pose, resolve, perceive
 *   body       move (physics.ts)          everyone, next system on
 *   pose       pose (anim/)               resolve, frame
 *   vitals     resolve (resolve.ts)       act (next tick), focus, decide
 *
 * A system that wants another table changed emits an event its owner reads next tick: a hit becomes a reaction on
 * the victim's next act step, as the slice's strikes did, so the order of actors inside a system never matters.
 */

export type ActorId = number & { readonly __actor: unique symbol };

export type Faction = 'ayodhya' | 'rakshasa';

/** Who may hurt whom. Friendly fire is off by construction: resolve tests a hit only against hostile hurtboxes. */
export const HOSTILE = {
  ayodhya: ['rakshasa'],
  rakshasa: ['ayodhya'],
} as const satisfies Record<Faction, readonly Faction[]>;

/** The capsule. Written only by the move system, after physics. */
export interface Body {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly facing: Radians;
  readonly facingVel: number;
  readonly grounded: boolean;
  /** The cover this actor occupies, or null. Its own act state decides it; the cover map derives occupancy from these. */
  readonly cover: CoverId | null;
}

/**
 * Health and poise. Written only by resolve. Poise is the stagger pool: each hit takes `poise` from it, it refills
 * after `regenDelay` without a hit, and at zero the hit's reaction escalates one step (flinch, stagger, knockdown).
 */
export interface Vitals {
  readonly health: number;
  readonly poise: number;
  /** World time of the last hit taken, for poise regeneration and the director's "under pressure" read. */
  readonly lastHit: Seconds;
  readonly state: VitalState;
}

/**
 * `lastStand` is the hero's only: at zero health he goes down into a short slow-motion window. Killing `by`, or a
 * headshot on anyone, inside it recovers him and spends the meter; the window running out is death. Demons go
 * straight from `up` to `dead`.
 */
export type VitalState =
  | { readonly kind: 'up' }
  | { readonly kind: 'lastStand'; readonly by: ActorId; readonly until: Seconds }
  | { readonly kind: 'dead'; readonly at: Seconds };

export interface VitalsDef {
  readonly health: number;
  readonly poise: number;
  readonly regenDelay: Seconds;
  /** Poise per second once regenerating. */
  readonly regen: number;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Hurtboxes ride bones. A kit names them by bone role; the load boundary resolves each role against the rig and fails
 * naming the file and the role, so nothing downstream checks again. Resolve places them each tick from the final pose.
 * -------------------------------------------------------------------------------------------------------------- */

/**
 * Bone roles a kit may name. Body roles are the slice's (`Rig`); the arm roles are new and need the sidecar's role
 * map to carry them (open question for M1 and C1).
 */
export type BoneRole =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'thigh_L' | 'shin_L' | 'foot_L' | 'thigh_R' | 'shin_R' | 'foot_R'
  | 'upperarm_L' | 'forearm_L' | 'hand_L' | 'upperarm_R' | 'forearm_R' | 'hand_R';

/** Where a hit lands decides its multiplier. `weak` is a category's exposed spot (a brute's back, say). */
export type HurtZone = 'head' | 'torso' | 'limb' | 'weak';

export interface HurtboxDef {
  readonly bone: BoneRole;
  readonly zone: HurtZone;
  /** A capsule from `from` to `to`, metres in the bone's own space. */
  readonly from: Vec3;
  readonly to: Vec3;
  readonly radius: number;
}

/** Damage multiplier by zone. One table for every actor, so a headshot means the same thing on every demon. */
export const ZONE_DAMAGE = { head: 2.5, torso: 1, limb: 0.7, weak: 1.8 } as const satisfies Record<HurtZone, number>;

/* ---------------------------------------------------------------------------------------------------------------
 * The brain is the controller. It reads, never writes, and returns an Intent. That is the whole difference between
 * Ram and a demon as far as the world is concerned.
 * -------------------------------------------------------------------------------------------------------------- */

/**
 * What an actor wants this tick, in the terms the action interpreter speaks. The hero's brain maps buttons to moves
 * in context (Dodge with Aim held is the shoot-dodge); a demon's brain picks a move by utility. Either way the act
 * system alone decides whether the move may start now, by the kit's cancel table.
 */
export interface Intent<M extends string = string> {
  /** World-space ground direction, unit or zero, and the speed it asks for. */
  readonly move: { readonly dir: Vec2; readonly speed: number; readonly stance: Exclude<Stance, 'cover'> };
  /** Where the upper body points: a world point, or null for "look where you go". */
  readonly aim: Vec3 | null;
  /** A move asked for this tick. The act system buffers it for BUFFER (real time) if it cannot start yet. */
  readonly want: M | null;
  /** Held verbs that shape a running move: the bow's draw is held, a charge is held. */
  readonly holding: boolean;
  /** The demon's target, for tracking during windups. Null for the hero, whose aim is `aim`. */
  readonly target: ActorId | null;
}

export interface BrainCtx {
  readonly self: ActorId;
  readonly percept: Percept;
  readonly orders: Orders;
  readonly time: Seconds;
}

/** Ram's brain also reads the input, the settings and last tick's camera, since the camera's yaw and pitch are the aim. */
export interface HeroBrainCtx extends BrainCtx {
  readonly input: InputFrame;
  readonly settings: ControlSettings;
  readonly view: { readonly yaw: Radians; readonly pitch: Radians; readonly eye: Vec3 };
  /** The hostiles the crosshair can pull toward, from `aimTargets`. */
  readonly targets: readonly AimTarget[];
}

export type Brain<M extends string = string> =
  | { readonly kind: 'hero'; decide(ctx: HeroBrainCtx): Intent<M> }
  | { readonly kind: 'foe'; decide(ctx: BrainCtx): Intent<M> };

/* ---------------------------------------------------------------------------------------------------------------
 * Percept and orders: what a brain may read. Written by perceive and by the squad director.
 * -------------------------------------------------------------------------------------------------------------- */

export interface Senses {
  readonly sight: number;
  /** Full width of the view cone. */
  readonly fov: Radians;
  /** Shots and impacts inside this radius are heard through walls. */
  readonly hearing: number;
  /** How long a lost target's last known position stays trusted. */
  readonly memory: Seconds;
}

/** One hostile as this actor knows it. `visible` false means `pos` is the last known position, `seen` seconds old. */
export interface Known {
  readonly id: ActorId;
  readonly pos: Vec3;
  readonly visible: boolean;
  readonly seen: Seconds;
  /** Whether it is in cover against this actor: the director's "pressure cover" reads it. */
  readonly covered: boolean;
}

export interface Percept {
  readonly hostiles: readonly Known[];
  /** Incoming projectiles and active attacks that will reach this actor within its reaction time. */
  readonly threats: readonly { readonly from: ActorId; readonly eta: Seconds; readonly move: MoveRef }[];
}

/** The director's word to one demon. The hero gets `NO_ORDERS`. */
export interface Orders {
  readonly role: Role;
  /** Tokens held: a melee or ranged attack that needs a token may start only while holding one. */
  readonly tokens: readonly TokenKind[];
  /** A place to be: a cover to take, a flank point to reach. */
  readonly goal: { readonly at: Vec2; readonly cover: CoverId | null } | null;
}

export const NO_ORDERS: Orders = { role: 'free', tokens: [], goal: null };

/* ---------------------------------------------------------------------------------------------------------------
 * The roster: who exists. Written only by the encounter system (spawn at a wave, despawn after death's linger).
 * -------------------------------------------------------------------------------------------------------------- */

export interface ActorSpec<M extends string = string> {
  readonly id: ActorId;
  readonly faction: Faction;
  /** The character file (public/chars/<file>.glb). */
  readonly file: string;
  readonly kit: Kit<M>;
  readonly brain: Brain<M>;
}
