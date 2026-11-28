import type { Radians, Seconds, Vec2, Vec3 } from './math';
import type { InputFrame } from './input';
import type { Character, Clip, ClipNeed, CoreClip } from './character';
import type { ActClip } from './anim/animator';

/* ----------------------------------------------------------------------------------------------------------------
 * A hero file (src/heroes/ram.ts) is a HeroDef: which character file, which extra clips it needs, and its moves.
 * Times inside a clip are Moments that point at the sidecar's events, so a window follows C1's retiming.
 * -------------------------------------------------------------------------------------------------------------- */

export type Moment = Seconds | { readonly event: string; readonly plus?: Seconds } | 'end';

export interface DashDef {
  readonly distance: number;
  readonly duration: Seconds;
  /** Invulnerable from..to, seconds from the dash's first tick. */
  readonly iframes: readonly [from: Seconds, to: Seconds];
  readonly cooldown: Seconds;
}

export type Reach =
  | { readonly kind: 'ray'; readonly range: number }
  | { readonly kind: 'arc'; readonly radius: number; readonly angle: Radians };

export interface AttackStep<C extends string> {
  readonly clip: C | CoreClip;
  readonly rate?: number;
  /** When the hit is tested, once. Null for a step that only winds up. */
  readonly active: Moment | null;
  readonly reach?: Reach;
  /** A dash cuts the step anywhere in this window. */
  readonly dashCancel: readonly [from: Moment, to: Moment];
  /** From here on, the stick takes the hero back to running. */
  readonly moveCancel: Moment;
  /** `auto` flows into the next step at this clip's end; `press` needs A from `from` on. Absent on the last step. */
  readonly next?: { readonly on: 'auto' } | { readonly on: 'press'; readonly from: Moment };
}

export interface HeroDef<C extends string> {
  /** public/chars/<file>.glb and <file>.json. Swapping Ram in is replacing those two files. */
  readonly file: string;
  /** Clips this hero needs beyond the core set, and what to do if one is missing. */
  readonly clips: { readonly [K in C]: ClipNeed };
  readonly dash: DashDef;
  readonly attack: readonly AttackStep<C>[];
  readonly move?: Partial<MoveTuning>;
}

export function defineHero<C extends string>(def: HeroDef<C>): HeroDef<C> {
  return def;
}

/** The controller's numbers. The hero tests pin what they imply: time to run speed, stop distance, turn radius. */
export interface MoveTuning {
  readonly walk: number;
  readonly run: number;
  readonly sprint: number;
  /** Stick length where walking becomes running. Below it speed scales with the stick. */
  readonly runFrom: number;
  /** Velocity damper halflives. Small is snappy, large is heavy. */
  readonly accelHalflife: Seconds;
  readonly brakeHalflife: Seconds;
  /** Facing spring halflife, lerped by speed from standing to running. */
  readonly turnHalflife: { readonly still: Seconds; readonly run: Seconds };
  readonly gravity: number;
  readonly airControl: number;
}

export const MOVE: MoveTuning = {
  walk: 1.7,
  run: 5.6,
  sprint: 8.2,
  runFrom: 0.55,
  accelHalflife: 0.07,
  brakeHalflife: 0.09,
  turnHalflife: { still: 0.03, run: 0.06 },
  gravity: 24,
  airControl: 0.35,
};

/* ----------------------------------------------------------------------------------------------------------------
 * The action state machine. Locomotion is one state: starts, stops and turns belong to the animator and never gate
 * the capsule, which is why control is never late.
 *
 *              A pressed               B pressed                 a strike reaches him        its time runs out
 *   move       attack step 0           dash (cooldown allowing)  hurt                        -
 *   dash       buffer                  buffer                    dodged inside iframes,      move; sprint while B is
 *                                                                else hurt                   held and the stick is out
 *   attack i   step i+1 inside `next`, dash inside dashCancel,   hurt                        step i+1 (auto) or move;
 *              else buffer             else buffer                                           the stick after moveCancel
 *   hurt       buffer                  dash after `recover`      hurt again                  move
 *
 * A press the current state cannot take is buffered for 9 ticks (150 ms) and fires on the first tick it is legal.
 * -------------------------------------------------------------------------------------------------------------- */

export type Action =
  | { readonly kind: 'move'; readonly sprint: boolean }
  | { readonly kind: 'dash'; readonly t: Seconds; readonly dir: Vec2; readonly id: number }
  | { readonly kind: 'attack'; readonly step: number; readonly t: Seconds; readonly id: number; readonly hit: boolean }
  | { readonly kind: 'hurt'; readonly t: Seconds; readonly from: Vec2; readonly id: number };

export interface HeroState {
  readonly action: Action;
  /** The capsule's velocity after the last physics step: what happened, walls included. */
  readonly vel: Vec3;
  readonly facing: Radians;
  readonly facingVel: number;
  /**
   * The camera yaw the stick is read against. It follows the camera only while the stick is centred or swings more
   * than 35°, so an auto-recentring camera never bends a run the player holds straight.
   */
  readonly basis: Radians;
  readonly buffered: { readonly verb: 'attack' | 'dash'; readonly until: number } | null;
  readonly dashReady: number;
  readonly nextId: number;
}

/** A hazard a mechanic aimed at the hero. The hero's step alone decides whether it lands. */
export interface Strike {
  readonly at: Vec3;
  readonly radius: number;
  readonly power: number;
}

/** The hero's hit on the tick it is active; the game tests it against mechanics' props. */
export type HeroHit =
  | { readonly kind: 'ray'; readonly from: Vec3; readonly dir: Vec3; readonly range: number }
  | { readonly kind: 'arc'; readonly centre: Vec3; readonly facing: Radians; readonly radius: number; readonly angle: Radians };

/** One-shot facts for cues and the probe. `buffered` presses are left out of input-to-motion. */
export type HeroEvent = 'dash' | 'attack' | 'hurt' | 'dodged' | 'buffered';

export interface HeroWorld {
  readonly tick: number;
  readonly def: ResolvedHero;
  /** Last tick's camera yaw. */
  readonly cameraYaw: Radians;
  readonly pos: Vec3;
  readonly grounded: boolean;
  /** Last tick's strikes from every mechanic. */
  readonly strikes: readonly Strike[];
  /** Where the head is looking, if anywhere: the bow turns him toward it. */
  readonly look: Vec3 | null;
}

export interface HeroStep {
  readonly state: HeroState;
  /** Wanted velocity for this tick, before collision. */
  readonly want: Vec3;
  /** The one-shot the body should show, on the action's own clock; null while moving. */
  readonly act: ActClip | null;
  readonly hit: HeroHit | null;
  readonly invulnerable: boolean;
  readonly events: readonly HeroEvent[];
}

/** A HeroDef with every Moment resolved against the loaded clips. Built once at load; the step reads only this. */
export interface ResolvedHero {
  readonly height: number;
  readonly move: MoveTuning;
  readonly dash: DashDef & { readonly clip: Clip };
  readonly attack: readonly {
    readonly clip: Clip;
    readonly rate: number;
    readonly length: Seconds;
    readonly active: Seconds | null;
    readonly reach: Reach | null;
    readonly dashCancel: readonly [Seconds, Seconds];
    readonly moveCancel: Seconds;
    readonly next: { readonly on: 'auto' } | { readonly on: 'press'; readonly from: Seconds } | null;
  }[];
  readonly hurt: { readonly clip: Clip | null; readonly length: Seconds; readonly recover: Seconds };
}

/** Fails at load, naming the hero file and the step, when a Moment names an event its clip's sidecar lacks. */
export function resolveHero<C extends string>(def: HeroDef<C>, ch: Character<HeroDef<C>['clips']>): ResolvedHero {
  throw new Error('not implemented');
}

export function initHero(facing: Radians, cameraYaw: Radians): HeroState {
  throw new Error('not implemented');
}

/**
 * One tick of the hero, pure. Velocity answers the input on this same tick, which is what makes input-to-motion
 * zero ticks.
 */
export function stepHero(s: HeroState, input: InputFrame, w: HeroWorld): HeroStep {
  // 1. clock: the action's t += dt (attacks at their rate).
  // 2. strikes: one whose sphere reaches the capsule lands unless dashing inside iframes ('dodged' then);
  //    landing → hurt, knockback away from it, 'hurt'.
  // 3. verbs: attack / dash pressed, or buffered and still fresh → the table above; not legal now → buffer.
  // 4. ends: a clip that ran out → next step (auto) or move; dash end → move, sprint if B held and the stick is out.
  // 5. basis: = cameraYaw while |stick| < deadzone or the stick swung > 35° since it was latched; else unchanged.
  // 6. velocity, by action:
  //    move    goal = rotate(stick, basis) * speedFor(|stick|, sprint)
  //            vel.xz = damp2(vel.xz, goal, |goal| > |vel| ? accelHalflife : brakeHalflife)  (scaled by airControl aloft)
  //    dash    vel.xz = dir * dashSpeed(t)  (an ease-out whose integral over `duration` is `distance`)
  //    attack  goal 0 at brakeHalflife: the bow plants him; facing turns toward `look` if there is one
  //    hurt    the knockback decays at brakeHalflife
  //    vel.y   grounded ? -2 (keeps the capsule snapped) : vel.y - gravity * dt
  // 7. facing: springAngle toward the velocity's heading, or the stick's below 0.3 m/s;
  //    halflife = lerp(still, run, speed / run).
  throw new Error('not implemented');
}
