import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import type { ActorId, Percept } from '../../src/sim/combat/actor';
import { direct, initSquad, ordersOf, type DirectIn, type HeroIn, type SquadState } from '../../src/sim/combat/squad';

/** The director with two brothers (DESIGN_LAXMAN section 4): who attacks whom, and the per-brother token caps. */
const id = (n: number) => n as ActorId;
const RAM = id(1), LAX = id(2);
const sees: Percept = { hostiles: [RAM, LAX].map((h) => ({ id: h, pos: [0, 0, 0], visible: true, seen: 0, stance: 'stand' as const })), threats: [] };
type Spec = { n: number; at: Vec2; melee?: boolean; ranged?: boolean; asking?: { kind: 'melee' | 'ranged'; instance: number } | null };
const hero = (h: ActorId, pos: Vec2, o: Partial<HeroIn> = {}): HeroIn => ({ id: h, pos, facing: 0, speed: 0, controlled: h === RAM, up: true, ward: null, ...o });
const input = (time: number, specs: readonly Spec[], heroes: readonly HeroIn[], struck: DirectIn['struck'] = []): DirectIn => ({
  time, heroes, struck,
  squad: specs.map((s) => ({ id: id(s.n), pos: s.at, percept: sees, melee: s.melee ?? false, ranged: s.ranged ?? false, asking: s.asking ?? null, done: [] })),
});
const target = (s: SquadState, n: number) => ordersOf(s).get(id(n))?.target;
const BROTHERS = [hero(RAM, [0, 0]), hero(LAX, [0, 6])];

describe('the director with two brothers', () => {
  it('pairs each melee demon with the nearer brother, at most two to each, and sends the rest to the nearer', () => {
    const near = (n: number, at: Vec2): Spec => ({ n, at, melee: true });
    const s = direct(initSquad(), input(0, [near(11, [0, -2]), near(12, [1, -2]), near(13, [-1, -2.5]), near(14, [0, 8]), { n: 15, at: [0, 20], ranged: true }], BROTHERS));
    expect([11, 12, 13, 14].map((n) => target(s, n))).toEqual([RAM, RAM, LAX, LAX]);
    expect(ordersOf(s).get(id(13))?.role).toBe('pressure');
    expect(target(s, 15)).toBe(RAM);
  });

  it('a demon a brother struck holds its attention for him; a ranged demon goes after the brother it has aggro for', () => {
    const s = direct(initSquad(), input(0, [{ n: 11, at: [0, 1.5], melee: true }, { n: 15, at: [0, -20], ranged: true }], BROTHERS, [{ by: LAX, to: id(11) }, { by: LAX, to: id(15) }]));
    expect([target(s, 11), target(s, 15)]).toEqual([LAX, LAX]);
  });

  it('Ram inside a rekha the demon is outside costs it 8 m more', () => {
    const ringed = [hero(RAM, [0, 0], { ward: { at: [0, 0], radius: 3.5 } }), hero(LAX, [0, 9])];
    const s = direct(initSquad(), input(0, [{ n: 11, at: [0, 4], melee: true }], ringed));
    expect(target(s, 11)).toBe(LAX);
  });

  it("a brother who is down is no one's target", () => {
    const s = direct(initSquad(), input(0, [{ n: 11, at: [0, 5.5], melee: true }, { n: 15, at: [0, 20], ranged: true }], [hero(RAM, [0, 0]), hero(LAX, [0, 6], { up: false })]));
    expect([target(s, 11), target(s, 15)]).toEqual([RAM, RAM]);
  });

  it('never has more than 2 melee leases on one brother, 2 ranged on the controlled one or 1 ranged on the other', () => {
    const specs = (t: number): Spec[] => Array.from({ length: 10 }, (_, k) => {
      const melee = k < 6;
      const at: Vec2 = [Math.cos(k + t * 0.3) * (melee ? 3 : 14), 3 + Math.sin(k + t * 0.3) * (melee ? 3 : 14)];
      return { n: 20 + k, at, melee, ranged: !melee, asking: { kind: melee ? 'melee' : 'ranged', instance: 1000 * k + Math.floor(t / 0.9) } };
    });
    let s = initSquad();
    let most = { meleeRam: 0, meleeLax: 0, rangedRam: 0, rangedLax: 0 };
    for (let t = 0; t <= 20; t += 1 / 60) {
      s = direct(s, input(t, specs(t), BROTHERS));
      const n = (kind: string, to: ActorId) => s.leases.filter((l) => l.kind === kind && l.target === to).length;
      most = { meleeRam: Math.max(most.meleeRam, n('melee', RAM)), meleeLax: Math.max(most.meleeLax, n('melee', LAX)), rangedRam: Math.max(most.rangedRam, n('ranged', RAM)), rangedLax: Math.max(most.rangedLax, n('ranged', LAX)) };
    }
    expect(most.meleeRam).toBeLessThanOrEqual(2);
    expect(most.meleeLax).toBeLessThanOrEqual(2);
    expect(most.rangedRam).toBeLessThanOrEqual(2);
    expect(most.rangedLax).toBeLessThanOrEqual(1);
    expect(most.meleeRam + most.meleeLax).toBeGreaterThanOrEqual(3);
  });
});
