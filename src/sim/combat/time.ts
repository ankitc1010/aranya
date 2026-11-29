import type { Seconds } from '../math';
import type { ActorId } from './actor';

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
  readonly lastStand: Scales & { readonly window: Seconds };
  /** Meter, 0..1: drain per real second while focused; gains per event. */
  readonly drain: number;
  readonly gain: { readonly hit: number; readonly headshot: number; readonly perfectDodge: number; readonly kill: number };
  /** Scale changes ease over this much real time. */
  readonly ease: Seconds;
}

export const FOCUS: FocusTuning = {
  focus: { world: 0.3, heroBody: 0.3, heroUpper: 0.6 },
  dive: { world: 0.45, heroBody: 0.45, heroUpper: 0.9, length: 0.7 },
  killcam: { world: 0.12, heroBody: 0.12, heroUpper: 0.12, after: 0.6 },
  lastStand: { world: 0.25, heroBody: 0.25, heroUpper: 0.6, window: 3.5 },
  drain: 0.18,
  gain: { hit: 0.04, headshot: 0.1, perfectDodge: 0.15, kill: 0.08 },
  ease: 0.12,
};

/** What drives the scale, in priority order: the kill cam wins over a last stand, which wins over focus. */
export type FocusMode =
  | { readonly kind: 'real' }
  | { readonly kind: 'focus'; readonly since: Seconds }
  | { readonly kind: 'dive'; readonly until: Seconds }
  | { readonly kind: 'lastStand'; readonly by: ActorId; readonly until: Seconds }
  | { readonly kind: 'killcam'; readonly projectile: number; readonly victim: ActorId; readonly until: Seconds | null };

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
  | { readonly kind: 'kill' }
  | { readonly kind: 'finishing'; readonly projectile: number; readonly victim: ActorId }
  | { readonly kind: 'heroDown'; readonly by: ActorId }
  | { readonly kind: 'recovered' }
  | { readonly kind: 'landed'; readonly projectile: number };

/** One real tick of the meter and the mode, pure. The scales ease toward the mode's target over FOCUS.ease. */
export function stepFocus(s: FocusState, events: readonly FocusEvent[], realDt: Seconds, t: FocusTuning = FOCUS): FocusState {
  throw new Error('not implemented: P1');
}

export function initFocus(): FocusState {
  return { meter: 0.5, mode: { kind: 'real' }, scales: REAL, real: 0 };
}
