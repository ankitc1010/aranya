import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import type { CategoryDef } from '../../src/sim/combat/foe';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';
import { boxSpace, wall } from './fixtures';
import { rehearse, type Hero, type Log } from './harness';

const space = boxSpace([wall([0, 1.2], [4, 1, 0.4]), wall([6, 13], [1.2, 1.2, 1.2]), wall([-6, 13], [1.2, 1.2, 1.2])]);

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const step = (from: Vec2, to: Vec2, speed: number, stop = 0): Vec2 => {
  const d = dist(from, to);
  if (d <= stop) return from;
  const k = Math.min(1, (speed / 60) / d);
  return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
};

function busyHero(): (t: number, demons: readonly Vec2[]) => Hero {
  let at: Vec2 = [0, 0];
  return (t, demons) => {
    const phase = t % 24;
    const near = [...demons].sort((a, b) => dist(a, at) - dist(b, at))[0] ?? [0, 20];
    if (phase < 6) at = step(at, [0, 4], 3);
    else if (phase < 10) at = step(at, near, 7, 0.8);
    else if (phase < 14) {
      const away: Vec2 = [at[0] * 2 - near[0], at[1] * 2 - near[1]];
      at = Math.hypot(...at) < 28 ? step(at, away, 6) : at;
    } else at = step(at, [0, 0], 6);
    return { at };
  };
}

const fired = (log: readonly Log[]) => log.filter((e) => e.kind === 'attack');
const counts = (log: readonly Log[], def: CategoryDef<string>) =>
  Object.fromEntries(def.attacks.map((a) => [a.id, { fired: fired(log).filter((e) => e.kind === 'attack' && e.move === a.id).length, hit: log.filter((e) => e.kind === 'hit' && e.move === a.id).length, miss: log.filter((e) => e.kind === 'miss' && e.move === a.id).length }]));

describe('rehearsal on the stand-in world', () => {
  it.each([brute, archer, spear, sword].map((d) => [d.id, d] as const))('a pair of %s fires every attack, and each instance lands or misses', (_, def) => {
    const { log } = rehearse({ squad: [{ def, at: [-3, 20] }, { def, at: [3, 22] }], hero: busyHero(), seconds: 180, space });
    const c = counts(log, def);
    console.log(def.id, JSON.stringify(c));
    expect(Object.entries(c).filter(([, n]) => n.fired === 0).map(([a]) => a)).toEqual([]);
    const ended = new Set(log.filter((e) => e.kind === 'hit' || e.kind === 'miss').map((e) => `${(e as { actor: number }).actor}:${(e as { instance: number }).instance}`));
    const open = fired(log).filter((e) => e.kind === 'attack' && !ended.has(`${e.actor}:${e.instance}`) && e.t < 177);
    expect(open).toEqual([]);
    expect(log.some((e) => e.kind === 'hit')).toBe(true);
  });

  it('a mixed squad flanks a hero who stands still: the flanker reaches a point beside or behind him', () => {
    const squad = [{ def: brute, at: [-2, 18] as Vec2 }, { def: sword, at: [2, 18] as Vec2 }, { def: archer, at: [-6, 24] as Vec2 }, { def: spear, at: [6, 22] as Vec2 }];
    const { log, path } = rehearse({ squad, hero: () => ({ at: [0, 0] }), seconds: 14, space });
    const flank = log.find((e) => e.kind === 'flank');
    expect(flank).toBeDefined();
    if (flank?.kind !== 'flank') return;
    expect(flank.t).toBeGreaterThanOrEqual(3);
    const facing = Math.PI;
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(flank.at[0], flank.at[1]) - facing), Math.cos(Math.atan2(flank.at[0], flank.at[1]) - facing)));
    expect(off).toBeGreaterThanOrEqual(Math.PI / 3);
    const trail = path(flank.actor).slice(Math.round(flank.t * 60));
    expect(trail.some((p) => dist(p, flank.at) <= 1.5)).toBe(true);
  });
});
