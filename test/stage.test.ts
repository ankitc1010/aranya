import { describe, expect, it } from 'vitest';
import clearing from '../src/stages/01-clearing';
import panchavati from '../src/stages/02-panchavati';
import type { ActorId } from '../src/sim/combat/actor';
import { initEncounter, stepEncounter } from '../src/sim/combat/encounter';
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

describe('the forest near Panchavati', () => {
  const ground = sampleGround(panchavati);
  const props = placeProps(panchavati, ground);
  const arena = panchavati.arena!;
  const encounter = panchavati.encounter!;
  const onBlock = (x: number, z: number, pad: number) => arena.blocks.some((b) => {
    const dx = x - b.at[0], dz = z - b.at[2], c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    return Math.abs(dx * c - dz * s) <= b.size[0] / 2 + pad && Math.abs(dx * s + dz * c) <= b.size[2] / 2 + pad;
  });
  const fight = (x: number, z: number) => Math.abs(x) <= 16 && z >= -16 && z <= 32;

  it('has cover from trees, rocks, logs, boulders and the ruined ashram wall, and low walls and logs to vault', () => {
    const arts = new Set(arena.blocks.map((b) => b.art));
    expect([...arts].sort()).toEqual(['boulder', 'log', 'ruin', 'wall']);
    expect(props.filter((p) => p.kind === 'tree' && fight(p.at[0], p.at[2])).length).toBeGreaterThanOrEqual(12);
    expect(props.filter((p) => p.kind === 'rock' && fight(p.at[0], p.at[2])).length).toBeGreaterThanOrEqual(4);
    expect(arena.cover).toContainEqual({ kind: 'props', kinds: ['tree', 'rock'] });
    const edges = arena.cover.filter((c) => c.kind === 'edge');
    expect(edges.length).toBe(arena.blocks.length);
    expect(edges.filter((e) => e.kind === 'edge' && e.vaultable).length).toBeGreaterThanOrEqual(5);
  });

  it('grows no solid prop on a block, and its path and every spawn and checkpoint stand clear of the blocks', () => {
    expect(props.filter((p) => p.kind !== 'grass' && p.kind !== 'bush' && onBlock(p.at[0], p.at[2], 0.5)).map((p) => p.kind)).toEqual([]);
    for (let i = 0; i + 1 < panchavati.path.length; i += 1) {
      const [ax, az] = panchavati.path[i]!, [bx, bz] = panchavati.path[i + 1]!;
      for (let t = 0; t <= 1; t += 0.02) expect(onBlock(ax + (bx - ax) * t, az + (bz - az) * t, 0.6)).toBe(false);
    }
    const places = [...encounter.waves.flatMap((w) => w.spawns.map((s) => s.at)), ...encounter.checkpoints.map((c) => c.at), panchavati.spawn.at];
    expect(places.filter(([x, z]) => onBlock(x, z, 0.8) || Math.abs(x) > 48 || Math.abs(z) > 48)).toEqual([]);
  });

  it('stands every block on flat ground at y 0, the base its Box names', () => {
    for (const b of arena.blocks) for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) {
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw), hx = (b.size[0] / 2) * dx, hz = (b.size[2] / 2) * dz;
      expect(Math.abs(heightAt(ground, b.at[0] + hx * c + hz * s, b.at[2] - hx * s + hz * c) - b.at[1])).toBeLessThan(0.02);
    }
  });

  it('is level across the path', () => {
    const path = panchavati.path;
    for (let i = 0; i + 1 < path.length; i += 1) {
      const [ax, az] = path[i]!, [bx, bz] = path[i + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len, nz = (bx - ax) / len, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      expect(Math.abs(heightAt(ground, mx + nx * 0.6, mz + nz * 0.6) - heightAt(ground, mx - nx * 0.6, mz - nz * 0.6))).toBeLessThan(0.03);
    }
  });

  it('runs at least three waves with a checkpoint, and puts eight demons in the fight at once when the hero is slow', () => {
    expect(encounter.waves.length).toBeGreaterThanOrEqual(3);
    expect(encounter.checkpoints.length).toBeGreaterThanOrEqual(1);
    for (const c of encounter.checkpoints) expect(encounter.waves.map((w) => w.name)).toContain(c.after);
    let s = initEncounter(encounter), peak = 0, t = 0, hero: [number, number] = [0, -28];
    const queue: ActorId[] = [];
    for (let k = 0; k < 4000 && !s.done; k += 1) {
      t += 1 / 4;
      if (k % 12 === 0 && hero[1] < 12) hero = [2, hero[1] + 2];
      const kill = k % 8 === 7 && queue.length > 0 ? [queue.shift()!] : [];
      const out = stepEncounter(encounter, s, t, hero, kill);
      s = out.state;
      queue.push(...out.spawn.map((x) => x.spec.id));
      peak = Math.max(peak, s.alive.length);
    }
    expect([s.done, peak]).toEqual([true, 8]);
  });
});

describe('placeProps beside an arena', () => {
  it('grows nothing on a block, where the same stage without the block grows trees', () => {
    const box = { at: [0, 0, 25] as const, size: [20, 1, 20] as const, yaw: 0.3, art: 'ruin' as const };
    const inBox = (p: { at: readonly number[] }) => {
      const dx = p.at[0]! - 0, dz = p.at[2]! - 25, c = Math.cos(0.3), s = Math.sin(0.3);
      return Math.abs(dx * c - dz * s) <= 10 && Math.abs(dx * s + dz * c) <= 10;
    };
    const bare = placeProps(clearing, sampleGround(clearing)).filter((p) => p.owner === null && inBox(p));
    const walled = { ...clearing, arena: { blocks: [box], cover: [] } };
    expect(bare.length).toBeGreaterThan(5);
    expect(placeProps(walled, sampleGround(walled)).filter((p) => p.owner === null && inBox(p))).toEqual([]);
  });
});

describe('the horde gym', () => {
  it('puts eight demons, two of each category, clear of the arena blocks, against a hero on open ground', async () => {
    const horde = (await import('../src/stages/49-horde')).default;
    const spawns = horde.encounter!.waves[0].spawns;
    const onBlock = (x: number, z: number) => horde.arena!.blocks.some((b) => {
      const dx = x - b.at[0], dz = z - b.at[2], c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      return Math.abs(dx * c - dz * s) <= b.size[0] / 2 + 0.8 && Math.abs(dx * s + dz * c) <= b.size[2] / 2 + 0.8;
    });
    expect(spawns.length).toBe(8);
    expect(new Set(spawns.map((s) => s.category.id)).size).toBe(4);
    expect([...spawns.map((s) => s.at), horde.spawn.at].filter(([x, z]) => onBlock(x, z))).toEqual([]);
  });
});
