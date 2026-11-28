import type { Button } from '../sim/input';

/**
 * The layout rule, pure: a viewport in, every rect out, in CSS px. The canvas, the drawn controls, the touch hit
 * areas and the measurement driver all read this one result, so where a button is drawn is where it is pressed.
 * The tests run it at 844x390, 932x430, 667x375 and 390x844 and assert the rules below.
 */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Viewport {
  readonly w: number;
  readonly h: number;
  /** Safe-area insets (notch, rounded corners). They eat into the columns, never the game view. */
  readonly insetL: number;
  readonly insetR: number;
}

export type Control = Button | 'dpad';

export type Layout =
  | { readonly kind: 'portrait' }
  | {
      readonly kind: 'landscape';
      /** The centre 60% of the width, full height. */
      readonly game: Rect;
      /** What is drawn. */
      readonly controls: { readonly [C in Control]: Rect };
      /** What takes a touch: the drawn rect grown, never under 44 px a side, never overlapping a neighbour. */
      readonly hit: { readonly [C in Control]: Rect };
    };

export const MIN_TARGET = 44;

/**
 * portrait   iff h > w (desktop included: the same layout everywhere, so the desk plays as the phone will)
 * col        = floor(0.2 · w); game = { x: col, y: 0, w: w - 2 · col, h }; inner = col - inset - 2 · pad
 * u          = clamp(min(inner / 150, h / 390), 0.8, 1.6); T(n) = max(44, n · u)
 * L, R       pills at the column tops: w = inner, h = T(44)
 * Select,    pills at the column bottoms: w = min(inner, T(84)), h = T(44)
 *  Start
 * D-pad      a square of side min(inner, 0.44 · h) centred at y = 0.56 · h in the left column; its hit rect is the
 *            whole column between L and Select, so a thumb that drifts still steers
 * A B X Y    a diamond centred at y = 0.56 · h in the right column: A right, B bottom, X top, Y left;
 *            d = T(52), off = max(d / √2 + 3, 40 · u), and off shrinks toward d / √2 + 2 before d drops under 44
 */
export function layout(v: Viewport): Layout {
  throw new Error('not implemented');
}

/** The control under a point, by the hit rects, which never overlap. */
export function hitTest(l: Layout, x: number, y: number): Control | null {
  throw new Error('not implemented');
}
