import { describe, expect, it } from 'vitest';
import ram from '../../src/heroes/ram-combat';
import { KILLCAM_LEAD, damageOf, reactionOf, resolve, type Hit, type PlacedHurtbox, type Projectile, type ResolveIn } from '../../src/sim/combat/resolve';
import type { ActorId, Body, Intent, Vitals } from '../../src/sim/combat/actor';
import { initAct, stepAct, type ActOut, type HitSpec, type Kit } from '../../src/sim/combat/moves';
import { kitOf } from '../../src/sim/combat/foe';
import sword from '../../src/foes/sword';
import type { CombatSpace } from '../../src/sim/combat/space';
import type { Vec3 } from '../../src/sim/math';

const RAM = 1 as ActorId, FOE = 2 as ActorId, FRIEND = 3 as ActorId;
const DT = 1 / 60;
const foeKit: Kit<string> = { ...ram, lastStand: undefined, vitals: { health: 100, poise: 50, regenDelay: 1, regen: 25 } } as unknown as Kit<string>;

/** A wall across z = `wallZ`, or none: the fake space's statics. */
function space(wallZ: number | null): CombatSpace {
  const cross = (from: Vec3, to: Vec3) => {
    if (wallZ === null || (from[2] - wallZ) * (to[2] - wallZ) > 0 || from[2] === to[2]) return null;
    return (wallZ - from[2]) / (to[2] - from[2]);
  };
  return { addActor() {}, removeActor() {}, moveActor: () => ({ pos: [0, 0, 0], grounded: true, normal: [0, 1, 0] }), addStatic() {}, ray: cross, sweep: cross };
}

const body = (pos: Vec3, facing = 0): Body => ({ pos, vel: [0, 0, 0], facing, facingVel: 0, grounded: true });
const up = (health = 100): Vitals => ({ health, poise: 50, lastHit: -10, state: { kind: 'up' } });
const idle = (o: Partial<ActOut<string>> = {}): ActOut<string> => ({
  state: { body: null, upper: null, buffered: null, ready: {}, nextInstance: 1 },
  want: [0, 0, 0], facing: { goal: null, halflife: 0.1 }, invulnerable: false, armour: 1, guard: null, live: [], motion: { body: { kind: 'loco', stance: 'stand', intent: { dir: [0, 0], speed: 0 }, stopDistance: 0 }, upper: null, future: [] }, events: [], ...o,
});
const intent = (aim: Vec3 | null = null): Intent<string> => ({ move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim, want: null, holding: false, target: null });

/** A standing body's hurtboxes at `at`: legs, torso, head, as the bone placement would give for Ram's kit. */
function boxes(actor: ActorId, at: Vec3): PlacedHurtbox[] {
  const p = (dy: number): Vec3 => [at[0], at[1] + dy, at[2]];
  return [
    { actor, zone: 'limb', bone: 'thigh_L', a: p(0.9), b: p(0.45), radius: 0.09 },
    { actor, zone: 'torso', bone: 'chest', a: p(1.05), b: p(1.5), radius: 0.19 },
    { actor, zone: 'head', bone: 'head', a: p(1.63), b: p(1.81), radius: 0.11 },
  ];
}

interface Setup {
  readonly ram?: Partial<{ body: Body; vitals: Vitals; act: ActOut<string>; intent: Intent<string> }>;
  readonly foe?: Partial<{ body: Body; vitals: Vitals; act: ActOut<string> }> | null;
  readonly friend?: boolean;
  readonly projectiles?: readonly Projectile[];
  readonly wall?: number | null;
  readonly time?: number;
  readonly last?: ActorId | null;
}

function world(x: Setup): ResolveIn {
  const ramBody = x.ram?.body ?? body([0, 0, 0]);
  const foeBody = x.foe?.body ?? body([0, 0, 10], Math.PI);
  const actors: ResolveIn['actors'][number][] = [
    { id: RAM, faction: 'ayodhya', body: ramBody, vitals: x.ram?.vitals ?? up(), act: x.ram?.act ?? idle(), kit: ram as unknown as Kit<string>, intent: x.ram?.intent ?? intent(), shielded: false },
  ];
  const hb = boxes(RAM, ramBody.pos);
  if (x.foe !== null) {
    actors.push({ id: FOE, faction: 'rakshasa', body: foeBody, vitals: x.foe?.vitals ?? up(), act: x.foe?.act ?? idle(), kit: foeKit, intent: intent(), shielded: false });
    hb.push(...boxes(FOE, foeBody.pos));
  }
  if (x.friend) {
    actors.push({ id: FRIEND, faction: 'ayodhya', body: body([0, 0, 1.2]), vitals: up(), act: idle(), kit: ram as unknown as Kit<string>, intent: intent(), shielded: false });
    hb.push(...boxes(FRIEND, [0, 0, 1.2]));
  }
  const byId = new Map(actors.map((a) => [a.id, a]));
  return {
    time: x.time ?? 5, dt: DT, actors, hurtboxes: hb, projectiles: x.projectiles ?? [], space: space(x.wall ?? null), last: x.last ?? null, controlled: RAM, wards: [],
    bone: (id, _role, local) => { const b = byId.get(id)!.body; return [b.pos[0] + local[0], b.pos[1] + 1.45 + local[1], b.pos[2] + local[2]]; },
  };
}

const staff = ram.moves.staff.hits![0]!;
const release = ram.moves.release.hits![0]!;
const swing = (hit: HitSpec = staff): ActOut<string> => idle({
  state: { body: null, upper: { move: 'staff', t: 0.12, instance: 41, dir: [0, 1], struck: [], speed: 0 }, buffered: null, ready: {}, nextInstance: 42 },
  live: [{ ref: { actor: -1 as ActorId, move: 'staff', instance: 41 }, hit, part: 0, first: true }],
});
const loose = (aim: Vec3) => ({
  act: idle({ live: [{ ref: { actor: -1 as ActorId, move: 'release', instance: 77 }, hit: release, part: 0, first: true }] }),
  intent: intent(aim),
});

/** Flies whatever is in the air until it lands or expires; returns every hit and the last tick's out. */
function fly(first: ResolveIn, ticks = 240) {
  let i = first, out = resolve(i);
  const hits = [...out.hits];
  for (let k = 0; k < ticks && out.projectiles.length > 0; k += 1) {
    i = { ...i, time: i.time + DT, projectiles: out.projectiles, actors: i.actors.map((a) => ({ ...a, act: idle(), vitals: out.vitals.get(a.id)! })) };
    out = resolve(i);
    hits.push(...out.hits);
  }
  return { hits, out };
}

/** Ram's quick-draw locked on the foe, aimed at `aim` (its chest by default). */
const guided = (aim: Vec3 = [0, 1.275, 10]) => ({
  act: idle({ live: [{ ref: { actor: -1 as ActorId, move: 'quickDraw', instance: 88 }, hit: ram.moves.quickDraw.hits![0]!, part: 0, first: true }] }),
  intent: { ...intent(aim), target: FOE },
});

/**
 * Flies a guided arrow tick by tick: the foe stands at `foeAt(tick)` and is in iframes on the ticks `dodging` says.
 * Returns the hits, the impacts, the dodges logged, and the arrow's path.
 */
function guide(first: ResolveIn, foeAt: (tick: number) => Vec3, dodging: (tick: number) => boolean = () => false, ticks = 240) {
  let i = first, out = resolve(i);
  const hits = [...out.hits], impacts = [...out.impacts], evaded = [...out.evaded], path: Vec3[] = out.projectiles.map((p) => p.pos);
  const finishing = [out.finishing];
  for (let k = 1; k < ticks && out.projectiles.length > 0; k += 1) {
    const at = foeAt(k);
    i = {
      ...i, time: i.time + DT, projectiles: out.projectiles,
      actors: i.actors.map((a) => ({ ...a, act: a.id === FOE ? idle({ invulnerable: dodging(k), state: { ...idle().state, body: dodging(k) ? { move: 'dodge', t: 0, instance: 5, dir: [1, 0], struck: [] } : null } }) : idle(), vitals: out.vitals.get(a.id)!, body: a.id === FOE ? body(at, Math.PI) : a.body })),
      hurtboxes: [...boxes(RAM, [0, 0, 0]), ...boxes(FOE, at)],
    };
    out = resolve(i);
    hits.push(...out.hits);
    impacts.push(...out.impacts);
    evaded.push(...out.evaded);
    finishing.push(out.finishing);
    path.push(...out.projectiles.map((p) => p.pos));
  }
  return { hits, impacts, evaded, path, finishing };
}

describe('resolve (P1)', () => {
  it('scales damage by zone and poise by armour, and escalates a reaction when poise breaks', () => {
    expect(damageOf(release, 'head', 1)).toEqual({ damage: 34 * 2.5, poise: 30 * 2.5 });
    expect(damageOf(release, 'torso', 0.2)).toEqual({ damage: 34, poise: 30 * 0.2 });
    expect(damageOf(release, 'limb', 1).poise).toBeCloseTo(30 * 0.7);
    expect(reactionOf(staff, 10)).toBe('stagger');
    expect(reactionOf(staff, 0)).toBe('knockdown');
    expect(reactionOf({ ...staff, reaction: 'flinch' }, -1)).toBe('stagger');
  });

  it('the staff arc hits a hostile in front of him once per swing, and never a friend or one behind', () => {
    const front = resolve(world({ ram: { act: swing() }, foe: { body: body([0, 0, 1.2], Math.PI) } }));
    expect(front.hits.map((h) => [h.to, h.zone])).toEqual([[FOE, 'torso']]);
    expect(front.vitals.get(FOE)!.health).toBe(100 - 18);
    const again = resolve(world({ ram: { act: { ...swing(), state: { ...swing().state, upper: { ...swing().state.upper!, struck: [{ part: 0, to: FOE }] } } } }, foe: { body: body([0, 0, 1.2]) } }));
    expect(again.hits).toEqual([]);
    expect(resolve(world({ ram: { act: swing() }, foe: { body: body([0, 0, -1.2]) } })).hits).toEqual([]);
    expect(resolve(world({ ram: { act: swing() }, foe: null, friend: true })).hits).toEqual([]);
  });

  it('the sword demon’s two-hit slash strikes one victim with both of its hits, through the act step and resolve', () => {
    const kit = kitOf(sword);
    const at = body([0, 0, 1.2], Math.PI);
    let s = initAct<string>(), landed: Hit[] = [];
    const hits: Hit[] = [];
    for (let tick = 0; tick < 90; tick += 1) {
      const time = 5 + tick * DT;
      const out = stepAct(s, {
        kit, intent: { ...intent(), want: tick === 0 ? 'slash' : null }, incoming: [], vitals: up(220), body: at,
        dt: { body: DT, upper: DT }, time, tick, target: null, landed,
      });
      const act = { ...out, live: out.live.map((l) => ({ ...l, ref: { ...l.ref, actor: FOE } })) };
      landed = resolve({ ...world({ foe: { body: at, act } }), time }).hits.filter((h) => h.by.actor === FOE);
      hits.push(...landed);
      s = out.state;
    }
    expect(hits.map((h) => [h.to, h.reaction])).toEqual([[RAM, 'flinch'], [RAM, 'stagger']]);
    expect(new Set(hits.map((h) => h.by.instance)).size).toBe(1);
  });

  it('a wall between them stops a melee hit', () => {
    expect(resolve(world({ ram: { act: swing() }, foe: { body: body([0, 0, 1.2]) }, wall: 0.6 })).hits).toEqual([]);
  });

  it('an arrow drops about 1.1 m over 40 m: aimed at the belt, it lands on the thigh, and aimed level at the bow it passes under him', () => {
    const { hits } = fly(world({ ram: loose([0, 1.6, 40]), foe: { body: body([0, 0, 40]) } }));
    expect(hits.map((h) => h.zone)).toEqual(['limb']);
    expect(hits[0]!.at[1]).toBeCloseTo(1.6 - 1.14, 1);
    expect(fly(world({ ram: loose([0, 1.45, 40]), foe: { body: body([0, 0, 40]) } })).hits).toEqual([]);
  });

  it('a headshot does 2.5 times the damage, and aiming a little high at 40 m lands it', () => {
    const { hits } = fly(world({ ram: loose([0, 1.72 + 1.14, 40]), foe: { body: body([0, 0, 40]) } }));
    expect(hits.map((h) => [h.zone, h.damage])).toEqual([['head', 34 * 2.5]]);
  });

  it('an arrow stops at a wall', () => {
    const { hits, out } = fly(world({ ram: loose([0, 1.45, 20]), foe: { body: body([0, 0, 20]) }, wall: 10 }));
    expect(hits).toEqual([]);
    expect(out.projectiles).toEqual([]);
  });

  it('a hit inside the victim’s iframes is a dodge, not a hit', () => {
    const out = resolve(world({ ram: { act: swing() }, foe: { body: body([0, 0, 1.2]), act: idle({ invulnerable: true }) } }));
    expect(out.hits).toEqual([]);
    expect(out.dodges.map((d) => d.to)).toEqual([FOE]);
  });

  it('at zero health the hero goes into a last stand; a headshot of his recovers him; the window running out kills him', () => {
    const club: HitSpec = { ...staff, damage: 500 };
    const foeSwing = idle({ live: [{ ref: { actor: -1 as ActorId, move: 'slam', instance: 9 }, hit: club, part: 0, first: true }] });
    const down = resolve(world({ foe: { body: body([0, 0, 1.2], Math.PI), act: foeSwing } }));
    const v = down.vitals.get(RAM)!;
    expect(v.state).toMatchObject({ kind: 'lastStand', by: FOE });
    expect(down.hits[0]!.lethal).toBe(true);
    const until = v.state.kind === 'lastStand' ? v.state.until : 0;
    expect(until - 5).toBeCloseTo(3.5 * 0.25);
    const saved = fly(world({ ram: { ...loose([0, 1.72 + 0.05, 5]), vitals: v }, foe: { body: body([0, 0, 5]) } }));
    expect(saved.hits.map((h) => h.zone)).toEqual(['head']);
    expect(saved.out.vitals.get(RAM)!.state.kind).toBe('up');
    const gone = resolve(world({ ram: { vitals: v }, time: until + 0.01 }));
    expect(gone.vitals.get(RAM)!.state.kind).toBe('dead');
    const demon = resolve(world({ ram: { act: { ...swing(), live: [{ ...swing().live[0]!, hit: club }] } }, foe: { body: body([0, 0, 1.2]) } }));
    expect(demon.vitals.get(FOE)!.state.kind).toBe('dead');
  });

  it('a body arrow does not break a pin shot’s windup poise when a headshot does', () => {
    // An archer drawing a pin shot: 50 poise, no armour in the windup. Ram's arrow takes 30 poise from the body, 75 from the head.
    const archer = (aim: Vec3) => fly(world({ ram: loose(aim), foe: { body: body([0, 0, 12]), vitals: { ...up(), poise: 50 } } })).hits[0]!;
    const torso = archer([0, 1.4, 12]);
    expect([torso.zone, torso.reaction]).toEqual(['torso', 'flinch']);
    const head = archer([0, 1.72 + 0.27, 12]);
    expect([head.zone, head.reaction]).toEqual(['head', 'stagger']);
  });

  it('poise breaks into a stagger, refills, and regenerates after its delay', () => {
    const out = resolve(world({ ram: { act: swing() }, foe: { body: body([0, 0, 1.2]), vitals: { ...up(), poise: 40 } } }));
    expect(out.hits[0]!.reaction).toBe('knockdown');
    expect(out.vitals.get(FOE)!.poise).toBe(50);
    const regen = resolve(world({ foe: { vitals: { ...up(), poise: 20, lastHit: 3.5 } } }));
    expect(regen.vitals.get(FOE)!.poise).toBeCloseTo(20 + 25 * DT);
    expect(resolve(world({ foe: { vitals: { ...up(), poise: 20, lastHit: 4.5 } } })).vitals.get(FOE)!.poise).toBe(20);
  });

  it('a guided arrow lands on the chest of a target that runs sideways after the loose', () => {
    const run = (k: number): Vec3 => [k * DT * 4, 0, 10];
    const { hits, impacts } = guide(world({ ram: guided(), foe: { body: body([0, 0, 10], Math.PI) } }), run);
    expect(hits.map((h) => [h.to, h.zone])).toEqual([[FOE, 'torso']]);
    expect(impacts).toHaveLength(1);
    expect(impacts[0]!.into).toEqual({ actor: FOE, bone: 'chest' });
    expect(Math.abs(impacts[0]!.at[0] - hits[0]!.at[0])).toBeLessThan(1e-9);
    expect(hits[0]!.at[0]).toBeGreaterThan(0.4);
  });

  it('aimed at the head it lands on the head, for the headshot damage', () => {
    const { hits } = guide(world({ ram: guided([0, 1.72, 10]), foe: { body: body([0, 0, 10], Math.PI) } }), () => [0, 0, 10]);
    expect(hits.map((h) => [h.zone, h.damage])).toEqual([['head', 20 * 2.5]]);
  });

  it('flies a visible arc: about 3% of its length above the straight line at its middle', () => {
    const { path } = guide(world({ ram: guided([0, 1.275, 30]), foe: { body: body([0, 0, 30], Math.PI) } }), () => [0, 0, 30]);
    const rise = Math.max(...path.map((q) => q[1] - (1.45 + ((1.275 - 1.45) * q[2]) / 30)));
    expect(rise).toBeGreaterThan(0.75);
    expect(rise).toBeLessThan(1.0);
  });

  it('a dodge breaks the lock: the arrow passes beside him, away from his dodge, and ends in the world', () => {
    const at = (k: number): Vec3 => [Math.min(k, 12) * DT * 6, 0, 10];
    const { hits, impacts, evaded, path } = guide(world({ ram: guided(), foe: { body: body([0, 0, 10], Math.PI) }, wall: 25 }), at, (k) => k >= 2 && k <= 14);
    expect(hits).toEqual([]);
    expect(evaded.map((e) => [e.to, e.by.instance])).toEqual([[FOE, 88]]);
    expect(impacts.map((x) => x.into)).toEqual([null]);
    const passing = path.reduce((a, q) => (Math.abs(q[2] - 10) < Math.abs(a[2] - 10) ? q : a));
    expect(passing[0]).toBeLessThan(-0.5);
  });

  it('an arrow whose target fell to another first ends in the body, with no hit', () => {
    const { hits, impacts } = guide(world({ ram: guided(), foe: { body: body([0, 0, 10], Math.PI), vitals: { ...up(0), state: { kind: 'dead', at: 4 } } } }), () => [0, 0, 10]);
    expect(hits).toEqual([]);
    expect(impacts.map((x) => x.into)).toEqual([{ actor: FOE, bone: 'chest' }]);
  });

  it('the kill cam predicts a guided kill a tick after the loose, and a dodge spoils it', () => {
    const lethal = world({ ram: guided(), foe: { body: body([0, 0, 10], Math.PI), vitals: up(10) }, last: FOE });
    const still = guide(lethal, () => [0, 0, 10]);
    expect(still.finishing[0]).toBeNull();
    expect(still.finishing[1]).toMatchObject({ victim: FOE });
    expect(still.finishing[1]!.eta).toBeLessThanOrEqual(KILLCAM_LEAD);
    const dodged = guide(lethal, () => [0, 0, 10], (k) => k === 1);
    expect(dodged.finishing.every((f) => f === null)).toBe(true);
  });

  it('predicts the finishing arrow on the last demon inside KILLCAM_LEAD, and not one that will not kill', () => {
    // The prediction waits a tick after the loose, for the target's chance to dodge.
    const shot = (health: number, dist: number) => {
      const loosed = world({ ram: loose([0, 1.72 + 0.02, dist]), foe: { body: body([0, 0, dist]), vitals: up(health) }, last: FOE });
      const first = resolve(loosed);
      expect(first.finishing).toBeNull();
      return resolve({ ...loosed, time: loosed.time + DT, projectiles: first.projectiles, actors: loosed.actors.map((a) => ({ ...a, act: idle() })) }).finishing;
    };
    const near = shot(30, 12);
    expect(near?.victim).toBe(FOE);
    expect(near!.eta).toBeLessThanOrEqual(KILLCAM_LEAD);
    expect(shot(300, 12)).toBeNull();
    expect(shot(30, 40)).toBeNull();
  });
});
