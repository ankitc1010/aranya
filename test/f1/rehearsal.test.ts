import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import type { CategoryDef } from '../../src/sim/combat/foe';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';
import { boxSpace, cid, coverMap, point, wall } from './fixtures';
import { rehearse, type Hero, type Log } from './harness';

/** The hero's low wall on his +z side at the origin, two boulders the demons can hold behind, and open ground to the sides. */
const space = boxSpace([wall([0, 1.2], [4, 1, 0.4]), wall([6, 13], [1.2, 1.2, 1.2]), wall([-6, 13], [1.2, 1.2, 1.2])]);
const cover = coverMap([
  point(1, [0, 0], Math.PI, 'low', [2]), point(2, [1.5, 0], Math.PI, 'low', [1]),
  point(5, [6.4, 14], 0), point(6, [-6.4, 14], 0),
  point(7, [9, 0.5], -Math.PI / 2), point(8, [-9, -1], Math.PI / 2), point(9, [0, -7], Math.PI),
], space);

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const step = (from: Vec2, to: Vec2, speed: number, stop = 0): Vec2 => {
  const d = dist(from, to);
  if (d <= stop) return from;
  const k = Math.min(1, (speed / 60) / d);
  return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
};

/** A hero who stands in the open, rushes the nearest demon, runs from it, then crouches in cover, on a 24 s loop. */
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
    } else {
      at = step(at, [0, 0], 6);
      return { at, cover: dist(at, [0, 0]) < 0.3 ? cid(1) : null, stance: 'crouch' };
    }
    return { at, cover: null, stance: 'stand' };
  };
}

const fired = (log: readonly Log[]) => log.filter((e) => e.kind === 'attack');
const counts = (log: readonly Log[], def: CategoryDef<string>) =>
  Object.fromEntries(def.attacks.map((a) => [a.id, { fired: fired(log).filter((e) => e.kind === 'attack' && e.move === a.id).length, hit: log.filter((e) => e.kind === 'hit' && e.move === a.id).length, miss: log.filter((e) => e.kind === 'miss' && e.move === a.id).length }]));

describe('rehearsal on the stand-in world', () => {
  it.each([brute, archer, spear, sword].map((d) => [d.id, d] as const))('a pair of %s fires every attack, and each instance lands or misses', (_, def) => {
    const { log } = rehearse({ squad: [{ def, at: [-3, 20] }, { def, at: [3, 22] }], hero: busyHero(), seconds: 180, space, cover });
    const c = counts(log, def);
    console.log(def.id, JSON.stringify(c));
    expect(Object.entries(c).filter(([, n]) => n.fired === 0).map(([a]) => a)).toEqual([]);
    const ended = new Set(log.filter((e) => e.kind === 'hit' || e.kind === 'miss').map((e) => `${(e as { actor: number }).actor}:${(e as { instance: number }).instance}`));
    const open = fired(log).filter((e) => e.kind === 'attack' && !ended.has(`${e.actor}:${e.instance}`) && e.t < 177);
    expect(open).toEqual([]);
    expect(log.some((e) => e.kind === 'hit')).toBe(true);
  });

  it('a mixed squad flanks a hero who holds his cover: the flanker reaches ground his cover does not protect him from', () => {
    const squad = [{ def: brute, at: [-2, 18] as Vec2 }, { def: sword, at: [2, 18] as Vec2 }, { def: archer, at: [-6, 24] as Vec2 }, { def: spear, at: [6, 22] as Vec2 }];
    const pinned = (t: number): Hero => (t < 2 ? { at: [0, 0], cover: null, stance: 'stand' } : { at: [0, 0], cover: cid(1), stance: 'crouch' });
    const { log, path } = rehearse({ squad, hero: pinned, seconds: 12, space, cover });
    const flanks = log.filter((e) => e.kind === 'flank');
    expect(flanks.length).toBeGreaterThanOrEqual(1);
    const f = flanks[0]!;
    expect(f.t).toBeGreaterThanOrEqual(2 + 3);
    const trail = path(f.actor).slice(Math.round(f.t * 60));
    const exposed = trail.findIndex((p) => !cover.protects(cid(1), [p[0], 1.5, p[1]]) && dist(p, [0, 0]) > 2);
    console.log('flank', JSON.stringify({ actor: f.actor, at: f.t.toFixed(2), exposedAfter: (exposed / 60).toFixed(2), roles: log.filter((e) => e.kind === 'role').map((e) => `${(e as { actor: number }).actor}:${(e as { role: string }).role}@${e.t.toFixed(2)}`) }));
    expect(exposed).toBeGreaterThanOrEqual(0);
    expect(log.some((e) => e.kind === 'role' && e.role === 'suppress')).toBe(true);
  });
});
