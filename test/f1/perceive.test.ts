import { describe, expect, it } from 'vitest';
import { DT, type Vec2 } from '../../src/sim/math';
import type { Body, Percept } from '../../src/sim/combat/actor';
import { NO_PERCEPT, perceive, RAYS_PER_TICK, type PerceiveIn } from '../../src/sim/combat/perceive';
import type { Projectile } from '../../src/sim/combat/resolve';
import { body, boxSpace, cid, coverMap, id, point, wall } from './fixtures';
import archer from '../../src/foes/archer';

const HERO = id(1);
const senses = archer.senses;
const actor = (n: number, faction: 'ayodhya' | 'rakshasa', b: Body) => ({ id: id(n), faction, body: b, senses, height: 1.8, stance: 'stand' as const });

/** A demon at the origin facing +z, and the hero at `hero`. */
function world(hero: Vec2, opts: { walls?: ReturnType<typeof wall>[]; last?: Percept; started?: PerceiveIn['started']; projectiles?: readonly Projectile[]; extra?: PerceiveIn['actors']; tick?: number } = {}) {
  const space = boxSpace(opts.walls ?? []);
  const cover = coverMap([point(7, hero, Math.PI)], space);
  const i: PerceiveIn = {
    time: 0,
    actors: [actor(1, 'ayodhya', body(hero)), actor(2, 'rakshasa', body([0, 0])), ...(opts.extra ?? [])],
    last: opts.last ? new Map([[id(2), opts.last]]) : new Map(),
    projectiles: opts.projectiles ?? [],
    started: opts.started ?? [],
    cover,
    space,
    tick: opts.tick ?? 0,
  };
  return { out: perceive(i), space };
}
const heroIn = (p: Percept | undefined) => p?.hostiles.find((k) => k.id === HERO);

describe('perceive', () => {
  it('a demon sees the hero ahead with a clear line, where he is and how he stands', () => {
    expect(heroIn(world([0, 20]).out.get(id(2)))).toEqual({ id: HERO, pos: [0, 0, 20], visible: true, seen: 0, stance: 'stand', covered: false });
  });

  it('does not see through a wall, behind itself, or past its sight', () => {
    expect(heroIn(world([0, 20], { walls: [wall([0, 10], [4, 3, 0.5])] }).out.get(id(2)))).toBeUndefined();
    expect(heroIn(world([0, -20]).out.get(id(2)))).toBeUndefined();
    expect(heroIn(world([0, senses.sight + 1]).out.get(id(2)))).toBeUndefined();
  });

  it('remembers where it lost him for its memory, then forgets', () => {
    const walls = [wall([0, 10], [4, 3, 0.5])];
    let last = world([0, 20]).out.get(id(2))!;
    const ticks = Math.round(senses.memory / DT);
    for (let t = 0; t < ticks - 1; t += 1) last = world([3, 20], { walls, last }).out.get(id(2))!;
    expect(heroIn(last)).toMatchObject({ pos: [0, 0, 20], visible: false });
    expect(heroIn(last)!.seen).toBeCloseTo(senses.memory - DT, 6);
    last = world([3, 20], { walls, last }).out.get(id(2))!;
    last = world([3, 20], { walls, last }).out.get(id(2))!;
    expect(heroIn(last)).toBeUndefined();
  });

  it('hears a shot inside its hearing through a wall and behind it, and not beyond', () => {
    const shot = [{ actor: HERO, move: 'release', instance: 3 }];
    const walls = [wall([0, -6], [4, 3, 0.5])];
    expect(heroIn(world([0, -12], { walls, started: shot }).out.get(id(2)))).toMatchObject({ pos: [0, 0, -12], visible: false, seen: 0 });
    expect(heroIn(world([0, -(senses.hearing + 1)], { walls, started: shot }).out.get(id(2)))).toBeUndefined();
  });

  it('an arrow passing close reveals the archer who loosed it, and is a threat while it will arrive within the reaction time', () => {
    const arrow = (z: number): Projectile => ({ id: 9, owner: HERO, faction: 'ayodhya', spec: { kind: 'arrow', speed: 62, gravity: 5.5, radius: 0.04, life: 2, pierce: 0 }, hit: { shape: { kind: 'line', length: 0, width: 0, height: [0, 0] }, live: 'any', damage: 1, poise: 1, reaction: 'flinch', push: 0 }, ref: { actor: HERO, move: 'release', instance: 4 }, pos: [0, 1.1, z], vel: [0, 0, 62], age: 0, struck: [] });
    const near = world([0, -30], { projectiles: [arrow(-3)] }).out.get(id(2))!;
    expect(heroIn(near)).toMatchObject({ visible: false, pos: [0, 0, -30] });
    expect(near.threats).toEqual([{ from: HERO, eta: expect.closeTo(3 / 62, 3), move: { actor: HERO, move: 'release', instance: 4 } }]);
    const far = world([0, -60], { projectiles: [arrow(-50)] }).out.get(id(2))!;
    expect([heroIn(far), far.threats]).toEqual([undefined, []]);
  });

  it('knows the hero is covered against itself when his cover is between them, and not from the flank', () => {
    const space = boxSpace([wall([0, 19], [4, 1, 0.4])]);
    const cover = coverMap([point(7, [0, 20], Math.PI)], space);
    const out = perceive({ time: 0, actors: [actor(1, 'ayodhya', body([0, 20], 0, cid(7))), actor(2, 'rakshasa', body([0, 0], 0)), actor(3, 'rakshasa', body([12, 20], -Math.PI / 2))], last: new Map(), projectiles: [], started: [], cover, space, tick: 0 });
    expect(heroIn(out.get(id(2)))).toMatchObject({ visible: true, covered: true });
    expect(heroIn(out.get(id(3)))).toMatchObject({ visible: true, covered: false });
  });

  it('spends at most RAYS_PER_TICK rays a tick and rays every pair within a few ticks', () => {
    const many = Array.from({ length: 24 }, (_, k) => actor(10 + k, 'rakshasa', body([k - 12, 0], 0)));
    const seen = new Set<number>();
    for (let tick = 0; tick < 2; tick += 1) {
      const { out, space } = world([0, 20], { extra: many, tick });
      expect(space.rays).toBeLessThanOrEqual(RAYS_PER_TICK);
      for (const [who, p] of out) if (heroIn(p)?.visible) seen.add(who);
    }
    expect(seen.size).toBe(25);
  });

  it('gives the hero no percept and never counts a fellow demon as a hostile', () => {
    const { out } = world([0, 20], { extra: [actor(3, 'rakshasa', body([0, 5], Math.PI))] });
    expect(out.get(HERO)).toBe(NO_PERCEPT);
    expect(out.get(id(3))!.hostiles.map((k) => k.id)).toEqual([]);
    expect(out.get(id(2))!.hostiles.map((k) => k.id)).toEqual([HERO]);
  });
});
