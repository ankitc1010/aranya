import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import type { BrainCtx, Known, Percept } from '../../src/sim/combat/actor';
import { decideFoe, type CategoryDef } from '../../src/sim/combat/foe';
import { chance, dodgeOf } from '../../src/sim/combat/foe-dodge';
import { initAct, type ActState, type MoveRef } from '../../src/sim/combat/moves';
import { perceive, type Blow, type PerceiveIn } from '../../src/sim/combat/perceive';
import type { Projectile } from '../../src/sim/combat/resolve';
import brute from '../../src/foes/brute';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';
import ram from '../../src/heroes/ram-combat';
import { body, boxSpace, id } from './fixtures';

const HERO = id(1), DEMON = id(2);
const shot = (instance: number): MoveRef => ({ actor: HERO, move: 'quickDraw', instance });
const hero: Known = { id: HERO, pos: [0, 0, -10], visible: true, seen: 0, stance: 'stand' };

function ctx(def: CategoryDef<string>, threats: Percept['threats'], o: { act?: Partial<ActState<string>>; time?: number } = {}): BrainCtx {
  return {
    self: DEMON, body: body([0, 0], Math.PI), vitals: { health: def.vitals.health, poise: def.vitals.poise, lastHit: -10, state: { kind: 'up' } },
    act: { ...initAct<string>(), ...o.act }, last: null, percept: { hostiles: [hero], threats }, orders: { role: 'pressure', tokens: ['melee'], goal: null, target: null }, time: o.time ?? 20,
  };
}
/** The first instances from `from` whose roll for the demon passes, or fails, the category's chance. */
const instances = (def: CategoryDef<string>, passes: boolean, from = 1_000_001) => {
  for (let n = from; ; n += 1) if ((chance(DEMON, n, 1) < def.dodge.chance) === passes) return n;
};

describe('the dodge roll', () => {
  it('is a fixed draw per demon and attack, spread evenly over [0, 1)', () => {
    expect(chance(7, 1_000_123, 1)).toBe(chance(7, 1_000_123, 1));
    const draws = Array.from({ length: 20_000 }, (_, k) => chance(100 + (k % 8), 1_000_001 + k, 1));
    for (const p of [0.12, 0.25, 0.3, 0.4]) expect(draws.filter((x) => x < p).length / draws.length).toBeCloseTo(p, 1);
    expect(Math.min(...draws)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...draws)).toBeLessThan(1);
  });
});

describe('dodgeOf: a demon dodges an incoming attack only now and then', () => {
  it('dodges an attack whose roll passes, across its path, keeping the attacker for its facing', () => {
    const d = dodgeOf(sword, ctx(sword, [{ from: HERO, eta: 0.2, move: shot(instances(sword, true)) }]));
    expect(d?.from).toBe(HERO);
    expect(Math.abs(d!.dir[1])).toBeLessThan(1e-9);
    expect(Math.abs(d!.dir[0])).toBeCloseTo(1, 9);
  });

  it('lets an attack whose roll fails land', () => {
    expect(dodgeOf(sword, ctx(sword, [{ from: HERO, eta: 0.2, move: shot(instances(sword, false)) }]))).toBeNull();
  });

  it('cannot dodge out of a move of its own, nor inside its cooldown: the second arrow lands', () => {
    const t = [{ from: HERO, eta: 0.2, move: shot(instances(sword, true)) }];
    expect(dodgeOf(sword, ctx(sword, t, { act: { body: { move: 'slash', t: 0.1, instance: 3, dir: [0, 1], struck: [] } } }))).toBeNull();
    expect(dodgeOf(sword, ctx(sword, t, { act: { ready: { dodge: 21 } }, time: 20 }))).toBeNull();
    expect(dodgeOf(sword, ctx(sword, t, { act: { ready: { dodge: 19.9 } }, time: 20 }))).not.toBeNull();
  });

  it('a spear demon springs back from the attacker and a little aside', () => {
    const d = dodgeOf(spear, ctx(spear, [{ from: HERO, eta: 0.2, move: shot(instances(spear, true)) }]))!;
    expect(d.dir[1]).toBeGreaterThan(0.8);
    expect(Math.abs(d.dir[0])).toBeGreaterThan(0.3);
  });

  it('answers more of the same attacks the more agile it is: sword over spear over brute', () => {
    const share = (def: CategoryDef<string>) => {
      let n = 0;
      for (let k = 0; k < 4000; k += 1) if (dodgeOf(def, ctx(def, [{ from: HERO, eta: 0.2, move: shot(2_000_001 + k) }])) !== null) n += 1;
      return n / 4000;
    };
    const [s, p, b] = [share(sword), share(spear), share(brute)];
    expect(s).toBeCloseTo(sword.dodge.chance, 1);
    expect(b).toBeCloseTo(brute.dodge.chance, 1);
    expect(s).toBeGreaterThan(p);
    expect(p).toBeGreaterThan(b);
  });

  it('decideFoe asks for the dodge before any attack, toward the side it rolled', () => {
    const c = ctx(sword, [{ from: HERO, eta: 0.2, move: shot(instances(sword, true)) }]);
    const i = decideFoe(sword, { ...c, percept: { ...c.percept, hostiles: [{ ...hero, pos: [0, 0, -1.5] }] } });
    expect([i.want, i.target, i.move.speed]).toEqual(['dodge', HERO, 0]);
    expect(Math.hypot(...i.move.dir)).toBeCloseTo(1, 9);
  });
});

describe('perceive: what counts as an incoming attack', () => {
  const senses = sword.senses;
  const actor = (n: number, faction: 'ayodhya' | 'rakshasa', at: Vec2, facing = 0) => ({ id: id(n), faction, body: body(at, facing), senses, height: 1.8, stance: 'stand' as const });
  const arrow = (target: number, age: number): Projectile => ({
    id: 801, owner: HERO, faction: 'ayodhya', spec: { kind: 'arrow', speed: 50, gravity: 5.5, radius: 0.03, life: 3, pierce: 0 }, hit: ram.moves.quickDraw.hits![0]!, part: 0,
    ref: shot(1_000_100), pos: [0, 1.4, -8], vel: [0, 0, 50], age, struck: [], guide: { goal: { kind: 'actor', actor: id(target), zone: 'torso' }, until: 0.4, drop: 10 },
  });
  const look = (o: { projectiles?: readonly Projectile[]; blows?: readonly Blow[]; demons?: readonly ReturnType<typeof actor>[] }) => {
    const i: PerceiveIn = { time: 0, actors: [actor(1, 'ayodhya', [0, -10]), ...(o.demons ?? [actor(2, 'rakshasa', [0, 0], Math.PI)])], last: new Map(), projectiles: o.projectiles ?? [], started: [], blows: o.blows ?? [], space: boxSpace([]), tick: 0 };
    return perceive(i);
  };

  it('an arrow locked on a demon is a threat to that demon whatever its eta, and to no other', () => {
    const out = look({ projectiles: [arrow(2, 0.05)], demons: [actor(2, 'rakshasa', [0, 0], Math.PI), actor(3, 'rakshasa', [0.4, 0], Math.PI)] });
    const [t, ...more] = out.get(id(2))!.threats;
    expect([t?.from, t?.move, more]).toEqual([HERO, shot(1_000_100), []]);
    expect(t!.eta).toBeCloseTo(0.35, 9);
    expect(out.get(id(3))!.threats).toEqual([]);
  });

  it('a shot drawn at a demon threatens it from the start of the draw, and no other demon in front of the archer', () => {
    const draw: Blow = { ref: shot(1_000_300), at: [0, 0, -10], facing: 0, reach: 150, live: 0.14, target: id(2) };
    const out = look({ blows: [draw], demons: [actor(2, 'rakshasa', [0, 0], Math.PI), actor(3, 'rakshasa', [0.5, -2], Math.PI)] });
    expect(out.get(id(2))!.threats).toEqual([{ from: HERO, eta: 0.14, move: shot(1_000_300) }]);
    expect(out.get(id(3))!.threats).toEqual([]);
  });

  it('an arrow whose lock a dodge broke threatens no one', () => {
    const broken = { ...arrow(2, 0.05), guide: { goal: { kind: 'point' as const, at: [0.75, 1.5, 0] as const }, until: 0.4, drop: 10 } };
    expect(look({ projectiles: [broken] }).get(id(2))!.threats).toEqual([]);
  });

  it('a hostile blow about to go live is a threat inside its reach and in front of its user, not behind him or beyond it', () => {
    const staff: Blow = { ref: { actor: HERO, move: 'staff', instance: 1_000_200 }, at: [0, 0, -10], facing: 0, reach: 1.7, live: 0.08, target: null };
    const near = (z: number) => actor(2, 'rakshasa', [0, z], Math.PI);
    expect(look({ blows: [staff], demons: [near(-8.6)] }).get(id(2))!.threats).toEqual([{ from: HERO, eta: 0.08, move: staff.ref }]);
    expect(look({ blows: [staff], demons: [near(-7.4)] }).get(id(2))!.threats).toEqual([]);
    expect(look({ blows: [staff], demons: [near(-11.5)] }).get(id(2))!.threats).toEqual([]);
    expect(look({ blows: [{ ...staff, live: 0.9 }], demons: [near(-8.6)] }).get(id(2))!.threats).toEqual([]);
  });
});
