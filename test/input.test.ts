import { describe, expect, it } from 'vitest';
import { BUTTONS, STICK, buttonOfKey, buttonOfPad, createLatch, has, hasVerb, stickOfAxes, stickOfKeys, stickOfThumb, type Button, type Verb } from '../src/sim/input';

const names = Object.keys(BUTTONS) as Button[];
const len = (v: readonly [number, number]) => Math.hypot(v[0], v[1]);

describe('bindings', () => {
  it('maps every key and every pad index of the table back to its button', () => {
    for (const n of names) {
      for (const k of BUTTONS[n].keys) expect(buttonOfKey(k), k).toBe(n);
      for (const i of BUTTONS[n].pad) expect(buttonOfPad(i), `pad ${i}`).toBe(n);
    }
  });

  it('puts the diamond by position on a standard pad: right is A, bottom B, top X, left Y', () => {
    expect([1, 0, 3, 2].map(buttonOfPad)).toEqual(['a', 'b', 'x', 'y']);
    expect([4, 5, 8, 9].map(buttonOfPad)).toEqual(['l', 'r', 'select', 'start']);
  });

  it('knows nothing of unbound keys and indices', () => {
    expect(buttonOfKey('KeyZ')).toBeNull();
    expect(buttonOfPad(11)).toBeNull();
  });

  it('turns a held button into its verb', () => {
    const latch = createLatch();
    const verbs: [Button, Verb][] = [['a', 'attack'], ['b', 'dash'], ['l', 'orbitLeft'], ['r', 'orbitRight'], ['start', 'pause'], ['select', 'recentre']];
    for (const [b, verb] of verbs) {
      latch.press('keys', b);
      const f = latch.frame(0);
      expect(has(f.held, b)).toBe(true);
      expect(hasVerb(f.held, verb), verb).toBe(true);
      for (const [, other] of verbs) if (other !== verb) expect(hasVerb(f.held, other), `${verb} not ${other}`).toBe(false);
      latch.release('keys', b);
      latch.frame(1);
    }
  });

  it('gives X and Y no verb', () => {
    const latch = createLatch();
    latch.press('touch', 'x');
    latch.press('touch', 'y');
    const f = latch.frame(0);
    expect(has(f.held, 'x') && has(f.held, 'y')).toBe(true);
    for (const verb of ['attack', 'dash', 'pause', 'recentre', 'orbitLeft', 'orbitRight'] as const) expect(hasVerb(f.held, verb)).toBe(false);
  });
});

describe('latch', () => {
  it('releases a button only when every device that held it has let go', () => {
    const latch = createLatch();
    latch.press('touch', 'a');
    latch.press('keys', 'a');
    expect(has(latch.frame(0).held, 'a')).toBe(true);
    latch.release('keys', 'a');
    const f1 = latch.frame(1);
    expect(has(f1.held, 'a')).toBe(true);
    expect(has(f1.released, 'a')).toBe(false);
    latch.release('touch', 'a');
    const f2 = latch.frame(2);
    expect(has(f2.held, 'a')).toBe(false);
    expect(has(f2.released, 'a')).toBe(true);
  });

  it('reports a press once, and not again when a second device joins the hold', () => {
    const latch = createLatch();
    latch.press('touch', 'b');
    expect(has(latch.frame(0).pressed, 'b')).toBe(true);
    latch.press('pad', 'b');
    expect(has(latch.frame(1).pressed, 'b')).toBe(false);
    expect(has(latch.frame(2).pressed, 'b')).toBe(false);
  });

  it('keeps a tap that begins and ends inside one tick as a press and a one-tick hold', () => {
    const latch = createLatch();
    latch.press('touch', 'a');
    latch.release('touch', 'a');
    const f = latch.frame(0);
    expect(has(f.pressed, 'a')).toBe(true);
    expect(has(f.held, 'a')).toBe(true);
    const g = latch.frame(1);
    expect(has(g.pressed, 'a')).toBe(false);
    expect(has(g.held, 'a')).toBe(false);
    expect(has(g.released, 'a')).toBe(true);
  });

  it('merges sticks to the longest and looks to the largest', () => {
    const latch = createLatch();
    latch.stick('keys', [0.7, 0.7]);
    latch.stick('touch', [0, 0.3]);
    latch.look('pad', -0.5);
    latch.look('keys', 0.2);
    const f = latch.frame(4);
    expect(f.tick).toBe(4);
    expect(f.stick).toEqual([0.7, 0.7]);
    expect(f.look).toBe(-0.5);
    latch.stick('keys', [0, 0]);
    expect(latch.frame(5).stick).toEqual([0, 0.3]);
  });
});

describe('sticks', () => {
  const R = 76;

  it('reads a thumb straight up as forward and straight right as right', () => {
    expect(stickOfThumb(0, -R, R)).toEqual([0, 1]);
    expect(stickOfThumb(R, 0, R)).toEqual([1, 0]);
    expect(stickOfThumb(-R, 0, R)).toEqual([-1, 0]);
    expect(stickOfThumb(0, R, R)).toEqual([0, -1]);
  });

  it('is zero inside the deadzone and full at thumbFull of the radius', () => {
    expect(stickOfThumb(0, 0, R)).toEqual([0, 0]);
    expect(stickOfThumb(0, -R * STICK.thumbFull * STICK.deadzone * 0.9, R)).toEqual([0, 0]);
    const full = stickOfThumb(R * STICK.thumbFull, 0, R);
    expect(full[0]).toBeCloseTo(1);
    expect(len(stickOfThumb(R, R, R))).toBeCloseTo(1);
    expect(len(stickOfThumb(R * 3, 0, R))).toBeCloseTo(1);
  });

  it('grows smoothly from the deadzone edge and keeps the thumb direction', () => {
    const lo = stickOfThumb(0, -R * STICK.thumbFull * (STICK.deadzone + 0.01), R);
    expect(len(lo)).toBeLessThan(0.05);
    const mid = stickOfThumb(R * 0.3, -R * 0.3, R);
    expect(mid[0]).toBeCloseTo(mid[1]);
    expect(mid[0]).toBeGreaterThan(0);
    const half = len(stickOfThumb(0, -R * STICK.thumbFull * 0.575, R));
    expect(half).toBeCloseTo(0.5);
  });

  it('gives keys length 1 on a diagonal and cancels opposite keys', () => {
    expect(len(stickOfKeys(true, false, false, true))).toBeCloseTo(1);
    expect(stickOfKeys(true, false, false, false)).toEqual([0, 1]);
    expect(stickOfKeys(false, false, true, false)).toEqual([-1, 0]);
    expect(stickOfKeys(true, true, false, false)).toEqual([0, 0]);
    expect(stickOfKeys(false, false, false, false)).toEqual([0, 0]);
  });

  it('reads pad axes with y down as forward up, with a deadzone and 1 at the rim', () => {
    expect(stickOfAxes(0, -1)).toEqual([0, 1]);
    expect(stickOfAxes(0.1, 0.05)).toEqual([0, 0]);
    expect(len(stickOfAxes(1, 1))).toBeCloseTo(1);
    expect(stickOfAxes(1, 0)[0]).toBeCloseTo(1);
  });
});
