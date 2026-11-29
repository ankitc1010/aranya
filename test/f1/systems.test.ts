import { describe, expect, it } from 'vitest';
import type { ActorId, Percept } from '../../src/sim/combat/actor';
import { defineEncounter, initEncounter, type EncounterState } from '../../src/sim/combat/encounter';
import { kitOf } from '../../src/sim/combat/foe';
import { stepFoes, type FoesIn } from '../../src/sim/combat/foe-systems';
import { initAct, type ActState } from '../../src/sim/combat/moves';
import { initSquad, SQUAD, type SquadState } from '../../src/sim/combat/squad';
import brute from '../../src/foes/brute';
import { body, boxSpace, coverMap, id } from './fixtures';

const HERO = id(1);
const def = defineEncounter({ waves: [{ name: 'pair', trigger: { kind: 'start' }, spawns: [{ category: brute, at: [-2, 8] }, { category: brute, at: [2, 8] }] }], checkpoints: [] });
const space = boxSpace([]);
const cover = coverMap([], space);
const up = { health: 100, poise: 100, lastHit: -10, state: { kind: 'up' } } as const;
const heroActor = { id: HERO, faction: 'ayodhya' as const, body: body([0, 0]), vitals: up, act: initAct<string>(), kit: kitOf(brute), height: 1.8, stance: 'stand' as const };
const demon = (n: number, x: number, act: ActState<string> = initAct()) => ({ id: id(n), faction: 'rakshasa' as const, body: body([x, 8], Math.PI), vitals: up, act, kit: kitOf(brute), height: 1.9, stance: 'stand' as const });

function input(o: { time: number; actors: FoesIn['actors']; squad?: SquadState; encounter?: EncounterState; percepts?: ReadonlyMap<ActorId, Percept>; heroDied?: boolean }): FoesIn {
  return { time: o.time, tick: Math.round(o.time * 60), hero: HERO, actors: o.actors, projectiles: [], started: [], cover, space, percepts: o.percepts ?? new Map(), squad: o.squad ?? initSquad(), encounter: { def, state: o.encounter ?? initEncounter(def) }, heroDied: o.heroDied ?? false };
}

describe('stepFoes: the demon systems in one call', () => {
  it('spawns the first wave, then perceives and directs the demons once the world has placed them', () => {
    const first = stepFoes(input({ time: 0, actors: [heroActor] }));
    expect(first.encounter!.spawn.map((s) => s.spec.id as number)).toEqual([100, 101]);
    expect(first.events).toEqual([{ kind: 'wave', name: 'pair' }]);
    const placed = [heroActor, demon(100, -2), demon(101, 2)];
    const second = stepFoes(input({ time: 1 / 60, actors: placed, squad: first.squad, encounter: first.encounter!.state }));
    expect(second.percepts.get(id(100))!.hostiles.map((k) => k.id)).toEqual([HERO]);
    expect([...second.orders.values()].map((o) => [o.role, o.tokens])).toEqual([['free', ['melee']], ['free', ['melee']]]);
    const beat = stepFoes(input({ time: SQUAD.beat, actors: placed, squad: second.squad, encounter: second.encounter!.state, percepts: second.percepts }));
    expect(beat.events.filter((e) => e.kind === 'role').map((e) => e.kind === 'role' && e.role)).toEqual(['pressure', 'pressure']);
  });

  it('leases a token while an attack runs and returns it the tick the attack is over', () => {
    const swinging: ActState<string> = { ...initAct(), body: { move: 'slam', t: 0.1, instance: 4, dir: [0, -1], struck: [] } };
    const enc = stepFoes(input({ time: 0, actors: [heroActor] })).encounter!.state;
    const a = stepFoes(input({ time: 0.1, actors: [heroActor, demon(100, -2, swinging), demon(101, 2)], encounter: enc }));
    expect(a.squad.leases.map((l) => [l.holder, l.instance, l.kind])).toEqual([[id(100), 4, 'melee']]);
    const b = stepFoes(input({ time: 0.2, actors: [heroActor, demon(100, -2), demon(101, 2)], squad: a.squad, encounter: a.encounter!.state }));
    expect(b.squad.leases).toEqual([]);
  });

  it('counts a dead demon toward the encounter and leaves it out of perception and the squad', () => {
    const enc = stepFoes(input({ time: 0, actors: [heroActor] })).encounter!.state;
    const corpse = { ...demon(100, -2), vitals: { ...up, state: { kind: 'dead', at: 0.5 } as const } };
    const out = stepFoes(input({ time: 0.6, actors: [heroActor, corpse, demon(101, 2)], encounter: enc }));
    expect(out.encounter!.state.alive.map(Number)).toEqual([101]);
    expect([out.percepts.has(id(100)), out.orders.has(id(100))]).toEqual([false, false]);
  });

  it('rewinds the encounter and despawns every demon when the hero dies', () => {
    const enc = stepFoes(input({ time: 0, actors: [heroActor] })).encounter!.state;
    const out = stepFoes(input({ time: 5, actors: [heroActor, demon(100, -2), demon(101, 2)], encounter: enc, heroDied: true }));
    expect(out.encounter!.despawn.map(Number).sort()).toEqual([100, 101]);
    expect(out.encounter!.state.alive).toEqual([]);
  });
});
