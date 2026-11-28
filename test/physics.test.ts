import { describe, expect, it } from 'vitest';
import clearing from '../src/stages/01-clearing';
import { createPhysics, type Physics } from '../src/sim/physics';
import { DT, type Vec3 } from '../src/sim/math';
import { heightAt, PROP_BODIES, placeProps, sampleGround, type Heightfield, type Placement } from '../src/sim/stage';

const HERO = { radius: 0.3, height: 1.82 };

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
  for (let t = 0; t < ticks; t += 1) out.push(p.moveHero([vx * DT, 0, vz * DT]));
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

    const p = await createPhysics(ground, placements, { at: [best.x, heightAt(ground, best.x, best.z), best.z], ...HERO });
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

    const glancing = await createPhysics(ground, placements, { at: [tx + 0.25, heightAt(ground, tx + 0.25, tz - 3), tz - 3], ...HERO });
    const slid = drive(glancing, 0, 5.6, 90);
    for (const c of slid) expect(Math.hypot(c.pos[0] - tx, c.pos[2] - tz)).toBeGreaterThan(trunk + HERO.radius - 0.005);
    expect(slid.at(-1)!.pos[2]).toBeGreaterThan(tz + 2);
  });
});

describe('physics on built grounds', () => {
  it('climbs a 45 degree slope and refuses a 60 degree one', async () => {
    const ramp = (deg: number) => field(40, (x) => Math.max(0, x - 2) * Math.tan((deg * Math.PI) / 180));
    const easy = await createPhysics(ramp(45), [], { at: [0, 0, 0], ...HERO });
    expect(drive(easy, 5.6, 0, 90).at(-1)!.pos[1]).toBeGreaterThan(3);
    const steep = await createPhysics(ramp(60), [], { at: [0, 0, 0], ...HERO });
    expect(drive(steep, 5.6, 0, 90).at(-1)!.pos[1]).toBeLessThan(0.3);
  });

  it('steps onto a 0.27 m ledge without losing ground and is stopped by a 0.55 m one', async () => {
    const flat = field(30, () => 0);
    const low = await createPhysics(flat, [prop('rock', 3, 0, 0.25)], { at: [0, 0, 0], ...HERO });
    const over = drive(low, 5.6, 0, 90);
    expect(Math.max(...over.map((c) => c.pos[1]))).toBeGreaterThan(0.25);
    expect(over.at(-1)!.pos[0]).toBeGreaterThan(5.6 * 1.5 * 0.97);
    const high = await createPhysics(flat, [prop('rock', 3, 0, 0.5)], { at: [0, 0, 0], ...HERO });
    expect(Math.max(...drive(high, 5.6, 0, 90).map((c) => c.pos[1]))).toBeLessThan(0.1);
  });

  it('reads the ground under a point, props included and the hero never', async () => {
    const p = await createPhysics(field(30, (x) => x * 0.1), [prop('rock', 5, 0, 1, null, 0.5)], { at: [0, 0, 0], ...HERO });
    const terrain = p.ground(-4, 2, 10)!;
    expect(terrain.y).toBeCloseTo(-0.4, 2);
    expect(terrain.normal[1]).toBeGreaterThan(0.99);
    expect(p.ground(5, 0, 10)!.y).toBeCloseTo(0.5 + PROP_BODIES.rock.height, 2);
    expect(p.ground(0, 0, 10)!.y).toBeCloseTo(0, 2);
  });

  it('sweeps a sphere to the first thing in its way, never the hero', async () => {
    const p = await createPhysics(field(30, () => 0), [prop('tree', 0, 5)], { at: [0, 0, 2], ...HERO });
    const from: Vec3 = [0, 1.5, 0], to: Vec3 = [0, 1.5, 10];
    expect(p.sweep(from, to, 0.2)).toBeCloseTo((5 - PROP_BODIES.tree.radius - 0.2) / 10, 3);
    expect(p.sweep([3, 1.5, 0], [3, 1.5, 10], 0.2)).toBeNull();
  });

  it('a hero ray finds the mechanic prop it reaches first, and a tree in the way shields it', async () => {
    const props = [prop('post', 0, 8, 1, 0), prop('post', 4, 8, 1, 1), prop('tree', 2, 4)];
    const p = await createPhysics(field(30, () => 0), props, { at: [0, 0, 0], ...HERO });
    const ray = (dx: number) => p.hitTest({ kind: 'ray', from: [0, 1.4, 0], dir: [dx, 0, 8], range: 30 });
    const hits = ray(0);
    expect(hits.map((h) => h.placement)).toEqual([0]);
    expect(hits[0]!.at[2]).toBeCloseTo(8 - PROP_BODIES.post.radius, 2);
    expect(ray(4)).toEqual([]);
    expect(p.hitTest({ kind: 'arc', centre: [0, 1, 6.5], facing: 0, radius: 1.5, angle: Math.PI / 2 }).map((h) => h.placement)).toEqual([0]);
    expect(p.hitTest({ kind: 'arc', centre: [0, 1, 6.5], facing: Math.PI, radius: 1.5, angle: Math.PI / 2 })).toEqual([]);
  });
});
