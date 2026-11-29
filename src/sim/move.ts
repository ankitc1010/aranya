import type { Radians, Seconds } from './math';

export interface MoveTuning {
  readonly walk: number;
  readonly run: number;
  readonly sprint: number;
  /** Stick length where walking becomes running. Below it speed scales with the stick. */
  readonly runFrom: number;
  /** Velocity damper halflives. Small is snappy, large is heavy. */
  readonly accelHalflife: Seconds;
  readonly brakeHalflife: Seconds;
  /**
   * The most his feet can push sideways or back, m/s². A turn at speed widens and a stop lengthens to stay inside
   * them; a slow one feels neither.
   */
  readonly maxTurn: number;
  readonly maxBrake: number;
  /** The least he brakes by while slowing, m/s². */
  readonly minBrake: number;
  /** Facing spring halflife, lerped by speed from standing to running. */
  readonly turnHalflife: { readonly still: Seconds; readonly run: Seconds };
  /** How fast a moving hero's heading swings toward the stick. The speed damps on its own. */
  readonly steerHalflife: Seconds;
  /**
   * A stick further than this off his heading is a reversal: he plants and brakes along his heading, then pivots
   * where he stops and runs back, instead of carving round.
   */
  readonly pivotFrom: Radians;
  /**
   * Slow, with the stick further than pivotHold off his facing, he turns on his planted feet before he pushes off,
   * creeping toward the stick at no more than pivotCreep.
   */
  readonly pivotHold: Radians;
  readonly pivotCreep: number;
  readonly gravity: number;
  readonly airControl: number;
}

export const G = 9.81;

export const MOVE: MoveTuning = {
  walk: 1.7,
  run: 5.6,
  sprint: 7.8,
  runFrom: 0.55,
  accelHalflife: 0.07,
  brakeHalflife: 0.05,
  maxTurn: 2.5 * G,
  maxBrake: 2.5 * G,
  minBrake: 1 * G,
  turnHalflife: { still: 0.05, run: 0.05 },
  steerHalflife: 0.05,
  pivotFrom: 2,
  pivotHold: 1.05,
  pivotCreep: 0.15,
  gravity: 24,
  airControl: 0.35,
};
