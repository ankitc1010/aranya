import { describe, expect, it } from 'vitest';
import { ASSIST, aimTargets, assistAim, lookDelta, PAD_RATE, type AimTarget, type AimView } from '../../src/sim/combat/aim';
import { DEFAULT_SETTINGS, type ControlSettings } from '../../src/sim/combat/controls';
import type { PlacedHurtbox } from '../../src/sim/combat/resolve';
import type { CombatSpace } from '../../src/sim/combat/space';
import type { ActorId } from '../../src/sim/combat/actor';
import type { Vec2, Vec3 } from '../../src/sim/math';

const deg = (d: number) => (d * Math.PI) / 180;
const settings: ControlSettings = { ...DEFAULT_SETTINGS, look: 150, aimLook: 70, invertY: false };
const noRate: Vec2 = [0, 0];

describe('lookDelta', () => {
  it('turns right on a right drag (negative yaw) and up on an upward drag', () => {
    const [yaw, pitch] = lookDelta({ drag: [0.1, -0.1], rate: noRate }, settings, false, 1 / 60);
    expect(yaw).toBeCloseTo(-deg(15), 9);
    expect(pitch).toBeCloseTo(deg(15), 9);
  });

  it('turns left and down on the opposite drag', () => {
    const [yaw, pitch] = lookDelta({ drag: [-0.2, 0.1], rate: noRate }, settings, false, 1 / 60);
    expect(yaw).toBeCloseTo(deg(30), 9);
    expect(pitch).toBeCloseTo(-deg(15), 9);
  });

  it('turns the full setting for a drag of a screen height, hip and aimed apart', () => {
    expect(lookDelta({ drag: [1, 0], rate: noRate }, settings, false, 1 / 60)[0]).toBeCloseTo(-deg(150), 9);
    expect(lookDelta({ drag: [1, 0], rate: noRate }, settings, true, 1 / 60)[0]).toBeCloseTo(-deg(70), 9);
    expect(lookDelta({ drag: [0, -1], rate: noRate }, settings, true, 1 / 60)[1]).toBeCloseTo(deg(70), 9);
  });

  it('flips only pitch when Y is inverted', () => {
    const [yaw, pitch] = lookDelta({ drag: [0.1, -0.1], rate: noRate }, { ...settings, invertY: true }, false, 1 / 60);
    expect(yaw).toBeCloseTo(-deg(15), 9);
    expect(pitch).toBeCloseTo(-deg(15), 9);
  });

  it('turns at the pad rate times real time, same signs as a drag', () => {
    const [yaw, pitch] = lookDelta({ drag: [0, 0], rate: [1, 1] }, settings, false, 0.5);
    expect(PAD_RATE).toEqual({ hip: 220, aim: 110 });
    expect(yaw).toBeCloseTo(-deg(110), 9);
    expect(pitch).toBeCloseTo(deg(110), 9);
    const aimed = lookDelta({ drag: [0, 0], rate: [-0.5, -1] }, settings, true, 0.1);
    expect(aimed[0]).toBeCloseTo(deg(5.5), 9);
    expect(aimed[1]).toBeCloseTo(-deg(11), 9);
  });

  it('inverts the pad pitch too, and adds drag and rate', () => {
    const [yaw, pitch] = lookDelta({ drag: [0.1, 0], rate: [1, 1] }, { ...settings, invertY: true }, false, 0.1);
    expect(yaw).toBeCloseTo(-deg(15) - deg(22), 9);
    expect(pitch).toBeCloseTo(-deg(22), 9);
  });

  it('is zero for no input', () => {
    expect(lookDelta({ drag: [0, 0], rate: noRate }, settings, false, 1 / 60)).toEqual([0, 0]);
  });
});

const target = (off: Vec2, size = 0.1, head: Vec2 = off, id = 1): AimTarget => ({ id: id as ActorId, off, size, dist: 8, head, zone: 'torso' });
const quiet = { aimPressed: false, heroStrafe: 0 };
const moderate = ASSIST.moderate!;

describe('assistAim', () => {
  it('returns the delta unchanged with assist off', () => {
    const d: Vec2 = [0.01, -0.02];
    expect(assistAim(d, [target([0.05, 0])], ASSIST.off, { aimPressed: true, heroStrafe: 0.1 })).toBe(d);
  });

  it('returns the delta unchanged with no target', () => {
    expect(assistAim([0.01, 0.02], [], moderate, { aimPressed: true, heroStrafe: 0.1 })).toEqual([0.01, 0.02]);
  });

  for (const row of ['low', 'moderate', 'strong'] as const) {
    it(`never steers a still thumb (${row})`, () => {
      const t = ASSIST[row];
      for (const off of [[0, 0], [0.05, 0.02], [-0.1, 0.04], [0.4, 0]] as const) {
        expect(assistAim([0, 0], [target(off, 0.1, [off[0], off[1] + 0.03])], t, quiet)).toEqual([0, 0]);
      }
    });
  }

  it('slows a drag across the target by the share of reach', () => {
    const edge = assistAim([0, 0.01], [target([0.2, 0])], moderate, quiet);
    expect(edge[1]).toBeCloseTo(0.01, 9);
    const half = assistAim([0, 0.01], [target([0.1, 0])], moderate, quiet);
    expect(half[1]).toBeCloseTo(0.01 * 0.775, 9);
    const centre = assistAim([0.01, 0], [target([0, 0])], moderate, quiet);
    expect(centre[0]).toBeCloseTo(0.0055, 9);
    expect(centre[1]).toBe(0);
  });

  it('leaves a drag alone outside reach', () => {
    expect(assistAim([0.01, 0.02], [target([0.5, 0])], moderate, quiet)).toEqual([0.01, 0.02]);
  });

  it('turns a share of the drag toward a target on the left and above', () => {
    const left = assistAim([0, 0.01], [target([0.1, 0])], moderate, quiet);
    expect(left[0]).toBeCloseTo(0.0025, 9);
    const above = assistAim([0.01, 0], [target([0, 0.1])], moderate, quiet);
    expect(above[1]).toBeCloseTo(0.0025, 9);
    const right = assistAim([0, 0.01], [target([-0.1, 0])], moderate, quiet);
    expect(right[0]).toBeCloseTo(-0.0025, 9);
  });

  it('never turns past the centre of the target', () => {
    const out = assistAim([0, 0.1], [target([0.001, 0])], moderate, quiet);
    expect(out[0]).toBeCloseTo(0.001, 9);
  });

  it('pulls toward the target while the hero strafes, with a still thumb', () => {
    const out = assistAim([0, 0], [target([0.1, 0])], moderate, { aimPressed: false, heroStrafe: -0.02 });
    expect(out[0]).toBeCloseTo(0.003, 9);
    expect(out[1]).toBeCloseTo(0, 9);
    const capped = assistAim([0, 0], [target([0.001, 0])], moderate, { aimPressed: false, heroStrafe: 0.5 });
    expect(capped[0]).toBeCloseTo(0.001, 9);
  });

  it('acts on the nearest target only', () => {
    const out = assistAim([0, 0.01], [target([-0.4, 0], 0.1, [-0.4, 0], 2), target([0.1, 0], 0.1, [0.1, 0], 1)], moderate, quiet);
    expect(out[0]).toBeCloseTo(0.0025, 9);
  });

  it('snaps part of the way on the press of Aim, inside the cone', () => {
    const out = assistAim([0, 0], [target([0.1, 0.05])], moderate, { aimPressed: true, heroStrafe: 0 });
    expect(out[0]).toBeCloseTo(0.06, 9);
    expect(out[1]).toBeCloseTo(0.03, 9);
  });

  it('does not snap without the press or outside the cone', () => {
    expect(assistAim([0, 0], [target([0.1, 0])], moderate, quiet)).toEqual([0, 0]);
    expect(assistAim([0, 0], [target([0.2, 0], 0.5)], moderate, { aimPressed: true, heroStrafe: 0 })).toEqual([0, 0]);
  });

  it('snaps to the head only on the strong row', () => {
    const t = target([0.1, 0], 0.1, [0.1, 0.04]);
    const strong = assistAim([0, 0], [t], ASSIST.strong, { aimPressed: true, heroStrafe: 0 });
    expect(strong[0]).toBeCloseTo(0.09, 9);
    expect(strong[1]).toBeCloseTo(0.036, 9);
    const mod = assistAim([0, 0], [t], moderate, { aimPressed: true, heroStrafe: 0 });
    expect(mod[1]).toBeCloseTo(0, 9);
  });

  it('does not snap on the low row', () => {
    expect(assistAim([0, 0], [target([0.01, 0])], ASSIST.low, { aimPressed: true, heroStrafe: 0 })).toEqual([0, 0]);
  });
});

const view: AimView = { yaw: 0, pitch: 0, eye: [0, 1.5, 0], fovY: 1 };
const first = (ts: readonly AimTarget[]): AimTarget => {
  const t = ts[0];
  if (!t) throw new Error('no target');
  return t;
};
const clear: CombatSpace = { ray: () => null } as unknown as CombatSpace;
const box = (actor: number, zone: PlacedHurtbox['zone'], a: Vec3, b: Vec3 = a, radius = 0.3): PlacedHurtbox => ({ actor: actor as ActorId, zone, a, b, radius });

describe('aimTargets', () => {
  it('measures a target ahead, left and above as positive offsets', () => {
    const boxes = [box(1, 'torso', [1, 2.4, 5], [1, 2.6, 5]), box(1, 'head', [1, 3, 5]), box(1, 'limb', [1, 1, 5])];
    const t = first(aimTargets(view, boxes, 'hero' as never, clear));
    const dist = Math.sqrt(27);
    expect(t.id).toBe(1);
    expect(t.zone).toBe('torso');
    expect(t.off[0]).toBeCloseTo(Math.atan2(1, 5), 9);
    expect(t.off[1]).toBeCloseTo(Math.atan2(1, Math.sqrt(26)), 9);
    expect(t.head[0]).toBeCloseTo(Math.atan2(1, 5), 9);
    expect(t.head[1]).toBeCloseTo(Math.atan2(1.5, Math.sqrt(26)), 9);
    expect(t.dist).toBeCloseTo(dist, 9);
    expect(t.size).toBeCloseTo(Math.atan(0.3 / dist), 9);
  });

  it('measures against the view yaw and pitch', () => {
    const v: AimView = { ...view, yaw: 0.5, pitch: 0.1 };
    const p: Vec3 = [5 * Math.sin(0.5), 1.5 + 5 * Math.tan(0.1), 5 * Math.cos(0.5)];
    const t = first(aimTargets(v, [box(1, 'torso', p)], 'hero' as never, clear));
    expect(t.off[0]).toBeCloseTo(0, 9);
    expect(t.off[1]).toBeCloseTo(0, 9);
  });

  it('falls back to the torso for the head, and uses the largest torso', () => {
    const boxes = [box(1, 'torso', [0, 1.5, 4], [0, 1.5, 4], 0.1), box(1, 'torso', [-2, 1.5, 4], [-2, 1.5, 4], 0.4)];
    const t = first(aimTargets(view, boxes, 'hero' as never, clear));
    expect(t.off[0]).toBeCloseTo(-Math.atan2(2, 4), 9);
    expect(t.head).toEqual(t.off);
    expect(t.size).toBeCloseTo(Math.atan(0.4 / Math.hypot(2, 4)), 9);
  });

  it('drops a target with a blocked ray', () => {
    const space = { ray: (_: Vec3, to: Vec3) => (to[0] > 3 ? 0.5 : null) } as unknown as CombatSpace;
    const boxes = [box(1, 'torso', [5, 1.5, 5]), box(2, 'torso', [1, 1.5, 5])];
    expect(aimTargets(view, boxes, 'hero' as never, space).map((t) => t.id)).toEqual([2]);
  });

  it('drops a target behind the eye', () => {
    const boxes = [box(1, 'torso', [0, 1.5, -5]), box(2, 'torso', [5, 1.5, 0.5]), box(3, 'torso', [0, 1.5, 5])];
    expect(aimTargets(view, boxes, 'hero' as never, clear).map((t) => t.id)).toEqual([3, 2]);
  });

  it('sorts by angular distance from the crosshair', () => {
    const boxes = [box(1, 'torso', [4, 1.5, 5]), box(2, 'torso', [-1, 1.5, 5]), box(3, 'torso', [0, 4, 5])];
    expect(aimTargets(view, boxes, 'hero' as never, clear).map((t) => t.id)).toEqual([2, 3, 1]);
  });

  it('skips an actor with no torso box', () => {
    expect(aimTargets(view, [box(1, 'head', [0, 1.5, 5])], 'hero' as never, clear)).toEqual([]);
  });
});
