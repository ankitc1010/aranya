import { COMBAT_BUTTONS, SLOT_SIZE, type CombatButton } from '../sim/combat/controls';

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

export interface LayoutOptions {
  /** Mirrors the layout about the screen's vertical centre line: the columns swap, the notch stays where it is. */
  readonly leftHanded?: boolean;
}

export type Control = CombatButton | 'stick';

export type Layout =
  | { readonly kind: 'portrait' }
  | {
      readonly kind: 'landscape';
      /** The centre 60% of the width, full height. */
      readonly game: Rect;
      /** What is drawn. The stick's rect is its idle ring, at the middle of its band. */
      readonly controls: { readonly [C in Control]: Rect };
      /**
       * What takes a touch: the drawn rect grown, never under 44 px a side, never overlapping a neighbour. The stick's
       * rect is the band between the other thumb-column controls; `owner` gives it the rest of its column too.
       */
      readonly hit: { readonly [C in Control]: Rect };
      /** Where a drag turns the view: the aiming thumb's half of the game view and its whole column. A control wins over it. */
      readonly look: readonly Rect[];
      /** The column that holds the stick. */
      readonly stickColumn: Rect;
    };

export const MIN_TARGET = 44;
const PAD = 8;
const STICK_DIAMETER = 110;
const PILL_WIDTH = 84;
const BUTTONS = Object.keys(COMBAT_BUTTONS) as readonly CombatButton[];

export function layout(v: Viewport, opts: LayoutOptions = {}): Layout {
  if (v.h > v.w) return { kind: 'portrait' };
  if (!opts.leftHanded) return rightHanded(v);
  const r = rightHanded({ ...v, insetL: v.insetR, insetR: v.insetL });
  if (r.kind !== 'landscape') return r;
  const flip = (rect: Rect): Rect => ({ ...rect, x: v.w - rect.x - rect.w });
  const each = (m: Readonly<Record<Control, Rect>>) => Object.fromEntries(Object.entries(m).map(([c, rect]) => [c, flip(rect)])) as Record<Control, Rect>;
  return { kind: 'landscape', game: flip(r.game), controls: each(r.controls), hit: each(r.hit), look: r.look.map(flip), stickColumn: flip(r.stickColumn) };
}

function rightHanded(v: Viewport): Layout {
  const col = Math.floor(0.2 * v.w);
  const game: Rect = { x: col, y: 0, w: v.w - 2 * col, h: v.h };
  const colL: Rect = { x: 0, y: 0, w: col, h: v.h };
  const colR: Rect = { x: v.w - col, y: 0, w: col, h: v.h };
  const inset = { left: v.insetL, right: v.insetR };
  const inner = Math.min(col - v.insetL, col - v.insetR) - 2 * PAD;
  const u = clamp(Math.min(inner / 150, v.h / 390), 0.8, 1.6);

  const controls = {} as Record<Control, Rect>;
  const hit = {} as Record<Control, Rect>;
  for (const b of BUTTONS) {
    const s = COMBAT_BUTTONS[b].slot;
    const left = s.col === 'left';
    const column = left ? colL : colR;
    const room = col - (left ? inset.left : inset.right);
    const cx = left ? game.x - s.x * room : game.x + game.w + s.x * room;
    const cy = s.y * v.h;
    const d = SLOT_SIZE[s.size] * u;
    const drawn = clampInto({ x: cx - (s.size === 'pill' ? PILL_WIDTH * u : d) / 2, y: cy - d / 2, w: s.size === 'pill' ? PILL_WIDTH * u : d, h: d }, column);
    controls[b] = drawn;
    const w = Math.max(MIN_TARGET, drawn.w);
    const h = Math.max(MIN_TARGET, drawn.h);
    hit[b] = clampInto({ x: drawn.x + drawn.w / 2 - w / 2, y: drawn.y + drawn.h / 2 - h / 2, w, h }, column);
  }

  const leftHits = BUTTONS.filter((b) => COMBAT_BUTTONS[b].slot.col === 'left').map((b) => hit[b]);
  const top = Math.max(0, ...leftHits.filter((r) => r.y + r.h / 2 < v.h / 2).map((r) => r.y + r.h));
  const bottom = Math.min(v.h, ...leftHits.filter((r) => r.y + r.h / 2 >= v.h / 2).map((r) => r.y));
  hit.stick = { x: colL.x, y: top, w: colL.w, h: bottom - top };
  const d = Math.min(STICK_DIAMETER * u, col - inset.left - 2 * PAD, hit.stick.h - 2 * PAD);
  const sx = inset.left + (col - inset.left) / 2;
  controls.stick = { x: sx - d / 2, y: top + (bottom - top) / 2 - d / 2, w: d, h: d };

  const look: Rect[] = [{ x: game.x + game.w / 2, y: 0, w: game.w / 2, h: v.h }, colR];
  return { kind: 'landscape', game, controls, hit, look, stickColumn: colL };
}

export type Owner = { readonly kind: 'button'; readonly button: CombatButton } | { readonly kind: 'stick' } | { readonly kind: 'look' } | null;

const within = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/**
 * Who owns a touch that starts at (x, y): a button by its hit rect, else the stick for anything left in its column,
 * else the look drag, else nobody (the aiming thumb's far half of the game view takes no touch).
 */
export function owner(l: Layout, x: number, y: number): Owner {
  if (l.kind === 'portrait') return null;
  for (const b of BUTTONS) if (within(l.hit[b], x, y)) return { kind: 'button', button: b };
  if (within(l.stickColumn, x, y)) return { kind: 'stick' };
  if (l.look.some((r) => within(r, x, y))) return { kind: 'look' };
  return null;
}

export function inGame(l: Layout, x: number, y: number): boolean {
  return l.kind === 'landscape' && within(l.game, x, y);
}

function clampInto(r: Rect, c: Rect): Rect {
  return { ...r, x: clamp(r.x, c.x, c.x + c.w - r.w), y: clamp(r.y, c.y, c.y + c.h - r.h) };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
