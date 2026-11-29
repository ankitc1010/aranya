import { describe, expect, it } from 'vitest';
import { LEAP, leapable } from '../../src/sim/combat/hero-leap';
import type { Box } from '../../src/sim/combat/arena';
import { createPhysics, type Physics } from '../../src/sim/physics';
import type { Placement } from '../../src/sim/stage';
import type { Vec2, Vec3 } from '../../src/sim/math';

const flat = { size: 40, res: 81, heights: new Float32Array(81 * 81) };
const FEET: Vec3 = [0, 0, 0];
const AHEAD: Vec2 = [0, 1];

const log = (z: number, height = 0.7): Box => ({ at: [0, 0, z], size: [3, height, 0.6], yaw: 0, art: 'log' });
const wall = (z: number, height: number): Box => ({ at: [0, 0, z], size: [4, height, 0.5], yaw: 0, art: 'wall' });

async function field(blocks: readonly Box[], props: readonly Placement[] = []): Promise<Physics> {
  const p = await createPhysics(flat, props);
  for (const b of blocks) p.addStatic(b);
  return p;
}

describe('what Jump leaps (P1)', () => {
  it('takes a log 1.5 m ahead, and reads its height', async () => {
    const o = leapable(await field([log(1.5)]), FEET, AHEAD);
    expect(o).not.toBeNull();
    expect(o!.top).toBeCloseTo(0.7, 1);
    expect(o!.face).toBeGreaterThan(0.8);
    expect(o!.face).toBeLessThan(1.5);
  });

  it('takes a 1.1 m ruin and a 1.1 m rock, not a 2.4 m wall or a tree', async () => {
    expect(leapable(await field([wall(1.5, 1.1)]), FEET, AHEAD)).not.toBeNull();
    expect(leapable(await field([], [{ kind: 'rock', at: [0, 0, 2], yaw: 0, scale: 1, owner: null }]), FEET, AHEAD)?.top).toBeCloseTo(1.1, 1);
    expect(leapable(await field([wall(1.5, 2.4)]), FEET, AHEAD)).toBeNull();
    expect(leapable(await field([], [{ kind: 'tree', at: [0, 0, 1.5], yaw: 0, scale: 1, owner: null }]), FEET, AHEAD)).toBeNull();
  });

  it('takes a log the probe meets at its end, off his centre line', async () => {
    const o = leapable(await field([log(1.5)]), [1.6, 0, 0], AHEAD);
    expect(o?.top).toBeCloseTo(0.7, 1);
  });

  it('takes nothing when nothing is ahead, the log is out of reach, or it is behind him', async () => {
    expect(leapable(await field([]), FEET, AHEAD)).toBeNull();
    expect(leapable(await field([log(3.5 + LEAP.radius)]), FEET, AHEAD)).toBeNull();
    expect(leapable(await field([log(-1.5)]), FEET, AHEAD)).toBeNull();
  });

  it('refuses a log with a tall wall right behind it, and a kerb', async () => {
    expect(leapable(await field([log(1.5), wall(2.5, 2.4)]), FEET, AHEAD)).toBeNull();
    expect(leapable(await field([log(1.5), wall(2.5, 0.2)]), FEET, AHEAD)).not.toBeNull();
    expect(leapable(await field([log(1.5, 0.2)]), FEET, AHEAD)).toBeNull();
  });
});
