import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import type { ActorId } from '../../src/sim/combat/actor';
import { CORPSE, defineEncounter, encounterEvents, FIRST_FOE_ID, initEncounter, restartEncounter, stepEncounter, type EncounterOut, type EncounterState } from '../../src/sim/combat/encounter';
import { kitOf } from '../../src/sim/combat/foe';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import sword from '../../src/foes/sword';

const forest = defineEncounter({
  waves: [
    { name: 'scouts', trigger: { kind: 'start' }, spawns: [{ category: archer, at: [10, 30] }, { category: brute, at: [-4, 26], role: 'pressure', yaw: 1 }] },
    { name: 'pack', trigger: { kind: 'cleared', left: 1 }, spawns: [{ category: sword, at: [0, 30] }, { category: sword, at: [3, 30] }] },
    { name: 'chief', trigger: { kind: 'enter', at: [0, 40], radius: 6 }, spawns: [{ category: brute, at: [0, 50] }] },
    { name: 'stragglers', trigger: { kind: 'after', seconds: 5 }, spawns: [{ category: archer, at: [8, 52] }] },
  ],
  checkpoints: [{ after: 'pack', at: [2, 34], yaw: 0 }],
});

/** Steps the encounter, collecting what it said. */
function stepper() {
  let s: EncounterState = initEncounter(forest);
  const log: { t: number; out: EncounterOut }[] = [];
  return {
    step(t: number, hero: Vec2 = [0, 0], dead: readonly ActorId[] = []) {
      const out = stepEncounter(forest, s, t, hero, dead);
      s = out.state;
      log.push({ t, out });
      return out;
    },
    get state() { return s; },
    log,
  };
}
const ids = (out: EncounterOut) => out.spawn.map((x) => x.spec.id as number);

describe('the encounter', () => {
  it('spawns the start wave on its first step, as demons of each category facing the hero unless told', () => {
    const e = stepper();
    const out = e.step(0, [0, 0]);
    expect(ids(out)).toEqual([FIRST_FOE_ID, FIRST_FOE_ID + 1]);
    const [a, b] = out.spawn;
    expect([a!.spec.faction, a!.spec.file, a!.spec.kit, a!.spec.brain.kind]).toEqual(['rakshasa', 'rk_archer', kitOf(archer), 'foe']);
    expect(a!.yaw).toBeCloseTo(Math.atan2(-10, -30), 6);
    expect([b!.at, b!.yaw, b!.role]).toEqual([[-4, 26], 1, 'pressure']);
    expect(encounterEvents(out.state)).toEqual([{ kind: 'wave', name: 'scouts' }]);
  });

  it('a cleared trigger waits until the wave before is down to its count, and one wave spawns per step', () => {
    const e = stepper();
    e.step(0);
    expect(ids(e.step(1 / 60))).toEqual([]);
    const pack = e.step(2 / 60, [0, 0], [FIRST_FOE_ID as ActorId]);
    expect(ids(pack)).toEqual([FIRST_FOE_ID + 2, FIRST_FOE_ID + 3]);
    expect(ids(e.step(3 / 60))).toEqual([]);
  });

  it('reaches the checkpoint when the wave it follows is cleared, once', () => {
    const e = stepper();
    e.step(0);
    e.step(0.1, [0, 0], [FIRST_FOE_ID as ActorId]);
    expect(e.state.checkpoint).toBeNull();
    const out = e.step(0.2, [0, 0], [FIRST_FOE_ID + 2, FIRST_FOE_ID + 3] as ActorId[]);
    expect(encounterEvents(out.state)).toEqual([{ kind: 'checkpoint', name: 'pack' }]);
    expect(out.state.checkpoint).toEqual({ after: 'pack', at: [2, 34], yaw: 0 });
    expect(encounterEvents(e.step(0.3).state)).toEqual([]);
  });

  it('an enter trigger waits for the hero to cross into its circle, and an after trigger counts from the wave before', () => {
    const e = stepper();
    e.step(0);
    e.step(0.1, [0, 0], [FIRST_FOE_ID as ActorId]);
    expect(ids(e.step(5, [0, 20]))).toEqual([]);
    expect(ids(e.step(6, [0, 35]))).toEqual([FIRST_FOE_ID + 4]);
    expect(ids(e.step(10.9, [0, 35]))).toEqual([]);
    expect(ids(e.step(11, [0, 35]))).toEqual([FIRST_FOE_ID + 5]);
  });

  it('names the last demon only once the final wave is out and one is left, and is done when none are', () => {
    const e = stepper();
    e.step(0);
    e.step(0.1, [0, 0], [FIRST_FOE_ID as ActorId]);
    e.step(1, [0, 40]);
    expect(e.step(2, [0, 40], [101, 102, 103, 104] as ActorId[]).last).toBeNull();
    const out = e.step(6.5, [0, 40]);
    expect([ids(out), out.last, out.state.done]).toEqual([[105], 105, false]);
    expect(e.step(7, [0, 40], [105 as ActorId]).state.done).toBe(true);
  });

  it('despawns a body CORPSE seconds after death, whether `dead` lists it every tick or once', () => {
    for (const every of [true, false]) {
      const e = stepper();
      e.step(0);
      const despawned: number[] = [];
      for (let t = 1; t < 1 + CORPSE + 0.5; t += 1 / 60) {
        const out = e.step(t, [0, 0], every || t === 1 ? [FIRST_FOE_ID + 1] as ActorId[] : []);
        despawned.push(...out.despawn.map((x) => x as number));
      }
      expect(despawned).toEqual([FIRST_FOE_ID + 1]);
      expect(e.log.find((l) => l.out.despawn.length > 0)!.t).toBeGreaterThanOrEqual(1 + CORPSE - 1e-9);
    }
  });

  it('a restart despawns every demon and runs the waves after the checkpoint again with new ids', () => {
    const e = stepper();
    e.step(0);
    e.step(0.1, [0, 0], [FIRST_FOE_ID as ActorId]);
    e.step(0.2, [0, 0], [102, 103] as ActorId[]);
    e.step(1, [0, 40]);
    const restart = restartEncounter(forest, e.state, 3);
    expect(restart.despawn.map((x) => x as number).sort()).toEqual([100, 101, 102, 103, 104]);
    const again = stepEncounter(forest, restart.state, 3 + 1 / 60, [2, 34], []);
    expect(ids(again)).toEqual([]);
    const chief = stepEncounter(forest, again.state, 4, [0, 38], []);
    expect([ids(chief), encounterEvents(chief.state)]).toEqual([[105], [{ kind: 'wave', name: 'chief' }]]);
  });

  it('without a checkpoint a restart begins again from the first wave', () => {
    const out = restartEncounter(forest, stepEncounter(forest, initEncounter(forest), 0, [0, 0], []).state, 2);
    expect(ids(stepEncounter(forest, out.state, 2.1, [0, 0], []))).toEqual([102, 103]);
  });
});
