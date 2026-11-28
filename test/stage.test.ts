import { describe, expect, it } from 'vitest';
import clearing from '../src/stages/01-clearing';
import { heightAt, nearestOnPath, placeProps, sampleGround } from '../src/sim/stage';

describe('the clearing', () => {
  const ground = sampleGround(clearing);
  const props = placeProps(clearing, ground);

  it('has gentle hills: a 1 m step never climbs more than 25 degrees', () => {
    let steepest = 0;
    for (let x = -40; x < 40; x += 1) for (let z = -40; z < 40; z += 1) {
      const h = heightAt(ground, x, z);
      steepest = Math.max(steepest, Math.abs(heightAt(ground, x + 1, z) - h), Math.abs(heightAt(ground, x, z + 1) - h));
    }
    expect((Math.atan(steepest) * 180) / Math.PI).toBeLessThan(25);
  });

  it('is level across the path', () => {
    const path = clearing.path;
    for (let i = 0; i + 1 < path.length; i += 1) {
      const [ax, az] = path[i]!, [bx, bz] = path[i + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const across = Math.abs(heightAt(ground, mx + nx * 0.6, mz + nz * 0.6) - heightAt(ground, mx - nx * 0.6, mz - nz * 0.6));
      expect(across).toBeLessThan(0.03);
    }
  });

  it('places the same props every time, on the ground, off the path', () => {
    const again = placeProps(clearing, sampleGround(clearing));
    expect(again).toEqual(props);
    for (const p of props.filter((q) => q.kind === 'tree')) {
      expect(p.at[1]).toBeCloseTo(heightAt(ground, p.at[0], p.at[2]), 5);
      expect(nearestOnPath(clearing.path, p.at[0], p.at[2]).dist).toBeGreaterThanOrEqual(3);
    }
    expect(props.filter((q) => q.kind === 'tree').length).toBeGreaterThan(50);
    expect(props.filter((q) => q.owner !== null).length).toBe(2);
  });
});
