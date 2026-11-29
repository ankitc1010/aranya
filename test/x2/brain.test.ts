import { describe, expect, it } from 'vitest';
import kit from '../../src/heroes/laxman-combat';
import { NO_ORDERS, type ActorId, type Body, type FoeView, type HeroBrainCtx, type Intent } from '../../src/sim/combat/actor';
import { DEFAULT_SETTINGS } from '../../src/sim/combat/controls';
import { createLaxmanBrain, finisherOpen, lungeTarget, meleeTarget, type LaxmanBrain, type LaxmanMove } from '../../src/sim/combat/hero-laxman';
import { initAct, type ActState, type Running } from '../../src/sim/combat/moves';
import { DT, type Vec2, type Vec3 } from '../../src/sim/math';
import { input, type Pad } from '../hero-fixture';

/** What Laxman's brain asks for, given the player's pad and the fight around him. Behaviour only: the intents it returns. */
const SELF = 1 as ActorId;
const id = (n: number) => n as ActorId;
const BODY: Body = { pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true };
const UP = { health: 130, poise: 100, lastHit: -Infinity, state: { kind: 'up' } } as const;
const NO_SPACE = { ray: () => null, sweep: () => null };

/** A demon at (x, z): +z is straight ahead of Laxman at facing 0 and the camera at yaw 0. */
function foe(n: number, x: number, z: number, over: Partial<FoeView> = {}): FoeView {
  return { id: id(n), file: 'rk_sword', pos: [x, 0, z], vel: [0, 0, 0], facing: 0, melee: true, ranged: false, health: 1, broken: false, last: false, target: null, attack: null, ...over };
}

const running = (move: LaxmanMove, t = 0): Running<LaxmanMove> => ({ move, t, instance: 1, dir: [0, 1], struck: [] });
function actOf(body: LaxmanMove | null, t = 0, upper: LaxmanMove | null = null, ready: ActState<LaxmanMove>['ready'] = {}): ActState<LaxmanMove> {
  return { ...initAct<LaxmanMove>(), body: body === null ? null : running(body, t), upper: upper === null ? null : running(upper), ready };
}

interface World {
  readonly act?: ActState<LaxmanMove>;
  readonly foes?: readonly FoeView[];
  readonly parried?: ActorId | null;
  readonly body?: Body;
  readonly time?: number;
  readonly space?: HeroBrainCtx['space'];
}

function decide(brain: LaxmanBrain, tick: number, pad: Pad = {}, w: World = {}): Intent<LaxmanMove> {
  return brain.decide({
    self: SELF, body: w.body ?? BODY, vitals: UP, act: w.act ?? initAct<LaxmanMove>(), last: null, percept: { hostiles: [], threats: [] }, orders: NO_ORDERS, time: w.time ?? tick * DT,
    input: input(tick, pad), settings: DEFAULT_SETTINGS, view: { yaw: 0, pitch: -0.24, eye: [0, 2.6, -4.4] }, targets: [], space: w.space ?? NO_SPACE,
    foes: w.foes ?? [], parried: w.parried ?? null,
  }) as Intent<LaxmanMove>;
}

const wants = (pad: Pad, w: World = {}) => decide(createLaxmanBrain(), 0, pad, w).want;

describe('Fire', () => {
  it('a tap asks for strike1', () => {
    expect(wants({ pressed: ['fire'] })).toBe('strike1');
  });

  it('chains the strikes 1 to 2 to 3 to 4 to 1', () => {
    const next = (m: LaxmanMove) => wants({ pressed: ['fire'] }, { act: actOf(m, 0.3) });
    expect([next('strike1'), next('strike2'), next('strike3'), next('strike4')]).toEqual(['strike2', 'strike3', 'strike4', 'strike1']);
  });

  it('riposte in deflect, at the demon he parried', () => {
    const out = decide(createLaxmanBrain(), 0, { pressed: ['fire'] }, { act: actOf('deflect', 0.1), foes: [foe(7, 0, 3), foe(8, 0, 2)], parried: id(7) });
    expect(out.want).toBe('riposte');
    expect(out.target).toBe(7);
  });

  it('a broken demon at 1.8 m ahead labels Fire "finish", becomes the target and takes Fire', () => {
    const brain = createLaxmanBrain();
    const w = { foes: [foe(7, 0, 1.8, { broken: true }), foe(8, 0, 1.2)] };
    const out = decide(brain, 0, { pressed: ['fire'] }, w);
    expect(out.want).toBe('finisher');
    expect(out.target).toBe(7);
    expect(brain.look.label).toMatchObject({ fire: 'finish' });
  });

  it('a broken demon too far, or behind him, is no finisher', () => {
    const brain = createLaxmanBrain();
    expect(decide(brain, 0, { pressed: ['fire'] }, { foes: [foe(7, 0, 2.5, { broken: true })] }).want).toBe('strike1');
    expect(decide(brain, 1, { pressed: ['fire'] }, { foes: [foe(7, 0, -1.5, { broken: true })] }).want).toBe('strike1');
    expect(brain.look.label).toMatchObject({ fire: 'strike' });
  });

  it('evadeStrike while the evade runs, slideSweep while the slide runs', () => {
    expect(wants({ pressed: ['fire'] }, { act: actOf('evade', 0.15) })).toBe('evadeStrike');
    expect(wants({ pressed: ['fire'] }, { act: actOf('slide', 0.3) })).toBe('slideSweep');
  });

  it('labels Fire "counter" while deflect runs', () => {
    const brain = createLaxmanBrain();
    decide(brain, 0, {}, { act: actOf('deflect', 0.1) });
    expect(brain.look.label).toMatchObject({ fire: 'counter' });
  });

  it('held 0.2 s through strike1 asks for charge, and not before', () => {
    const brain = createLaxmanBrain();
    const asked: (LaxmanMove | null)[] = [];
    for (let tick = 0; tick <= 14; tick += 1) {
      const t = tick * DT;
      asked.push(decide(brain, tick, tick === 0 ? { pressed: ['fire'] } : { held: ['fire'] }, { act: actOf('strike1', Math.min(t, 0.43)) }).want);
    }
    expect(asked[0]).toBe('strike2');
    expect(asked.slice(1, 12)).toEqual(Array(11).fill(null));
    expect(asked[12]).toBe('charge');
    expect(asked[13]).toBe('charge');
  });

  it('a tap that is let go before 0.2 s never charges', () => {
    const brain = createLaxmanBrain();
    decide(brain, 0, { pressed: ['fire'] }, { act: actOf('strike1') });
    for (let tick = 1; tick < 30; tick += 1) expect(decide(brain, tick, tick < 6 ? { held: ['fire'] } : {}, { act: actOf('strike1', 0.3) }).want).toBeNull();
  });

  it('up in full asks for heavyFull, and again on the next tick while it has not started', () => {
    const brain = createLaxmanBrain();
    const full = { act: actOf('charge', 0.8) };
    expect(decide(brain, 0, {}, full).want).toBe('heavyFull');
    expect(decide(brain, 1, {}, full).want).toBe('heavyFull');
  });

  it('up before full asks for heavy', () => {
    expect(wants({}, { act: actOf('charge', 0.5) })).toBe('heavy');
  });

  it('held Fire keeps the charge', () => {
    expect(wants({ held: ['fire'] }, { act: actOf('charge', 0.8) })).toBeNull();
  });
});

describe('Aim', () => {
  it('a press asks for guard when it is off cooldown', () => {
    const brain = createLaxmanBrain();
    expect(decide(brain, 0, { pressed: ['aim'] }).want).toBe('guard');
    expect(brain.look.label).toMatchObject({ parry: true });
  });

  it('a press inside guard\'s cooldown asks for block, and the parry glint goes out', () => {
    const brain = createLaxmanBrain();
    const w = { act: actOf(null, 0, null, { guard: 0.2 }), time: 0.1 };
    expect(decide(brain, 0, { pressed: ['aim'] }, w).want).toBe('block');
    expect(brain.look.label).toMatchObject({ parry: false });
    expect(decide(brain, 1, { pressed: ['aim'] }, { ...w, time: 0.2 }).want).toBe('guard');
  });

  it('held with neither guard nor block running asks for block, and `holding` is Aim held', () => {
    const out = decide(createLaxmanBrain(), 0, { held: ['aim'] });
    expect(out.want).toBe('block');
    expect(out.holding).toBe(true);
    expect(decide(createLaxmanBrain(), 0, {}).holding).toBe(false);
  });

  it('held while guard or block runs asks for nothing', () => {
    expect(wants({ held: ['aim'] }, { act: actOf(null, 0, 'guard') })).toBeNull();
    expect(wants({ held: ['aim'] }, { act: actOf(null, 0, 'block') })).toBeNull();
  });

  it('while guarding, aims at the target\'s chest and walks no faster than 1.8 m/s', () => {
    const out = decide(createLaxmanBrain(), 0, { stick: [0, 1], sprint: 'locked', held: ['aim'] }, { act: actOf(null, 0, 'guard'), foes: [foe(7, 1, 3)] });
    expect(out.aim).toEqual([1, 1.2, 3]);
    expect(out.move.speed).toBeCloseTo(1.8);
    const free = decide(createLaxmanBrain(), 0, { stick: [0, 1] }, { foes: [foe(7, 1, 3)] });
    expect(free.aim).toBeNull();
    expect(free.move.speed).toBeGreaterThan(1.8);
  });
});

describe('Dodge', () => {
  it('slides while sprinting', () => {
    const brain = createLaxmanBrain();
    expect(decide(brain, 0, { stick: [0, 1], sprint: 'locked', pressed: ['dodge'] }).want).toBe('slide');
    expect(brain.look.label).toMatchObject({ dodge: 'slide' });
  });

  it('evades toward the stick otherwise', () => {
    const brain = createLaxmanBrain();
    const out = decide(brain, 0, { stick: [1, 0], pressed: ['dodge'] });
    expect(out.want).toBe('evade');
    // The stick's own world direction: Ram's basis, which maps a push right to -x at camera yaw 0.
    expect(out.move.dir[0]).toBeCloseTo(-1);
    expect(out.move.dir[1]).toBeCloseTo(0);
    expect(brain.look.label).toMatchObject({ dodge: 'evade' });
  });

  it('with the stick centred evades away from his target, at speed 0', () => {
    const out = decide(createLaxmanBrain(), 0, { pressed: ['dodge'] }, { foes: [foe(7, 0, 3)] });
    expect(out.want).toBe('evade');
    expect(out.move.dir[0]).toBeCloseTo(0);
    expect(out.move.dir[1]).toBeCloseTo(-1);
    expect(out.move.speed).toBe(0);
  });

  it('with the stick centred and nothing to face, the evade has no direction of its own', () => {
    const out = decide(createLaxmanBrain(), 0, { pressed: ['dodge'] });
    expect(out.move.dir).toEqual([0, 0]);
  });
});

describe('Jump and the powers', () => {
  it('jumps in the open and leaps at an obstacle along the stick', () => {
    const brain = createLaxmanBrain();
    expect(decide(brain, 0, { stick: [0, 1], pressed: ['jump'] }).want).toBe('jump');
    // A log 0.7 m high, its face 1 m ahead: the knee sweep meets it, the rays from above read its top, the room above is clear.
    const log: HeroBrainCtx['space'] = { ray: (from) => (from[1] > 1 ? 1 - 0.7 / 1.85 : null), sweep: (from) => (from[1] < 0.5 ? 0.4 : null) };
    const out = decide(brain, 1, { stick: [0, 1], pressed: ['jump'] }, { space: log });
    expect(out.want).toBe('leap');
    expect(brain.look.label).toMatchObject({ jump: 'leap' });
  });

  it('Special 1 is the lunge and Special 2 the rekha', () => {
    expect(wants({ pressed: ['special1'] })).toBe('lunge');
    expect(wants({ pressed: ['special2'] })).toBe('rekha');
  });

  it('the lunge flies at its own target on the tick it asks, the melee target after', () => {
    const brain = createLaxmanBrain();
    const foes = [foe(7, 0, 2), foe(8, 0, 8, { ranged: true, melee: false })];
    expect(decide(brain, 0, { pressed: ['special1'] }, { foes })).toMatchObject({ want: 'lunge', target: 8 });
    expect(decide(brain, 1, {}, { foes }).target).toBe(7);
  });
});

describe('a press outranks a held verb', () => {
  it('Fire pressed over a held Aim strikes', () => {
    expect(wants({ pressed: ['fire'], held: ['aim'] })).toBe('strike1');
  });
});

describe('reset after a swap', () => {
  it('a still-held Fire starts nothing and charges nothing, while a held Aim blocks', () => {
    const brain = createLaxmanBrain();
    brain.reset();
    for (let tick = 0; tick < 20; tick += 1) expect(decide(brain, tick, { held: ['fire'] }, { act: actOf('strike1', 0.3) }).want).toBeNull();
    expect(decide(brain, 20, { held: ['fire', 'aim'] }).want).toBe('block');
  });

  it('a Fire let go and pressed again counts, and a held Fire does not release a charge it did not start', () => {
    const brain = createLaxmanBrain();
    brain.reset();
    expect(decide(brain, 0, { held: ['fire'] }, { act: actOf('charge', 0.8) }).want).toBeNull();
    decide(brain, 1, {});
    expect(decide(brain, 2, { pressed: ['fire'] }).want).toBe('strike1');
  });

  it('forgets the target it held', () => {
    const brain = createLaxmanBrain();
    const foes = [foe(7, 0, 3), foe(8, 0.5, 2.6)];
    expect(decide(brain, 0, {}, { foes }).target).toBe(8);
    const nearer = [foe(7, 0, 1.8), foe(8, 0.5, 3)];
    expect(decide(brain, 1, {}, { foes: nearer }).target).toBe(7);
    brain.reset();
    expect(decide(brain, 2, {}, { foes }).target).toBe(8);
  });
});

describe('meleeTarget', () => {
  const stick: Vec2 = [0, 0];
  it('prefers the demon along the stick over a nearer one off it', () => {
    const foes = [foe(7, 3, 0), foe(8, 0, 3.5)];
    expect(meleeTarget(foes, BODY, [1, 0], 0, null)).toBe(7);
    expect(meleeTarget(foes, BODY, [0, 1], 0, null)).toBe(8);
  });

  it('with the stick centred, reads the camera\'s forward', () => {
    const foes = [foe(7, 3, 0), foe(8, 0, 3.5)];
    expect(meleeTarget(foes, BODY, stick, 0, null)).toBe(8);
    expect(meleeTarget(foes, BODY, stick, Math.PI / 2, null)).toBe(7);
  });

  it('keeps its current target by the 1.0 bonus, and drops it past 6 m', () => {
    const foes = [foe(7, 0, 3), foe(8, 0, 2.5)];
    expect(meleeTarget(foes, BODY, stick, 0, null)).toBe(8);
    expect(meleeTarget(foes, BODY, stick, 0, id(7))).toBe(7);
    expect(meleeTarget([foe(7, 0, 6.5), foe(8, 0, 5.9)], BODY, stick, 0, id(7))).toBe(8);
  });

  it('takes the demon about to strike him', () => {
    const attack = { move: 'slash', instance: 1, target: SELF, liveIn: 0.5, doneIn: 0.8, guard: 'parry', reach: 2 } as const;
    const foes = [foe(7, 0, 3.5, { attack }), foe(8, 0, 3)];
    expect(meleeTarget(foes, BODY, stick, 0, null, SELF)).toBe(7);
    expect(meleeTarget(foes, BODY, stick, 0, null)).toBe(8);
  });

  it('has none when nothing is within 6 m', () => {
    expect(meleeTarget([foe(7, 0, 7)], BODY, stick, 0, null)).toBeNull();
  });
});

describe('lungeTarget', () => {
  const stick: Vec2 = [0, 0];
  it('prefers a ranged demon within 4 to 10.5 m and 30 degrees, 3 m nearer than its distance', () => {
    const foes = [foe(7, 0, 5), foe(8, 0, 7.5, { ranged: true })];
    expect(lungeTarget(foes, BODY, stick, 0, id(7))).toBe(8);
  });

  it('skips a demon too near, too far, or off the cone, and falls back to the melee target', () => {
    const foes = [foe(7, 0, 3), foe(8, 0, 11), foe(9, 6, 6)];
    expect(lungeTarget(foes, BODY, stick, 0, id(7))).toBe(7);
    expect(lungeTarget(foes, BODY, stick, 0, null)).toBeNull();
  });
});

describe('finisherOpen', () => {
  it('takes the nearer of two broken demons inside 2.0 m and 60 degrees of his facing', () => {
    const foes = [foe(7, 0, 1.9, { broken: true }), foe(8, 0.5, 1, { broken: true }), foe(9, 0, 0.5)];
    expect(finisherOpen(foes, BODY)).toBe(8);
  });

  it('ignores one 70 degrees off his facing', () => {
    const a = (70 * Math.PI) / 180;
    expect(finisherOpen([foe(7, Math.sin(a) * 1.5, Math.cos(a) * 1.5, { broken: true })], BODY)).toBeNull();
  });

  it('reads his facing', () => {
    expect(finisherOpen([foe(7, 1.5, 0, { broken: true })], { ...BODY, facing: Math.PI / 2 })).toBe(7);
  });
});

describe('the look', () => {
  it('shows no aim, and the ring under his melee target', () => {
    const brain = createLaxmanBrain();
    decide(brain, 0, { held: ['aim'] }, { foes: [foe(7, 0, 3)] });
    expect(brain.look.aiming).toBe(false);
    expect(brain.look.reticle).toEqual({ aiming: false, target: 7, zone: null });
  });

  it('a kit move exists for everything the brain asks for', () => {
    for (const m of ['strike1', 'strike2', 'strike3', 'strike4', 'charge', 'heavy', 'heavyFull', 'guard', 'block', 'riposte', 'finisher', 'evade', 'evadeStrike', 'slide', 'slideSweep', 'jump', 'leap', 'lunge', 'rekha'] as const) {
      expect(kit.moves[m]).toBeDefined();
    }
  });
});
