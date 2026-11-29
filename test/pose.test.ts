import { describe, expect, it } from 'vitest';
import type { Clip, Joint, Leg, Rig } from '../src/sim/character';
import { blendInto, createPose, forward, maxJointAngle, sampleClip } from '../src/sim/pose';

const J = (i: number) => i as Joint;
const leg: Leg = { thigh: J(1), shin: J(2), foot: J(2), toe: null, upper: 1, lower: 1, ankle: 0.1 };

/** A three-joint chain up +Y, one metre a link, listed child-first so `order` matters. */
function chain(): Rig {
  const rest = createPose(3);
  rest.pos.set([0, 0, 0, 0, 1, 0, 0, 1, 0]);
  return {
    names: ['tip', 'mid', 'root'].reverse(),
    parent: Int16Array.from([-1, 0, 1]),
    order: Uint16Array.from([0, 1, 2]),
    rest, gear: new Uint16Array(0), body: Uint16Array.from([0, 1, 2]), hips: J(0), spine: [], neck: J(1), head: J(2), legs: { l: leg, r: leg }, roles: {},
  };
}

const s = Math.SQRT1_2;
function clip(frames: number[][], loop: boolean): Clip {
  const rot = new Float32Array(frames.flat());
  const n = frames.length;
  return {
    name: 't', frames: n, duration: loop ? n / 60 : (n - 1) / 60, loop, rot, pos: new Float32Array(n * (rot.length / n / 4) * 3), scl: new Float32Array((rot.length / 4) * 3).fill(1),
    travel: new Float32Array(n), turn: new Float32Array(n), speed: 0, stride: null, maxStepDeg: 0, phase0: 0,
    contacts: { l: [], r: [] }, locksFeet: true, face: 'neutral', events: {},
  };
}

describe('pose', () => {
  it('forward kinematics turns the chain about its root', () => {
    const rig = chain();
    const pose = createPose(3);
    pose.pos.set(rig.rest.pos);
    pose.rot.set([0, 0, s, s], 0);
    const m = createPose(3);
    forward(rig, pose, m);
    expect(Array.from(m.pos.subarray(6, 9)).map((v) => +v.toFixed(5))).toEqual([-2, 0, 0]);
  });

  it('sampling a loop wraps from the last frame back to the first', () => {
    const rig = chain();
    const id = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
    const turned = [0, 0, s, s, 0, 0, 0, 1, 0, 0, 0, 1];
    const c = clip([id, turned], true);
    const out = createPose(3);
    sampleClip(c, 1.5 / 60, out);
    expect(out.rot[2]!).toBeCloseTo(Math.sin(Math.PI / 8), 5);
    sampleClip(c, 2 / 60, out);
    expect(out.rot[3]!).toBeCloseTo(1, 5);
  });

  it('sampling and blending carry scale linearly, as glTF keys it', () => {
    const c = clip([[0, 0, 0, 1], [0, 0, 0, 1]], false);
    c.scl.set([1, 1, 1, 0, 0, 0.5]);
    const out = createPose(1);
    sampleClip(c, 0.25 / 60, out);
    expect(Array.from(out.scl)).toEqual([0.75, 0.75, 0.875]);
    const hidden = createPose(1);
    hidden.scl.fill(0);
    blendInto(createPose(1), hidden, 0.25, out);
    expect(Array.from(out.scl)).toEqual([0.75, 0.75, 0.75]);
  });

  it('blending takes the short arc and maxJointAngle reads degrees, over the joints it is given', () => {
    const a = createPose(1), b = createPose(1), out = createPose(1);
    b.rot.set([0, 0, -s, -s]);
    expect(maxJointAngle(a, b)).toBeCloseTo(90, 3);
    blendInto(a, b, 0.5, out);
    expect(maxJointAngle(a, out)).toBeCloseTo(45, 1);
    const two = createPose(2), turned = createPose(2), at = { joint: -1 };
    turned.rot.set([0, 0, s, s], 4);
    expect(maxJointAngle(two, turned, [0])).toBe(0);
    expect(maxJointAngle(two, turned, [0, 1], at)).toBeCloseTo(90, 3);
    expect(at.joint).toBe(1);
  });
});
