import { describe, expect, it } from 'vitest';
import type { Vec2, Vec3 } from '../../src/sim/math';
import type { Percept } from '../../src/sim/combat/actor';
import { direct, flankPoints, initSquad, ordersOf, SQUAD, squadEvents, type DirectIn, type SquadState } from '../../src/sim/combat/squad';
import { boxSpace, cid, coverMap, id, point, wall } from './fixtures';

const HERO = id(1);
/** The hero at the origin crouched behind a low wall on his +z side; the demons come from +z. */
const space = boxSpace([wall([0, 1.2], [4, 1, 0.4]), wall([6, 13], [1.2, 1.2, 1.2]), wall([-6, 13], [1.2, 1.2, 1.2])]);
const cover = coverMap([
  point(1, [0, 0], Math.PI, 'low', [2]),
  point(2, [1.5, 0], Math.PI, 'low', [1]),
  point(5, [6.4, 14], 0),
  point(6, [-6.4, 14], 0),
  point(7, [9, 0.5], -Math.PI / 2),
  point(8, [-9, -1], Math.PI / 2),
  point(9, [0, 16], 0),
], space);
const hero3: Vec3 = [0, 1.4, 0];

const seesHero: Percept = { hostiles: [{ id: HERO, pos: [0, 0, 0], visible: true, seen: 0, stance: 'crouch', covered: true }], threats: [] };
type Spec = { n: number; at: Vec2; melee?: boolean; ranged?: boolean; asking?: { kind: 'melee' | 'ranged'; instance: number } | null; done?: number[]; sees?: boolean };
const squad = (specs: readonly Spec[]): DirectIn['squad'] =>
  specs.map((s) => ({ id: id(s.n), pos: s.at, percept: s.sees === false ? { hostiles: [], threats: [] } : seesHero, melee: s.melee ?? false, ranged: s.ranged ?? false, asking: s.asking ?? null, done: s.done ?? [] }));
const input = (time: number, specs: readonly Spec[], covered = false, hero: Vec2 = [0, 0]): DirectIn => ({ time, hero: { id: HERO, pos: hero, covered }, squad: squad(specs), cover });

const role = (s: SquadState, n: number) => ordersOf(s).get(id(n))?.role;
const tokens = (s: SquadState, n: number) => ordersOf(s).get(id(n))?.tokens ?? [];
const holding = (s: SquadState, kind: 'melee' | 'ranged') => [...ordersOf(s)].filter(([, o]) => o.tokens.includes(kind)).map(([who]) => who as number).sort();

/** Runs the director from `from` to `to` seconds at 60 Hz with fixed specs, returning every state. */
function run(s: SquadState, from: number, to: number, specs: (t: number) => readonly Spec[], covered: (t: number) => boolean): SquadState[] {
  const out: SquadState[] = [];
  for (let t = from; t <= to + 1e-9; t += 1 / 60) out.push((s = direct(s, input(t, specs(t), covered(t)))));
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
    expect(ordersOf(s).get(id(21))).toEqual({ role: 'free', tokens: ['melee', 'ranged'], goal: null });
  });
});

describe('the director: roles', () => {
  const mixed: Spec[] = [...brutes.slice(0, 2), { n: 31, at: [5, 18], ranged: true }, { n: 32, at: [-5, 18], ranged: true }];

  it('sends ranged demons to cover that protects them from the hero, one demon to a point', () => {
    const s = direct(initSquad(), input(0, mixed));
    const goals = [31, 32].map((n) => ordersOf(s).get(id(n))!.goal!);
    expect([role(s, 31), role(s, 32)]).toEqual(['hold', 'hold']);
    expect(goals.every((g) => g.cover !== null && cover.protects(g.cover, hero3))).toBe(true);
    expect(new Set(goals.map((g) => g.cover)).size).toBe(2);
    expect(holding(s, 'ranged')).toEqual([31, 32]);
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

  it('when the hero takes cover, one ranged demon that sees him suppresses', () => {
    const s = direct(initSquad(), input(0, [...mixed.slice(0, 2), { ...mixed[2]!, sees: false }, mixed[3]!], true));
    expect([role(s, 31), role(s, 32)]).toEqual(['hold', 'suppress']);
  });
});

describe('the director: the flank', () => {
  const squadOf: Spec[] = [{ n: 11, at: [0, 6], melee: true }, { n: 12, at: [3, 9], melee: true }, { n: 13, at: [7, 10], melee: true }, { n: 31, at: [5, 18], ranged: true }];

  it('after the hero holds cover for SQUAD.flankAfter, sends one flanker to a point his cover does not protect, once', () => {
    const states = run(initSquad(), 0, SQUAD.flankAfter + 2, () => squadOf, () => true);
    const flanks = states.flatMap((s, k) => squadEvents(s).filter((e) => e.kind === 'flank').map((e) => ({ ...e, t: k / 60 })));
    expect(flanks.length).toBe(1);
    const f = flanks[0]!;
    expect(f.t).toBeGreaterThanOrEqual(SQUAD.flankAfter);
    expect(f.t).toBeLessThan(SQUAD.flankAfter + SQUAD.beat + 1e-6);
    expect(f.cover).toBe(cid(1));
    const goal = ordersOf(states.at(-1)!).get(f.actor)!.goal!;
    expect(cover.protects(cid(1), [goal.at[0], 1.5, goal.at[1]])).toBe(false);
    expect(role(states.at(-1)!, f.actor as number)).toBe('flank');
  });

  it('sends no flanker while the hero stays out of cover', () => {
    const hop = run(initSquad(), 0, 6, () => squadOf, () => false);
    expect(hop.flatMap((s) => squadEvents(s)).filter((e) => e.kind === 'flank')).toEqual([]);
  });

  it('keeps the timer while he shuffles along one wall', () => {
    let s = initSquad();
    let flanked = false;
    for (let t = 0; t <= SQUAD.flankAfter + 1; t += 1 / 60) {
      s = direct(s, input(t, squadOf, true, t < 1.5 ? [0, 0] : [1.5, 0]));
      flanked ||= squadEvents(s).some((e) => e.kind === 'flank');
    }
    expect(flanked).toBe(true);
  });

  it('calls the flanker back on the first beat after the hero leaves cover', () => {
    const pinned = run(initSquad(), 0, SQUAD.flankAfter + 1, () => squadOf, () => true).at(-1)!;
    const flanker = [...ordersOf(pinned)].find(([, o]) => o.role === 'flank')![0];
    const out = run(pinned, SQUAD.flankAfter + 1 + 1 / 60, SQUAD.flankAfter + 1 + SQUAD.beat + 0.05, () => squadOf, () => false).at(-1)!;
    expect(role(out, flanker as number)).not.toBe('flank');
  });
});

describe('flankPoints', () => {
  it('lists the points his cover does not protect him from, at least minDist away, nearest first', () => {
    expect(flankPoints(cover, cid(1), 3).map((p) => p.id as number)).toEqual([7, 8]);
    expect(flankPoints(cover, cid(1), 9.02).map((p) => p.id as number)).toEqual([8]);
    expect(flankPoints(cover, cid(99), 3)).toEqual([]);
  });

  it('every point it gives sees him, and every point it leaves out within range does not', () => {
    const out = new Set(flankPoints(cover, cid(1), 3).map((p) => p.id));
    for (const p of cover.points.filter((q) => q.id !== cid(1) && Math.hypot(q.at[0], q.at[2]) >= 3)) {
      expect([p.id, cover.protects(cid(1), [p.at[0], 1.5, p.at[2]])]).toEqual([p.id, !out.has(p.id)]);
    }
  });
});

