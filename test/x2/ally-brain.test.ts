import { describe, expect, it } from 'vitest';
import { createAllyRam } from '../../src/sim/combat/ally-ram';
import { createAllyLaxman } from '../../src/sim/combat/ally-laxman';
import { BROTHERS } from '../../src/sim/combat/brothers';
import { initAct, type GuardClass } from '../../src/sim/combat/moves';
import { NO_ORDERS, type ActorId, type AllyBrainCtx, type FoeView } from '../../src/sim/combat/actor';
import type { Vec3 } from '../../src/sim/math';

const DT = 1 / 60;
const RAM = 1 as ActorId;
const LAX = 2 as ActorId;
const body = (pos: Vec3) => ({ pos, vel: [0, 0, 0] as Vec3, facing: 0, facingVel: 0, grounded: true });
const UP = { health: 100, poise: 100, lastHit: -Infinity, state: { kind: 'up' } } as const;
const open = { ray: () => null, sweep: () => null };

type Attack = NonNullable<FoeView['attack']>;
function foe(id: number, pos: Vec3, over: Partial<FoeView> = {}): FoeView {
  return { id: id as ActorId, file: 'rk_sword', pos, vel: [0, 0, 0], facing: 0, melee: true, ranged: false, health: 1, broken: false, last: false, target: null, attack: null, ...over };
}
const attack = (over: Partial<Attack> = {}): Attack => ({ move: 'slash', instance: 1, target: LAX, liveIn: 0.5, doneIn: 0.8, guard: 'parry' as GuardClass, reach: 2.5, ...over });

interface Scene {
  self: ActorId;
  me: Vec3;
  brother: ActorId;
  bro: Vec3;
  foes: FoeView[];
  time: number;
  since: number;
  act: AllyBrainCtx['act'];
  parried: ActorId | null;
  seed: number;
  space: AllyBrainCtx['space'];
  wards: AllyBrainCtx['wards'];
}
function ctxOf(s: Scene): AllyBrainCtx {
  return {
    self: s.self,
    body: body(s.me),
    vitals: UP,
    act: s.act,
    last: null,
    percept: { hostiles: [], threats: [] },
    orders: NO_ORDERS,
    time: s.time,
    brother: { id: s.brother, body: body(s.bro), vitals: UP, act: initAct() },
    foes: s.foes,
    wards: s.wards,
    parried: s.parried,
    space: s.space,
    seed: s.seed,
    since: s.since,
  };
}
const ramScene = (over: Partial<Scene> = {}): Scene => ({ self: RAM, me: [0, 0, 0], brother: LAX, bro: [2, 0, 0], foes: [], time: 10, since: 10, act: initAct(), parried: null, seed: 5, space: open, wards: [], ...over });
const laxScene = (over: Partial<Scene> = {}): Scene => ({ self: LAX, me: [3, 0, 0], brother: RAM, bro: [0, 0, 0], foes: [], time: 10, since: 10, act: initAct(), parried: null, seed: 5, space: open, wards: [], ...over });
const running = (move: string, t: number) => ({ move, t, instance: 1, dir: [0, 0] as [number, number], struck: [] });

describe('BROTHERS', () => {
  it('scales the weaker AI brother', () => {
    expect(BROTHERS.rama).toEqual({ deals: 0.7, takes: 0.5 });
    expect(BROTHERS.laxman).toEqual({ deals: 0.8, takes: 0.5 });
  });
});

describe('Ram as an ally', () => {
  const demon = (d: number) => foe(10, [d, 0, 0]);
  const atRange = (d: number) => createAllyRam().decide(ctxOf(ramScene({ foes: [demon(d)] })));

  it('backs away at a walk nearer than 9 m, holds inside the band, runs toward beyond 15 m', () => {
    const back = atRange(7);
    expect(back.move.dir[0]).toBeCloseTo(-1);
    expect(back.move.speed).toBeCloseTo(1.7);
    expect(atRange(12).move.speed).toBe(0);
    const closer = atRange(18);
    expect(closer.move.dir[0]).toBeCloseTo(1);
    expect(closer.move.speed).toBeGreaterThan(1.7);
  });

  it('runs back to Laxman beyond 16 m of him', () => {
    const out = createAllyRam().decide(ctxOf(ramScene({ bro: [-20, 0, 0], foes: [demon(12)] })));
    expect(out.move.dir[0]).toBeCloseTo(-1);
    expect(out.move.speed).toBeGreaterThan(1.7);
  });

  it('rolls away inside 6 m unless the roll is cooling down', () => {
    const rolled = atRange(4);
    expect(rolled.want).toBe('roll');
    expect(rolled.move.dir[0]).toBeCloseTo(-1);
    const cooling = createAllyRam().decide(ctxOf(ramScene({ foes: [demon(4)], act: { ...initAct(), ready: { roll: 11 } } })));
    expect(cooling.want).not.toBe('roll');
  });

  it('scores a demon attacking Laxman 4 m nearer', () => {
    const pick = (d: number) => createAllyRam().decide(ctxOf(ramScene({ foes: [foe(10, [10, 0, 0]), foe(11, [0, 0, d], { attack: attack({ target: LAX }) })] }))).target;
    expect(pick(13.5)).toBe(11);
    expect(pick(14.5)).toBe(10);
  });

  it('skips a demon with no clear ray', () => {
    const wall = { ray: (_a: Vec3, to: Vec3) => (to[0] === 10 ? 0.5 : null), sweep: () => null };
    const out = createAllyRam().decide(ctxOf(ramScene({ space: wall, foes: [foe(10, [10, 0, 0]), foe(11, [0, 0, 13])] })));
    expect(out.target).toBe(11);
    expect(out.aim).toEqual([0, 1.2, 13]);
  });

  it('shoots in a cycle: draw, a 0.3 s hold at full draw, release', () => {
    const brain = createAllyRam();
    const first = brain.decide(ctxOf(ramScene({ foes: [demon(12)] })));
    expect(first.want).toBe('draw');
    expect(first.holding).toBe(true);
    let releaseAt = -1;
    let heldTo = -1;
    for (let i = 0; i < 90; i++) {
      const t = i * DT;
      const out = brain.decide(ctxOf(ramScene({ time: 10 + t, foes: [demon(12)], act: { ...initAct(), upper: running('draw', t) } })));
      if (out.holding) heldTo = t;
      if (out.want === 'release') {
        releaseAt = t;
        // Still held as he looses: a draw let go ends in the act step before the release can cut it.
        expect(out.holding).toBe(true);
        break;
      }
    }
    expect(releaseAt - 0.46).toBeCloseTo(0.3, 1);
    expect(heldTo).toBe(releaseAt);
  });

  it('quick-draws when cornered within 6 m and staffs within 2.2 m', () => {
    const wall = { ray: (from: Vec3, to: Vec3) => (to[0] < from[0] ? 0.5 : null), sweep: () => null };
    const noRoll = { ...initAct(), ready: { roll: 99 } };
    expect(createAllyRam().decide(ctxOf(ramScene({ space: wall, foes: [demon(5)], act: noRoll }))).want).toBe('quickDraw');
    expect(createAllyRam().decide(ctxOf(ramScene({ foes: [demon(1.8)], act: noRoll }))).want).toBe('staff');
  });

  it('rolls across an attack aimed at him, about 0.7 of the time, once per attack', () => {
    let rolls = 0;
    for (let i = 0; i < 100; i++) {
      const brain = createAllyRam();
      const swing = foe(10, [2.8, 0, 0], { attack: attack({ target: RAM, liveIn: 0.25, doneIn: 0.5 }) });
      const gap = foe(10, [12, 0, 0]);
      brain.decide(ctxOf(ramScene({ foes: [gap], seed: i })));
      const out = brain.decide(ctxOf(ramScene({ foes: [swing], seed: i, time: 10.02 })));
      if (out.want === 'roll') {
        rolls++;
        expect(Math.abs(out.move.dir[1])).toBeGreaterThan(0.9);
      }
    }
    expect(rolls).toBeGreaterThan(55);
    expect(rolls).toBeLessThan(85);
  });

  it('keeps 0.8 m inside a rekha around him', () => {
    const ward = { id: 1, owner: LAX, until: 20, at: [0, 0] as [number, number], radius: 3.5 } as unknown as AllyBrainCtx['wards'][number];
    const out = createAllyRam().decide(ctxOf(ramScene({ me: [2.5, 0, 0], wards: [ward], foes: [demon(6)] })));
    expect(out.move.dir[0]).toBeLessThan(0);
    expect(out.want).not.toBe('roll');
  });

  it('asks for no new move for 0.3 s after taking over, and lets a draw drop', () => {
    const brain = createAllyRam();
    const mid = brain.decide(ctxOf(ramScene({ since: 0.1, foes: [demon(12)], act: { ...initAct(), upper: running('draw', 0.2) } })));
    expect(mid.want).toBeNull();
    expect(mid.holding).toBe(false);
    brain.decide(ctxOf(ramScene({ since: 4, foes: [demon(12)] })));
    const reset = brain.decide(ctxOf(ramScene({ since: 0, foes: [demon(12)] })));
    expect([reset.want, reset.holding]).toEqual([null, false]);
    expect(brain.decide(ctxOf(ramScene({ since: 0.31, foes: [demon(12)] }))).want).toBe('draw');
  });
});

describe('Laxman as an ally', () => {
  it('runs to 1.4 m from a demon on its line to Ram', () => {
    const swing = foe(10, [6, 0, 0], { target: RAM });
    const out = createAllyLaxman().decide(ctxOf(laxScene({ me: [3, 0, 2], foes: [swing] })));
    const goal: Vec3 = [4.6, 0, 0];
    const to = [goal[0] - 3, goal[2] - 2];
    const l = Math.hypot(to[0]!, to[1]!);
    expect(out.move.dir[0]).toBeCloseTo(to[0]! / l);
    expect(out.move.dir[1]).toBeCloseTo(to[1]! / l);
    expect(out.target).toBe(10);
    const there = createAllyLaxman().decide(ctxOf(laxScene({ me: goal, foes: [swing] })));
    expect(there.move.speed).toBe(0);
  });

  it('meets the demon soonest to reach Ram first', () => {
    const far = foe(10, [7.5, 0, 0], { target: RAM });
    const near = foe(11, [0, 0, 4], { target: RAM });
    expect(createAllyLaxman().decide(ctxOf(laxScene({ foes: [far, near] }))).target).toBe(11);
  });

  it('stands 3.5 m from Ram on the demons side when out of the band', () => {
    const out = createAllyLaxman().decide(ctxOf(laxScene({ me: [-6, 0, 0], foes: [foe(10, [20, 0, 0])] })));
    expect(out.move.dir[0]).toBeCloseTo(1);
    expect(out.want).toBeNull();
  });

  /** One brain meets many attacks, one after another with a gap between, so each is its own instance. */
  const meet = (guard: GuardClass, n: number) => {
    const brain = createAllyLaxman();
    let time = 10;
    const tick = (f: FoeView) => brain.decide(ctxOf(laxScene({ foes: [f], time: (time += DT), seed: 9 })));
    const presses: ({ want: string | null; liveIn: number } | null)[] = [];
    for (let i = 0; i < n; i++) {
      tick(foe(20, [5, 0, 0]));
      let press: { want: string | null; liveIn: number } | null = null;
      for (let liveIn = 0.7; liveIn > -0.1; liveIn -= DT) {
        const out = tick(foe(20, [5, 0, 0], { attack: attack({ guard, instance: i + 1, liveIn, doneIn: liveIn + 0.3 }) }));
        if (press === null && out.want !== null && out.want !== 'strike1') press = { want: out.want, liveIn };
      }
      presses.push(press);
    }
    return presses;
  };

  it('parries about 0.6 of parry-class attacks and blocks the rest, by when he presses Aim', () => {
    let early = 0;
    for (const press of meet('parry', 100) as { want: string; liveIn: number }[]) {
      expect(press.want).toBe('guard');
      if (press.liveIn <= 0.16) {
        early++;
        expect(press.liveIn).toBeGreaterThan(0.16 - DT - 1e-9);
      } else {
        expect(press.liveIn).toBeLessThanOrEqual(0.4 + 1e-9);
        expect(press.liveIn).toBeGreaterThan(0.4 - DT - 1e-9);
      }
    }
    expect(early).toBeGreaterThanOrEqual(50);
    expect(early).toBeLessThanOrEqual(70);
  });

  it('evades about 0.75 of block-class attacks and never guards them', () => {
    let evaded = 0;
    for (const press of meet('block', 100)) {
      if (press !== null) {
        expect(press.want).toBe('evade');
        evaded++;
      }
    }
    expect(evaded).toBeGreaterThan(65);
    expect(evaded).toBeLessThan(85);
  });

  it('holds Aim until the attack is done plus 0.1 s', () => {
    const brain = createAllyLaxman();
    const doneAt = 10 + 0.5;
    let pressed: number | null = null;
    let lastHeld = -1;
    for (let i = 0; i < 90; i++) {
      const time = 10 + i * DT;
      const doneIn = doneAt - time;
      const f = foe(20, [5, 0, 0], { attack: doneIn >= 0 ? attack({ liveIn: Math.max(doneIn - 0.3, 0), doneIn }) : null });
      const act = pressed === null ? initAct() : { ...initAct(), upper: running('guard', time - pressed) };
      const out = brain.decide(ctxOf(laxScene({ foes: [f], time, seed: 3, act })));
      if (pressed === null && out.want === 'guard') pressed = time;
      if (out.holding) lastHeld = time;
    }
    expect(pressed).not.toBeNull();
    expect(lastHeld).toBeGreaterThan(doneAt + 0.1 - 2 * DT);
    expect(lastHeld).toBeLessThanOrEqual(doneAt + 0.1 + 1e-9);
  });

  it('ripostes at once when a parry is set', () => {
    const f = foe(20, [4.5, 0, 0]);
    const out = createAllyLaxman().decide(ctxOf(laxScene({ foes: [f], parried: f.id })));
    expect(out.want).toBe('riposte');
    expect(out.holding).toBe(false);
  });

  it('finishes a broken demon within 2 m, but never the last demon', () => {
    const broken = (last: boolean) => foe(20, [4.5, 0, 0], { broken: true, last });
    expect(createAllyLaxman().decide(ctxOf(laxScene({ foes: [broken(false)] }))).want).toBe('finisher');
    expect(createAllyLaxman().decide(ctxOf(laxScene({ foes: [broken(true)] }))).want).not.toBe('finisher');
  });

  it('raises the rekha for two melee demons at Ram, and lunges at an archer shooting him', () => {
    const two = [foe(20, [4, 0, 0], { target: RAM }), foe(21, [0, 0, 4], { target: RAM })];
    expect(createAllyLaxman().decide(ctxOf(laxScene({ foes: two }))).want).toBe('rekha');
    const archer = foe(22, [0, 0, 7], { melee: false, ranged: true, attack: attack({ target: RAM, guard: 'block', liveIn: 0.6 }) });
    expect(createAllyLaxman().decide(ctxOf(laxScene({ foes: [archer] }))).want).toBe('lunge');
  });

  it('chains strike1 to strike3, pauses 0.35 s, and closes every second chain with strike4', () => {
    const brain = createAllyLaxman();
    const d = foe(20, [4.4, 0, 0], { target: RAM });
    const at = (time: number, move: string | null) => brain.decide(ctxOf(laxScene({ me: [3, 0, 0], foes: [d], time, act: move === null ? initAct() : { ...initAct(), body: running(move, 0.1) } }))).want;
    expect(at(10, null)).toBe('strike1');
    expect(at(10.1, 'strike1')).toBe('strike2');
    expect(at(10.2, 'strike2')).toBe('strike3');
    expect(at(10.3, 'strike3')).toBeNull();
    expect(at(10.5, null)).toBeNull();
    expect(at(10.8, null)).toBeNull();
    expect(at(10.86, null)).toBe('strike1');
    expect(at(10.9, 'strike1')).toBe('strike2');
    expect(at(11, 'strike2')).toBe('strike3');
    expect(at(11.1, 'strike3')).toBe('strike4');
  });

  it('asks for nothing for 0.3 s after taking over, and drops a held guard', () => {
    const brain = createAllyLaxman();
    const swing = foe(20, [5, 0, 0], { attack: attack({ liveIn: 0.1, doneIn: 0.3 }) });
    const quiet = brain.decide(ctxOf(laxScene({ foes: [swing], since: 0.1, act: { ...initAct(), upper: running('guard', 0.1) } })));
    expect([quiet.want, quiet.holding]).toEqual([null, false]);
    const idle = foe(21, [4.5, 0, 0]);
    brain.decide(ctxOf(laxScene({ foes: [idle], since: 3 })));
    const swung = brain.decide(ctxOf(laxScene({ foes: [foe(21, [4.5, 0, 0], { attack: attack({ liveIn: 0.1, doneIn: 0.3 }) })], since: 0 })));
    expect([swung.want, swung.holding]).toEqual([null, false]);
  });
});
