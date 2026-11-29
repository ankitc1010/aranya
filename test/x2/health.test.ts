import { describe, expect, it } from 'vitest';
import gym from '../../src/stages/50-gym';
import ramHero from '../../src/heroes/ram';
import laxmanHero from '../../src/heroes/laxman';
import sword from '../../src/foes/sword';
import ramKit from '../../src/heroes/ram-combat';
import laxmanKit from '../../src/heroes/laxman-combat';
import { defineStage, type StageDef } from '../../src/sim/stage';
import { defineEncounter } from '../../src/sim/combat/encounter';
import { kitOf } from '../../src/sim/combat/foe';
import { initAct, stepAct, type ActOut, type Kit } from '../../src/sim/combat/moves';
import { resolve, type ResolveIn } from '../../src/sim/combat/resolve';
import type { HeroDef } from '../../src/sim/hero';
import type { ActorId, Body, Intent, Vitals } from '../../src/sim/combat/actor';
import type { WorldFrame } from '../../src/sim/combat/world';
import { DT, standing } from './duel';
import { play } from './game';

/** Each brother's health, going down, the revive and death (DESIGN_LAXMAN section 5). */
const RAM = 1 as ActorId, LAX = 2 as ActorId, FOE = 100 as ActorId;
/** In the losing fight Laxman is the first hero, actor 1, and Ram actor 2. */
const FIRST = 1 as ActorId, SECOND = 2 as ActorId;
const lk = laxmanKit as unknown as Kit<string>, rk = ramKit as unknown as Kit<string>;
const { lastStand: _, ...noStand } = lk;
const body = (pos: Body['pos'], vel: Body['vel'] = [0, 0, 0]): Body => ({ pos, vel, facing: 0, facingVel: 0, grounded: true });
const up = (health: number, poise = 100): Vitals => ({ health, poise, lastHit: -10, state: { kind: 'up' } });
const still: Intent<string> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: null };
const OPEN = { addActor() {}, removeActor() {}, moveActor: () => ({ pos: [0, 0, 0] as const, grounded: true, normal: [0, 1, 0] as const }), addStatic() {}, ray: () => null, sweep: () => null };

/** One running move's ActOut, stepped from its start to the tick its first hit goes live. */
function liveOf(kit: Kit<string>, move: string, id: ActorId): ActOut<string> {
  let s = initAct<string>();
  for (let tick = 0; tick < 200; tick += 1) {
    const out = stepAct(s, { kit, intent: { ...still, want: tick === 0 ? move : null }, incoming: [], vitals: up(kit.vitals.health), body: body([0, 0, 0]), dt: { body: DT, upper: DT }, time: tick * DT, tick, target: null, landed: [] });
    if (out.live.length > 0) return { ...out, live: out.live.map((l) => ({ ...l, ref: { ...l.ref, actor: id } })) };
    s = out.state;
  }
  throw new Error(`${move} never went live`);
}
const idle = (kit: Kit<string>, vitals: Vitals): ActOut<string> => stepAct(initAct<string>(), { kit, intent: still, incoming: [], vitals, body: body([0, 0, 0]), dt: { body: DT, upper: DT }, time: 0, tick: 0, target: null, landed: [] });

type A = ResolveIn['actors'][number];
const actor = (id: ActorId, faction: A['faction'], kit: Kit<string>, b: Body, vitals: Vitals, act: ActOut<string>, intent: Intent<string> = still): A => ({ id, faction, body: b, vitals, act, kit, intent, shielded: false });
const step = (time: number, actors: readonly A[]) => resolve({ time, dt: DT, actors, hurtboxes: actors.flatMap((a) => standing(a.id, a.body.pos)), projectiles: [], space: OPEN, bone: () => [0, 0, 0], last: null, controlled: RAM, wards: [] });

describe('down and the revive', () => {
  const swordKit = kitOf(sword);
  const slash = liveOf(swordKit, 'slash', FOE);

  it('the AI Laxman at zero goes down while Ram is up, and dies with Ram down', () => {
    const lax = (v: Vitals) => actor(LAX, 'ayodhya', noStand, { ...body([0, 0, 1.6]), facing: 0 }, v, idle(lk, v));
    const foe = actor(FOE, 'rakshasa', swordKit, body([0, 0, 0]), up(160, 60), slash, { ...still, target: LAX });
    const ramUp = actor(RAM, 'ayodhya', rk, body([5, 0, 0]), up(100, 60), idle(rk, up(100, 60)));
    expect(step(5, [ramUp, lax(up(1)), foe]).vitals.get(LAX)!.state).toEqual({ kind: 'down', at: 5, revive: 0 });
    const ramDown: A = { ...ramUp, vitals: { ...up(0), state: { kind: 'down', at: 1, revive: 0 } } };
    expect(step(5, [ramDown, lax(up(1)), foe]).vitals.get(LAX)!.state.kind).toBe('dead');
  });

  it('Ram standing within 1.6 m for 2.5 s revives him at 40%; walking away at 1.0 s leaves it draining', () => {
    const down: Vitals = { ...up(0), state: { kind: 'down', at: 0, revive: 0 } };
    const lax = (v: Vitals) => actor(LAX, 'ayodhya', lk, body([0, 0, 0]), v, idle(lk, v));
    const ram = (pos: Body['pos'], vel: Body['vel'] = [0, 0, 0]) => actor(RAM, 'ayodhya', rk, body(pos, vel), up(100, 60), idle(rk, up(100, 60)));
    let v = down, t = 0, upAt = -1;
    for (; t < 3 && upAt < 0; t += DT) {
      v = step(t, [ram([1.2, 0, 0]), lax(v)]).vitals.get(LAX)!;
      if (v.state.kind === 'up') upAt = t;
    }
    expect(upAt).toBeGreaterThan(2.45);
    expect(upAt).toBeLessThan(2.55);
    expect(v.health).toBeCloseTo(130 * 0.4, 6);
    expect(v.poise).toBe(100);
    v = down;
    for (t = 0; t < 1; t += DT) v = step(t, [ram([1.2, 0, 0]), lax(v)]).vitals.get(LAX)!;
    const at1 = v.state.kind === 'down' ? v.state.revive : -1;
    expect(at1).toBeCloseTo(0.4, 1);
    for (let k = 0; k < 30; k += 1) v = step(t + k * DT, [ram([4, 0, 0], [1.2, 0, 0]), lax(v)]).vitals.get(LAX)!;
    expect(v.state.kind === 'down' ? v.state.revive : -1).toBeCloseTo(at1 - 0.25, 2);
    for (let k = 0; k < 30; k += 1) v = step(t + k * DT, [ram([1, 0, 0], [3, 0, 0]), lax(v)]).vitals.get(LAX)!;
    expect(v.state.kind === 'down' ? v.state.revive : -1, 'running past him does not revive').toBeLessThan(at1 - 0.25);
  });

  it('a controlled Laxman in his last stand is saved by Ram killing the demon that downed him', () => {
    const staff = liveOf(rk, 'staff', RAM);
    const ls: Vitals = { ...up(0), state: { kind: 'lastStand', by: FOE, until: 99 } };
    const r = step(5, [
      actor(RAM, 'ayodhya', rk, { ...body([0, 0, -1.2]), facing: 0 }, up(100, 60), staff),
      actor(LAX, 'ayodhya', lk, body([3, 0, 0]), ls, idle(lk, ls)),
      actor(FOE, 'rakshasa', swordKit, body([0, 0, 0]), up(1, 60), idle(swordKit, up(1, 60))),
    ]);
    expect(r.hits.some((h) => h.to === FOE && h.lethal)).toBe(true);
    expect(r.vitals.get(LAX)!.state.kind).toBe('up');
    expect(r.vitals.get(LAX)!.health).toBeCloseTo(130 * 0.35, 6);
  });

  it('with no last stand allowed, the controlled brother at zero goes down while his brother is up', () => {
    const lax = actor(LAX, 'ayodhya', noStand, body([0, 0, 1.6]), up(1), idle(lk, up(1)));
    const foe = actor(FOE, 'rakshasa', swordKit, body([0, 0, 0]), up(160, 60), slash, { ...still, target: LAX });
    const ram = actor(RAM, 'ayodhya', rk, body([5, 0, 0]), up(100, 60), idle(rk, up(100, 60)));
    expect(step(5, [ram, lax, foe]).vitals.get(LAX)!.state.kind).toBe('down');
  });
});

describe('two brothers in a losing fight', () => {
  it('the player plays the brother standing when his goes down; both down, both respawn at the spawn at full health', async () => {
    const frail = (h: HeroDef<string>): HeroDef<string> => ({ ...h, kit: { ...h.kit, vitals: { ...h.kit.vitals, health: 8 } } });
    const still = (h: HeroDef<string>): HeroDef<string> => ({ file: h.file, clips: h.clips, kit: h.kit, brain: h.brain });
    const { arena: _, ...open } = gym;
    const stage: StageDef = defineStage({
      ...open, heroes: [frail(still(laxmanHero)), frail(ramHero)], mechanics: [], scatter: [], spawn: { at: [0, 0], yaw: 0 },
      encounter: defineEncounter({ waves: [{ name: 'many', trigger: { kind: 'start' }, spawns: [0, 1, 2, 3].map((k) => ({ category: sword, at: [k * 1.5 - 2.25, 4] as const })) }], checkpoints: [] }),
    });
    const p = await play(stage);
    const seen = { handed: false, down: false, bothFull: -1, hurt: false };
    p.run(60 * 40, () => {
      const f: WorldFrame = p.cur();
      if (f.tick < 0) return;
      const l = f.actors.find((a) => a.id === FIRST)!, r = f.actors.find((a) => a.id === SECOND)!;
      if (r.health < 8 || l.health < 8) seen.hurt = true;
      if (f.events.some((e) => e.kind === 'swap')) seen.handed = true;
      if ([r.move, l.move].includes('downed')) seen.down = true;
      const led = f.actors.find((a) => a.id === f.hero)!;
      if (seen.down && seen.bothFull < 0 && r.health === 8 && l.health === 8 && Math.hypot(led.pos[0], led.pos[2]) < 0.3) seen.bothFull = f.tick;
    });
    expect(seen.hurt).toBe(true);
    expect(seen.down, 'a brother went down').toBe(true);
    expect(seen.handed, 'control moved to the brother standing').toBe(true);
    expect(seen.bothFull, 'both back at the spawn at full health').toBeGreaterThan(0);
  });
});
