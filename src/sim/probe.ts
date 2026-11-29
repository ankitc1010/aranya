import { wrapAngle, type Vec2, type Vec3 } from './math';
import type { InputFrame } from './input';
import type { AnimSample } from './anim/animator';

/**
 * The simulation's half of the measurements: animation quality and input latency, gathered from what each tick
 * already produced. The shell owns frame times and render counts; the page hook merges the two halves when read,
 * and neither writes the other's numbers. Pure enough to unit-test: feed it records, read numbers.
 *
 * What each number means. Every one is taken from what the player would see: the final pose after every layer,
 * the capsule's actual motion after physics.
 *
 *   foot slide     A contact is a run of ticks on which the body says a foot is planted (AnimSample.feet, the source's
 *                  contact as the feet layer holds it). Its slide is the farthest the foot's final world position gets,
 *                  on the ground plane, from where it stood on the contact's first tick, in cm. A contact still open
 *                  when read counts as if it lifted then. Contacts are grouped by what the hero was doing: `loco` holds
 *                  those on which he only moved. One that touches a dash, an attack or a hit goes to the one running
 *                  when its slide last grew, or to the first it touched if the slide grew while he moved. Every group
 *                  is reported; none is dropped. `held` counts the contacts a world lock pinned; the rest are feet on a
 *                  clip that moves them on its own (Clip.locksFeet false: idle, the turns, the bow), measured as shown.
 *                  A plant that cannot hold (the clip's foot strays past slack) is not
 *                  dragged: the foot steps back under the clip, lifted and not planted, and `footSteps` counts each
 *                  such step, so a shuffle is never hidden as a short contact.
 *   pose jump      Over the body's joints (Rig.body: not gear, whose hidden rotations nobody sees). A tick's jump is
 *                  the largest rotation any body joint made since the last tick, in the final pose. Every tick is
 *                  judged, blend or not, against the playing clips' own largest step alone (AnimSample.naturalDeg,
 *                  which counts the source a visible blend is leaving), as the design's graft 2 binds: a pop that
 *                  ramps up over several ticks is caught, not excused by the tick before it. The worst ratio names
 *                  its tick, its source and the one before it, its joint, and whether a blend was running.
 *   input to motion  Ticks from an input to the first tick the hero's motion answers it, 0 when it answers on its own
 *                  tick.
 *                    an input:  a press that asks for a move; or, while he is free to move (no body move), the stick
 *                               leaving the deadzone or swinging more than 45° from the last stick input. A stick held
 *                               during a roll, a dive or a hit waits by design.
 *                    answered:  the action changed (a new move on either track), for a press. For the stick: the velocity
 *                               changed by more than 0.05 m/s along the way it points, or his heading turned toward it
 *                               by more than half a degree, or he already runs within 3 degrees of it. A swing is
 *                               measured from the last registered stick input, so in a slow sweep he has often been
 *                               following it for ticks and a run at full speed turns without speeding up along it.
 *                  A press the hero buffered is left out: its wait is the buffer's design. One unanswered after 30
 *                  ticks counts 30.
 *   lean           The roll the body shows against the lean it is meant to show: atan(lateral acceleration / g) from
 *                  the capsule's own velocity, clamped to the lean limit (LeanSample.targetDeg). The lag is the shift
 *                  of the applied series, 0 to 12 ticks later, that fits the target best; the RMS and worst error are
 *                  taken at that lag. The gain is the least-squares slope of applied on target over the ticks whose
 *                  physical lean is inside the limit, and `saturated` is the share of ticks whose physical lean is
 *                  past it, where the target is the limit and the body shows less than physics asks. Ticks in the air
 *                  (a dash's flight, its push-off tick included) are counted in `airborne` and left out of the fit:
 *                  no ground pushes him there, so nothing asks for a lean.
 */
export interface SimMetrics {
  readonly ticks: number;
  readonly footSlideCm: { readonly [G in SlideGroup]: Slide };
  readonly footSteps: number;
  readonly poseJumpDeg: {
    /** Ticks a blend was running on. */
    readonly blendTicks: number;
    /** The largest jump, degrees, on any tick. */
    readonly max: number;
    /** The worst jump over the playing clips' own largest step (naturalDeg). */
    readonly worstRatio: number;
    /** The tick the worst ratio came from, or null before any tick. */
    readonly worst: Jump | null;
  };
  readonly inputToMotion: {
    readonly samples: number;
    readonly max: number;
    readonly mean: number;
    /** The slowest answer: the tick its input arrived, what the input was, and how many ticks it waited. */
    readonly worst: { readonly tick: number; readonly by: 'press' | 'stick'; readonly ticks: number } | null;
  };
  /**
   * Each new aim while the bow is drawn (the aim turning AIM_STEP or more in a tick): the time until the bow is within
   * AIM_WITHIN and stays there for the rest of the aim, and its settled error, the median over the aim's last third.
   * One never settled counts as the aim's whole length.
   */
  readonly aimSettle: { readonly samples: number; readonly maxMs: number; readonly meanMs: number; readonly settledDeg: number };
  readonly lean: {
    readonly samples: number;
    readonly maxDeg: number;
    readonly rmsErrorDeg: number;
    readonly lagTicks: number;
    readonly gain: number;
    readonly saturated: number;
    readonly airborne: number;
  };
}

export interface Jump {
  readonly tick: number;
  readonly from: string;
  readonly to: string;
  readonly joint: string;
  readonly jumpDeg: number;
  readonly naturalDeg: number;
  readonly lastDeg: number;
  readonly blending: boolean;
}

export type SlideGroup = 'loco' | 'dash' | 'attack' | 'hurt';
export interface Slide {
  readonly contacts: number;
  /** Contacts on which a world lock held the foot at some tick. */
  readonly held: number;
  readonly max: number;
  readonly p95: number;
}

export interface TickRecord {
  readonly input: InputFrame;
  /** The direction the stick asks for in world space, unit length, or zero when centred (Intent.move.dir). */
  readonly wish: Vec2;
  /** What he is doing on both tracks, each move with its instance: a change answers a press. */
  readonly action: string;
  /** The group a foot contact touching this tick belongs to. */
  readonly doing: SlideGroup;
  /** Presses that asked for a move this tick. */
  readonly asked: number;
  /** A press was buffered and nothing started: its wait is the buffer's design. */
  readonly buffered: boolean;
  /** No body move runs: the stick is his to answer. */
  readonly free: boolean;
  /**
   * While the bow is drawn: the angle between its axis (string hand to bow hand, from the final pose) and the ray from
   * the bow hand to the aim point, degrees, and the aim's direction, for spotting a new aim. Null otherwise.
   */
  readonly bow?: { readonly errDeg: number; readonly aim: Vec3 } | null;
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
/** A heading turned toward the stick by this much, radians, answers it; one already this close needs no turn. */
const TURNED = (0.5 * Math.PI) / 180;
const ALIGNED = (3 * Math.PI) / 180;
const MOVING = 0.3;
const GIVE_UP = 30;
const SWING = Math.PI / 4;
const MAX_LAG = 12;
const STICK_OUT = 0.02;
const AIM_STEP = (10 * Math.PI) / 180;
const AIM_WITHIN = 3;

interface Pending {
  readonly at: number;
  readonly by: 'press' | 'stick';
  readonly wish: Vec2;
}

interface Foot {
  planted: boolean;
  from: Vec2;
  slide: number;
  /** The first act the contact touched, and the act running when its slide last grew. */
  touched: SlideGroup;
  grew: SlideGroup;
  held: boolean;
}

interface LeanTick {
  readonly applied: number;
  readonly target: number;
  readonly inside: boolean;
  readonly air: boolean;
}

const foot = (): Foot => ({ planted: false, from: [0, 0], slide: 0, touched: 'loco', grew: 'loco', held: false });
const fresh = (): Record<'l' | 'r', Foot> => ({ l: foot(), r: foot() });
const groupOf = (f: Foot): SlideGroup => (f.grew !== 'loco' ? f.grew : f.touched);
type Closed = { readonly cm: number; readonly held: boolean };
const noSlides = (): Record<SlideGroup, Closed[]> => ({ loco: [], dash: [], attack: [], hurt: [] });
const noJump = (): { -readonly [K in keyof SimMetrics['poseJumpDeg']]: SimMetrics['poseJumpDeg'][K] } => ({ blendTicks: 0, max: 0, worstRatio: 0, worst: null });

export function createProbe(): Probe {
  let ticks = 0;
  let pending: Pending[] = [];
  let latencies: number[] = [];
  let slowest: SimMetrics['inputToMotion']['worst'] = null;
  let slides = noSlides();
  let steps = 0;
  let stepping = { l: false, r: false };
  let jump = noJump();
  let lean: LeanTick[] = [];
  let lastJump = 0;
  let feet = fresh();
  // Carried across segments: what the last tick showed, so a reset never invents an input.
  let lastAction: string | null = null;
  let lastStick: number | null = null;
  // The aim being measured: when it started, and its error each tick since.
  let aiming: { from: number; errs: number[]; dir: Vec3; turned: boolean } | null = null;
  let settles: { ms: number; deg: number }[] = [];
  const settleOf = (a: NonNullable<typeof aiming>): { ms: number; deg: number } | null => {
    if (!a.turned || a.errs.length < 2) return null;
    const e = a.errs;
    let k = e.length;
    while (k > 0 && e[k - 1]! < AIM_WITHIN) k -= 1;
    const tail = [...e.slice(Math.floor((2 * e.length) / 3))].sort((x, y) => x - y);
    return { ms: (k * 1000) / 60, deg: tail[Math.floor(tail.length / 2)]! };
  };
  const closeAim = () => {
    const s = aiming === null ? null : settleOf(aiming);
    if (s !== null) settles.push(s);
  };

  return {
    record(r) {
      ticks += 1;
      const key = r.action;
      const changed = lastAction !== null && key !== lastAction;
      lastAction = key;

      for (let k = 0; k < r.asked; k += 1) {
        if (r.buffered && !changed) continue;
        pending.push({ at: ticks, by: 'press', wish: [0, 0] });
      }
      const push = Math.hypot(r.input.stick[0], r.input.stick[1]);
      if (push > STICK_OUT) {
        const angle = Math.atan2(r.input.stick[0], r.input.stick[1]);
        if (lastStick === null || Math.abs(wrapAngle(angle - lastStick)) > SWING) {
          if (r.free) pending.push({ at: ticks, by: 'stick', wish: r.wish });
          lastStick = angle;
        }
      } else lastStick = null;

      const dv: Vec2 = [r.vel[0] - r.lastVel[0], r.vel[2] - r.lastVel[2]];
      pending = pending.filter((p) => {
        const answered = p.by === 'press' ? changed : answersStick(p.wish, r.vel, r.lastVel, dv);
        if (answered || ticks - p.at >= GIVE_UP) {
          const waited = answered ? ticks - p.at : GIVE_UP;
          latencies.push(waited);
          if (slowest === null || waited > slowest.ticks) slowest = { tick: p.at - 1, by: p.by, ticks: waited };
        }
        return !answered && ticks - p.at < GIVE_UP;
      });

      const doing = r.doing;
      for (const side of ['l', 'r'] as const) {
        const s = r.anim.feet[side], f = feet[side];
        if (s.planted && !f.planted) Object.assign(f, foot(), { planted: true, from: [s.at[0], s.at[2]] });
        else if (s.planted) {
          const d = Math.hypot(s.at[0] - f.from[0], s.at[2] - f.from[1]);
          if (d > f.slide) [f.slide, f.grew] = [d, doing];
        } else if (f.planted) {
          f.planted = false;
          slides[groupOf(f)].push({ cm: f.slide * 100, held: f.held });
        }
        if (f.planted && f.touched === 'loco') f.touched = doing;
        if (f.planted && s.locked) f.held = true;
        if (s.stepping && !stepping[side]) steps += 1;
        stepping[side] = s.stepping;
      }

      if (r.bow) {
        const d = r.bow.aim;
        const turned = aiming !== null && Math.acos(Math.max(-1, Math.min(1, (d[0] * aiming.dir[0] + d[1] * aiming.dir[1] + d[2] * aiming.dir[2]) / (Math.hypot(...d) * Math.hypot(...aiming.dir))))) >= AIM_STEP;
        if (aiming === null || turned) {
          closeAim();
          aiming = { from: ticks, errs: [], dir: d, turned };
        }
        aiming.dir = d;
        aiming.errs.push(r.bow.errDeg);
      } else {
        closeAim();
        aiming = null;
      }

      const a = r.anim;
      if (a.blending) jump.blendTicks += 1;
      jump.max = Math.max(jump.max, a.jumpDeg);
      const ratio = a.jumpDeg / a.naturalDeg;
      if (ratio > jump.worstRatio || jump.worst === null) {
        jump.worstRatio = ratio;
        jump.worst = { tick: ticks - 1, from: a.from, to: a.source, joint: a.jumpJoint, jumpDeg: a.jumpDeg, naturalDeg: a.naturalDeg, lastDeg: lastJump, blending: a.blending };
      }
      lastJump = a.jumpDeg;
      const l = r.anim.lean;
      lean.push({ applied: l.appliedDeg, target: l.targetDeg, inside: Math.abs(l.physicalDeg) < l.limitDeg, air: l.airborne });
    },

    read() {
      const all = { loco: [...slides.loco], dash: [...slides.dash], attack: [...slides.attack], hurt: [...slides.hurt] };
      for (const s of ['l', 'r'] as const) if (feet[s].planted) all[groupOf(feet[s])].push({ cm: feet[s].slide * 100, held: feet[s].held });
      return {
        ticks,
        footSlideCm: { loco: summarize(all.loco), dash: summarize(all.dash), attack: summarize(all.attack), hurt: summarize(all.hurt) },
        footSteps: steps,
        poseJumpDeg: { ...jump },
        inputToMotion: {
          samples: latencies.length,
          max: Math.max(0, ...latencies),
          mean: latencies.length === 0 ? 0 : latencies.reduce((a, b) => a + b, 0) / latencies.length,
          worst: slowest,
        },
        aimSettle: summarizeAim([...settles, ...(aiming === null ? [] : [settleOf(aiming)].filter((x) => x !== null))]),
        lean: fitLean(lean),
      };
    },

    reset() {
      ticks = 0;
      pending = [];
      latencies = [];
      slowest = null;
      slides = noSlides();
      steps = 0;
      jump = noJump();
      lean = [];
      // A foot planted across the reset starts a fresh contact where it stands on the next tick.
      feet = fresh();
      settles = [];
      // The aim held across the reset is the baseline the next turn is measured from.
      aiming = aiming === null ? null : { from: ticks, errs: [], dir: aiming.dir, turned: false };
    },
  };
}

/** Only aims that turned count: the first draw of a stand is the draw's own motion, not a new aim. */
function summarizeAim(s: readonly { ms: number; deg: number }[]): SimMetrics['aimSettle'] {
  if (s.length === 0) return { samples: 0, maxMs: 0, meanMs: 0, settledDeg: 0 };
  return { samples: s.length, maxMs: Math.max(...s.map((x) => x.ms)), meanMs: s.reduce((n, x) => n + x.ms, 0) / s.length, settledDeg: Math.max(...s.map((x) => x.deg)) };
}

function summarize(contacts: readonly Closed[]): Slide {
  const all = contacts.map((c) => c.cm).sort((a, b) => a - b);
  return { contacts: all.length, held: contacts.filter((c) => c.held).length, max: all.at(-1) ?? 0, p95: all[Math.max(0, Math.ceil(0.95 * all.length) - 1)] ?? 0 };
}

function fitLean(s: readonly LeanTick[]): SimMetrics['lean'] {
  const airborne = s.filter((t) => t.air).length;
  const ground = (i: number, lag: number) => !s[i]!.air && !s[i + lag]!.air;
  let best = { samples: s.length, maxDeg: 0, rmsErrorDeg: s.length === airborne ? 0 : Infinity, lagTicks: 0 };
  for (let lag = 0; lag <= MAX_LAG && lag < s.length; lag += 1) {
    let sq = 0, worst = 0, n = 0;
    for (let i = 0; i + lag < s.length; i += 1) {
      if (!ground(i, lag)) continue;
      const e = s[i + lag]!.applied - s[i]!.target;
      sq += e * e;
      worst = Math.max(worst, Math.abs(e));
      n += 1;
    }
    const rms = n === 0 ? 0 : Math.sqrt(sq / n);
    if (rms < best.rmsErrorDeg) best = { samples: s.length, maxDeg: worst, rmsErrorDeg: rms, lagTicks: lag };
  }
  let xy = 0, xx = 0;
  for (let i = 0; i + best.lagTicks < s.length; i += 1) {
    if (!s[i]!.inside || !ground(i, best.lagTicks)) continue;
    xy += s[i + best.lagTicks]!.applied * s[i]!.target;
    xx += s[i]!.target * s[i]!.target;
  }
  const onGround = s.filter((t) => !t.air);
  return { ...best, gain: xx > 0 ? xy / xx : 0, saturated: onGround.length === 0 ? 0 : 1 - onGround.filter((t) => t.inside).length / onGround.length, airborne };
}

/** Whether this tick's motion answers a stick input pointing along `wish` (a unit ground direction). */
function answersStick(wish: Vec2, vel: Vec3, lastVel: Vec3, dv: Vec2): boolean {
  if (dv[0] * wish[0] + dv[1] * wish[1] > ANSWERED) return true;
  if (Math.hypot(vel[0], vel[2]) < MOVING) return false;
  const off = (v: Vec3) => Math.abs(wrapAngle(Math.atan2(v[0], v[2]) - Math.atan2(wish[0], wish[1])));
  const now = off(vel);
  return now <= ALIGNED || (Math.hypot(lastVel[0], lastVel[2]) >= MOVING && off(lastVel) - now > TURNED);
}
