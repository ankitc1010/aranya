import type { Radians, Seconds, Vec2, Vec3 } from './math';
import type { PropKind } from './stage';
import type { Brain, Faction } from './combat/actor';
import type { Kit } from './combat/moves';

/**
 * A mechanic is one file in src/mechanics/ exporting `defineMechanic((opts) => ({ props, start }))`. A stage uses it
 * by importing it and calling it with options. It may place props, read the hero, react to his hits, and aim
 * strikes, look targets and cues at him. It can never write hero state: a strike reaches him as an incoming reaction
 * on the world's next tick, where his roll's iframes decide whether it lands.
 */
export interface MechanicSpec {
  /** Props this mechanic places. Solid ones get colliders the hero's attacks can hit. */
  readonly props: readonly { readonly kind: PropKind; readonly at: Vec2; readonly yaw?: Radians; readonly scale?: number }[];
  /**
   * Actors this mechanic places when the stage starts: a gym's training targets. They are full actors (a capsule,
   * hurtboxes on bones, vitals, reactions), so arrows, headshots and the kill cam work on them, with no demon code.
   * Their brains are the mechanic's own. Ids are given by the world.
   */
  readonly actors?: readonly { readonly faction: Faction; readonly file: string; readonly kit: Kit<string>; readonly brain: Brain<string>; readonly at: Vec2; readonly yaw?: Radians }[];
  /** Called when the stage starts. The closure it returns over is the mechanic's state. */
  start(): MechanicRun;
}

export interface MechanicRun {
  tick(ctx: MechanicCtx): void;
}

export interface MechanicCtx {
  readonly time: Seconds;
  readonly dt: Seconds;
  readonly hero: HeroView;
  /** Seeded from the stage seed and this mechanic's place in the stage's list. */
  readonly rng: () => number;
  /** The hero's hits on this mechanic's props this tick, by index into `props`. */
  readonly struck: readonly { readonly prop: number; readonly at: Vec3 }[];
  strike(s: Strike): void;
  /** A point the hero's head may turn to this tick. The game takes the nearest offer in front of him. */
  offerLook(at: Vec3, radius: number): void;
  /** The pose of one of this mechanic's props for the renderer, by index into `props`. */
  pose(prop: number, p: PropPose): void;
  cue(c: Cue): void;
}

export interface HeroView {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly facing: Radians;
  /** The body move he plays, or `loco`. */
  readonly action: string;
  readonly invulnerable: boolean;
}

/** A hazard a mechanic aims at the hero: a sphere. It knocks him back at 5 m/s per unit of power unless he dodges it. */
export interface Strike {
  readonly at: Vec3;
  readonly radius: number;
  readonly power: number;
}

/** A prop's lean about x and z, radians, and its lift. Enough for sway and knock-back. */
export interface PropPose {
  readonly tilt: Vec2;
  readonly lift: number;
}

export type Cue =
  | { readonly kind: 'vibrate'; readonly ms: number }
  | { readonly kind: 'shake'; readonly amp: number; readonly ms: number }
  | { readonly kind: 'flash'; readonly at: Vec3 };

export function defineMechanic<O>(make: (opts: O) => MechanicSpec): (opts: O) => MechanicSpec {
  return make;
}
