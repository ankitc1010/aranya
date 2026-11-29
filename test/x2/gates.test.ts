import { describe, expect, it } from 'vitest';
import horde from '../../src/stages/49-horde';
import panchavati from '../../src/stages/02-panchavati';
import ram from '../../src/heroes/ram';
import laxman from '../../src/heroes/laxman';
import laxmanKit from '../../src/heroes/laxman-combat';
import { defineStage, type StageDef } from '../../src/sim/stage';
import type { EncounterDef } from '../../src/sim/combat/encounter';
import type { ActorId } from '../../src/sim/combat/actor';
import type { WorldFrame } from '../../src/sim/combat/world';
import { createLatch, type Button } from '../../src/sim/input';
import { createGame, type Game } from '../../src/sim/game';
import { createSwapThumb, createThumb, demonsOf, groundOf } from '../f1/driver';
import { charactersOf } from './game';

/**
 * DESIGN_LAXMAN section 8 step 10, on the real world in Node with F1's driver: every one of Laxman's moves fires and
 * lands, his AI cuts the melee hits on Ram, ten swaps keep to their rules, and the second brother's work is counted.
 */
const LAX = 1 as ActorId;
/** The horde's demons three times as hardy, so the fight outlasts every script. */
const hardy = (stage: StageDef, heroes: StageDef['heroes']): StageDef => defineStage({
  ...stage, heroes,
  encounter: { ...stage.encounter!, waves: stage.encounter!.waves.map((w) => ({ ...w, spawns: w.spawns.map((sp) => ({ ...sp, category: { ...sp.category, vitals: { ...sp.category.vitals, health: sp.category.vitals.health * 3 } } })) })) as unknown as EncounterDef['waves'] },
});

async function world(stage: StageDef, measure: Parameters<typeof createGame>[5] = {}) {
  const { first, others } = await charactersOf(stage);
  const game: Game = await createGame(stage, first as never, [], others, undefined, measure);
  const latch = createLatch();
  const taps = new Map<Button, number>();
  const later: { b: Button; at: number; ticks: number }[] = [];
  let tick = 0;
  const tap = (b: Button, ticks = 4) => { latch.press('pad', b); taps.set(b, tick + ticks); };
  return {
    game, latch, tap,
    /** A tap `after` ticks from now. */
    later: (b: Button, after: number, ticks = 4) => later.push({ b, at: tick + after, ticks }),
    step: () => {
      for (const x of later.filter((y) => y.at === tick)) tap(x.b, x.ticks);
      for (const [b, until] of taps) if (until <= tick) { latch.release('pad', b); taps.delete(b); }
      game.tick(latch.frame(tick++));
      return game.frames.cur;
    },
    tick: () => tick,
  };
}

const flat = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
const nearestDemon = (f: WorldFrame, me: ActorId) => {
  const at = groundOf(f.actors.find((a) => a.id === me)!);
  return demonsOf(f).map((d) => ({ d, dist: flat(groundOf(d), at) })).sort((a, b) => a.dist - b.dist)[0] ?? null;
};
const hitMoves = Object.entries(laxmanKit.moves).filter(([, d]) => (d.hits ?? []).length > 0).map(([m]) => m);

describe('gate: every Laxman move', () => {
  // 150 s, not the design's 90: each action waits for its distance and the horde's blows, so 90 s holds about two rounds.
  it('a scripted player fights the horde as Laxman for 150 s: every move with hits starts, every hit lands', async () => {
    const w = await world(hardy(horde, [laxman, ram]), { heroHealth: 100_000 });
    const thumb = createThumb(w.latch);
    const started = new Set<string>(), landed = new Set<string>();
    const counts = new Map<string, [number, number]>();
    const count = (m: string, k: 0 | 1) => { const c = counts.get(m) ?? [0, 0]; c[k] += 1; counts.set(m, c); };
    /**
     * A player's round, each action when its distance comes: the combo close in, the charge (held to full on even rounds),
     * the evade and its strike, a sprint into a slide and its sweep, the lunge from 4 to 9 m, the Rekha. The thumb closes
     * to 1.6 m, or backs off to 6 m for the ranged ones. Between them, the parry and the finisher whenever they are on.
     */
    const ROUND = ['combo', 'parry', 'charge', 'combo', 'evade', 'slide', 'combo', 'parry', 'lunge', 'rekha'] as const;
    let waitUntil = -1, stepAt = 0;
    const PRACTISES = { combo: ['strike1', 'strike2', 'strike3', 'strike4'], parry: ['riposte'], charge: ['heavy', 'heavyFull'], evade: ['evadeStrike'], slide: ['slideSweep'], lunge: ['lunge'], rekha: ['rekha'] } as const satisfies Record<(typeof ROUND)[number], readonly string[]>;
    const landedMoves = new Set<string>();
    let charging = -1;
    let step = 0, round = 0, busyUntil = 0, sprintUntil = -1, slid = -1;
    let guardUntil = -1, counterAt = -1;
    for (let k = 0; k < 150 * 60; k += 1) {
      const f = w.game.frames.cur, t = w.tick();
      const g0 = f.events;
      const near = f.tick < 0 ? null : nearestDemon(f, LAX);
      const d = near?.dist ?? Infinity;
      const action = ROUND[step]!;
      const ranged = t >= busyUntil && (action === 'lunge' || (action === 'slide' && t >= sprintUntil));
      const sprinting = t < sprintUntil && slid < 0;
      if (near === null) thumb(f, null);
      else if (sprinting) thumb(f, groundOf(near.d), 0, 1, 'held');
      else if (action === 'parry') thumb(f, groundOf(near.d), 2.2);
      else if (action === 'evade' && d <= 3 && t >= busyUntil) {
        // Across the demon, as a player evades a blow: the stick a quarter turn off the line to it.
        const at = groundOf(f.actors.find((a) => a.id === LAX)!), from = groundOf(near.d);
        thumb(f, [at[0] + (from[1] - at[1]), at[1] - (from[0] - at[0])], 0);
      } else if (ranged && d < 6) {
        const at = groundOf(f.actors.find((a) => a.id === LAX)!), from = groundOf(near.d);
        thumb(f, [at[0] + (at[0] - from[0]), at[1] + (at[1] - from[1])], 0.2);
      } else thumb(f, groundOf(near.d), 1.6);
      // A player acts on his feet: nothing new while he reels, lies or rises.
      const reeling = f.tick >= 0 && ['stagger', 'knockdown', 'getUp', 'grabbed', 'guardBreak', 'guardHit', 'lastStand', 'downed'].includes(f.actors.find((a) => a.id === LAX)!.move);
      if (t >= busyUntil && near !== null && !reeling) {
        // The round moves on to the next action whose moves have not all landed yet: the player practises what he has missed.
        const next = () => {
          for (let j = 0; j < ROUND.length; j += 1) {
            step = (step + 1) % ROUND.length;
            if (step === 0) round += 1;
            if (!PRACTISES[ROUND[step]!].every((m) => landedMoves.has(m))) break;
          }
          stepAt = t;
        };
        // A step whose distance does not come in 5 s, inside a horde that never lets him stand off, gives way to the next.
        if (t - stepAt > 300 && action !== 'parry') { sprintUntil = -1; next(); }
        if (action === 'combo' && d <= 2.4) { for (let j = 0; j < 14; j += 1) w.later('fire', j * 6); busyUntil = t + 100; next(); }
        else if (action === 'charge' && d <= 2.4) { w.tap('fire', !started.has('heavyFull') || round % 2 === 0 ? 120 : 30); charging = t + 125; busyUntil = t + 140; next(); }
        else if (action === 'evade' && d <= 3) { w.tap('dodge'); counterAt = t + 9; busyUntil = t + 40; next(); }
        else if (action === 'slide' && sprintUntil < t && d >= 6 && d <= 14) { sprintUntil = t + 90; slid = -1; }
        else if (action === 'slide' && sprinting && d <= 4.5) { w.tap('dodge'); slid = t; counterAt = t + 9; busyUntil = t + 60; sprintUntil = t; next(); }
        else if (action === 'slide' && sprintUntil >= 0 && t >= sprintUntil && slid < 0) sprintUntil = -1;
        // A press the act step could not take (he was mid-move, or reeling) is pressed again, as a player would.
        else if (action === 'lunge' && d >= 4 && d <= 9) { w.tap('special1'); busyUntil = t + 12; if (g0.some((e) => e.kind === 'attack' && e.actor === LAX && e.move === 'lunge')) { busyUntil = t + 50; next(); } }
        else if (action === 'rekha') { w.tap('special2'); busyUntil = t + 12; if (g0.some((e) => e.kind === 'attack' && e.actor === LAX && e.move === 'rekha')) { busyUntil = t + 60; next(); } }
        else if (action === 'parry' && waitUntil < 0) waitUntil = t + 180;
        else if (action === 'parry' && (t > waitUntil || f.events.some((e) => e.kind === 'parry' && e.by.actor === LAX))) { waitUntil = -1; next(); }
      }
      // He parries as a player can: free to raise his guard, the blow from in front.
      const me = f.tick < 0 ? null : f.actors.find((a) => a.id === LAX)!;
      const facing = (a: { pos: readonly number[] }) => me !== null && Math.abs(Math.atan2(Math.sin(Math.atan2(a.pos[0]! - me.pos[0], a.pos[2]! - me.pos[2]) - me.yaw), Math.cos(Math.atan2(a.pos[0]! - me.pos[0], a.pos[2]! - me.pos[2]) - me.yaw))) < 1.1;
      const threat = me !== null && (action === 'parry' || me.move === 'loco') && f.actors.some((a) => a.attack?.target === LAX && a.attack.guard === 'parry' && a.attack.liveIn <= 0.16 && a.attack.liveIn > 0 && facing(a));
      if (threat && t > guardUntil && t > charging) {
        count('#aim', 0);
        w.tap('aim', 20);
        guardUntil = t + 30;
      }
      if (f.events.some((e) => e.kind === 'parry' && e.by.actor === LAX)) counterAt = t + 2;
      // Neither the counter's tap nor the finisher's lets go of a charge he is holding.
      if (t === counterAt && t > charging) w.tap('fire');
      if (f.tick >= 0 && t > charging && f.hud.label.hero === 'laxman' && f.hud.label.fire === 'finish' && t % 6 === 0) w.tap('fire');
      const g = w.step();
      for (const e of g.events) {
        if (e.kind === 'attack' && e.actor === LAX) { started.add(e.move); count(e.move, 0); }
        if (e.kind === 'parry' && e.by.actor === LAX) count('#parry', 0);
        if (e.kind === 'hit' && e.hit.to === LAX) count(`#hitOn ${e.hit.guarded ?? 'open'}`, 0);
        if (e.kind === 'hit' && e.hit.by.actor === LAX) { landed.add(`${e.hit.by.move}:${e.hit.part}`); landedMoves.add(e.hit.by.move); count(e.hit.by.move, 1); }
      }
    }
    console.log(`[every move] started/landed: ${[...counts].sort().map(([m, [a, b]]) => `${m} ${a}/${b}`).join(', ')}`);
    expect([...started].sort()).toEqual([...hitMoves].sort());
    const parts = hitMoves.flatMap((m) => (laxmanKit.moves[m as keyof typeof laxmanKit.moves].hits ?? []).map((_, i) => `${m}:${i}`));
    expect([...landed].filter((x) => !x.startsWith('guard')).sort()).toEqual(parts.sort());
  }, 120_000);
});

/**
 * Ram played standing and shooting on a cadence, as F1's and A1's gates play him, against Panchavati's pack (two sword
 * demons and a spear demon, three times as hardy) coming at him from 10 m: the melee pressure a protector answers. On
 * the horde the director's per-brother caps send two melee demons at Ram whatever his brother does.
 */
async function protector(heroes: StageDef['heroes']) {
  const pack = panchavati.encounter!.waves.find((x) => x.name === 'pack')!.spawns.map((sp, k) => ({ ...sp, at: [[-4, 10], [4, 10], [0, 12]][k] as unknown as readonly [number, number], role: undefined }));
  const stage = defineStage({ ...horde, heroes, encounter: { waves: [{ name: 'pack', trigger: { kind: 'start' }, spawns: pack }], checkpoints: [] } as unknown as EncounterDef });
  const w = await world(hardy(stage, heroes));
  const RAM = 1 as ActorId, LAXMAN = 2 as ActorId;
  let meleeOnRam = 0, parries = 0;
  const guardable = new Set<number>();
  for (let k = 0; k < 60 * 60; k += 1) {
    const t = w.tick();
    if (t % 54 === 0) w.tap('aim', 40);
    if (t % 54 === 44) w.tap('fire');
    const f = w.step();
    const byId = new Map(f.actors.map((a) => [a.id, a]));
    // A guardable blow that came at him: one whose hit window opened while it was aimed at him, not one his blade cut short.
    for (const a of f.actors) if (a.attack && a.attack.target === LAXMAN && a.attack.guard === 'parry' && a.attack.liveIn <= 0) guardable.add(a.attack.instance);
    for (const e of f.events) {
      if (e.kind === 'hit' && e.hit.to === RAM && byId.get(e.hit.by.actor)?.faction === 'rakshasa' && !/shot|volley|arrow|throw/i.test(e.hit.by.move)) meleeOnRam += 1;
      if (e.kind === 'parry' && e.by.actor === LAXMAN) parries += 1;
    }
  }
  return { meleeOnRam, guardable: guardable.size, parries };
}

describe('gate: the protector', () => {
  it('with Laxman beside him, melee hits on a standing Ram fall to 40% or less, and Laxman parries 40% of what he can', async () => {
    const alone = await protector([ram]);
    const both = await protector([ram, laxman]);
    console.log(`[protector] melee hits on Ram: alone ${alone.meleeOnRam}, with Laxman ${both.meleeOnRam} (${((100 * both.meleeOnRam) / Math.max(1, alone.meleeOnRam)).toFixed(0)}%); Laxman parried ${both.parries} of ${both.guardable} guardable attacks at him`);
    expect(alone.meleeOnRam).toBeGreaterThan(5);
    expect(both.meleeOnRam).toBeLessThanOrEqual(0.4 * alone.meleeOnRam);
    expect(both.guardable).toBeGreaterThanOrEqual(2);
    expect(both.parries).toBeGreaterThanOrEqual(0.4 * both.guardable);
  }, 120_000);
});

describe('gate: the swap', () => {
  it('ten swaps in a 60 s horde run, no NaN, each honoured or refused by its rule', async () => {
    const w = await world(hardy(horde, [ram, laxman]));
    const swap = createSwapThumb(w.latch);
    let lastSwap = -Infinity, swaps = 0;
    const wrong: string[] = [];
    for (let k = 0; k < 60 * 60; k += 1) {
      const t = w.tick();
      const before = w.game.frames.cur;
      const press = t % 150 === 10;
      swap(t, press);
      if (t % 54 === 0) w.tap('fire');
      const f = w.step();
      const pressed = press;
      const other = f.actors.find((a) => a.faction === 'ayodhya' && a.id !== before.hero);
      const took = f.events.some((e) => e.kind === 'swap'), refused = f.events.some((e) => e.kind === 'swapRefused');
      if (pressed) {
        const allowed = before.tick >= 0 && other !== undefined && other.move !== 'downed' && before.focus.mode !== 'killcam' && (t - lastSwap) / 60 >= 2 && before.hud.lastStand === null;
        if (allowed !== took || took === refused) wrong.push(`tick ${t}: allowed ${allowed} took ${took} refused ${refused}`);
      }
      if (took) {
        swaps += 1;
        lastSwap = t;
      }
      for (const a of f.actors) if (!a.pose.rot.every(Number.isFinite) || !a.pos.every(Number.isFinite)) wrong.push(`tick ${t}: actor ${a.id} NaN`);
    }
    console.log(`[swap] ${swaps} swaps, ${wrong.length} broken rules`);
    expect(wrong).toEqual([]);
    expect(swaps).toBeGreaterThanOrEqual(10);
  }, 120_000);
});

describe('gate: the cost of the second hero', () => {
  it('with two brothers and eight demons there is exactly one more animator step and one more precise capsule move a tick', async () => {
    const one = await world(defineStage({ ...horde, heroes: [ram] }));
    const two = await world(horde);
    const rows: { one: typeof one.game.work; two: typeof two.game.work }[] = [];
    for (let k = 0; k < 3; k += 1) {
      one.step();
      two.step();
      rows.push({ one: { ...one.game.work }, two: { ...two.game.work } });
    }
    for (const r of rows) expect([r.two.animators - r.one.animators, r.two.precise - r.one.precise]).toEqual([1, 1]);
    // Timed, not gated: world.tick both ways, the median of five interleaved runs of 300 ticks each.
    const times = { one: [] as number[], two: [] as number[] };
    for (let run = 0; run < 5; run += 1) {
      for (const [name, w] of [['one', one], ['two', two]] as const) {
        const t0 = performance.now();
        for (let k = 0; k < 300; k += 1) w.step();
        times[name].push((performance.now() - t0) / 300);
      }
    }
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[2]!;
    console.log(`[cost] per tick: one hero ${rows[0]!.one.animators} animator steps and ${rows[0]!.one.precise} precise moves, two ${rows[0]!.two.animators} and ${rows[0]!.two.precise}; world.tick median ${median(times.one).toFixed(3)} ms one hero, ${median(times.two).toFixed(3)} ms two`);
  }, 120_000);
});
