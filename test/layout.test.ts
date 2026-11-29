import { describe, expect, it } from 'vitest';
import { COMBAT_BUTTONS, type CombatButton } from '../src/sim/combat/controls';
import { MIN_TARGET, layout, owner, type Control, type Layout, type Rect, type Viewport } from '../src/shell/layout';

const SIZES: readonly (readonly [number, number])[] = [[844, 390], [932, 430], [667, 375]];
const vp = (w: number, h: number, insetL = 0, insetR = 0): Viewport => ({ w, h, insetL, insetR });
const BUTTONS = Object.keys(COMBAT_BUTTONS) as readonly CombatButton[];
const CONTROLS: readonly Control[] = ['stick', ...BUTTONS];

function landscape(v: Viewport, leftHanded = false): Extract<Layout, { kind: 'landscape' }> {
  const l = layout(v, { leftHanded });
  if (l.kind !== 'landscape') throw new Error('expected landscape');
  return l;
}
const overlap = (p: Rect, q: Rect) => p.x < q.x + q.w - 1e-9 && q.x < p.x + p.w - 1e-9 && p.y < q.y + q.h - 1e-9 && q.y < p.y + p.h - 1e-9;
const inside = (r: Rect, c: Rect) => r.x >= c.x - 1e-6 && r.y >= c.y - 1e-6 && r.x + r.w <= c.x + c.w + 1e-6 && r.y + r.h <= c.y + c.h + 1e-6;
const centre = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const mirror = (r: Rect, w: number): Rect => ({ ...r, x: w - r.x - r.w });
const isLeft = (c: Control) => c === 'stick' || COMBAT_BUTTONS[c].slot.col === 'left';

const cases = [...SIZES.map(([w, h]) => vp(w, h)), vp(844, 390, 47, 34)];

describe.each(cases)('layout at $w x $h with insets $insetL, $insetR', (v) => {
  const l = landscape(v);
  const col = Math.floor(0.2 * v.w);
  const columnOf = (c: Control): Rect => (isLeft(c) ? { x: 0, y: 0, w: col, h: v.h } : { x: v.w - col, y: 0, w: col, h: v.h });

  it('gives the centre 60% of the width, at full height, to the game', () => {
    expect(l.game).toEqual({ x: col, y: 0, w: v.w - 2 * col, h: v.h });
    expect(Math.abs(l.game.w / v.w - 0.6)).toBeLessThanOrEqual(2 / v.w);
  });

  it('makes every hit rect at least 44 px each way', () => {
    for (const c of CONTROLS) {
      expect(l.hit[c].w, `${c} width`).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(l.hit[c].h, `${c} height`).toBeGreaterThanOrEqual(MIN_TARGET);
    }
  });

  it('keeps every hit rect inside its own column', () => {
    for (const c of CONTROLS) expect(inside(l.hit[c], columnOf(c)), `${c} in column`).toBe(true);
  });

  it('never lets two hit rects overlap', () => {
    for (const p of CONTROLS) for (const q of CONTROLS) if (p < q) expect(overlap(l.hit[p], l.hit[q]), `${p} and ${q}`).toBe(false);
  });

  it('keeps drawn controls out of the game view and inside their own hit rect', () => {
    for (const c of CONTROLS) {
      expect(overlap(l.controls[c], l.game), c).toBe(false);
      expect(inside(l.controls[c], l.hit[c]), `${c} drawn in hit`).toBe(true);
    }
  });

  it('routes a touch at the centre of a drawn control to that control', () => {
    for (const b of BUTTONS) {
      const [x, y] = centre(l.controls[b]);
      expect(owner(l, x, y), b).toEqual({ kind: 'button', button: b });
    }
    const [sx, sy] = centre(l.controls.stick);
    expect(owner(l, sx, sy)).toEqual({ kind: 'stick' });
  });

  it('gives the look drag the right half of the game view and the right column outside the controls', () => {
    expect(owner(l, l.game.x + l.game.w * 0.75, l.game.h / 2)).toEqual({ kind: 'look' });
    expect(owner(l, l.game.x + l.game.w * 0.25, l.game.h / 2)).toBeNull();
    expect(owner(l, v.w - 2, v.h / 2 + 40)).toEqual({ kind: 'look' });
    for (const r of l.look) expect(overlap(r, { x: 0, y: 0, w: col, h: v.h }), 'look is never in the stick column').toBe(false);
  });

  it('gives the stick what is left of its column, below Pause and around Crouch', () => {
    expect(owner(l, 2, v.h - 2)).toEqual({ kind: 'stick' });
    expect(owner(l, col / 2, v.h / 2)).toEqual({ kind: 'stick' });
  });
});

describe('the slot table at 844x390 with no insets', () => {
  const l = landscape(vp(844, 390));
  const want: readonly [CombatButton, number, number][] = [
    ['fire', 780, 312], ['dodge', 710, 343], ['aim', 787, 195], ['special1', 706, 250], ['special2', 706, 179],
    ['jump', 807, 94], ['focus', 720, 86], ['crouch', 143, 351],
  ];
  it.each(want)('centres %s at %d, %d', (b, x, y) => {
    const [cx, cy] = centre(l.controls[b]);
    expect(cx).toBeCloseTo(x, 0);
    expect(cy).toBeCloseTo(y, 0);
  });

  it('sizes controls by SLOT_SIZE', () => {
    expect(l.controls.fire.w).toBe(72);
    expect(l.controls.dodge.w).toBe(56);
    expect(l.controls.jump.w).toBe(46);
  });
});

describe('layout orientation', () => {
  it('gives the portrait layout whenever height exceeds width', () => {
    expect(layout(vp(390, 844)).kind).toBe('portrait');
    expect(layout(vp(500, 501)).kind).toBe('portrait');
    expect(layout(vp(500, 500)).kind).toBe('landscape');
  });

  it('owns nothing in portrait', () => {
    expect(owner(layout(vp(390, 844)), 100, 100)).toBeNull();
  });
});

describe.each([vp(844, 390), vp(932, 430), vp(667, 375), vp(844, 390, 47, 34)])('left-handed layout at $w x $h with insets $insetL, $insetR', (v) => {
  const right = landscape({ ...v, insetL: v.insetR, insetR: v.insetL });
  const left = landscape(v, true);

  it('is the right-handed layout mirrored about the screen centre line', () => {
    expect(left.game).toEqual(mirror(right.game, v.w));
    for (const c of CONTROLS) {
      expect(left.controls[c], `${c} drawn`).toEqual(mirror(right.controls[c], v.w));
      expect(left.hit[c], `${c} hit`).toEqual(mirror(right.hit[c], v.w));
    }
    expect(left.look).toEqual(right.look.map((r) => mirror(r, v.w)));
  });

  it('puts the stick in the right column and the look drag in the left', () => {
    const [sx] = centre(left.controls.stick);
    expect(sx).toBeGreaterThan(left.game.x + left.game.w);
    expect(owner(left, 2, v.h / 2)).toEqual({ kind: 'look' });
    expect(owner(left, v.w - 2, v.h - 2)).toEqual({ kind: 'stick' });
  });

  it('mirrors symmetric insets exactly', () => {
    const a = landscape(vp(v.w, v.h, 20, 20));
    const b = landscape(vp(v.w, v.h, 20, 20), true);
    for (const c of CONTROLS) expect(b.hit[c]).toEqual(mirror(a.hit[c], v.w));
  });
});
