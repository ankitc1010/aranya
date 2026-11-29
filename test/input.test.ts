import { describe, expect, it } from 'vitest';
import { STICK, buttonOfKey, buttonOfPad, createLatch, has, hasVerb, stickOfAxes, stickOfKeys, stickOfThumb, type Button, type Verb } from '../src/sim/input';
import { COMBAT_BUTTONS } from '../src/sim/combat/controls';

const names = Object.keys(COMBAT_BUTTONS) as Button[];
const len = (v: readonly [number, number]) => Math.hypot(v[0], v[1]);

describe('bindings', () => {
  it('maps every key and every pad index of the table back to its button', () => {
    for (const n of names) {
      for (const k of COMBAT_BUTTONS[n].keys) expect(buttonOfKey(k), k).toBe(n);
      for (const i of COMBAT_BUTTONS[n].pad) expect(buttonOfPad(i), `pad ${i}`).toBe(n);
    }
  });

  it('puts the verbs by position on a standard pad: triggers aim and fire, bottom jumps, right dodges', () => {
    expect([buttonOfPad(6), buttonOfPad(7), buttonOfPad(0), buttonOfPad(1)]).toEqual(['aim', 'fire', 'jump', 'dodge']);
    expect([buttonOfKey('Mouse0'), buttonOfKey('Mouse2'), buttonOfKey('Space')]).toEqual(['fire', 'aim', 'dodge']);
  });

  it('knows nothing of unbound keys and indices, and leaves the stick and sprint keys to the stick', () => {
    expect(buttonOfKey('KeyZ')).toBeNull();
    expect(buttonOfPad(17)).toBeNull();
    for (const k of [...STICK.keys.up, ...STICK.keys.sprint]) expect(buttonOfKey(k)).toBeNull();
    expect(buttonOfPad(STICK.pad.sprint)).toBeNull();
  });

  it('turns a held button into its verb and no other', () => {
    for (const n of names) {
      const latch = createLatch();
      latch.press('touch', n);
      const f = latch.frame(0);
      const verb: Verb = COMBAT_BUTTONS[n].verb;
      expect(hasVerb(f.held, verb), verb).toBe(true);
      for (const m of names) if (m !== n) expect(hasVerb(f.held, COMBAT_BUTTONS[m].verb), `${verb} not ${COMBAT_BUTTONS[m].verb}`).toBe(false);
    }
  });
});

describe('latch', () => {
  it('releases a button only when every device that held it has let go', () => {
    const latch = createLatch();
    latch.press('touch', 'fire');
    latch.press('keys', 'fire');
    latch.frame(0);
    latch.release('keys', 'fire');
    expect(has(latch.frame(1).held, 'fire')).toBe(true);
    latch.release('touch', 'fire');
    const f = latch.frame(2);
    expect(has(f.held, 'fire')).toBe(false);
    expect(has(f.released, 'fire')).toBe(true);
  });

  it('keeps a tap that begins and ends inside one tick as a press and a one-tick hold', () => {
    const latch = createLatch();
    latch.press('touch', 'dodge');
    latch.release('touch', 'dodge');
    const f = latch.frame(0);
    expect([has(f.pressed, 'dodge'), has(f.held, 'dodge')]).toEqual([true, true]);
    const g = latch.frame(1);
    expect([has(g.pressed, 'dodge'), has(g.held, 'dodge'), has(g.released, 'dodge')]).toEqual([false, false, true]);
  });

  it('sums every drag between ticks, so a sub-tick swipe still turns the view, then starts again from zero', () => {
    const latch = createLatch();
    latch.drag(0.01, -0.002);
    latch.drag(0.015, 0.004);
    expect(latch.frame(0).look.drag).toEqual([0.025, 0.002]);
    expect(latch.frame(1).look.drag).toEqual([0, 0]);
  });

  it('merges sticks to the longest, with that stick’s sprint unless another device holds a stronger one, and looks to the largest rate', () => {
    const latch = createLatch();
    latch.stick('touch', [0, 0.5], 'off');
    latch.stick('keys', [1, 0], 'held');
    latch.rate('pad', [0.3, 0]);
    let f = latch.frame(0);
    expect([f.stick, f.sprint, f.look.rate]).toEqual([[1, 0], 'held', [0.3, 0]]);
    latch.stick('keys', [0, 0], 'off');
    latch.stick('touch', [0, 1], 'locked');
    f = latch.frame(1);
    expect([f.stick, f.sprint]).toEqual([[0, 1], 'locked']);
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
