import { describe, expect, it } from 'vitest';
import { COMBAT_BUTTONS, DEFAULT_SETTINGS, type CombatButton } from '../../src/sim/combat/controls';
import { layout, owner, type Layout } from '../../src/shell/layout';
import { DEFAULT_OVERLAY, parseOverlaySettings, parseSettings } from '../../src/shell/settings';

const at = (w: number, h: number, leftHanded = false, insetL = 0, insetR = 0, insetT = 0, insetB = 0) => {
  const l = layout({ w, h, insetL, insetR, insetT, insetB }, { leftHanded });
  if (l.kind !== 'landscape') throw new Error('landscape expected');
  return l;
};
const centre = (r: { x: number; y: number; w: number; h: number }) => [r.x + r.w / 2, r.y + r.h / 2] as const;
const BUTTONS = Object.keys(COMBAT_BUTTONS) as CombatButton[];

// Points that no button claims at 844x390, right-handed: the left half of the screen, and the right half's free space.
const STICK_POINTS: readonly (readonly [number, number])[] = [[6, 6], [110, 30], [6, 384], [130, 380], [200, 100], [380, 200], [420, 12], [330, 300]];
const LOOK_POINTS: readonly (readonly [number, number])[] = [[423, 195], [430, 200], [600, 100], [700, 240], [760, 240], [838, 150], [838, 384], [560, 380]];

describe.each([[false], [true]])('who owns a touch, left-handed %s', (lh) => {
  const l = at(844, 390, lh);
  const side = (x: number) => (lh ? 844 - x : x);

  it('gives every button the touch that starts at its drawn centre', () => {
    for (const b of BUTTONS) expect(owner(l, ...centre(l.controls[b])), b).toEqual({ kind: 'button', button: b });
  });

  it('gives the stick every point of its half of the screen that no button claims', () => {
    for (const [x, y] of STICK_POINTS) expect(owner(l, side(x), y), `${x},${y}`).toEqual({ kind: 'stick' });
  });

  it('gives the look drag every point of the other half that no button claims, the crosshair’s centre and the gaps between the buttons included', () => {
    for (const [x, y] of LOOK_POINTS) expect(owner(l, side(x), y), `${x},${y}`).toEqual({ kind: 'look' });
  });

  it('leaves nothing owned by no one', () => {
    for (let x = 0; x < 844; x += 7) for (let y = 0; y < 390; y += 7) expect(owner(l, x, y)).not.toBeNull();
  });
});

describe('ownership at other sizes and in portrait', () => {
  it('holds at 667x375 and with insets', () => {
    for (const l of [at(667, 375), at(844, 390, false, 47, 34, 0, 21), at(844, 390, true, 47, 34, 0, 21)] as Layout[]) {
      if (l.kind !== 'landscape') throw new Error('landscape expected');
      for (const b of BUTTONS) expect(owner(l, ...centre(l.controls[b]))).toEqual({ kind: 'button', button: b });
      expect(owner(l, ...centre(l.controls.stick))).toEqual({ kind: 'stick' });
    }
  });

  it('owns nothing in portrait', () => {
    expect(owner(layout({ w: 390, h: 844, insetL: 0, insetR: 0, insetT: 0, insetB: 0 }), 100, 100)).toBeNull();
  });
});

describe('the left-handed mirror agrees with the right-handed owner', () => {
  it('gives a point the owner its mirror has in the right-handed layout, with the side insets swapped', () => {
    const left = at(844, 390, true, 47, 34, 0, 21);
    const right = at(844, 390, false, 34, 47, 0, 21);
    for (let x = 1; x < 844; x += 9) for (let y = 1; y < 390; y += 9) expect(owner(left, 844 - x, y), `${x},${y}`).toEqual(owner(right, x, y));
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

  it('defaults the button opacity to 0.45 and falls back to it for anything missing or malformed', () => {
    expect(DEFAULT_OVERLAY.opacity).toBe(0.45);
    for (const raw of [null, undefined, {}, { opacity: 'half' }, { opacity: NaN }, { opacity: null }, 7]) expect(parseOverlaySettings(raw), JSON.stringify(raw)).toEqual(DEFAULT_OVERLAY);
  });

  it('keeps an opacity in range and clamps one outside it to 0.2 to 0.8', () => {
    expect(parseOverlaySettings({ opacity: 0.6 })).toEqual({ opacity: 0.6 });
    expect(parseOverlaySettings({ opacity: 0 })).toEqual({ opacity: 0.2 });
    expect(parseOverlaySettings({ opacity: 5 })).toEqual({ opacity: 0.8 });
    expect(parseOverlaySettings({ opacity: -1 })).toEqual({ opacity: 0.2 });
  });
});
