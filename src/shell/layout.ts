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
const PAD = 8;
const SQ2 = Math.SQRT2;
const CONTROLS: readonly Control[] = ['dpad', 'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select'];

export function layout(v: Viewport): Layout {
  if (v.h > v.w) return { kind: 'portrait' };
  const col = Math.floor(0.2 * v.w);
  const game: Rect = { x: col, y: 0, w: v.w - 2 * col, h: v.h };
  const colL: Rect = { x: 0, y: 0, w: col, h: v.h };
  const colR: Rect = { x: v.w - col, y: 0, w: col, h: v.h };
  const innerL = col - v.insetL - 2 * PAD;
  const innerR = col - v.insetR - 2 * PAD;
  const inner = Math.min(innerL, innerR);
  const u = clamp(Math.min(inner / 150, v.h / 390), 0.8, 1.6);
  const T = (n: number) => Math.max(MIN_TARGET, n * u);
  const pillH = T(44);
  const cy = 0.56 * v.h;

  const centreL = colL.x + v.insetL + PAD + innerL / 2;
  const centreR = colR.x + PAD + (col - v.insetR - 2 * PAD) / 2;

  const pill = (cx: number, inner: number, top: boolean, wide: number): Rect => {
    const w = Math.min(inner, wide);
    return { x: cx - w / 2, y: top ? PAD : v.h - PAD - pillH, w, h: pillH };
  };
  const l = pill(centreL, innerL, true, innerL);
  const r = pill(centreR, innerR, true, innerR);
  const select = pill(centreL, innerL, false, T(84));
  const start = pill(centreR, innerR, false, T(84));

  const side = Math.min(innerL, 0.44 * v.h);
  const dpad: Rect = { x: centreL - side / 2, y: cy - side / 2, w: side, h: side };

  const half = innerR / 2;
  let d = T(52);
  let off = Math.max(d / SQ2 + 3, 40 * u);
  if (off + d / 2 > half) off = Math.max(d / SQ2 + 2, half - d / 2);
  if (off + d / 2 > half) {
    d = Math.max(MIN_TARGET, (half - 2) / (1 / SQ2 + 0.5));
    off = d / SQ2 + 2;
  }
  const reach = Math.max(off + d / 2, MIN_TARGET / 2 + MIN_TARGET);
  const dc = col >= 2 * reach ? clamp(centreR, colR.x + reach, colR.x + col - reach) : centreR;
  const square = (x: number, y: number): Rect => ({ x: x - d / 2, y: y - d / 2, w: d, h: d });
  const a = square(dc + off, cy);
  const b = square(dc, cy + off);
  const x = square(dc, cy - off);
  const y = square(dc - off, cy);

  const e = MIN_TARGET / 2;
  const arm = (dx: number, dy: number): Rect => {
    const len = reach - e;
    return dx !== 0
      ? { x: dx > 0 ? dc + e : dc - reach, y: cy - e, w: len, h: MIN_TARGET }
      : { x: dc - e, y: dy > 0 ? cy + e : cy - reach, w: MIN_TARGET, h: len };
  };

  const zone = (c: Rect, top: number, bottom: number): Rect => ({ x: c.x, y: top, w: c.w, h: bottom - top });
  const g = PAD / 2;
  const topEdge = PAD + pillH + g;
  const botEdge = v.h - PAD - pillH - g;

  return {
    kind: 'landscape',
    game,
    controls: { dpad, a, b, x, y, l, r, start, select },
    hit: {
      dpad: zone(colL, topEdge, botEdge),
      l: zone(colL, 0, topEdge),
      select: zone(colL, botEdge, v.h),
      r: zone(colR, 0, topEdge),
      start: zone(colR, botEdge, v.h),
      a: arm(1, 0),
      y: arm(-1, 0),
      b: arm(0, 1),
      x: arm(0, -1),
    },
  };
}

/** The control under a point, by the hit rects, which never overlap. */
export function hitTest(l: Layout, x: number, y: number): Control | null {
  if (l.kind === 'portrait') return null;
  for (const c of CONTROLS) {
    const r = l.hit[c];
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return c;
  }
  return null;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
