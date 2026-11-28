import { describe, expect, it } from 'vitest';
import { DT } from '../src/sim/math';
import { createPose, maxJointAngle, type Pose } from '../src/sim/pose';
import { createInertializer } from '../src/sim/anim/inertialize';

/** A one-joint pose turned `deg` about +Y and moved `x` metres. */
function yaw(deg: number, x = 0, flip = false): Pose {
  const p = createPose(1);
  const a = (deg * Math.PI) / 360;
  const s = flip ? -1 : 1;
  p.rot.set([0, Math.sin(a) * s, 0, Math.cos(a) * s]);
  p.pos.set([x, 0, 0]);
  return p;
}

const angle = (a: Pose, b: Pose) => maxJointAngle(a, b);
/** Signed yaw of a one-joint pose, degrees. */
const yawOf = (p: Pose) => (2 * Math.atan2(p.rot[1]!, p.rot[3]!) * 180) / Math.PI;

describe('inertializer', () => {
  it('the first blended tick carries on with the old motion: no jump in value or velocity', () => {
    const inert = createInertializer(1);
    // Shown was turning at 120 deg/s; the new source holds still 40 degrees away.
    const step = 120 * DT;
    inert.transition(yaw(10), yaw(10 - step), yaw(50), yaw(50), 0.1, DT);
    const out = createPose(1);
    inert.apply(yaw(50), out, DT);
    // A pop would move 40 degrees; carrying on moves one tick of the old motion, plus the spring's first pull.
    expect(yawOf(out) - 10).toBeGreaterThan(0.9 * step);
    expect(yawOf(out) - 10).toBeLessThan(1.3 * step);
  });

  it('a held offset decays as a critically damped spring and never overshoots', () => {
    const inert = createInertializer(1);
    inert.transition(yaw(0, 0.2), yaw(0, 0.2), yaw(30), yaw(30), 0.1, DT);
    const out = createPose(1);
    const y = (2 * Math.LN2) / 0.1;
    let last = 30;
    for (let i = 1; i <= 90; i += 1) {
      inert.apply(yaw(30), out, DT);
      const t = i * DT;
      const want = 30 * (1 + y * t) * Math.exp(-y * t);
      const off = 30 - yawOf(out);
      expect(Math.abs(off - want)).toBeLessThan(0.01);
      expect(off).toBeLessThanOrEqual(last + 1e-9);
      expect(off).toBeGreaterThanOrEqual(-1e-6);
      expect(Math.abs(out.pos[0]! - 0.2 * (1 + y * t) * Math.exp(-y * t))).toBeLessThan(2e-5);
      last = off;
    }
  });

  it('a second change mid-blend measures from what is shown, so offsets never stack', () => {
    const inert = createInertializer(1);
    const out = createPose(1), prev = createPose(1);
    inert.transition(yaw(0), yaw(0), yaw(60), yaw(60), 0.1, DT);
    for (let i = 0; i < 4; i += 1) {
      prev.rot.set(out.rot);
      inert.apply(yaw(60), out, DT);
    }
    const shown = createPose(1);
    shown.rot.set(out.rot);
    inert.transition(shown, prev, yaw(-60), yaw(-60), 0.1, DT);
    // What happened before `shown` no longer matters: a fresh inertializer from the same two poses agrees tick for tick.
    const fresh = createInertializer(1);
    fresh.transition(shown, prev, yaw(-60), yaw(-60), 0.1, DT);
    const other = createPose(1);
    for (let i = 0; i < 60; i += 1) {
      inert.apply(yaw(-60), out, DT);
      fresh.apply(yaw(-60), other, DT);
      for (let c = 0; c < 4; c += 1) expect(Math.abs(out.rot[c]! - other.rot[c]!)).toBeLessThan(1e-6);
    }
  });

  it('takes the short way round, across 180 degrees and for a sign-flipped quaternion', () => {
    const inert = createInertializer(1);
    const out = createPose(1);
    inert.transition(yaw(170), yaw(170), yaw(-170), yaw(-170), 0.1, DT);
    for (let i = 0; i < 60; i += 1) {
      inert.apply(yaw(-170), out, DT);
      expect(angle(out, yaw(180))).toBeLessThanOrEqual(10.001);
    }
    const same = createInertializer(1);
    same.transition(yaw(40), yaw(40), yaw(40, 0, true), yaw(40, 0, true), 0.1, DT);
    same.apply(yaw(40, 0, true), out, DT);
    expect(angle(out, yaw(40))).toBeLessThan(0.05);
  });

  it("shows the new source's scale on the tick it is entered, mid-blend, with no decay", () => {
    const inert = createInertializer(1);
    const hidden = yaw(30);
    hidden.scl.set([0, 0, 0.75]);
    inert.transition(yaw(0), yaw(0), hidden, hidden, 0.1, DT);
    const out = createPose(1);
    expect(inert.apply(hidden, out, DT)).toBe(true);
    expect(yawOf(out)).toBeLessThan(5);
    expect(Array.from(out.scl)).toEqual([0, 0, 0.75]);
  });

  it('reports the blend while the offset lives and stops reporting once it has decayed', () => {
    const inert = createInertializer(1);
    const out = createPose(1);
    expect(inert.apply(yaw(0), out, DT)).toBe(false);
    inert.transition(yaw(0), yaw(0), yaw(20), yaw(20), 0.1, DT);
    let ticks = 0;
    while (inert.apply(yaw(20), out, DT) && ticks < 1000) ticks += 1;
    expect(ticks).toBeGreaterThan(30);
    expect(ticks).toBeLessThan(200);
    expect(angle(out, yaw(20))).toBeLessThan(0.05);
  });
});
