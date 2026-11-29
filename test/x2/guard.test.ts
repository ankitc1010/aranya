import { describe, expect, it } from 'vitest';
import laxmanKit from '../../src/heroes/laxman-combat';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';
import { kitOf, type CategoryDef } from '../../src/sim/combat/foe';
import { initAct, stepAct, type ActOut, type Kit } from '../../src/sim/combat/moves';
import { guardClassOf, resolve } from '../../src/sim/combat/resolve';
import type { Intent, Vitals } from '../../src/sim/combat/actor';
import { DT, FOE, LAX, duel, firstLanding, standing } from './duel';

/**
 * The guard on Laxman's real kit against the twenty demon attacks: each one's class by DESIGN_LAXMAN section 1, and
 * what it does to a guard raised as its blow arrives, in a two-actor duel stepped as the world steps it.
 */
const TABLE = {
  brute: { charge: 'parry', slam: 'block', sweep: 'block', stamp: 'block', grab: 'none' },
  archer: { kick: 'parry', aimedShot: 'block', volley: 'block', fireArrow: 'block', pinShot: 'none' },
  spear: { thrust: 'parry', lunge: 'parry', sweep: 'parry', throw: 'block', vaultStrike: 'block' },
  sword: { slash: 'parry', stab: 'parry', cleave: 'parry', spin: 'block', leap: 'none' },
} as const;
const CATEGORIES: Record<keyof typeof TABLE, CategoryDef<string>> = { brute, archer, spear, sword };
const kit = laxmanKit as unknown as Kit<string>;

/** The nearest distance, from its range's near end, at which the attack lands on a Laxman who does not guard. */
function reachFor(c: CategoryDef<string>, attack: string): number {
  const a = c.attacks.find((x) => x.id === attack)!;
  for (let d = Math.max(0.7, a.range[0]); d <= a.range[1] + 1; d += 0.2) if (firstLanding(duel({ category: c, attack, d, press: null, ticks: 300 }))) return d;
  throw new Error(`${c.id}.${attack} never lands`);
}

describe('the guard against every demon attack', () => {
  for (const [cat, attacks] of Object.entries(TABLE)) {
    const c = CATEGORIES[cat as keyof typeof TABLE];
    for (const [attack, cls] of Object.entries(attacks)) {
      it(`${cat}.${attack} is ${cls}`, () => {
        const a = c.attacks.find((x) => x.id === attack)!;
        expect(a.hits.map((h) => guardClassOf(a.telegraph, { ...h, live: 'any' }))).toContain(cls);
        const missile = a.hits[0].shape.kind === 'missile';
        // A shot from the middle of its range: at its nearest a lob falls in from above, which the next case shows.
        const d = missile ? (a.range[0] + a.range[1]) / 2 : reachFor(c, attack);
        const open = firstLanding(duel({ category: c, attack, d, press: null, ticks: 300 }))!;
        const run = duel({ category: c, attack, d, press: missile ? 0 : open.tick - 3, ticks: 300 });
        const met = firstLanding(run)!;
        const next = run[met.tick + 1]!;
        if (cls === 'parry') {
          expect(run[met.tick]!.parries.map((p) => p.to)).toEqual([FOE]);
          expect(run.some((t) => t.hits.some((h) => h.to === LAX))).toBe(false);
          expect(next.lax.state.body?.move).toBe('deflect');
          expect(next.foe.state.body?.move).toBe('stagger');
        } else if (cls === 'block') {
          expect(met.hit.guarded).toBe('block');
          expect(met.hit.damage).toBeCloseTo(a.hits[0].damage * 0.2, 6);
          expect(next.lax.state.body?.move).toBe('guardHit');
        } else {
          expect(met.hit.guarded).toBeUndefined();
          expect(met.hit.damage).toBeCloseTo(open.hit.damage, 6);
        }
      });
    }
  }

  it('a volley lobbed from its nearest, 8 m, falls in from above and lands through the guard', () => {
    const met = firstLanding(duel({ category: archer, attack: 'volley', d: 8, press: 0, ticks: 300 }))!;
    expect(met.hit.guarded).toBeUndefined();
  });

  it('raised 0.25 s early, the guard blocks a sword slash instead of parrying it', () => {
    const d = reachFor(sword, 'slash');
    const open = firstLanding(duel({ category: sword, attack: 'slash', d, press: null }))!;
    const met = firstLanding(duel({ category: sword, attack: 'slash', d, press: open.tick - 15 }))!;
    expect(met.hit?.guarded).toBe('block');
  });

  it('a slash from directly behind him lands in full', () => {
    const d = reachFor(sword, 'slash');
    const open = firstLanding(duel({ category: sword, attack: 'slash', d, press: null, behind: true }))!;
    const met = firstLanding(duel({ category: sword, attack: 'slash', d, press: open.tick - 3, behind: true }))!;
    expect(met.hit.guarded).toBeUndefined();
    expect(met.hit.damage).toBeCloseTo(open.hit.damage, 6);
  });
});

describe('the guard breaks, and two outcomes on one tick', () => {
  const guardUp = (): ActOut<string> => {
    let s = initAct<string>();
    let out: ActOut<string> | null = null;
    for (let tick = 0; tick < 20; tick += 1) {
      const intent: Intent<string> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: [0, 1.2, 0], want: tick === 0 ? 'guard' : null, holding: true, target: FOE };
      out = stepAct(s, { kit, intent, incoming: [], vitals: { health: 130, poise: 100, lastHit: -10, state: { kind: 'up' } }, body: { pos: [0, 0, 1.8], vel: [0, 0, 0], facing: Math.PI, facingVel: 0, grounded: true }, dt: { body: DT, upper: DT }, time: tick * DT, tick, target: null, landed: [] });
      s = out.state;
    }
    return out!;
  };
  const slamLive = (): ActOut<string> => {
    const bk = kitOf(brute);
    let s = initAct<string>();
    for (let tick = 0; tick < 200; tick += 1) {
      const intent: Intent<string> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: tick === 0 ? 'slam' : null, holding: false, target: LAX };
      const out = stepAct(s, { kit: bk, intent, incoming: [], vitals: { health: 420, poise: 140, lastHit: -10, state: { kind: 'up' } }, body: { pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true }, dt: { body: DT, upper: DT }, time: tick * DT, tick, target: null, landed: [] });
      if (out.live.length > 0) return { ...out, live: out.live.map((l) => ({ ...l, ref: { ...l.ref, actor: FOE } })) };
      s = out.state;
    }
    throw new Error('the slam never went live');
  };

  it('three blocked brute slams inside his 1.0 s regen delay break the guard', () => {
    const guard = guardUp(), slam = slamLive();
    let v: Vitals = { health: 130, poise: 100, lastHit: -10, state: { kind: 'up' } };
    const outcomes: (string | undefined)[] = [];
    for (const time of [0, 0.4, 0.8]) {
      const r = resolve({
        time, dt: DT, projectiles: [], space: { addActor() {}, removeActor() {}, moveActor: () => ({ pos: [0, 0, 0], grounded: true, normal: [0, 1, 0] }), addStatic() {}, ray: () => null, sweep: () => null }, last: null, controlled: LAX, wards: [],
        actors: [
          { id: LAX, faction: 'ayodhya', body: { pos: [0, 0, 1.8], vel: [0, 0, 0], facing: Math.PI, facingVel: 0, grounded: true }, vitals: v, act: guard, kit, intent: { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: true, target: FOE }, shielded: false },
          { id: FOE, faction: 'rakshasa', body: { pos: [0, 0, 0], vel: [0, 0, 0], facing: 0, facingVel: 0, grounded: true }, vitals: { health: 420, poise: 140, lastHit: -10, state: { kind: 'up' } }, act: slam, kit: kitOf(brute), intent: { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: LAX }, shielded: false },
        ],
        hurtboxes: [...standing(LAX, [0, 0, 1.8]), ...standing(FOE, [0, 0, 0])],
        bone: () => [0, 0, 0],
      });
      outcomes.push(r.hits.find((h) => h.to === LAX)?.guarded);
      v = r.vitals.get(LAX)!;
    }
    expect(outcomes).toEqual(['block', 'block', 'broken']);
  });

  it('a parry and a stagger from behind on one tick start deflect', () => {
    const guard = guardUp();
    const out = stepAct(guard.state, {
      kit, intent: { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: true, target: FOE },
      incoming: [{ reaction: 'stagger', dir: [0, 0, -1], push: 3 }], guarded: [{ kind: 'parry', dir: [0, 0, 1], push: 0 }],
      vitals: { health: 130, poise: 100, lastHit: -10, state: { kind: 'up' } }, body: { pos: [0, 0, 1.8], vel: [0, 0, 0], facing: Math.PI, facingVel: 0, grounded: true },
      dt: { body: DT, upper: DT }, time: 1, tick: 60, target: null, landed: [],
    });
    expect(out.state.body?.move).toBe('deflect');
    expect(out.invulnerable).toBe(true);
  });

  it('in his last stand a parry is the one hit that reaches him: up at 35% on that tick, in deflect on the next', () => {
    const d = reachFor(sword, 'slash');
    const open = firstLanding(duel({ category: sword, attack: 'slash', d, press: null }))!;
    const down: Vitals = { health: 0, poise: 100, lastHit: -10, state: { kind: 'lastStand', by: FOE, until: 99 } };
    const run = duel({ category: sword, attack: 'slash', d, press: open.tick - 3, laxVitals: down });
    const at = run.findIndex((t) => t.parries.length > 0);
    expect(at).toBeGreaterThan(0);
    expect(run[at - 1]!.laxVitals.state.kind).toBe('lastStand');
    expect(run[at]!.laxVitals.state.kind).toBe('up');
    expect(run[at]!.laxVitals.health).toBeCloseTo(130 * 0.35, 6);
    expect(run[at + 1]!.lax.state.body?.move).toBe('deflect');
  });
});
