import { describe, expect, it } from 'vitest';
import gym from '../../src/stages/50-gym';
import laxmanHero from '../../src/heroes/laxman';
import ramHero from '../../src/heroes/ram';
import sword from '../../src/foes/sword';
import brute from '../../src/foes/brute';
import laxmanKit from '../../src/heroes/laxman-combat';
import ramKit from '../../src/heroes/ram-combat';
import { defineStage, type StageDef } from '../../src/sim/stage';
import { defineEncounter } from '../../src/sim/combat/encounter';
import { kitOf, type CategoryDef } from '../../src/sim/combat/foe';
import { initAct, stepAct, type ActOut, type Kit } from '../../src/sim/combat/moves';
import { resolve, type Projectile, type ResolveIn, type Ward } from '../../src/sim/combat/resolve';
import type { HeroDef } from '../../src/sim/hero';
import type { ActorId, Body, Intent, Vitals } from '../../src/sim/combat/actor';
import { DT, standing } from './duel';
import { play } from './game';

/** The lunge, the Lakshman Rekha, the finisher and the last demon (DESIGN_LAXMAN section 1). */
const RAM = 1 as ActorId, LAX = 2 as ActorId, FOE = 100 as ActorId, FOE2 = 101 as ActorId;
const lk = laxmanKit as unknown as Kit<string>, rk = ramKit as unknown as Kit<string>;
const body = (pos: Body['pos'], facing = 0): Body => ({ pos, vel: [0, 0, 0], facing, facingVel: 0, grounded: true });
const up = (health: number, poise = 100): Vitals => ({ health, poise, lastHit: -10, state: { kind: 'up' } });
const still: Intent<string> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: null };
const OPEN = { addActor() {}, removeActor() {}, moveActor: () => ({ pos: [0, 0, 0] as const, grounded: true, normal: [0, 1, 0] as const }), addStatic() {}, ray: () => null, sweep: () => null };
type A = ResolveIn['actors'][number];
const actor = (id: ActorId, faction: A['faction'], kit: Kit<string>, b: Body, vitals: Vitals, act: ActOut<string>, intent: Intent<string> = still): A => ({ id, faction, body: b, vitals, act, kit, intent, shielded: false });
const idle = (kit: Kit<string>): ActOut<string> => stepAct(initAct<string>(), { kit, intent: still, incoming: [], vitals: up(kit.vitals.health), body: body([0, 0, 0]), dt: { body: DT, upper: DT }, time: 0, tick: 0, target: null, landed: [] });
function liveOf(kit: Kit<string>, move: string, id: ActorId, target: { pos: Body['pos'] } | null = null): ActOut<string> {
  let s = initAct<string>();
  for (let tick = 0; tick < 200; tick += 1) {
    const out = stepAct(s, { kit, intent: { ...still, want: tick === 0 ? move : null }, incoming: [], vitals: up(kit.vitals.health), body: body([0, 0, 0]), dt: { body: DT, upper: DT }, time: tick * DT, tick, target: target === null ? null : { pos: target.pos, vel: [0, 0, 0] }, landed: [] });
    if (out.live.length > 0) return { ...out, live: out.live.map((l) => ({ ...l, ref: { ...l.ref, actor: id } })) };
    s = out.state;
  }
  throw new Error(`${move} never went live`);
}
const step = (time: number, actors: readonly A[], o: Partial<ResolveIn> = {}) => resolve({ time, dt: DT, actors, hurtboxes: actors.flatMap((a) => standing(a.id, a.body.pos)), projectiles: [], space: OPEN, bone: () => [0, 0, 0], last: null, controlled: RAM, wards: [], ...o });

/** A sword demon that never attacks or dodges: a target for his powers. */
const dummy = (health = 160): CategoryDef<string> => ({ ...sword, vitals: { ...sword.vitals, health }, dodge: { ...sword.dodge, chance: 0 }, attacks: sword.attacks.map((a) => ({ ...a, range: [0, 0] as const })) } as unknown as CategoryDef<string>);
const alone = (h: HeroDef<string>): HeroDef<string> => ({ file: h.file, clips: h.clips, kit: h.kit, brain: h.brain });
function field(heroes: StageDef['heroes'], spawns: readonly { category: CategoryDef<string>; at: readonly [number, number]; yaw?: number }[]): StageDef {
  const { arena: _, ...open } = gym;
  return defineStage({ ...open, heroes, mechanics: [], scatter: [], spawn: { at: [0, 0], yaw: 0 }, encounter: defineEncounter({ waves: [{ name: 'w', trigger: { kind: 'start' }, spawns: spawns.map((s) => ({ ...s, yaw: s.yaw ?? Math.PI })) }], checkpoints: [] }) });
}

describe('the lunge', () => {
  it('strikes the first demon on its line and stops at it', async () => {
    const p = await play(field([alone(laxmanHero)], [{ category: dummy(), at: [0, 6] }, { category: dummy(), at: [0, 9] }]));
    p.run(20);
    p.tap('special1');
    p.run(60);
    const hits = p.frames.flatMap((f) => f.events.filter((e) => e.kind === 'hit' && e.hit.by.move === 'lunge').map((e) => (e.kind === 'hit' ? e.hit.to : null)));
    expect(new Set(hits)).toEqual(new Set([FOE]));
    const lax = p.cur().actors.find((a) => a.id === 1)!.pos, first = p.cur().actors.find((a) => a.id === FOE)!.pos;
    expect(first[2] - lax[2]).toBeGreaterThan(0);
    expect(first[2] - lax[2]).toBeLessThan(2.4);
  });
});

describe('the Lakshman Rekha', () => {
  const rekha = liveOf(lk, 'rekha', LAX);
  const cast = (ram: Vitals) => step(5, [actor(RAM, 'ayodhya', rk, body([4, 0, 2]), ram, idle(rk)), actor(LAX, 'ayodhya', lk, body([0, 0, 0]), up(130), rekha)]);

  it('cast by Laxman, it rings Ram where he stands; with Ram down, it rings Laxman', () => {
    const w = cast(up(100)).wards;
    expect(w.map((x) => [x.around, x.at, x.radius, x.height, x.until])).toEqual([[RAM, [4, 2], 3.5, 3, 13]]);
    expect(cast({ ...up(0), state: { kind: 'down', at: 0, revive: 0 } }).wards[0]!.around).toBe(LAX);
  });

  const ward: Ward = { ...cast(up(100)).wards[0]!, at: [0, 0] };
  const laxIdle = actor(LAX, 'ayodhya', lk, body([6, 0, 0]), up(130), idle(lk));
  it('strikes a sword demon inside it at most once in 0.8 s, staggering it outward', () => {
    let w = [ward];
    const struck: number[] = [];
    for (let t = 5; t < 7; t += DT) {
      const r = step(t, [laxIdle, actor(FOE, 'rakshasa', kitOf(sword), body([1.5, 0, 0]), up(500, 999), idle(kitOf(sword)))], { wards: w });
      for (const h of r.hits) if (h.to === FOE) {
        struck.push(+t.toFixed(3));
        expect(h.reaction).toBe('stagger');
        expect(h.dir[0]).toBeCloseTo(1, 6);
      }
      w = [...r.wards];
    }
    expect(struck.length).toBe(3);
    expect(struck[1]! - struck[0]!).toBeGreaterThanOrEqual(0.8 - 1e-6);
  });

  it('lets a charging brute through, and a volley falling in over its top, but burns an aimed shot at its wall', () => {
    const charge = liveOf(kitOf(brute), 'charge', FOE);
    expect(charge.armour).toBeLessThan(1);
    expect(step(5, [laxIdle, actor(FOE, 'rakshasa', kitOf(brute), body([1, 0, 0]), up(420, 140), charge)], { wards: [ward] }).hits).toEqual([]);
    const shot = (pos: Body['pos'], vel: Body['pos']): Projectile => ({ id: 77, owner: FOE2, faction: 'rakshasa', spec: { kind: 'arrow', speed: 30, gravity: 0, radius: 0.05, life: 3, pierce: 0 }, hit: { shape: { kind: 'missile', bone: 'hand_L', aim: 'direct', projectile: { kind: 'arrow', speed: 30, gravity: 0, radius: 0.05, life: 3, pierce: 0 } }, live: 'any', damage: 10, poise: 10, reaction: 'flinch', push: 1 }, part: 0, ref: { actor: FOE2, move: 'aimedShot', instance: 5 }, pos, vel, age: 0, struck: [], guide: null });
    const archer = actor(FOE2, 'rakshasa', kitOf(sword), body([20, 0, 0]), up(100), idle(kitOf(sword)));
    const aimed = step(5, [laxIdle, archer], { wards: [ward], projectiles: [shot([3.6, 1.4, 0], [-30, 0, 0])] });
    expect(aimed.impacts.map((i) => [i.into, +i.at[0].toFixed(2)])).toEqual([[null, 3.5]]);
    const lobbed = step(5, [laxIdle, archer], { wards: [ward], projectiles: [shot([3.6, 4, 0], [-30, 0, 0])] });
    expect(lobbed.impacts).toEqual([]);
    expect(lobbed.projectiles).toHaveLength(1);
  });
});

describe('the finisher and the last demon', () => {
  it('a controlled Laxman ends the last demon with the finisher, under the melee kill cam and its hold at the cut', async () => {
    const p = await play(field([alone(laxmanHero)], [{ category: dummy(60), at: [0, 1.9] }]));
    const seen = { finish: false, killcam: 0, hold: 0, finisherKill: false, struckDown: false };
    let presses = 0;
    p.run(60 * 8, (i) => {
      const f = p.cur();
      if (f.tick < 0) return;
      if (f.hud.label.hero === 'laxman' && f.hud.label.fire === 'finish') seen.finish = true;
      if (i % 12 === 0 && presses < 30 && f.focus.mode !== 'killcam') { p.tap('fire'); presses += 1; }
      if (f.focus.mode === 'killcam' && Math.abs(f.focus.scale - 0.35) < 1e-6) seen.killcam += 1;
      if (f.focus.mode === 'killcam' && Math.abs(f.focus.scale - 0.06) < 1e-6) seen.hold += 1;
      for (const e of f.events) {
        if (e.kind === 'kill' && e.finisher) seen.finisherKill = true;
        if (e.kind === 'hit' && e.hit.to === FOE && e.hit.lethal && !e.hit.by.move.startsWith('finisher')) seen.struckDown = true;
      }
    });
    expect(seen.struckDown, 'no strike but the finisher kills the last demon').toBe(false);
    expect(seen.finish, 'Fire reads Finish').toBe(true);
    expect(seen.killcam, 'the melee kill cam at 0.35').toBeGreaterThan(10);
    expect(seen.hold, 'the hold at 0.06 as the cut lands').toBeGreaterThan(5);
    expect(seen.finisherKill).toBe(true);
  });

  it("an AI Laxman's killing blow on the last demon leaves it at 1 health, staggered", () => {
    const strike = liveOf(lk, 'strike1', LAX);
    const r = step(5, [
      actor(RAM, 'ayodhya', rk, body([5, 0, 0]), up(100), idle(rk)),
      { ...actor(LAX, 'ayodhya', lk, body([0, 0, -1.2]), up(130), strike), ai: { deals: 0.8, takes: 0.5 } },
      actor(FOE, 'rakshasa', kitOf(sword), body([0, 0, 0]), up(5, 999), idle(kitOf(sword))),
    ], { last: FOE });
    const h = r.hits.find((x) => x.to === FOE)!;
    expect([h.lethal, h.reaction, r.vitals.get(FOE)!.health]).toEqual([false, 'stagger', 1]);
  });
});
