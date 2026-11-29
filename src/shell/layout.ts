import { COMBAT_BUTTONS, SLOT_SIZE, type CombatButton, type ControlSlot } from '../sim/combat/controls';

/**
 * The layout rule, pure: a viewport in, every rect out, in CSS px. The canvas fills the screen and the controls float
 * over it, so the canvas, the drawn controls, the touch hit areas, the HUD bars and the measurement driver all read
 * this one result: where a button is drawn is where it is pressed. The rule holds for a safe width of at least 560 px
 * and a height of 320 to 1024; the tests run it over a grid of that range and at 844x390, 932x430 and 667x375.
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
  /** Safe-area insets (notch, rounded corners, home bar). The canvas ignores them; controls and the HUD stay inside. */
  readonly insetL: number;
  readonly insetR: number;
  readonly insetT: number;
  readonly insetB: number;
}

export interface LayoutOptions {
  /** Mirrors the layout about the screen's vertical centre line: the thumbs swap sides, the notch stays where it is. */
  readonly leftHanded?: boolean;
}

export type Control = CombatButton | 'stick';

export type Layout =
  | { readonly kind: 'portrait' }
  | {
      readonly kind: 'landscape';
      /** The whole viewport: the canvas draws here, edge to edge, under the notch and the home bar. */
      readonly screen: Rect;
      /** The viewport less its four safe-area insets. Every drawn control, hit rect and HUD bar sits inside it. */
      readonly safe: Rect;
      /** The controls' scale: 1 on a 390 px tall phone. */
      readonly scale: number;
      /** What is drawn. The stick's rect is its idle ring at rest. */
      readonly controls: { readonly [C in Control]: Rect };
      /** What takes a touch: the drawn rect grown about its centre to at least 44 px a side. The stick's is its idle ring. */
      readonly hit: { readonly [C in Control]: Rect };
      /** The stick thumb's half of the screen, split at the vertical centre line: a touch that starts here on no button lands the floating stick. */
      readonly stickZone: Rect;
      /** The other half: a touch that starts here on no button drags the look. */
      readonly lookZone: Rect;
      /** Where the HUD's health bar and Divya Drishti meter stack, beside Pause. */
      readonly bars: Rect;
    };

export const MIN_TARGET = 44;
/** Where the floating stick idles, drawn and hit: a ring in the safe area's bottom-left corner. */
export const STICK_IDLE = { corner: 'bottomLeft', x: 150, y: 130, diameter: 120 } as const satisfies Pick<ControlSlot, 'corner' | 'x' | 'y'> & { readonly diameter: number };
const PILL_WIDTH = 84;
const BARS = { gap: 12, w: 150, h: 16 } as const;
const BUTTONS = Object.keys(COMBAT_BUTTONS) as readonly CombatButton[];

export function layout(v: Viewport, opts: LayoutOptions = {}): Layout {
  if (v.h > v.w) return { kind: 'portrait' };
  if (!opts.leftHanded) return rightHanded(v);
  const r = rightHanded({ ...v, insetL: v.insetR, insetR: v.insetL });
  if (r.kind !== 'landscape') return r;
  const flip = (rect: Rect): Rect => ({ ...rect, x: v.w - rect.x - rect.w });
  const each = (m: Readonly<Record<Control, Rect>>) => Object.fromEntries(Object.entries(m).map(([c, rect]) => [c, flip(rect)])) as Record<Control, Rect>;
  return {
    kind: 'landscape',
    screen: flip(r.screen),
    safe: flip(r.safe),
    scale: r.scale,
    controls: each(r.controls),
    hit: each(r.hit),
    stickZone: flip(r.stickZone),
    lookZone: flip(r.lookZone),
    bars: flip(r.bars),
  };
}

function rightHanded(v: Viewport): Layout {
  const screen: Rect = { x: 0, y: 0, w: v.w, h: v.h };
  const safe: Rect = { x: v.insetL, y: v.insetT, w: v.w - v.insetL - v.insetR, h: v.h - v.insetT - v.insetB };
  const scale = clamp(Math.min(v.h / 390, safe.w / 760), 0.8, 1.5);

  const place = (slot: Pick<ControlSlot, 'corner' | 'x' | 'y'>, w: number, h: number): Rect => {
    const cx = slot.corner.endsWith('Right') ? safe.x + safe.w - slot.x * scale : safe.x + slot.x * scale;
    const cy = slot.corner.startsWith('bottom') ? safe.y + safe.h - slot.y * scale : safe.y + slot.y * scale;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  };
  const grown = (r: Rect): Rect => {
    const w = Math.max(MIN_TARGET, r.w);
    const h = Math.max(MIN_TARGET, r.h);
    return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - h / 2, w, h };
  };

  const controls = {} as Record<Control, Rect>;
  const hit = {} as Record<Control, Rect>;
  for (const b of BUTTONS) {
    const s = COMBAT_BUTTONS[b].slot;
    const d = SLOT_SIZE[s.size] * scale;
    controls[b] = place(s, s.size === 'pill' ? PILL_WIDTH * scale : d, d);
    hit[b] = grown(controls[b]);
  }
  controls.stick = hit.stick = place(STICK_IDLE, STICK_IDLE.diameter * scale, STICK_IDLE.diameter * scale);

  const pause = controls.pause;
  const bars: Rect = { x: pause.x + pause.w + BARS.gap * scale, y: pause.y + pause.h / 2 - (BARS.h * scale) / 2, w: BARS.w * scale, h: BARS.h * scale };

  return {
    kind: 'landscape',
    screen,
    safe,
    scale,
    controls,
    hit,
    stickZone: { x: 0, y: 0, w: v.w / 2, h: v.h },
    lookZone: { x: v.w / 2, y: 0, w: v.w / 2, h: v.h },
    bars,
  };
}

export type Owner = { readonly kind: 'button'; readonly button: CombatButton } | { readonly kind: 'stick' } | { readonly kind: 'look' } | null;

const within = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** Who owns a touch that starts at (x, y): a button by its hit rect, else the stick in its half of the screen, else the look drag. */
export function owner(l: Layout, x: number, y: number): Owner {
  if (l.kind === 'portrait') return null;
  for (const b of BUTTONS) if (within(l.hit[b], x, y)) return { kind: 'button', button: b };
  return within(l.stickZone, x, y) ? { kind: 'stick' } : { kind: 'look' };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
