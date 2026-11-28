import type { Seconds } from '../math';
import type { Pose } from '../pose';
import type { Loco } from './locomotion';

/**
 * Inertialization: on a change of source the new source plays at once, plus an offset that makes it match what was
 * on screen, and the offset decays to zero. Unlike a crossfade it evaluates one source, keeps the old motion's
 * velocity (so nothing stops dead and nothing pops), and a new change mid-decay simply re-measures.
 *
 * One state per joint: an offset rotation vector and its angular velocity (6 floats), plus the hips' translation.
 */
export interface Inertializer {
  /**
   * Called on the tick the source changes, before `apply`. `shown` and `shownPrev` are this stage's last two
   * outputs; `next` and `nextPrev` are the new source sampled now and one tick earlier.
   */
  transition(shown: Pose, shownPrev: Pose, next: Pose, nextPrev: Pose, halflife: Seconds): void;
  /** out = source + the decaying offset. Returns true while an offset is alive: the probe's "in a blend". */
  apply(source: Pose, out: Pose, dt: Seconds): boolean;
}

/** Halflife by the source being entered. Short into actions (a dash reads at once), longer into the gait cycle. */
export const BLEND_HALFLIFE = { cycle: 0.1, start: 0.06, stop: 0.08, turn: 0.07, act: 0.05 } as const satisfies Record<Loco['kind'] | 'act', Seconds>;

export function createInertializer(joints: number): Inertializer {
  // transition, per joint j:
  //   q   = shown.rot[j] * conj(next.rot[j]), sign-flipped to w ≥ 0 (shortest arc)
  //   x_j = log(q)                                                         offset as a rotation vector, rad
  //   v_j = log(shown[j] * conj(shownPrev[j])) / dt - log(next[j] * conj(nextPrev[j])) / dt
  //                                                                         what was shown's angular velocity minus the new source's
  //   translations: x_t = shown.pos - next.pos per joint (most are rest offsets and stay 0), v_t likewise.
  //   A transition while an offset is alive measures from `shown`, which already includes it, so offsets never stack.
  //
  // apply, per joint and component (a critically damped spring decaying to zero, Holden's "dead blending" form):
  //   y = 2 ln2 / halflife; e = exp(-y dt)
  //   j1 = v + x y;  x = e (x + j1 dt);  v = e (v - j1 y dt)
  //   out.rot[j] = exp(x_j) * source.rot[j];  out.pos[j] = source.pos[j] + x_t[j]
  //   alive = max |x| > 1e-4 rad or max |v| > 1e-3; when not alive the loop is skipped and source is copied.
  throw new Error('not implemented');
}
