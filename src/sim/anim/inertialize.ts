import type { Seconds } from '../math';
import { copyPose, mulQuat, type Pose } from '../pose';
import type { Loco } from './locomotion';
import { diffQuat, expQuat, logQuat } from './quat';

/**
 * Inertialization: on a change of source the new source plays at once, plus an offset that makes it match what was
 * on screen, and the offset decays to zero. Unlike a crossfade it evaluates one source, keeps the old motion's
 * velocity (so nothing stops dead and nothing pops), and a new change mid-decay simply re-measures.
 *
 * One state per joint: an offset rotation vector and its angular velocity, and a translation offset and its velocity.
 * Scale is not blended: it is a prop's visibility, so the new source's scale shows on the tick it is entered.
 */
export interface Inertializer {
  /**
   * Called on the tick the source changes, before `apply`. `shown` and `shownPrev` are this stage's last two
   * outputs; `next` and `nextPrev` are the new source sampled now and one tick earlier.
   */
  transition(shown: Pose, shownPrev: Pose, next: Pose, nextPrev: Pose, halflife: Seconds, dt: Seconds): void;
  /** out = source + the decaying offset. Returns true while an offset is alive: the probe's "in a blend". */
  apply(source: Pose, out: Pose, dt: Seconds): boolean;
  /** After `apply`: the largest rotation offset left on any of the joints it was created to watch, degrees. */
  readonly offsetDeg: number;
}

/** Halflife by the source being entered. Short into actions (a dash reads at once), longer into the gait cycle. */
export const BLEND_HALFLIFE = { cycle: 0.1, start: 0.06, stop: 0.08, turn: 0.07, act: 0.05 } as const satisfies Record<Loco['kind'] | 'act', Seconds>;

/**
 * A still pose has no natural motion to judge a jump by, and float32 angles carry about 0.04 degrees of noise, so
 * every jump is judged against at least this much: 15 degrees a second, slower than anything reads as a pop.
 */
export const NATURAL_FLOOR_DEG = 0.25;

/** Below these the offset is invisible and the inertializer copies the source through. */
const DEAD = { rad: 1e-4, radPerS: 1e-3, m: 1e-5, mPerS: 1e-4 };

/** `watch` lists the joints `offsetDeg` reads; every joint when absent. */
export function createInertializer(joints: number, watch?: ArrayLike<number>): Inertializer {
  const xr = new Float32Array(joints * 3), vr = new Float32Array(joints * 3);
  const xt = new Float32Array(joints * 3), vt = new Float32Array(joints * 3);
  const q = new Float32Array(4), w = new Float32Array(6);
  let halflife = 0.1;
  let alive = false;
  let offset = 0;
  const watched = watch ?? Array.from({ length: joints }, (_, j) => j);

  return {
    get offsetDeg() {
      return offset;
    },

    transition(shown, shownPrev, next, nextPrev, hl, dt) {
      // `shown` already carries any live offset, so measuring from it replaces that offset instead of stacking on it.
      for (let j = 0; j < joints; j += 1) {
        const r = j * 4, k = j * 3;
        diffQuat(shown.rot, r, next.rot, r, q, 0);
        logQuat(q, 0, xr, k);
        diffQuat(shown.rot, r, shownPrev.rot, r, q, 0);
        logQuat(q, 0, w, 0);
        diffQuat(next.rot, r, nextPrev.rot, r, q, 0);
        logQuat(q, 0, w, 3);
        for (let c = 0; c < 3; c += 1) {
          vr[k + c] = (w[c]! - w[3 + c]!) / dt;
          xt[k + c] = shown.pos[k + c]! - next.pos[k + c]!;
          vt[k + c] = (shown.pos[k + c]! - shownPrev.pos[k + c]! - (next.pos[k + c]! - nextPrev.pos[k + c]!)) / dt;
        }
      }
      halflife = hl;
      alive = true;
    },

    apply(source, out, dt) {
      if (!alive) {
        copyPose(source, out);
        offset = 0;
        return false;
      }
      // A critically damped spring toward zero per component (Holden, "Spring-It-On"), the same law as math.spring.
      const y = (2 * Math.LN2) / halflife;
      const e = Math.exp(-y * dt);
      let peak = 0, peakV = 0, peakT = 0, peakVT = 0;
      for (let k = 0; k < joints * 3; k += 1) {
        const j1 = vr[k]! + xr[k]! * y;
        xr[k] = e * (xr[k]! + j1 * dt);
        vr[k] = e * (vr[k]! - j1 * y * dt);
        peak = Math.max(peak, Math.abs(xr[k]!));
        peakV = Math.max(peakV, Math.abs(vr[k]!));
        const t1 = vt[k]! + xt[k]! * y;
        xt[k] = e * (xt[k]! + t1 * dt);
        vt[k] = e * (vt[k]! - t1 * y * dt);
        peakT = Math.max(peakT, Math.abs(xt[k]!));
        peakVT = Math.max(peakVT, Math.abs(vt[k]!));
      }
      for (let j = 0; j < joints; j += 1) {
        const k = j * 3;
        expQuat(xr[k]!, xr[k + 1]!, xr[k + 2]!, q, 0);
        mulQuat(q, 0, source.rot, j * 4, out.rot, j * 4);
        out.pos[k] = source.pos[k]! + xt[k]!;
        out.pos[k + 1] = source.pos[k + 1]! + xt[k + 1]!;
        out.pos[k + 2] = source.pos[k + 2]! + xt[k + 2]!;
      }
      out.scl.set(source.scl);
      offset = 0;
      for (let i = 0; i < watched.length; i += 1) {
        const k = watched[i]! * 3;
        offset = Math.max(offset, Math.hypot(xr[k]!, xr[k + 1]!, xr[k + 2]!));
      }
      offset *= 180 / Math.PI;
      alive = peak > DEAD.rad || peakV > DEAD.radPerS || peakT > DEAD.m || peakVT > DEAD.mPerS;
      return true;
    },
  };
}
