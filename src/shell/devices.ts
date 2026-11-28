import type { Latch } from '../sim/input';
import type { Layout } from './layout';

/**
 * The DOM halves of input. Each reader only turns events into Latch calls: what a key means lives in
 * sim/input.ts, and where a thumb lands lives in layout.ts. Each returns its own detach.
 */

export interface Haptics {
  /** navigator.vibrate where it exists, nothing elsewhere (iOS Safari has none). */
  pulse(ms: number): void;
}

export function createHaptics(): Haptics {
  throw new Error('not implemented');
}

/**
 * Pointer events on the controls layer, which covers both columns. One pointer binds to one control until it lifts.
 *   down    hitTest; capture the pointer. D-pad: latch.stick('touch', stickOfThumb(dx, dy, radius)).
 *           A button: latch.press('touch', b) and a 10 ms pulse.
 *   move    D-pad: update the stick. A face button: hit-test the face buttons again, so a thumb rolled from B onto A
 *           lets go of B and presses A, as GBA players roll.
 *   up      D-pad: the stick returns to [0, 0]. A button: latch.release. Cancel counts as up.
 * Touches on the game view do nothing in the slice.
 */
export function attachTouch(layer: HTMLElement, latch: Latch, layout: () => Layout, haptics: Haptics): () => void {
  throw new Error('not implemented');
}

/** keydown and keyup through buttonOfKey and STICK.keys. Repeats are ignored; blur releases everything. */
export function attachKeys(target: Window, latch: Latch): () => void {
  throw new Error('not implemented');
}

/** Polled once per display frame before the ticks run, because the Gamepad API has no events for axes or buttons. */
export function pollPads(latch: Latch): void {
  throw new Error('not implemented');
}
