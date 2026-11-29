import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { InputFrame } from '../input';
import type { Stance } from '../anim/motion';
import type { AimTarget } from './aim';
import type { ActState, Kit, MoveRef } from './moves';
import type { ControlSettings } from './controls';
import type { CoverId, CoverMap } from './cover';
import type { Role, TokenKind } from './squad';

export type ActorId = number & { readonly __actor: unique symbol };

export type Faction = 'ayodhya' | 'rakshasa';

export const HOSTILE = {
  ayodhya: ['rakshasa'],
  rakshasa: ['ayodhya'],
} as const satisfies Record<Faction, readonly Faction[]>;

export interface Body {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly facing: Radians;
  readonly facingVel: number;
  readonly grounded: boolean;
  readonly cover: CoverId | null;
}

/**
 * Poise is the stagger pool: each hit takes `poise` from it, it refills after `regenDelay` without a hit, and at zero
 * the hit's reaction escalates one step (flinch, stagger, knockdown).
 */
export interface Vitals {
  readonly health: number;
  readonly poise: number;
  /** World time of the last hit taken. */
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

export type BoneRole =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'thigh_L' | 'shin_L' | 'foot_L' | 'thigh_R' | 'shin_R' | 'foot_R'
  | 'upperarm_L' | 'forearm_L' | 'hand_L' | 'upperarm_R' | 'forearm_R' | 'hand_R';

/** `weak` is a category's exposed spot (a brute's back, say). */
export type HurtZone = 'head' | 'torso' | 'limb' | 'weak';

export interface HurtboxDef {
  readonly bone: BoneRole;
  readonly zone: HurtZone;
  /** A capsule from `from` to `to`, metres in the bone's own space. */
  readonly from: Vec3;
  readonly to: Vec3;
  readonly radius: number;
}

/** Damage multiplier by zone. */
export const ZONE_DAMAGE = { head: 2.5, torso: 1, limb: 0.7, weak: 1.8 } as const satisfies Record<HurtZone, number>;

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
  readonly body: Body;
  readonly vitals: Vitals;
  readonly act: ActState<string>;
  /** This actor's own intent last tick; null on its first. */
  readonly last: Intent<string> | null;
  readonly cover: CoverMap;
  readonly percept: Percept;
  readonly orders: Orders;
  readonly time: Seconds;
}

/** Ram's brain also reads the input, the settings and last tick's camera. */
export interface HeroBrainCtx extends BrainCtx {
  readonly input: InputFrame;
  readonly settings: ControlSettings;
  readonly view: { readonly yaw: Radians; readonly pitch: Radians; readonly eye: Vec3 };
  readonly targets: readonly AimTarget[];
}

export type Brain<M extends string = string> =
  | { readonly kind: 'hero'; decide(ctx: HeroBrainCtx): Intent<M> }
  | { readonly kind: 'foe'; decide(ctx: BrainCtx): Intent<M> };

export interface Senses {
  readonly sight: number;
  /** Full width of the view cone. */
  readonly fov: Radians;
  /** Shots and impacts inside this radius are heard through walls. */
  readonly hearing: number;
  /** How long a lost target's last known position stays trusted. */
  readonly memory: Seconds;
}

/** `visible` false means `pos` is the last known position, `seen` seconds old. */
export interface Known {
  readonly id: ActorId;
  readonly pos: Vec3;
  readonly visible: boolean;
  readonly seen: Seconds;
  readonly stance: Stance;
  /** Whether it is in cover against this actor. */
  readonly covered: boolean;
}

export interface Percept {
  readonly hostiles: readonly Known[];
  /** Incoming projectiles and active attacks that will reach this actor within its reaction time. */
  readonly threats: readonly { readonly from: ActorId; readonly eta: Seconds; readonly move: MoveRef }[];
}

/** The hero gets `NO_ORDERS`. */
export interface Orders {
  readonly role: Role;
  /** Tokens held: a melee or ranged attack that needs a token may start only while holding one. */
  readonly tokens: readonly TokenKind[];
  /** A place to be: a cover to take, a flank point to reach. */
  readonly goal: { readonly at: Vec2; readonly cover: CoverId | null } | null;
}

export const NO_ORDERS: Orders = { role: 'free', tokens: [], goal: null };

export interface ActorSpec<M extends string = string> {
  readonly id: ActorId;
  readonly faction: Faction;
  /** The character file (public/chars/<file>.glb). */
  readonly file: string;
  readonly kit: Kit<M>;
  readonly brain: Brain<M>;
}
