import { describe, expect, it } from 'vitest';
import { COMBAT_BUTTONS, type CombatButton } from '../src/sim/combat/controls';
import { MIN_TARGET, layout, type Control, type Layout, type Rect, type Viewport } from '../src/shell/layout';

const vp = (w: number, h: number, insetL = 0, insetR = 0, insetT = 0, insetB = 0): Viewport => ({ w, h, insetL, insetR, insetT, insetB });
const BUTTONS = Object.keys(COMBAT_BUTTONS) as readonly CombatButton[];
const CONTROLS: readonly Control[] = ['stick', ...BUTTONS];

type Landscape = Extract<Layout, { kind: 'landscape' }>;
function landscape(v: Viewport, leftHanded = false): Landscape {
  const l = layout(v, { leftHanded });
  if (l.kind !== 'landscape') throw new Error('expected landscape');
  return l;
}
const overlap = (p: Rect, q: Rect) => p.x < q.x + q.w - 1e-9 && q.x < p.x + p.w - 1e-9 && p.y < q.y + q.h - 1e-9 && q.y < p.y + p.h - 1e-9;
const inside = (r: Rect, c: Rect) => r.x >= c.x - 1e-6 && r.y >= c.y - 1e-6 && r.x + r.w <= c.x + c.w + 1e-6 && r.y + r.h <= c.y + c.h + 1e-6;
const centre = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const mirror = (r: Rect, w: number): Rect => ({ ...r, x: w - r.x - r.w });

// The supported range: a safe width of at least 560 and a height of 320 to 1024, in landscape. A grid of 40 px steps in
// height and 120 px in width, with no insets and with the three notch shapes of the owner's phones (L, R, T, B).
const INSETS: readonly (readonly [number, number, number, number])[] = [[0, 0, 0, 0], [47, 47, 0, 21], [59, 0, 0, 21], [0, 59, 0, 21]];
const grid: Viewport[] = [];
for (let h = 320; h <= 1024; h += h === 1000 ? 24 : 40) {
  for (let w = 560; w <= 2560; w += 120) {
    for (const [l, r, t, b] of INSETS) if (w >= h && w - l - r >= 560) grid.push(vp(w, h, l, r, t, b));
  }
}

describe('the layout rule over the supported range', () => {
  const each = (check: (l: Landscape, v: Viewport) => void) => {
    for (const v of grid) for (const lh of [false, true]) check(landscape(v, lh), v);
  };

  it('covers a grid of more than a thousand viewports', () => {
    expect(grid.length).toBeGreaterThan(1000);
  });

  it('draws the canvas over the whole viewport and keeps the safe area to the viewport less its insets', () => {
    each((l, v) => {
      expect(l.screen).toEqual({ x: 0, y: 0, w: v.w, h: v.h });
      expect(l.safe.w).toBeCloseTo(v.w - v.insetL - v.insetR, 9);
      expect(l.safe.h).toBeCloseTo(v.h - v.insetT - v.insetB, 9);
    });
  });

  it('keeps every hit rect and the HUD bars inside the safe area', () => {
    each((l, v) => {
      for (const c of CONTROLS) expect(inside(l.hit[c], l.safe), `${c} at ${v.w}x${v.h} ${v.insetL}/${v.insetR}`).toBe(true);
      expect(inside(l.bars, l.safe), `bars at ${v.w}x${v.h}`).toBe(true);
    });
  });

  it('makes every hit rect at least 44 px each way and keeps each drawn rect inside its own', () => {
    each((l, v) => {
      for (const c of CONTROLS) {
        expect(l.hit[c].w, `${c} width at ${v.w}x${v.h}`).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(l.hit[c].h, `${c} height at ${v.w}x${v.h}`).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(inside(l.controls[c], l.hit[c]), `${c} drawn in hit`).toBe(true);
      }
    });
  });

  it('never lets two of the stick’s ring, the buttons’ hit rects and the bars overlap', () => {
    each((l, v) => {
      const rects: readonly (readonly [string, Rect])[] = [...CONTROLS.map((c) => [c, l.hit[c]] as const), ['bars', l.bars]];
      for (const [p, a] of rects) for (const [q, b] of rects) if (p < q) expect(overlap(a, b), `${p} and ${q} at ${v.w}x${v.h} ${v.insetL}/${v.insetR}`).toBe(false);
    });
  });

  it('keeps the stick’s idle ring inside the stick zone and splits the screen at its vertical centre line', () => {
    each((l, v) => {
      expect(inside(l.controls.stick, l.stickZone), `ring at ${v.w}x${v.h}`).toBe(true);
      expect(l.stickZone.w + l.lookZone.w).toBe(v.w);
      expect(l.stickZone.w).toBe(l.lookZone.w);
      expect(overlap(l.stickZone, l.lookZone)).toBe(false);
    });
  });

  it('scales with the height of the phone, held to 0.8 to 1.5', () => {
    each((l) => {
      expect(l.scale).toBeGreaterThanOrEqual(0.8);
      expect(l.scale).toBeLessThanOrEqual(1.5);
    });
  });
});

describe.each([
  { v: vp(844, 390), scale: 1 },
  { v: vp(932, 430), scale: 430 / 390 },
  { v: vp(667, 375), scale: 667 / 760 },
  { v: vp(844, 390, 47, 34, 0, 21), scale: 1 },
  { v: vp(932, 430, 47, 34, 0, 21), scale: 430 / 390 },
  { v: vp(667, 375, 47, 34, 0, 21), scale: 0.8 },
])('layout at $v.w x $v.h with insets $v.insetL, $v.insetR, $v.insetT, $v.insetB', ({ v, scale }) => {
  const l = landscape(v);

  it('fills the screen and takes its scale from the height or the safe width', () => {
    expect(l.screen).toEqual({ x: 0, y: 0, w: v.w, h: v.h });
    expect(l.safe).toEqual({ x: v.insetL, y: v.insetT, w: v.w - v.insetL - v.insetR, h: v.h - v.insetT - v.insetB });
    expect(l.scale).toBeCloseTo(scale, 9);
  });

  it('keeps every control and the bars inside the safe area with no overlap', () => {
    for (const c of CONTROLS) expect(inside(l.hit[c], l.safe), c).toBe(true);
    expect(inside(l.bars, l.safe)).toBe(true);
    const rects = [...CONTROLS.map((c) => l.hit[c]), l.bars];
    rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
  });

  it('sizes controls by SLOT_SIZE times the scale and the pill 84 wide', () => {
    expect(l.controls.fire.w).toBeCloseTo(72 * l.scale, 9);
    expect(l.controls.dodge.w).toBeCloseTo(56 * l.scale, 9);
    expect(l.controls.jump.w).toBeCloseTo(46 * l.scale, 9);
    expect(l.controls.pause.w).toBeCloseTo(84 * l.scale, 9);
    expect(l.controls.pause.h).toBeCloseTo(44 * l.scale, 9);
    expect(l.controls.stick.w).toBeCloseTo(120 * l.scale, 9);
  });

  it('puts the bars beside Pause, 12 px on, 150 by 16 px, centred on it', () => {
    const p = l.controls.pause;
    expect(l.bars.x).toBeCloseTo(p.x + p.w + 12 * l.scale, 9);
    expect(l.bars.w).toBeCloseTo(150 * l.scale, 9);
    expect(l.bars.h).toBeCloseTo(16 * l.scale, 9);
    expect(centre(l.bars)[1]).toBeCloseTo(centre(p)[1], 9);
  });
});

describe('the slot table at 844x390 with no insets', () => {
  const l = landscape(vp(844, 390));
  const want: readonly [Control, number, number][] = [
    ['fire', 744, 294], ['aim', 772, 184], ['dodge', 654, 338], ['special1', 658, 244], ['special2', 678, 168],
    ['jump', 792, 74], ['focus', 694, 62], ['crouch', 270, 338], ['pause', 50, 30], ['stick', 150, 260],
  ];
  it.each(want)('centres %s at %d, %d', (c, x, y) => {
    expect(centre(l.controls[c])).toEqual([x, y]);
  });
});

describe('the notch moves a control in from its corner and nothing else', () => {
  it('measures the right-hand controls from the safe area’s right edge and the bottom ones from its bottom edge', () => {
    const l = landscape(vp(844, 390, 47, 34, 0, 21));
    expect(centre(l.controls.fire)).toEqual([844 - 34 - 100, 390 - 21 - 96]);
    expect(centre(l.controls.stick)).toEqual([47 + 150, 390 - 21 - 130]);
    expect(centre(l.controls.pause)).toEqual([47 + 50, 30]);
  });
});

describe('layout orientation', () => {
  it('gives the portrait layout whenever height exceeds width', () => {
    expect(layout(vp(390, 844)).kind).toBe('portrait');
    expect(layout(vp(500, 501)).kind).toBe('portrait');
    expect(layout(vp(500, 500)).kind).toBe('landscape');
  });
});

describe.each([vp(844, 390), vp(932, 430), vp(667, 375), vp(844, 390, 47, 34, 0, 21), vp(844, 390, 59, 0, 0, 21)])('left-handed layout at $w x $h with insets $insetL, $insetR', (v) => {
  const right = landscape({ ...v, insetL: v.insetR, insetR: v.insetL });
  const left = landscape(v, true);

  it('is the right-handed layout with the side insets swapped, mirrored about the screen centre line, every rect included', () => {
    expect(left.screen).toEqual(mirror(right.screen, v.w));
    expect(left.safe).toEqual(mirror(right.safe, v.w));
    expect(left.stickZone).toEqual(mirror(right.stickZone, v.w));
    expect(left.lookZone).toEqual(mirror(right.lookZone, v.w));
    expect(left.bars).toEqual(mirror(right.bars, v.w));
    expect(left.scale).toBe(right.scale);
    for (const c of CONTROLS) {
      expect(left.controls[c], `${c} drawn`).toEqual(mirror(right.controls[c], v.w));
      expect(left.hit[c], `${c} hit`).toEqual(mirror(right.hit[c], v.w));
    }
  });

  it('puts the stick and Crouch on the right, Fire and Aim on the left, and the stick zone in the right half', () => {
    expect(centre(left.controls.stick)[0]).toBeGreaterThan(v.w / 2);
    expect(centre(left.controls.crouch)[0]).toBeGreaterThan(v.w / 2);
    expect(centre(left.controls.fire)[0]).toBeLessThan(v.w / 2);
    expect(centre(left.controls.aim)[0]).toBeLessThan(v.w / 2);
    expect(left.stickZone.x).toBe(v.w / 2);
    expect(left.lookZone.x).toBe(0);
  });

  it('keeps the vertical insets where they are', () => {
    expect(left.safe.y).toBe(right.safe.y);
    expect(left.safe.h).toBe(right.safe.h);
  });
});
