import { describe, expect, it } from 'vitest';
import type { ActorId, Body } from '../../src/sim/combat/actor';
import type { CoverId } from '../../src/sim/combat/cover';
import { buildCover, occupancy, STANDOFF } from '../../src/sim/combat/cover';

const wall = (height: 'low' | 'high', vaultable = false) =>
  buildCover([{ kind: 'edge', from: [0, 0], to: [6, 0], height, every: 1.5, vaultable }], []);
const at = (z: number, map: ReturnType<typeof wall>) => map.points.filter((p) => Math.sign(p.at[2]) === Math.sign(z));
const none = new Set<CoverId>();

describe('wall points', () => {
  it('sit on both sides, STANDOFF from the line, every 1.5 m with half-steps at the ends', () => {
    const map = wall('high');
    expect(map.points).toHaveLength(8);
    for (const z of [STANDOFF, -STANDOFF]) {
      const side = at(z, map);
      expect(side.map((p) => p.at[0])).toEqual([0.75, 2.25, 3.75, 5.25]);
      for (const p of side) expect(p.at[2]).toBeCloseTo(z);
    }
    expect(map.points.map((p) => p.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('face away from the line', () => {
    const map = wall('high');
    for (const p of at(STANDOFF, map)) expect(p.out).toBeCloseTo(0);
    for (const p of at(-STANDOFF, map)) expect(Math.abs(p.out)).toBeCloseTo(Math.PI);
  });

  it('link to the next points along the same side, with no wrap', () => {
    const side = at(STANDOFF, wall('high'));
    const ids = side.map((p) => p.id);
    expect(side[0]!.links).toEqual([ids[1]]);
    expect(side[1]!.links).toEqual([ids[0], ids[2]]);
    expect(side[3]!.links).toEqual([ids[2]]);
  });

  it('take height and vaultable from the spec, vaultable only when low', () => {
    expect(wall('low', true).points.every((p) => p.height === 'low' && p.vaultable)).toBe(true);
    expect(wall('high', true).points.every((p) => p.height === 'high' && !p.vaultable)).toBe(true);
  });

  it('low walls have no edges', () => {
    expect(wall('low').points.every((p) => p.edges.length === 0)).toBe(true);
  });

  it('high walls have edges only at the run ends, 0.6 m past the wall end', () => {
    const map = wall('high');
    const near = at(STANDOFF, map);
    expect(near.slice(1, 3).every((p) => p.edges.length === 0)).toBe(true);
    // Positive yaw turns left (math.ts), so facing +Z has +X on the left and facing -Z has +X on the right.
    expect(near[3]!.edges).toEqual([{ side: 'right', at: [6.6, 0, STANDOFF] }]);
    expect(near[0]!.edges).toEqual([{ side: 'left', at: [-0.6, 0, STANDOFF] }]);
    const far = at(-STANDOFF, map);
    expect(far[3]!.edges).toEqual([{ side: 'left', at: [6.6, 0, -STANDOFF] }]);
    expect(far[0]!.edges).toEqual([{ side: 'right', at: [-0.6, 0, -STANDOFF] }]);
  });

  it('a wall that fits one point gives it both end edges', () => {
    const map = buildCover([{ kind: 'edge', from: [0, 0], to: [1, 0], height: 'high', every: 2, vaultable: false }], []);
    expect(map.points.filter((p) => p.at[2] > 0)[0]!.edges.map((e) => e.side).sort()).toEqual(['left', 'right']);
  });

  it('take their height from the ground function', () => {
    const map = buildCover([{ kind: 'edge', from: [0, 0], to: [6, 0], height: 'low', every: 1.5, vaultable: true }], [], (x) => x * 0.1);
    expect(map.points[0]!.at[1]).toBeCloseTo(0.075);
    expect(map.points[3]!.at[1]).toBeCloseTo(0.525);
  });
});

describe('solid points', () => {
  const tree = buildCover([], [{ at: [10, 0, 10], radius: 0.5, height: 5 }]);
  const rock = buildCover([], [{ at: [-4, 0, 2], radius: 0.6, height: 0.8 }]);

  it('a tree is 4 high points 0.95 m from its centre at 90 degrees, facing out', () => {
    expect(tree.points).toHaveLength(4);
    const [n, e, s, w] = tree.points;
    expect(n!.at[0]).toBeCloseTo(10);
    expect(n!.at[2]).toBeCloseTo(10.95);
    expect(n!.out).toBeCloseTo(0);
    expect(e!.at[0]).toBeCloseTo(10.95);
    expect(e!.out).toBeCloseTo(Math.PI / 2);
    expect(s!.at[2]).toBeCloseTo(9.05);
    expect(w!.at[0]).toBeCloseTo(9.05);
    expect(tree.points.every((p) => p.height === 'high')).toBe(true);
  });

  it('each tree point has a left and a right edge 0.6 m sideways, as seen facing the tree', () => {
    const n = tree.points[0]!;
    expect(n.edges.map((e) => e.side)).toEqual(['left', 'right']);
    // Facing -Z from the north side, the actor's left is -X.
    expect(n.edges[0]!.at[0]).toBeCloseTo(9.4);
    expect(n.edges[0]!.at[2]).toBeCloseTo(10.95);
    expect(n.edges[1]!.at[0]).toBeCloseTo(10.6);
    const e = tree.points[1]!;
    // Facing -X from the east side, the actor's left is +Z.
    expect(e.edges[0]!.at[0]).toBeCloseTo(10.95);
    expect(e.edges[0]!.at[2]).toBeCloseTo(10.6);
  });

  it('tree points link to their neighbours round it', () => {
    expect(tree.points[0]!.links).toEqual([3, 1]);
    expect(tree.points[2]!.links).toEqual([1, 3]);
  });

  it('a rock is 6 low points at 60 degrees with no edges', () => {
    expect(rock.points).toHaveLength(6);
    expect(rock.points.every((p) => p.height === 'low' && p.edges.length === 0 && p.links.length === 2)).toBe(true);
    const p1 = rock.points[1]!;
    expect(p1.out).toBeCloseTo(Math.PI / 3);
    expect(p1.at[0]).toBeCloseTo(-4 + 1.05 * Math.sin(Math.PI / 3));
    expect(p1.at[2]).toBeCloseTo(2 + 1.05 * Math.cos(Math.PI / 3));
  });

  it('numbers solids after the specs', () => {
    const map = buildCover([{ kind: 'edge', from: [0, 0], to: [1, 0], height: 'low', every: 2, vaultable: false }], [{ at: [5, 0, 5], radius: 0.5, height: 3 }]);
    expect(map.points.map((p) => p.id)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(map.points[2]!.links).toEqual([5, 3]);
  });
});

describe('protects', () => {
  const map = wall('high');
  const near = at(STANDOFF, map);

  it('is true for a shooter across the wall', () => {
    expect(map.protects(near[0]!.id, [0.75, 0, -5])).toBe(true);
    expect(map.protects(near[2]!.id, [4, 1.5, -8])).toBe(true);
  });

  it('is false for a shooter on the same side', () => {
    expect(map.protects(near[0]!.id, [0.75, 0, 5])).toBe(false);
  });

  it('is false for a shooter whose line passes the wall end', () => {
    expect(map.protects(near[0]!.id, [20, 0, -0.5])).toBe(false);
  });

  it('allows 0.3 m past the end', () => {
    const last = near[3]!.id;
    expect(map.protects(last, [7.15, 0, -0.7])).toBe(true);
    expect(map.protects(last, [7.55, 0, -0.7])).toBe(false);
  });

  it('covers the far-side points too', () => {
    const far = at(-STANDOFF, map);
    expect(map.protects(far[1]!.id, [2, 0, 6])).toBe(true);
    expect(map.protects(far[1]!.id, [2, 0, -6])).toBe(false);
  });

  it('for a solid, needs the shooter within 40 degrees of the centre', () => {
    const tree = buildCover([], [{ at: [10, 0, 10], radius: 0.5, height: 5 }]);
    const n = tree.points[0]!.id;
    expect(tree.protects(n, [10, 0, 0])).toBe(true);
    expect(tree.protects(n, [10 + 10 * Math.tan(0.6), 0, 10.95 - 10])).toBe(true);
    expect(tree.protects(n, [10 + 10 * Math.tan(0.8), 0, 10.95 - 10])).toBe(false);
    expect(tree.protects(n, [10, 0, 20])).toBe(false);
  });

  it('is false for an unknown id', () => {
    expect(map.protects(99 as CoverId, [0, 0, 0])).toBe(false);
  });
});

describe('best', () => {
  const map = wall('high');
  const near = at(STANDOFF, map);
  const shooter = [3, 0, -6] as const;

  it('picks the nearest point that protects against the threat', () => {
    expect(map.best([0.75, 3], 10, shooter, none)?.id).toBe(near[0]!.id);
    expect(map.best([5.25, 3], 10, shooter, none)?.id).toBe(near[3]!.id);
  });

  it('with a threat, ignores nearer points that do not protect', () => {
    const nearFar = map.best([0.75, -3], 10, [3, 0, 6], none);
    expect(nearFar?.at[2]).toBeCloseTo(-STANDOFF);
    expect(nearFar?.at[0]).toBeCloseTo(0.75);
  });

  it('skips an occupied point', () => {
    expect(map.best([0.75, 3], 10, shooter, new Set([near[0]!.id]))?.id).toBe(near[1]!.id);
  });

  it('with no threat takes the nearest point of either side', () => {
    expect(map.best([0.75, 0.1], 10, null, none)?.id).toBe(near[0]!.id);
  });

  it('breaks ties by lower id', () => {
    expect(map.best([0.75, 0], 10, null, none)?.id).toBe(near[0]!.id);
  });

  it('is null beyond the radius or when nothing qualifies', () => {
    expect(map.best([50, 50], 5, null, none)).toBeNull();
    expect(map.best([0.75, 3], 10, shooter, new Set(map.points.map((p) => p.id)))).toBeNull();
  });
});

describe('occupancy', () => {
  const body = (cover: number | null): Body => ({ pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true, cover: cover as CoverId | null });

  it('maps each held cover to its holder, in the bodies order, skipping the uncovered', () => {
    const bodies = new Map<ActorId, Body>([
      [7 as ActorId, body(3)],
      [2 as ActorId, body(null)],
      [5 as ActorId, body(1)],
    ]);
    const held = occupancy(bodies);
    expect([...held]).toEqual([[3, 7], [1, 5]]);
  });
});
