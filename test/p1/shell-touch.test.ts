import { describe, expect, it } from 'vitest';
import { COMBAT_BUTTONS, DEFAULT_SETTINGS, type CombatButton } from '../../src/sim/combat/controls';
import { inGame, layout, owner, type Layout } from '../../src/shell/layout';
import { parseSettings } from '../../src/shell/settings';

const at = (w: number, h: number, leftHanded = false, insetL = 0, insetR = 0) => {
  const l = layout({ w, h, insetL, insetR }, { leftHanded });
  if (l.kind !== 'landscape') throw new Error('landscape expected');
  return l;
};
const centre = (r: { x: number; y: number; w: number; h: number }) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const BUTTONS = Object.keys(COMBAT_BUTTONS) as CombatButton[];

describe.each([[false], [true]])('who owns a touch, left-handed %s', (lh) => {
  const l = at(844, 390, lh);
  const stickSide = (x: number) => (lh ? 844 - x : x);

  it('gives every button the touch that starts at its drawn centre', () => {
    for (const b of BUTTONS) expect(owner(l, ...centre(l.controls[b])), b).toEqual({ kind: 'button', button: b });
  });

  it('gives the stick every point of its column that no button claims', () => {
    for (const y of [60, 120, 200, 280, 380]) expect(owner(l, stickSide(6), y)).toEqual({ kind: 'stick' });
  });

  it('gives the look drag the aiming thumb’s half of the game view and its column between the buttons', () => {
    const aimSide = (x: number) => (lh ? 844 - x : x);
    expect(owner(l, aimSide(600), 200)).toEqual({ kind: 'look' });
    expect(owner(l, aimSide(838), 150)).toEqual({ kind: 'look' });
  });

  it('leaves the other half of the game view to nobody, and a mouse there is the mouse reader’s', () => {
    const x = lh ? 600 : 250;
    expect(owner(l, x, 200)).toBeNull();
    expect(inGame(l, x, 200)).toBe(true);
    expect(inGame(l, stickSide(6), 200)).toBe(false);
  });
});

describe('ownership at other sizes and in portrait', () => {
  it('holds at 667x375 and with insets', () => {
    for (const l of [at(667, 375), at(844, 390, false, 47, 34)] as Layout[]) {
      if (l.kind !== 'landscape') throw new Error('landscape expected');
      for (const b of BUTTONS) expect(owner(l, ...centre(l.controls[b]))).toEqual({ kind: 'button', button: b });
    }
  });

  it('owns nothing in portrait', () => {
    expect(owner(layout({ w: 390, h: 844, insetL: 0, insetR: 0 }), 100, 100)).toBeNull();
    expect(inGame(layout({ w: 390, h: 844, insetL: 0, insetR: 0 }), 100, 100)).toBe(false);
  });
});

describe('stored settings', () => {
  it('falls back to the defaults for anything missing or malformed', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ look: 'fast', aimAssist: 'huge', invertY: 1 })).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps sensitivity to the slider ranges and keeps valid fields', () => {
    expect(parseSettings({ look: 9999, aimLook: 1, aimAssist: 'strong', leftHanded: true, invertY: true })).toEqual({ look: 300, aimLook: 30, aimAssist: 'strong', leftHanded: true, invertY: true });
  });
});
