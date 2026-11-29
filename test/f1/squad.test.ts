import { describe, expect, it } from 'vitest';
import type { Radians, Vec2 } from '../../src/sim/math';
import type { Percept } from '../../src/sim/combat/actor';
import { direct, initSquad, ordersOf, SQUAD, squadEvents, type DirectIn, type SquadState } from '../../src/sim/combat/squad';
import { id } from './fixtures';

const HERO = id(1);

const seesHero: Percept = { hostiles: [{ id: HERO, pos: [0, 0, 0], visible: true, seen: 0, stance: 'stand' }], threats: [] };
type Spec = { n: number; at: Vec2; melee?: boolean; ranged?: boolean; asking?: { kind: 'melee' | 'ranged'; instance: number } | null; done?: number[]; sees?: boolean };
const squad = (specs: readonly Spec[]): DirectIn['squad'] =>
  specs.map((s) => ({ id: id(s.n), pos: s.at, percept: s.sees === false ? { hostiles: [], threats: [] } : seesHero, melee: s.melee ?? false, ranged: s.ranged ?? false, asking: s.asking ?? null, done: s.done ?? [] }));
type Hero = { pos?: Vec2; facing?: Radians; speed?: number };
const input = (time: number, specs: readonly Spec[], hero: Hero = {}): DirectIn => ({ time, heroes: [{ id: HERO, pos: hero.pos ?? [0, 0], facing: hero.facing ?? 0, speed: hero.speed ?? 0, controlled: true, up: true, ward: null }], squad: squad(specs), struck: [] });

const role = (s: SquadState, n: number) => ordersOf(s).get(id(n))?.role;
const tokens = (s: SquadState, n: number) => ordersOf(s).get(id(n))?.tokens ?? [];
const holding = (s: SquadState, kind: 'melee' | 'ranged') => [...ordersOf(s)].filter(([, o]) => o.tokens.includes(kind)).map(([who]) => who as number).sort();

function run(s: SquadState, from: number, to: number, specs: (t: number) => readonly Spec[], hero: (t: number) => Hero = () => ({})): SquadState[] {
  const out: SquadState[] = [];
  for (let t = from; t <= to + 1e-9; t += 1 / 60) out.push((s = direct(s, input(t, specs(t), hero(t)))));
  return out;
}

const brutes: Spec[] = [{ n: 11, at: [0, 4], melee: true }, { n: 12, at: [2, 6], melee: true }, { n: 13, at: [-3, 8], melee: true }, { n: 14, at: [4, 12], melee: true }];

describe('the director: tokens', () => {
  it('grants the melee token to at most SQUAD.tokens.melee demons at once, the nearest pressure first', () => {
    const s = direct(initSquad(), input(0, brutes));
    expect(holding(s, 'melee')).toEqual([11, 12]);
    expect([role(s, 11), role(s, 12), role(s, 13)]).toEqual(['pressure', 'pressure', 'free']);
  });

  it('never leases more than the cap even when three ask on one tick, and asking again returns the same lease', () => {
    const asks = brutes.map((b, k) => ({ ...b, asking: { kind: 'melee' as const, instance: 100 + k } }));
    const a = direct(initSquad(), input(0, asks));
    const b = direct(a, input(1 / 60, asks));
    expect(a.leases.length).toBe(SQUAD.tokens.melee);
    expect(b.leases).toEqual(a.leases);
  });

  it('a dead holder frees its lease at once, and the token goes to the next demon', () => {
    const a = direct(initSquad(), input(0, brutes.map((b) => (b.n === 11 ? { ...b, asking: { kind: 'melee', instance: 7 } } : b))));
    expect(a.leases.map((l) => l.holder)).toEqual([id(11)]);
    const b = direct(a, input(1 / 60, brutes.filter((x) => x.n !== 11)));
    expect(b.leases).toEqual([]);
    expect(holding(b, 'melee')).toEqual([12, 13]);
  });

  it('an ended attack returns its lease, and an unended one returns it after SQUAD.lease', () => {
    const ask = brutes.map((b) => (b.n === 11 ? { ...b, asking: { kind: 'melee' as const, instance: 7 } } : b));
    const a = direct(initSquad(), input(0, ask));
    expect(direct(a, input(0.5, brutes.map((b) => (b.n === 11 ? { ...b, done: [7] } : b)))).leases).toEqual([]);
    expect(direct(a, input(SQUAD.lease - 0.01, brutes)).leases.length).toBe(1);
    expect(direct(a, input(SQUAD.lease + 0.01, brutes)).leases).toEqual([]);
  });

  it('a squad of one is free and holds every token it can use', () => {
    const s = direct(initSquad(), input(0, [{ n: 21, at: [0, 10], melee: true, ranged: true }]));
    expect(ordersOf(s).get(id(21))).toEqual({ role: 'free', tokens: ['melee', 'ranged'], goal: null, target: null });
  });
});

describe('the director: roles', () => {
  const mixed: Spec[] = [...brutes.slice(0, 2), { n: 31, at: [5, 18], ranged: true }, { n: 32, at: [-5, 18], ranged: true }];

  it('holds ranged demons with no goal while they know where the hero is', () => {
    const s = direct(initSquad(), input(0, mixed));
    expect([role(s, 31), role(s, 32)]).toEqual(['hold', 'hold']);
    expect([31, 32].map((n) => ordersOf(s).get(id(n))!.goal)).toEqual([null, null]);
    expect(holding(s, 'ranged')).toEqual([31, 32]);
  });

  it('gives a ranged demon that has not seen him the last sighting to search', () => {
    const s = direct(initSquad(), input(0, [mixed[0]!, { ...mixed[2]!, sees: false }, mixed[3]!]));
    expect(ordersOf(s).get(id(31))!.goal).toEqual({ at: [0, 0] });
    expect(ordersOf(s).get(id(32))!.goal).toBeNull();
  });

  it('changes roles only on the beat, with a role event for each change', () => {
    const a = direct(initSquad(), input(0, brutes));
    expect(squadEvents(a).filter((e) => e.kind === 'role').map((e) => e.actor as number).sort()).toEqual([11, 12, 13, 14]);
    const moved = brutes.map((b) => (b.n === 14 ? { ...b, at: [0, 1] as Vec2 } : b));
    const b = direct(a, input(SQUAD.beat / 2, moved));
    expect([role(b, 14), squadEvents(b)]).toEqual(['free', []]);
    const c = direct(b, input(SQUAD.beat, moved));
    expect(role(c, 14)).toBe('pressure');
    expect(squadEvents(c)).toContainEqual({ kind: 'role', actor: id(14), role: 'pressure' });
  });
});

describe('the director: the flank', () => {
  const squadOf: Spec[] = [{ n: 11, at: [0, 6], melee: true }, { n: 12, at: [3, 9], melee: true }, { n: 13, at: [7, 10], melee: true }, { n: 31, at: [5, 18], ranged: true }];
  const flankEvents = (states: readonly SquadState[]) => states.flatMap((s, k) => squadEvents(s).filter((e) => e.kind === 'flank').map((e) => ({ ...e, t: k / 60 })));
  const bearing = (at: Vec2, hero: Vec2, facing: Radians) => Math.abs(Math.atan2(Math.sin(Math.atan2(at[0] - hero[0], at[1] - hero[1]) - facing), Math.cos(Math.atan2(at[0] - hero[0], at[1] - hero[1]) - facing)));

  it('after the hero has stood still for SQUAD.flankAfter, sends one flanker to a point beside or behind him, once', () => {
    const states = run(initSquad(), 0, SQUAD.flankAfter + 2, () => squadOf);
    const flanks = flankEvents(states);
    expect(flanks.length).toBe(1);
    const f = flanks[0]!;
    expect(f.t).toBeGreaterThanOrEqual(SQUAD.flankAfter);
    expect(f.t).toBeLessThan(SQUAD.flankAfter + SQUAD.beat + 1e-6);
    expect(bearing(f.at, [0, 0], 0)).toBeGreaterThanOrEqual(Math.PI / 3);
    expect(ordersOf(states.at(-1)!).get(f.actor)).toMatchObject({ role: 'flank', goal: { at: f.at } });
  });

  it('never sends the melee demon nearest him', () => {
    const flanks = flankEvents(run(initSquad(), 0, 8, () => squadOf));
    expect(flanks.map((f) => f.actor)).not.toContain(id(11));
  });

  it('sends a ranged demon to stand off at 8 m and a melee-only one in to 3.5 m', () => {
    const ranged = flankEvents(run(initSquad(), 0, 5, () => [squadOf[0]!, squadOf[3]!]))[0]!;
    expect(Math.hypot(...ranged.at)).toBeCloseTo(8, 6);
    const melee = flankEvents(run(initSquad(), 0, 5, () => squadOf.slice(0, 3)))[0]!;
    expect(Math.hypot(...melee.at)).toBeCloseTo(3.5, 6);
  });

  it('sends two flankers to different points for a squad of five', () => {
    const five: Spec[] = [...squadOf, { n: 32, at: [-5, 16], ranged: true }];
    const flanks = flankEvents(run(initSquad(), 0, 6, () => five));
    expect(flanks.length).toBe(2);
    expect(flanks[0]!.at).not.toEqual(flanks[1]!.at);
  });

  it('never flanks a hero who keeps moving and has nobody on him', () => {
    const away: Spec[] = [{ n: 11, at: [0, 12], melee: true }, { n: 12, at: [3, 14], melee: true }, { n: 31, at: [5, 18], ranged: true }];
    const states = run(initSquad(), 0, 10, () => away, () => ({ speed: 4 }));
    expect(flankEvents(states)).toEqual([]);
    expect(states.every((s) => [...ordersOf(s).values()].every((o) => o.role !== 'flank'))).toBe(true);
  });

  it('flanks a hero who is moving but has a melee demon on him', () => {
    const states = run(initSquad(), 0, SQUAD.flankAfter + 2, () => squadOf.map((m) => (m.n === 11 ? { ...m, at: [0, 3] as Vec2 } : m)), () => ({ speed: 4 }));
    expect(flankEvents(states).length).toBe(1);
  });

  it('turns the flanker toward his new side while he stays pinned, and calls it back on the first beat after he moves off', () => {
    let s = run(initSquad(), 0, SQUAD.flankAfter + 1, () => squadOf).at(-1)!;
    const flanker = [...ordersOf(s)].find(([, o]) => o.role === 'flank')![0];
    const before = ordersOf(s).get(flanker)!.goal!.at;
    s = run(s, SQUAD.flankAfter + 1 + 1 / 60, SQUAD.flankAfter + 2.5, () => squadOf, () => ({ facing: Math.PI / 2 })).at(-1)!;
    expect(ordersOf(s).get(flanker)!.goal!.at).not.toEqual(before);
    const out = run(s, SQUAD.flankAfter + 2.5 + 1 / 60, SQUAD.flankAfter + 2.5 + SQUAD.beat + 0.05, () => squadOf, () => ({ speed: 4, facing: Math.PI / 2 })).at(-1)!;
    expect(role(out, flanker as number)).not.toBe('flank');
  });
});
