import { describe, expect, it } from 'vitest';
import { aimTargets, lookDelta, PAD_RATE, SIGHT_RANGE, SWITCH, type AimView } from '../../src/sim/combat/aim';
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

const view: AimView = { yaw: 0, pitch: 0, eye: [0, 1.5, -3], fovY: 1 };
/** Ram's feet, ahead of the eye: he sees his targets from his bow above them. */
const feet: Vec3 = [0, 0, 0];
const clear: CombatSpace = { sweep: () => null } as unknown as CombatSpace;
const box = (actor: number, zone: PlacedHurtbox['zone'], a: Vec3, b: Vec3 = a, radius = 0.3): PlacedHurtbox => ({ actor: actor as ActorId, zone, bone: zone === 'head' ? 'head' : 'chest', a, b, radius });
/** A wall across x from -1 to 1 at z = 6, as tall as anything: a segment crossing it there is blocked. */
const wall: CombatSpace = {
  sweep: (from: Vec3, to: Vec3) => {
    if ((from[2] - 6) * (to[2] - 6) > 0 || from[2] === to[2]) return null;
    const k = (6 - from[2]) / (to[2] - from[2]);
    return Math.abs(from[0] + (to[0] - from[0]) * k) <= 1 ? k : null;
  },
} as unknown as CombatSpace;

describe('aimTargets: the next arrow is for the nearest hostile Ram can see', () => {
  it('gives each one its chest, its head, its ground distance from Ram, and its offset from the crosshair', () => {
    const boxes = [box(1, 'torso', [1, 1.2, 5], [1, 1.6, 5]), box(1, 'head', [1, 1.8, 5], [1, 2, 5], 0.12), box(1, 'limb', [1, 0.6, 5])];
    const [t] = aimTargets(view, feet, boxes, clear);
    expect(t).toMatchObject({ id: 1, kind: 'actor', chest: [1, 1.4, 5], head: [1, 1.9, 5] });
    expect(t!.dist).toBeCloseTo(Math.hypot(1, 5), 9);
    expect(t!.off[0]).toBeCloseTo(Math.atan2(1, 8), 9);
  });

  it('gives the nearest first, whatever the crosshair is on, and after it only those within SWITCH of it', () => {
    const boxes = [box(1, 'torso', [0, 1.4, 6.3]), box(2, 'torso', [6, 1.4, 0]), box(3, 'torso', [-2, 1.4, 9])];
    expect(aimTargets(view, feet, boxes, clear).map((t) => t.id)).toEqual([2, 1]);
    expect(SWITCH).toBe(0.5);
  });

  it('skips a demon behind a wall, even the nearest, and takes the next one he can see', () => {
    const boxes = [box(1, 'torso', [0, 1.4, 8]), box(2, 'torso', [4, 1.4, 10]), box(3, 'torso', [0, 1.4, 4])];
    expect(aimTargets(view, feet, boxes, wall).map((t) => t.id)).toEqual([3]);
    expect(aimTargets(view, feet, boxes.filter((b) => b.actor !== 3), wall).map((t) => t.id)).toEqual([2]);
  });

  it('sees all round him, a demon behind the camera too, out to SIGHT_RANGE', () => {
    const at = (a: number, d: number): Vec3 => [Math.sin(a) * d, 1.4, Math.cos(a) * d];
    const boxes = [box(1, 'torso', at(0.2, 5)), box(2, 'torso', at(2, 5.2)), box(3, 'torso', at(Math.PI, 5.1)), box(4, 'torso', at(0, SIGHT_RANGE + 1))];
    expect(aimTargets(view, feet, boxes, clear).map((t) => t.id)).toEqual([1, 3, 2]);
    expect(aimTargets(view, feet, [box(4, 'torso', at(0, SIGHT_RANGE + 1))], clear)).toEqual([]);
  });

  it('breaks a tie of distance by the lower id, and uses the largest torso; without a head the chest stands in', () => {
    const boxes = [box(5, 'torso', [3, 1.4, 4]), box(4, 'torso', [-3, 1.4, 4], [-3, 1.4, 4], 0.1), box(4, 'torso', [-3, 1.2, 4], [-3, 1.6, 4], 0.4)];
    const ts = aimTargets(view, feet, boxes, clear);
    expect(ts.map((t) => t.id)).toEqual([4, 5]);
    expect(ts[0]!.chest).toEqual([-3, 1.4, 4]);
    expect(ts[0]!.head).toEqual(ts[0]!.chest);
  });

  it('skips an actor with no torso box', () => {
    expect(aimTargets(view, feet, [box(1, 'head', [0, 1.5, 5])], clear)).toEqual([]);
  });
});
