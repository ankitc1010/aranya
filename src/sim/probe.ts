import { wrapAngle, type Vec2, type Vec3 } from './math';
import { hasVerb, type InputFrame } from './input';
import type { Action, HeroStep } from './hero';
import type { AnimSample } from './anim/animator';

/**
 * The simulation's half of the measurements: animation quality and input latency, gathered from what each tick
 * already produced. The shell owns frame times and render counts; the page hook merges the two halves when read,
 * and neither writes the other's numbers. Pure enough to unit-test: feed it records, read numbers.
 */
export interface SimMetrics {
  readonly ticks: number;
  /**
   * Horizontal travel of each foot while its source says it is planted, per contact, in cm: the farthest the foot got
   * from where it landed. A contact still planted when read counts as if it lifted then, so a sliding idle is seen.
   */
  readonly footSlideCm: { readonly contacts: number; readonly max: number; readonly p95: number };
  /**
   * Largest per-joint rotation change in one tick during a blend, and the worst ratio of a blend tick's change to the
   * playing clips' own largest change (AnimSample.naturalDeg). The gate is worstRatio <= 1.5: a transition never moves
   * a joint faster than the clips themselves do.
   */
  readonly poseJumpDeg: { readonly blendTicks: number; readonly max: number; readonly worstRatio: number };
  /**
   * Ticks from an input to the first tick the hero's motion answers it, 0 when it answers on its own tick.
   *   an input:  A or B pressed; or, while he is free to move, the stick leaving the deadzone or swinging more than
   *              45° from the last stick input. A stick held during a dash, a shot or a hit waits by design.
   *   answered:  the action changed (a new dash, shot or hit), for A and B; for the stick, the velocity changed by more
   *              than 0.05 m/s along the way it points.
   *   A press the hero buffered is left out: its wait is the buffer's design. One unanswered after 30 ticks counts 30.
   */
  readonly inputToMotion: { readonly samples: number; readonly max: number; readonly mean: number };
  /**
   * Applied roll against atan(lateral acceleration / g). The lag is the shift of the applied series, 0 to 12 ticks
   * later, that fits the physical one best; rmsErrorDeg and maxDeg (the worst absolute error) are taken at that lag.
   */
  readonly lean: { readonly samples: number; readonly maxDeg: number; readonly rmsErrorDeg: number; readonly lagTicks: number };
}

export interface TickRecord {
  readonly input: InputFrame;
  /** The direction the stick asks for in world space, unit length, or zero when centred (HeroStep.intent.dir). */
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

const ANSWERED = 0.05;
const GIVE_UP = 30;
const SWING = Math.PI / 4;
const MAX_LAG = 12;
const STICK_OUT = 0.02;

interface Pending {
  readonly at: number;
  readonly by: 'action' | 'stick';
  readonly wish: Vec2;
}

interface Foot {
  planted: boolean;
  from: Vec2;
  slide: number;
}

export function createProbe(): Probe {
  let ticks = 0;
  let pending: Pending[] = [];
  let latencies: number[] = [];
  let slides: number[] = [];
  let jump = { blendTicks: 0, max: 0, worstRatio: 0 };
  let lean: { applied: number; physical: number }[] = [];
  let feet: Record<'l' | 'r', Foot> = { l: { planted: false, from: [0, 0], slide: 0 }, r: { planted: false, from: [0, 0], slide: 0 } };
  // Carried across segments: what the last tick showed, so a reset never invents an input.
  let lastAction: string | null = null;
  let lastStick: number | null = null;

  const actionKey = (a: Action) => (a.kind === 'move' ? 'move' : `${a.kind}:${a.id}`);

  return {
    record(r) {
      ticks += 1;
      const key = actionKey(r.hero.state.action);
      const changed = lastAction !== null && key !== lastAction;
      lastAction = key;

      for (const verb of ['attack', 'dash'] as const) {
        if (!hasVerb(r.input.pressed, verb)) continue;
        if (r.hero.events.includes('buffered') && !changed) continue;
        pending.push({ at: ticks, by: 'action', wish: [0, 0] });
      }
      const push = Math.hypot(r.input.stick[0], r.input.stick[1]);
      if (push > STICK_OUT) {
        const angle = Math.atan2(r.input.stick[0], r.input.stick[1]);
        if (lastStick === null || Math.abs(wrapAngle(angle - lastStick)) > SWING) {
          if (r.hero.state.action.kind === 'move') pending.push({ at: ticks, by: 'stick', wish: r.wish });
          lastStick = angle;
        }
      } else lastStick = null;

      const dv: Vec2 = [r.vel[0] - r.lastVel[0], r.vel[2] - r.lastVel[2]];
      pending = pending.filter((p) => {
        const answered = p.by === 'action' ? changed : dv[0] * p.wish[0] + dv[1] * p.wish[1] > ANSWERED;
        if (answered || ticks - p.at >= GIVE_UP) latencies.push(answered ? ticks - p.at : GIVE_UP);
        return !answered && ticks - p.at < GIVE_UP;
      });

      for (const side of ['l', 'r'] as const) {
        const s = r.anim.feet[side], f = feet[side];
        if (s.planted && !f.planted) Object.assign(f, { planted: true, from: [s.at[0], s.at[2]], slide: 0 });
        else if (s.planted) f.slide = Math.max(f.slide, Math.hypot(s.at[0] - f.from[0], s.at[2] - f.from[1]));
        else if (f.planted) {
          f.planted = false;
          slides.push(f.slide * 100);
        }
      }

      if (r.anim.blending) {
        jump.blendTicks += 1;
        jump.max = Math.max(jump.max, r.anim.jumpDeg);
        jump.worstRatio = Math.max(jump.worstRatio, r.anim.jumpDeg === 0 ? 0 : r.anim.jumpDeg / r.anim.naturalDeg);
      }
      lean.push({ applied: r.anim.lean.appliedDeg, physical: r.anim.lean.physicalDeg });
    },

    read() {
      const all = [...slides, ...(['l', 'r'] as const).filter((s) => feet[s].planted).map((s) => feet[s].slide * 100)].sort((a, b) => a - b);
      return {
        ticks,
        footSlideCm: { contacts: all.length, max: all.at(-1) ?? 0, p95: all[Math.max(0, Math.ceil(0.95 * all.length) - 1)] ?? 0 },
        poseJumpDeg: { ...jump },
        inputToMotion: {
          samples: latencies.length,
          max: Math.max(0, ...latencies),
          mean: latencies.length === 0 ? 0 : latencies.reduce((a, b) => a + b, 0) / latencies.length,
        },
        lean: fitLean(lean),
      };
    },

    reset() {
      ticks = 0;
      pending = [];
      latencies = [];
      slides = [];
      jump = { blendTicks: 0, max: 0, worstRatio: 0 };
      lean = [];
      // A foot planted across the reset starts a fresh contact where it stands on the next tick.
      feet = { l: { planted: false, from: [0, 0], slide: 0 }, r: { planted: false, from: [0, 0], slide: 0 } };
    },
  };
}

function fitLean(s: readonly { applied: number; physical: number }[]): SimMetrics['lean'] {
  let best = { samples: s.length, maxDeg: 0, rmsErrorDeg: s.length === 0 ? 0 : Infinity, lagTicks: 0 };
  for (let lag = 0; lag <= MAX_LAG && lag < s.length; lag += 1) {
    let sq = 0, worst = 0;
    const n = s.length - lag;
    for (let i = 0; i < n; i += 1) {
      const e = s[i + lag]!.applied - s[i]!.physical;
      sq += e * e;
      worst = Math.max(worst, Math.abs(e));
    }
    const rms = Math.sqrt(sq / n);
    if (rms < best.rmsErrorDeg) best = { samples: s.length, maxDeg: worst, rmsErrorDeg: rms, lagTicks: lag };
  }
  return best;
}
