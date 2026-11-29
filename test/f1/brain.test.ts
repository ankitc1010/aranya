import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import type { BrainCtx, Known, Orders } from '../../src/sim/combat/actor';
import { decideFoe } from '../../src/sim/combat/foe';
import { initAct, type ActState } from '../../src/sim/combat/moves';
import type { CategoryDef } from '../../src/sim/combat/foe';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import { body, boxSpace, cid, coverMap, id, point, wall } from './fixtures';

const HERO = id(1);
const space = boxSpace([wall([0, 9], [3, 1, 0.4])]);
const cover = coverMap([point(4, [0, 10], 0, 'low'), point(5, [8, 0], 0, 'high')], space);

const hero = (at: Vec2, o: Partial<Known> = {}): Known => ({ id: HERO, pos: [at[0], 0, at[1]], visible: true, seen: 0, stance: 'stand', covered: false, ...o });

function ctx(def: CategoryDef<string>, o: { hero?: Known | null; orders?: Partial<Orders>; act?: Partial<ActState<string>>; at?: Vec2; time?: number; health?: number } = {}): BrainCtx {
  const known = o.hero === undefined ? hero([0, 2]) : o.hero;
  return {
    self: id(2),
    body: body(o.at ?? [0, 0]),
    vitals: { health: o.health ?? def.vitals.health, poise: def.vitals.poise, lastHit: -10, state: { kind: 'up' } },
    act: { ...initAct<string>(), ...o.act },
    last: null,
    cover,
    percept: { hostiles: known ? [known] : [], threats: [] },
    orders: { role: 'pressure', tokens: ['melee', 'ranged'], goal: null, ...o.orders },
    time: o.time ?? 20,
  };
}
const want = (def: CategoryDef<string>, c: BrainCtx) => decideFoe(def, c).want;

describe('decideFoe: which attack', () => {
  it('a brute in reach with the melee token swings, at the hero it targets', () => {
    const i = decideFoe(brute, ctx(brute));
    expect([i.want, i.target]).toEqual(['slam', HERO]);
    expect(i.aim).toEqual([0, 1.2, 2]);
  });

  it('only attacks in whose band the hero stands: the charge from afar, the grab up close', () => {
    expect(want(brute, ctx(brute, { hero: hero([0, 9]) }))).toBe('charge');
    expect(want(brute, ctx(brute, { hero: hero([0, 0.7]) }))).toBe('grab');
  });

  it('without the melee token a brute can only stamp, which needs none', () => {
    expect(want(brute, ctx(brute, { orders: { tokens: [] } }))).toBe('stamp');
    expect(want(brute, ctx(brute, { orders: { tokens: [] }, act: { ready: { stamp: 30 } } }))).toBeNull();
  });

  it('skips an attack still cooling down, and prefers the one it has not used for longest', () => {
    expect(want(brute, ctx(brute, { act: { ready: { slam: 21 } } }))).toBe('sweep');
    expect(want(brute, ctx(brute, { act: { ready: { slam: 19.5, sweep: 5, stamp: 5 } } }))).toBe('sweep');
  });

  it('starts nothing while a body move runs, nor in the breather after its last attack', () => {
    expect(want(brute, ctx(brute, { act: { body: { move: 'stagger', t: 0.1, instance: 3, dir: [0, 1], struck: [] } } }))).toBeNull();
    const justDone = { ready: { sweep: 20 - 1.3 + 3 } };
    expect(want(brute, ctx(brute, { act: justDone }))).toBeNull();
    expect(want(brute, ctx(brute, { act: justDone, time: 20.6 }))).toBe('slam');
  });

  it('an archer looses while it strafes: the shot is wanted and the legs keep moving', () => {
    const i = decideFoe(archer, ctx(archer, { hero: hero([0, 15]), orders: { role: 'free', tokens: ['ranged'] } }));
    expect(['aimedShot', 'fireArrow', 'volley', 'pinShot']).toContain(i.want);
    expect(Math.hypot(...i.move.dir)).toBeCloseTo(1, 6);
  });

  it('against a covered hero an archer picks a shot that beats cover, never the plain aimed shot', () => {
    const covered = hero([0, 15], { covered: true });
    for (const role of ['hold', 'suppress', 'free'] as const) {
      const w = want(archer, ctx(archer, { hero: covered, orders: { role, tokens: ['ranged'] } }));
      expect([role, ['volley', 'pinShot'].includes(w ?? '')]).toEqual([role, true]);
    }
  });

  it('with the hero out of sight it can still lob at where he was a moment ago, and nothing else', () => {
    expect(want(archer, ctx(archer, { hero: hero([0, 15], { visible: false, seen: 1 }), orders: { tokens: ['ranged'] } }))).toBe('volley');
    expect(want(archer, ctx(archer, { hero: hero([0, 15], { visible: false, seen: 3 }), orders: { tokens: ['ranged'] } }))).toBeNull();
  });

  it('a dead demon does nothing', () => {
    const c = ctx(brute);
    expect(decideFoe(brute, { ...c, vitals: { ...c.vitals, state: { kind: 'dead', at: 1 } } })).toEqual({ move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: null });
  });
});

describe('decideFoe: where it goes', () => {
  const away = (def: CategoryDef<string>, c: BrainCtx) => {
    const i = decideFoe(def, c);
    const [x, z] = [c.percept.hostiles[0]!.pos[0] - c.body.pos[0], c.percept.hostiles[0]!.pos[2] - c.body.pos[2]];
    return -(i.move.dir[0] * x + i.move.dir[1] * z) / Math.hypot(x, z);
  };

  it('a pressing brute closes on a far hero at a sprint, and a brute without a token waits outside his spacing', () => {
    const far = decideFoe(brute, ctx(brute, { hero: hero([0, 20]) }));
    expect([far.move.stance, far.move.dir]).toEqual(['sprint', [0, 1]]);
    expect(away(brute, ctx(brute, { hero: hero([0, 3]), orders: { role: 'free', tokens: [] }, act: { ready: { stamp: 30 } } }))).toBeGreaterThan(0.9);
  });

  it('an archer the hero has closed on backs away to bow range', () => {
    expect(away(archer, ctx(archer, { hero: hero([0, 4]), orders: { role: 'free', tokens: [] }, act: { ready: { kick: 30 } } }))).toBeGreaterThan(0.9);
  });

  it('a holder runs to its cover, then crouches still behind a low one', () => {
    const go = decideFoe(archer, ctx(archer, { hero: hero([0, 25]), orders: { role: 'hold', tokens: [], goal: { at: [0, 10], cover: cid(4) } } }));
    expect(go.move.dir).toEqual([0, 1]);
    const there = decideFoe(archer, ctx(archer, { at: [0, 10], hero: hero([0, 25]), orders: { role: 'hold', tokens: [], goal: { at: [0, 10], cover: cid(4) } } }));
    expect([there.move.speed, there.move.stance]).toEqual([0, 'crouch']);
  });

  it('a flanker sprints for its goal without facing the hero, and curves round him instead of passing close', () => {
    const orders = { role: 'flank' as const, tokens: [], goal: { at: [8, 6] as Vec2, cover: cid(5) } };
    const open = decideFoe(brute, ctx(brute, { at: [-8, 6], hero: hero([0, 12]), orders }));
    expect([open.move.stance, open.aim, open.move.dir]).toEqual(['sprint', null, [1, 0]]);
    const close = decideFoe(brute, ctx(brute, { at: [-1, 10], hero: hero([0, 12]), orders }));
    expect(close.move.dir[1]).toBeLessThan(-0.2);
  });

  it('is pure: the same context gives the same intent', () => {
    const c = ctx(archer, { hero: hero([3, 14]), orders: { role: 'hold', tokens: ['ranged'] } });
    expect(decideFoe(archer, c)).toEqual(decideFoe(archer, c));
  });
});
