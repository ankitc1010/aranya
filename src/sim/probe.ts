import type { Vec2, Vec3 } from './math';
import type { InputFrame } from './input';
import type { HeroStep } from './hero';
import type { AnimSample } from './anim/animator';

/**
 * The simulation's half of the measurements: animation quality and input latency, gathered from what each tick
 * already produced. The shell owns frame times and render counts; the page hook merges the two halves when read,
 * and neither writes the other's numbers. Pure enough to unit-test: feed it records, read numbers.
 */
export interface SimMetrics {
  readonly ticks: number;
  /** Horizontal travel of each foot while its source says it is planted, per contact, in cm. */
  readonly footSlideCm: { readonly contacts: number; readonly max: number; readonly p95: number };
  /**
   * Largest per-joint rotation change in one tick during a blend, and the worst ratio of a blend tick's change to the
   * playing clips' own largest change (AnimSample.naturalDeg). The gate is worstRatio <= 1.5: a transition never moves
   * a joint faster than the clips themselves do.
   */
  readonly poseJumpDeg: { readonly blendTicks: number; readonly max: number; readonly worstRatio: number };
  /** Ticks from an input to the first tick the hero's motion answers it. */
  readonly inputToMotion: { readonly samples: number; readonly max: number; readonly mean: number };
  /** Applied roll against atan(lateral acceleration / g): worst error and the lag that fits best. */
  readonly lean: { readonly samples: number; readonly maxDeg: number; readonly rmsErrorDeg: number; readonly lagTicks: number };
}

export interface TickRecord {
  readonly input: InputFrame;
  /** The stick turned into world space by the hero's basis. */
  readonly wish: Vec2;
  readonly hero: HeroStep;
  /** The capsule's actual velocity this tick and last. */
  readonly vel: Vec3;
  readonly lastVel: Vec3;
  readonly anim: AnimSample;
}

export interface Probe {
  record(r: TickRecord): void;
  read(): SimMetrics;
  /** Starts a measured segment. */
  reset(): void;
}

export function createProbe(): Probe {
  // input to motion:
  //   an input at tick t0: A or B pressed, the stick leaving the deadzone, or the stick swinging > 45° from the last one.
  //   answered at t1: the action's id changed (A, B), or (vel - lastVel) · wish > 0.05 m/s (the stick).
  //   presses the hero buffered are left out: their wait is the buffer's design, not latency.
  //   unanswered after 30 ticks counts as 30, so a lost input is loud.
  // foot slide: per foot, on planting start = at.xz; while planted slide = max(slide, |at.xz - start|); push on lift.
  // pose jump: on blending ticks, max = max(max, jumpDeg) and worstRatio = max(worstRatio, jumpDeg / naturalDeg).
  // lean: error = appliedDeg - physicalDeg each tick; lag = the shift of 0..12 ticks that minimises the RMS error.
  throw new Error('not implemented');
}
