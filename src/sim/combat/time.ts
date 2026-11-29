import type { Seconds } from '../math';
import type { ActorId } from './actor';
import { OWNER_CALLS } from './hero-calls';

export interface Scales {
  readonly world: number;
  readonly heroBody: number;
  readonly heroUpper: number;
}

export const REAL: Scales = { world: 1, heroBody: 1, heroUpper: 1 };

export interface FocusTuning {
  /** Divya Drishti on: a tap starts it, a second tap or an empty meter ends it. */
  readonly focus: Scales;
  /** The shoot-dodge's own short slow, which needs no meter: the dive alone. */
  readonly dive: Scales & { readonly length: Seconds };
  readonly killcam: Scales & { readonly after: Seconds };
  /** The finisher's kill cam: it holds at `hold.world` for `hold.real` as the killing cut lands, then runs `after` more. */
  readonly killcamMelee: Scales & { readonly hold: { readonly world: number; readonly real: Seconds }; readonly after: Seconds };
  readonly lastStand: Scales & { readonly window: Seconds };
  /** The controlled Laxman's perfect parry. */
  readonly parry: Scales & { readonly length: Seconds };
  /** A swap, so the player finds the new brother. */
  readonly swap: Scales & { readonly length: Seconds };
  /** A finisher's cut on any demon but the last. It snaps, where every other change eases. */
  readonly hitstop: Scales & { readonly length: Seconds };
  /** Meter, 0..1: drain per real second while focused; gains per event. */
  readonly drain: number;
  readonly gain: { readonly hit: number; readonly headshot: number; readonly perfectDodge: number; readonly perfectParry: number; readonly kill: number; readonly finisherKill: number };
  /** Scale changes ease over this much real time. */
  readonly ease: Seconds;
}

/** Ram's upper track in slow motion: faster than the world (DESIGN_COMBAT section 2's numbers), or at its rate. */
const upper = (fast: number, world: number) => (OWNER_CALLS.upperFast ? fast : world);

export const FOCUS: FocusTuning = {
  focus: { world: 0.3, heroBody: 0.3, heroUpper: upper(0.6, 0.3) },
  dive: { world: 0.45, heroBody: 0.45, heroUpper: upper(0.9, 0.45), length: 0.7 },
  killcam: { world: 0.12, heroBody: 0.12, heroUpper: 0.12, after: 0.6 },
  killcamMelee: { world: 0.35, heroBody: 0.35, heroUpper: 0.35, hold: { world: 0.06, real: 0.3 }, after: 0.8 },
  lastStand: { world: 0.25, heroBody: 0.25, heroUpper: upper(0.6, 0.25), window: 3.5 },
  parry: { world: 0.3, heroBody: 0.3, heroUpper: upper(0.6, 0.3), length: 0.5 },
  swap: { world: 0.5, heroBody: 0.5, heroUpper: 0.5, length: 0.3 },
  hitstop: { world: 0.1, heroBody: 0.1, heroUpper: 0.1, length: 0.12 },
  drain: 0.18,
  gain: { hit: 0.04, headshot: 0.1, perfectDodge: 0.15, perfectParry: 0.15, kill: 0.08, finisherKill: 0.12 },
  ease: 0.12,
};

/** What a kill cam follows: an arrow in flight, or a finisher's move instance. */
export type KillcamBy = { readonly projectile: number } | { readonly instance: number };

/**
 * What drives the scale, in priority order: the kill cam wins over a last stand, which wins over focus. A melee kill
 * cam's `hold` is the real time its hold at the cut ends, null before the cut.
 */
export type FocusMode =
  | { readonly kind: 'real' }
  | { readonly kind: 'focus'; readonly since: Seconds }
  | { readonly kind: 'dive'; readonly until: Seconds }
  | { readonly kind: 'parry'; readonly until: Seconds }
  | { readonly kind: 'swap'; readonly until: Seconds }
  | { readonly kind: 'hitstop'; readonly until: Seconds }
  | { readonly kind: 'lastStand'; readonly by: ActorId; readonly until: Seconds }
  | { readonly kind: 'killcam'; readonly by: KillcamBy; readonly victim: ActorId; readonly until: Seconds | null; readonly hold: Seconds | null };

/** `real` is real seconds since the stage began. */
export interface FocusState {
  readonly meter: number;
  readonly mode: FocusMode;
  readonly scales: Scales;
  readonly real: Seconds;
}

export type FocusEvent =
  /** The Divya Drishti button was tapped. */
  | { readonly kind: 'toggle' }
  | { readonly kind: 'dive' }
  | { readonly kind: 'hit'; readonly headshot: boolean }
  | { readonly kind: 'perfectDodge' }
  /** The controlled Laxman's perfect parry. */
  | { readonly kind: 'parry' }
  | { readonly kind: 'swap' }
  /** A blow landing: the controlled brother's melee hit, or a finisher's cut on a demon that is not the last. */
  | { readonly kind: 'hitstop'; readonly length: Seconds }
  | { readonly kind: 'kill'; readonly finisher?: boolean }
  | { readonly kind: 'finishing'; readonly by: KillcamBy; readonly victim: ActorId }
  /** The finisher's killing cut landed: the melee kill cam holds. */
  | { readonly kind: 'cut' }
  | { readonly kind: 'heroDown'; readonly by: ActorId }
  | { readonly kind: 'recovered' }
  /** The followed arrow is gone, or the finisher's moves have ended. */
  | { readonly kind: 'landed'; readonly by: KillcamBy };

/** A shoot-dodge paid from the meter costs this share of it, when OWNER_CALLS.dive is `meter`. */
const DIVE_COST = 0.15;

/** The scales a mode asks for at real time `real`. */
function target(m: FocusMode, t: FocusTuning, real: Seconds): Scales {
  switch (m.kind) {
    case 'real':
      return REAL;
    case 'focus':
      return t.focus;
    case 'dive':
      return t.dive;
    case 'parry':
      return t.parry;
    case 'swap':
      return t.swap;
    case 'hitstop':
      return t.hitstop;
    case 'lastStand':
      return t.lastStand;
    case 'killcam': {
      if ('projectile' in m.by) return t.killcam;
      const w = m.hold !== null && real < m.hold ? t.killcamMelee.hold.world : t.killcamMelee.world;
      return { world: w, heroBody: w, heroUpper: w };
    }
  }
}

/** Mode priority: the kill cam over a last stand, a last stand over the rest. */
const RANK = { real: 0, dive: 1, focus: 1, parry: 1, swap: 1, hitstop: 1, lastStand: 2, killcam: 3 } as const satisfies Record<FocusMode['kind'], number>;

const sameBy = (a: KillcamBy, b: KillcamBy) => ('projectile' in a ? 'projectile' in b && a.projectile === b.projectile : 'instance' in b && a.instance === b.instance);

/**
 * One real tick of the meter and the mode, pure. The scales ease toward the mode's target over FOCUS.ease. Events
 * apply in order; a mode only gives way to one of equal or higher rank, except that its own end returns it to real.
 *   toggle      real <-> focus (on needs some meter)        dive        real -> dive, free or paid per OWNER_CALLS.dive
 *   finishing   -> killcam on that arrow or finisher       landed      what it follows ends: killcam runs `after` more
 *   cut         the melee kill cam holds at the cut        heroDown    -> lastStand for the window
 *   recovered   the meter is spent and the last stand ends
 *   parry, swap, hitstop   real -> that mode for its length; parry also fills the meter
 *   hit, headshot, perfectDodge, kill: the meter gains; focus drains it, and an empty meter ends focus.
 * The hit-stop and the melee kill cam's hold snap to their scale; every other change eases.
 */
export function stepFocus(s: FocusState, events: readonly FocusEvent[], realDt: Seconds, t: FocusTuning = FOCUS): FocusState {
  const real = s.real + realDt;
  let meter = s.meter;
  let mode = s.mode;
  const enter = (m: FocusMode) => {
    if (RANK[m.kind] >= RANK[mode.kind]) mode = m;
  };
  for (const e of events) {
    switch (e.kind) {
      case 'toggle':
        if (mode.kind === 'focus') mode = { kind: 'real' };
        else if (meter > 0 && (mode.kind === 'real' || mode.kind === 'dive')) mode = { kind: 'focus', since: real };
        break;
      case 'parry':
        meter += t.gain.perfectParry;
        if (mode.kind === 'real') mode = { kind: 'parry', until: real + t.parry.length };
        break;
      case 'swap':
        if (mode.kind === 'real') mode = { kind: 'swap', until: real + t.swap.length };
        break;
      case 'hitstop':
        if (mode.kind === 'real') mode = { kind: 'hitstop', until: real + Math.min(e.length, t.hitstop.length) };
        break;
      case 'dive':
        if (mode.kind !== 'real' || OWNER_CALLS.dive === 'none') break;
        if (OWNER_CALLS.dive === 'meter') {
          if (meter < DIVE_COST) break;
          meter -= DIVE_COST;
        }
        mode = { kind: 'dive', until: real + t.dive.length };
        break;
      case 'hit':
        meter += e.headshot ? t.gain.headshot : t.gain.hit;
        break;
      case 'perfectDodge':
        meter += t.gain.perfectDodge;
        break;
      case 'kill':
        meter += e.finisher ? t.gain.finisherKill : t.gain.kill;
        break;
      case 'finishing':
        enter({ kind: 'killcam', by: e.by, victim: e.victim, until: null, hold: null });
        break;
      case 'cut':
        if (mode.kind === 'killcam' && 'instance' in mode.by && mode.hold === null) mode = { ...mode, hold: real + t.killcamMelee.hold.real };
        break;
      case 'landed':
        if (mode.kind === 'killcam' && sameBy(mode.by, e.by) && mode.until === null) mode = { ...mode, until: Math.max(real, mode.hold ?? real) + ('projectile' in e.by ? t.killcam.after : t.killcamMelee.after) };
        break;
      case 'heroDown':
        enter({ kind: 'lastStand', by: e.by, until: real + t.lastStand.window });
        break;
      case 'recovered':
        meter = 0;
        if (mode.kind === 'lastStand') mode = { kind: 'real' };
        break;
    }
  }
  meter = Math.min(1, meter);
  if (mode.kind === 'focus') {
    meter = Math.max(0, meter - t.drain * realDt);
    if (meter <= 0) mode = { kind: 'real' };
  }
  if ((mode.kind === 'dive' || mode.kind === 'parry' || mode.kind === 'swap' || mode.kind === 'hitstop' || mode.kind === 'lastStand') && real >= mode.until) mode = { kind: 'real' };
  if (mode.kind === 'killcam' && mode.until !== null && real >= mode.until) mode = { kind: 'real' };
  const goal = target(mode, t, real);
  const snap = mode.kind === 'hitstop' || (mode.kind === 'killcam' && mode.hold !== null && real < mode.hold);
  const step = snap ? Infinity : realDt / Math.max(t.ease, 1e-6);
  const ease = (a: number, b: number) => (Math.abs(b - a) <= step ? b : a + Math.sign(b - a) * step);
  const scales: Scales = { world: ease(s.scales.world, goal.world), heroBody: ease(s.scales.heroBody, goal.heroBody), heroUpper: ease(s.scales.heroUpper, goal.heroUpper) };
  return { meter, mode, scales, real };
}

export function initFocus(): FocusState {
  return { meter: 0.5, mode: { kind: 'real' }, scales: REAL, real: 0 };
}
