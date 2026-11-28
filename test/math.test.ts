import { describe, expect, it } from 'vitest';
import { DT, damp2, spring, springAngle, stopDistance, wrapAngle } from '../src/sim/math';

describe('math', () => {
  it('a spring halves its distance to the goal in one halflife and never overshoots', () => {
    let x = 1, v = 0;
    let min = x;
    for (let t = 0; t < 60; t += 1) {
      [x, v] = spring(x, v, 0, 0.2, DT);
      min = Math.min(min, x);
      if (t === 11) expect(x).toBeGreaterThan(0.45);
    }
    expect(min).toBeGreaterThanOrEqual(-1e-9);
    expect(x).toBeLessThan(0.05);
  });

  it('springAngle takes the short way across the seam at pi', () => {
    let a = 3.0, v = 0;
    [a, v] = springAngle(a, v, -3.0, 0.05, DT);
    expect(Math.abs(wrapAngle(a - 3.0))).toBeLessThan(0.3);
    expect(v).toBeGreaterThan(0);
  });

  it('damp2 coasts exactly stopDistance before it stops', () => {
    let vel: readonly [number, number] = [6, 0];
    let travelled = 0;
    for (let t = 0; t < 600; t += 1) {
      vel = damp2(vel, [0, 0], 0.09, DT);
      travelled += vel[0] * DT;
    }
    expect(travelled).toBeCloseTo(stopDistance(6, 0.09, DT), 9);
  });

  it('wrapAngle lands in (-pi, pi]', () => {
    for (const a of [-7, -Math.PI, 0, Math.PI, 7, 100]) {
      const w = wrapAngle(a);
      expect(w).toBeGreaterThan(-Math.PI - 1e-12);
      expect(w).toBeLessThanOrEqual(Math.PI + 1e-12);
      expect(Math.cos(w)).toBeCloseTo(Math.cos(a), 9);
    }
  });
});
