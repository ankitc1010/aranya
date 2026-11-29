import { describe, expect, it } from 'vitest';
import clearing from '../src/stages/01-clearing';
import { createPhysics, type Physics } from '../src/sim/physics';
import type { ActorId } from '../src/sim/combat/actor';
import { DT, type Vec3 } from '../src/sim/math';
import { heightAt, PROP_BODIES, placeProps, sampleGround, type Heightfield, type Placement } from '../src/sim/stage';

const HERO = { radius: 0.3, height: 1.82 };
const RAM = 1 as ActorId;

async function withHero(ground: Heightfield, placements: readonly Placement[], at: Vec3): Promise<Physics> {
  const p = await createPhysics(ground, placements);
  p.addActor(RAM, at, HERO.radius, HERO.height);
  return p;
}

function field(size: number, height: (x: number, z: number) => number): Heightfield {
  const res = Math.round(size / 0.5) + 1;
  const heights = new Float32Array(res * res);
  for (let k = 0; k < res; k += 1) for (let i = 0; i < res; i += 1) heights[k * res + i] = height(-size / 2 + i * 0.5, -size / 2 + k * 0.5);
  return { size, res, heights };
}

function prop(kind: Placement['kind'], x: number, z: number, scale = 1, owner: number | null = null, y = 0): Placement {
  return { kind, at: [x, y, z], yaw: 0, scale, owner };
}

/** Pushes the capsule at a ground velocity for `ticks`, the way the game does, and returns every contact. */
function drive(p: Physics, vx: number, vz: number, ticks: number) {
  const out = [];
  for (let t = 0; t < ticks; t += 1) {
    out.push(p.moveActor(RAM, [vx * DT, 0, vz * DT]));
    p.settle();
  }
  return out;
}

describe('physics on the clearing', () => {
  const ground = sampleGround(clearing);
  const placements = placeProps(clearing, ground);
  const solid = placements.filter((p) => PROP_BODIES[p.kind] !== null);
  const clear = (x: number, z: number, margin: number) =>
    solid.every((p) => Math.hypot(p.at[0] - x, p.at[2] - z) > PROP_BODIES[p.kind]!.radius * p.scale + margin);

  it('runs up the steepest open hill at full ground speed, feet on the terrain every tick', async () => {
    // The steepest 12 m straight climb inside the clearing with no collider within 1.5 m of the line.
    let best = { x: 0, z: 0, dx: 0, dz: 0, rise: 0 };
    for (let x = -30; x <= 30; x += 2) for (let z = -30; z <= 30; z += 2) for (let a = 0; a < 8; a += 1) {
      const dx = Math.sin((a * Math.PI) / 4), dz = Math.cos((a * Math.PI) / 4);
      const rise = heightAt(ground, x + dx * 12, z + dz * 12) - heightAt(ground, x, z);
      if (rise <= best.rise) continue;
      let ok = true;
      for (let s = -1; s <= 13 && ok; s += 0.5) ok = clear(x + dx * s, z + dz * s, 1.5);
      if (ok) best = { x, z, dx, dz, rise };
    }
    expect(best.rise).toBeGreaterThan(1);

    const p = await withHero(ground, placements, [best.x, heightAt(ground, best.x, best.z), best.z]);
    const run = 5.6;
    const contacts = drive(p, best.dx * run, best.dz * run, Math.round(12 / run / DT));
    let worstGap = 0, prev = contacts[0]!.pos;
    let slowest = Infinity;
    for (const c of contacts.slice(1)) {
      worstGap = Math.max(worstGap, Math.abs(c.pos[1] - heightAt(ground, c.pos[0], c.pos[2])));
      slowest = Math.min(slowest, Math.hypot(c.pos[0] - prev[0], c.pos[2] - prev[2]) / DT);
      prev = c.pos;
      expect(c.grounded).toBe(true);
    }
    expect(worstGap).toBeLessThan(0.06);
    expect(slowest / run).toBeGreaterThan(0.99);
    expect(contacts.at(-1)!.pos[1] - contacts[0]!.pos[1]).toBeGreaterThan(best.rise * 0.9);
  });

  it('keeps the capsule out of a tree trunk and slides round it', async () => {
    const tree = solid.find((p) => p.kind === 'tree' && clear(p.at[0], p.at[2] - 3, 0.9) && clear(p.at[0] + 0.25, p.at[2] + 3, 0.9))!;
    const trunk = PROP_BODIES.tree.radius * tree.scale;
    const [tx, , tz] = tree.at;

    const glancing = await withHero(ground, placements, [tx + 0.25, heightAt(ground, tx + 0.25, tz - 3), tz - 3]);
    const slid = drive(glancing, 0, 5.6, 90);
    for (const c of slid) expect(Math.hypot(c.pos[0] - tx, c.pos[2] - tz)).toBeGreaterThan(trunk + HERO.radius - 0.005);
    expect(slid.at(-1)!.pos[2]).toBeGreaterThan(tz + 2);
  });
});

describe('physics on built grounds', () => {
  it('climbs a 45 degree slope and refuses a 60 degree one', async () => {
    const ramp = (deg: number) => field(40, (x) => Math.max(0, x - 2) * Math.tan((deg * Math.PI) / 180));
    const easy = await withHero(ramp(45), [], [0, 0, 0]);
    expect(drive(easy, 5.6, 0, 90).at(-1)!.pos[1]).toBeGreaterThan(3);
    const steep = await withHero(ramp(60), [], [0, 0, 0]);
    expect(drive(steep, 5.6, 0, 90).at(-1)!.pos[1]).toBeLessThan(0.3);
  });

  it('steps onto a 0.27 m ledge without losing ground and is stopped by a 0.55 m one', async () => {
    const flat = field(30, () => 0);
    const low = await withHero(flat, [prop('rock', 3, 0, 0.25)], [0, 0, 0]);
    const over = drive(low, 5.6, 0, 90);
    expect(Math.max(...over.map((c) => c.pos[1]))).toBeGreaterThan(0.25);
    expect(over.at(-1)!.pos[0]).toBeGreaterThan(5.6 * 1.5 * 0.97);
    const high = await withHero(flat, [prop('rock', 3, 0, 0.5)], [0, 0, 0]);
    expect(Math.max(...drive(high, 5.6, 0, 90).map((c) => c.pos[1]))).toBeLessThan(0.1);
  });

  it('reads the ground under a point, props included and the hero never', async () => {
    const p = await withHero(field(30, (x) => x * 0.1), [prop('rock', 5, 0, 1, null, 0.5)], [0, 0, 0]);
    const terrain = p.ground(-4, 2, 10)!;
    expect(terrain.y).toBeCloseTo(-0.4, 2);
    expect(terrain.normal[1]).toBeGreaterThan(0.99);
    expect(p.ground(5, 0, 10)!.y).toBeCloseTo(0.5 + PROP_BODIES.rock.height, 2);
    expect(p.ground(0, 0, 10)!.y).toBeCloseTo(0, 2);
  });

  it('sweeps a sphere to the first thing in its way, never the hero', async () => {
    const p = await withHero(field(30, () => 0), [prop('tree', 0, 5)], [0, 0, 2]);
    const from: Vec3 = [0, 1.5, 0], to: Vec3 = [0, 1.5, 10];
    expect(p.sweep(from, to, 0.2)).toBeCloseTo((5 - PROP_BODIES.tree.radius - 0.2) / 10, 3);
    expect(p.sweep([3, 1.5, 0], [3, 1.5, 10], 0.2)).toBeNull();
  });

  it('an arrow finds the mechanic prop it reaches first, a tree in the way shields it, and an arc finds the prop it faces', async () => {
    const props = [prop('post', 0, 8, 1, 0), prop('post', 4, 8, 1, 1), prop('tree', 2, 4)];
    const p = await withHero(field(30, () => 0), props, [0, 0, 0]);
    const arrow = (dx: number) => p.propHit([0, 1.4, 0], [dx * 3, 1.4, 24], 0.03);
    const hit = arrow(0)!;
    expect(hit.placement).toBe(0);
    expect(hit.at[2]).toBeCloseTo(8 - PROP_BODIES.post.radius - 0.03, 2);
    expect(arrow(1.5)).toBeNull();
    expect(p.propsInArc([0, 1, 6.5], 0, 1.5, Math.PI / 2).map((h) => h.placement)).toEqual([0]);
    expect(p.propsInArc([0, 1, 6.5], Math.PI, 1.5, Math.PI / 2)).toEqual([]);
  });
});

describe('actors and arena blocks', () => {
  const flat = field(30, () => 0);

  it('two capsules block each other, and no query ever sees one', async () => {
    const p = await withHero(flat, [], [0, 0, 0]);
    p.addActor(2 as ActorId, [0, 0, 3], 0.4, 2.2);
    const out = drive(p, 0, 5.6, 60);
    expect(out.at(-1)!.pos[2]).toBeLessThan(3 - 0.3 - 0.4 + 0.05);
    expect(p.ray([0, 1, -2], [0, 1, 6])).toBeNull();
    expect(p.sweep([0, 1, -2], [0, 1, 6], 0.2)).toBeNull();
    expect(p.ground(0, 3, 5)!.y).toBeCloseTo(0, 2);
    p.removeActor(2 as ActorId);
    expect(drive(p, 0, 5.6, 60).at(-1)!.pos[2]).toBeGreaterThan(5);
  });

  it('an arena block stops a capsule and a ray, turned by its yaw, and sinks into the ground below its base', async () => {
    const p = await withHero(flat, [], [0, 0, 0]);
    p.addStatic({ at: [0, 0, 3], size: [4, 1.1, 0.6], yaw: 0, art: 'ruin' });
    expect(drive(p, 0, 5.6, 60).at(-1)!.pos[2]).toBeLessThan(3 - 0.3 - 0.3 + 0.05);
    expect(p.ray([0, 0.5, 0], [0, 0.5, 6])).toBeCloseTo((3 - 0.3) / 6, 3);
    expect(p.ray([0, 1.3, 0], [0, 1.3, 6])).toBeNull();
    expect(p.ground(0, 3, 5)!.y).toBeCloseTo(1.1, 2);
    const turned = await withHero(flat, [], [0, 0, 0]);
    turned.addStatic({ at: [0, 0, 3], size: [4, 1.1, 0.6], yaw: Math.PI / 2, art: 'ruin' });
    expect(turned.ray([0, 0.5, 0], [0, 0.5, 6])).toBeCloseTo((3 - 2) / 6, 3);
    expect(turned.ray([1, 0.5, 0], [1, 0.5, 6])).toBeNull();
  });
});

describe('the cheap path for demons', () => {
  const flat = field(30, () => 0);
  const cheap = (p: Physics, id: ActorId, vx: number, vz: number, ticks: number) => {
    let c = p.moveActor(id, [0, 0, 0], false);
    for (let t = 0; t < ticks; t += 1) {
      c = p.moveActor(id, [vx * DT, 0, vz * DT], false);
      p.settle();
    }
    return c;
  };

  it('goes where the precise path goes on open ground, and stays put standing still', async () => {
    const p = await withHero(flat, [], [0, 0, 0]);
    const D = 2 as ActorId;
    p.addActor(D, [3, 0, 0], 0.35, 2);
    const fast = cheap(p, D, 0, 4, 60);
    const slow = drive(p, 0, 4, 60).at(-1)!;
    expect(fast.pos[2]).toBeCloseTo(slow.pos[2], 2);
    expect(fast.pos[1]).toBeCloseTo(slow.pos[1], 2);
    const still = p.moveActor(D, [0, 0, 0], false).pos;
    for (const k of [0, 1, 2] as const) expect(still[k]).toBeCloseTo(fast.pos[k], 5);
  });

  it('is stopped by an arena block and by another capsule, as the precise path is', async () => {
    const p = await withHero(flat, [], [0, 0, 0]);
    p.addStatic({ at: [3, 0, 3], size: [4, 1.1, 0.6], yaw: 0, art: 'ruin' });
    const D = 2 as ActorId;
    p.addActor(D, [3, 0, 0], 0.35, 2);
    expect(cheap(p, D, 0, 5.6, 60).pos[2]).toBeLessThan(3 - 0.3 - 0.35 + 0.05);
    const E = 3 as ActorId;
    p.addActor(E, [0, 0, -3], 0.35, 2);
    p.settle();
    expect(cheap(p, E, 0, 5.6, 60).pos[2]).toBeLessThan(0 - 0.3 - 0.35 + 0.05);
  });

  it('rides a slope on the ground', async () => {
    const ramp = field(40, (x) => Math.max(0, x - 2) * Math.tan((20 * Math.PI) / 180));
    const p = await withHero(ramp, [], [-6, 0, 0]);
    const D = 2 as ActorId;
    p.addActor(D, [0, 0, 4], 0.35, 2);
    const c = cheap(p, D, 4, 0, 90);
    expect(c.grounded).toBe(true);
    expect(c.pos[1]).toBeCloseTo(Math.max(0, c.pos[0] - 2) * Math.tan((20 * Math.PI) / 180) + 0.02, 1);
    expect(c.pos[0]).toBeGreaterThan(5);
  });
});
