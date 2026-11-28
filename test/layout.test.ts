import { describe, expect, it } from 'vitest';
import { BUTTONS } from '../src/sim/input';
import { MIN_TARGET, hitTest, layout, type Control, type Layout, type Rect, type Viewport } from '../src/shell/layout';

const SIZES: readonly (readonly [number, number])[] = [[844, 390], [932, 430], [667, 375]];
const vp = (w: number, h: number, insetL = 0, insetR = 0): Viewport => ({ w, h, insetL, insetR });
const CONTROLS = ['dpad', ...Object.keys(BUTTONS)] as readonly Control[];
const RIGHT: readonly Control[] = ['a', 'b', 'x', 'y', 'r', 'start'];

function landscape(v: Viewport): Extract<Layout, { kind: 'landscape' }> {
  const l = layout(v);
  if (l.kind !== 'landscape') throw new Error('expected landscape');
  return l;
}
const overlap = (p: Rect, q: Rect) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
const inside = (r: Rect, c: Rect) => r.x >= c.x - 1e-6 && r.y >= c.y - 1e-6 && r.x + r.w <= c.x + c.w + 1e-6 && r.y + r.h <= c.y + c.h + 1e-6;
const centre = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;

const cases = [...SIZES.map(([w, h]) => vp(w, h)), vp(844, 390, 47, 34)];

describe.each(cases)('layout at $w x $h with insets $insetL, $insetR', (v) => {
  const l = landscape(v);
  const col = Math.floor(0.2 * v.w);

  it('gives the centre 60% of the width, at full height, to the game', () => {
    expect(l.game).toEqual({ x: col, y: 0, w: v.w - 2 * col, h: v.h });
    expect(l.game.w / v.w).toBeGreaterThanOrEqual(0.6 - 2 / v.w);
    expect(l.game.w / v.w).toBeLessThanOrEqual(0.6 + 2 / v.w);
  });

  it('makes every hit rect at least 44 px each way', () => {
    for (const c of CONTROLS) {
      expect(l.hit[c].w, `${c} width`).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(l.hit[c].h, `${c} height`).toBeGreaterThanOrEqual(MIN_TARGET);
    }
  });

  it('keeps every hit rect inside its own column', () => {
    for (const c of CONTROLS) {
      const side: Rect = RIGHT.includes(c) ? { x: v.w - col, y: 0, w: col, h: v.h } : { x: 0, y: 0, w: col, h: v.h };
      expect(inside(l.hit[c], side), `${c} in column`).toBe(true);
    }
  });

  it('never lets two hit rects overlap', () => {
    for (const p of CONTROLS) for (const q of CONTROLS) if (p < q) expect(overlap(l.hit[p], l.hit[q]), `${p} and ${q}`).toBe(false);
  });

  it('presses a control at the centre of its drawn rect', () => {
    for (const c of CONTROLS) {
      const [x, y] = centre(l.controls[c]);
      expect(hitTest(l, x, y), c).toBe(c);
    }
  });

  it('draws the diamond with A right, B bottom, X top, Y left, and the pills at the column ends', () => {
    const [ax, ay] = centre(l.controls.a);
    const [bx, by] = centre(l.controls.b);
    const [xx, xy] = centre(l.controls.x);
    const [yx, yy] = centre(l.controls.y);
    expect(ax).toBeGreaterThan(bx);
    expect(ay).toBeCloseTo(yy);
    expect(by).toBeGreaterThan(xy);
    expect(bx).toBeCloseTo(xx);
    expect(yx).toBeLessThan(bx);
    expect(l.controls.l.y).toBeLessThan(l.controls.dpad.y);
    expect(l.controls.select.y).toBeGreaterThan(l.controls.dpad.y + l.controls.dpad.h);
    expect(l.controls.dpad.x).toBeLessThan(l.game.x);
    expect(l.controls.a.x).toBeGreaterThan(l.game.x + l.game.w);
  });

  it('gives the D-pad the whole column between L and Select', () => {
    expect(l.hit.dpad.x).toBe(0);
    expect(l.hit.dpad.w).toBe(col);
    expect(l.hit.dpad.y).toBeGreaterThanOrEqual(l.hit.l.y + l.hit.l.h);
    expect(l.hit.dpad.y + l.hit.dpad.h).toBeLessThanOrEqual(l.hit.select.y);
    expect(hitTest(l, 2, l.controls.dpad.y + 3)).toBe('dpad');
  });

  it('keeps drawn controls out of the game view', () => {
    for (const c of CONTROLS) expect(overlap(l.controls[c], l.game), c).toBe(false);
  });
});

describe('layout orientation', () => {
  it('gives the portrait layout whenever height exceeds width', () => {
    expect(layout(vp(390, 844)).kind).toBe('portrait');
    expect(layout(vp(500, 501)).kind).toBe('portrait');
    expect(layout(vp(500, 500)).kind).toBe('landscape');
  });

  it('hits nothing in portrait', () => {
    expect(hitTest(layout(vp(390, 844)), 100, 100)).toBeNull();
  });
});
