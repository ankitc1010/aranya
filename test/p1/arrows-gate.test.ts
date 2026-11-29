import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import type { ActorId } from '../../src/sim/combat/actor';
import { parseCharacter, type Character } from '../../src/sim/character';
import { defineEncounter, type EncounterDef } from '../../src/sim/combat/encounter';
import { FOE_CLIPS, type CategoryDef } from '../../src/sim/combat/foe';
import type { WorldFrame } from '../../src/sim/combat/world';
import { createGame } from '../../src/sim/game';
import { createLatch, type Latch } from '../../src/sim/input';
import type { StageDef } from '../../src/sim/stage';
import { trainingTarget } from '../../src/mechanics/training-target';
import gym from '../../src/stages/50-gym';
import horde from '../../src/stages/49-horde';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';
import { createThumb, groundOf, heroOf } from '../f1/driver';

/**
 * The owner's arrows, on the real world: every arrow Ram looses at a demon either strikes it or is dodged, and each
 * category dodges inside the band its file was tuned for. A scripted thumb shoots on a cadence and backs away from a
 * demon that closes, so he keeps loosing arrows rather than swinging the staff.
 */

const chars = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const b = readFileSync(resolve(chars, `${file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(resolve(chars, `${file}.json`), 'utf8')), clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return r.value as unknown as Character;
}

const flat = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const demons = (f: WorldFrame) => f.actors.filter((a) => a.id !== f.hero && a.health > 0);

/** Ticks Aim is held before an aimed shot's Fire: the draw is full at 0.46 s. */
const AIM_HOLD = 36;

/**
 * Taps Fire every `every` seconds; every `aimed`th shot is a full draw, Aim held 0.6 s before the Fire. Within `near` m
 * of a demon the stick backs him away from it, inside `arena` of `centre`; else it walks `route` if one is given.
 */
function shooter(latch: Latch, o: { every: number; aimed: number; near: number; centre: Vec2; arena: number; route?: readonly Vec2[] }) {
  const thumb = createThumb(latch);
  let leg = 0, next = 0, shots = 0;
  let plan: { aim: readonly [number, number] | null; fire: number } = { aim: null, fire: -1 };
  return (f: WorldFrame, tick: number) => {
    const me = groundOf(heroOf(f));
    const close = demons(f).map(groundOf).sort((a, b) => flat(a, me) - flat(b, me))[0] ?? null;
    if (close !== null && flat(close, me) < o.near) {
      const l = flat(close, me) || 1;
      let to: Vec2 = [me[0] + ((me[0] - close[0]) / l) * 4, me[1] + ((me[1] - close[1]) / l) * 4];
      const d = flat(to, o.centre);
      if (d > o.arena) to = [o.centre[0] + ((to[0] - o.centre[0]) * o.arena) / d, o.centre[1] + ((to[1] - o.centre[1]) * o.arena) / d];
      thumb(f, to, 0.2);
    } else if (o.route !== undefined) {
      if (flat(me, o.route[leg]!) < 1) leg = (leg + 1) % o.route.length;
      thumb(f, o.route[leg]!, 0.3, 0.7);
    } else thumb(f, null);
    if (tick === next) {
      const full = shots % o.aimed === o.aimed - 1;
      plan = full ? { aim: [tick, tick + AIM_HOLD + 6], fire: tick + AIM_HOLD } : { aim: null, fire: tick };
      next = tick + Math.max(Math.round(o.every * 60), full ? AIM_HOLD + 12 : 0);
      shots += 1;
    }
    if (plan.aim?.[0] === tick) latch.press('pad', 'aim');
    if (plan.aim?.[1] === tick) latch.release('pad', 'aim');
    if (plan.fire === tick) latch.press('pad', 'fire');
    if (plan.fire + 1 === tick) latch.release('pad', 'fire');
  };
}

type Outcome = 'struck' | 'fallen' | 'dodged' | 'other' | 'blocked';
interface Arrow { readonly id: number; readonly target: ActorId | null; readonly file: string | null; outcome: Outcome | null; closest: number; why?: string }

/** Every hero arrow by projectile id: whom the HUD named as it flew, and how it ended. */
function ledger() {
  const arrows = new Map<number, Arrow>();
  const files = new Map<ActorId, string>();
  const dodgers = new Map<number, ActorId>();
  const last = new Map<number, readonly [number, number, number]>();
  const arrowOf = (id: number, f: WorldFrame) => {
    let a = arrows.get(id);
    if (!a) {
      const target = f.hud.reticle.target;
      arrows.set(id, (a = { id, target, file: target === null ? null : files.get(target) ?? null, outcome: null, closest: Infinity }));
    }
    return a;
  };
  return {
    arrows,
    step(f: WorldFrame) {
      for (const x of f.actors) files.set(x.id, x.file);
      for (const p of f.projectiles) if (p.owner === f.hero) arrowOf(p.id, f);
      for (const e of f.events) {
        if (e.kind === 'dodge' && e.by.actor === f.hero) {
          arrowOf(e.projectile, f).outcome = 'dodged';
          dodgers.set(e.projectile, e.actor);
        }
        if (e.kind !== 'impact' || e.impact.owner !== f.hero) continue;
        const a = arrowOf(e.impact.projectile, f);
        if (a.outcome === 'dodged') continue;
        const into = e.impact.into;
        const struck = f.events.some((h) => h.kind === 'hit' && h.hit.by.actor === f.hero && h.hit.by.instance * 8 === a.id && h.hit.to === a.target);
        a.outcome = into === null ? 'blocked' : into.actor !== a.target ? 'other' : struck ? 'struck' : 'fallen';
        if (a.outcome === 'blocked' || a.outcome === 'other') {
          const t = f.actors.find((x) => x.id === a.target), h = heroOf(f), r = (v: readonly number[]) => v.map((x) => +x.toFixed(2));
          a.why = JSON.stringify({ tick: f.tick, at: r(e.impact.at), dir: r(e.impact.dir), into, target: t ? [r(t.pos), t.move, t.upper, t.health] : null, ram: [r(h.pos), h.move, h.upper] });
        }
      }
      // How near a dodged arrow passes the dodger's chest: each tick's stretch of its path, against the chest.
      for (const [id, who] of dodgers) {
        const p = f.projectiles.find((q) => q.id === id), d = f.actors.find((x) => x.id === who), was = last.get(id);
        if (p && d) {
          const c = [d.pos[0], d.pos[1] + 1.3, d.pos[2]], a = was ?? p.pos, b = p.pos;
          const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len2 = ab[0]! ** 2 + ab[1]! ** 2 + ab[2]! ** 2;
          const k = len2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((c[0]! - a[0]) * ab[0]! + (c[1]! - a[1]) * ab[1]! + (c[2]! - a[2]) * ab[2]!) / len2));
          arrows.get(id)!.closest = Math.min(arrows.get(id)!.closest, Math.hypot(a[0] + ab[0]! * k - c[0]!, a[1] + ab[1]! * k - c[1]!, a[2] + ab[2]! * k - c[2]!));
        }
      }
      last.clear();
      for (const p of f.projectiles) last.set(p.id, p.pos);
    },
  };
}

async function play(stage: StageDef, seconds: number, drive: (latch: Latch) => (f: WorldFrame, tick: number) => void, stop: (f: WorldFrame) => boolean = () => false) {
  const others = new Map<string, Character>();
  const models = new Set([...(stage.encounter?.waves ?? []).flatMap((w) => w.spawns.map((s) => s.category.model)), ...stage.mechanics.flatMap((m) => (m.actors ?? []).map((a) => a.file))]);
  for (const m of models) others.set(m, await load(m, FOE_CLIPS));
  const game = await createGame(stage, (await load('rama', stage.heroes[0].clips)) as never, [], others, undefined, { heroHealth: 100_000 });
  const latch = createLatch();
  const step = drive(latch);
  const book = ledger();
  const dodgeFrames: { actor: ActorId; move: string; tick: number }[] = [];
  for (let tick = 0; tick < seconds * 60; tick += 1) {
    step(game.frames.cur, tick);
    game.tick(latch.frame(tick));
    const f = game.frames.cur;
    book.step(f);
    for (const e of f.events) if (e.kind === 'dodge') dodgeFrames.push({ actor: e.actor, move: f.actors.find((a) => a.id === e.actor)!.move, tick });
    if (stop(f)) break;
  }
  const done = [...book.arrows.values()].filter((a) => a.outcome !== null || a.target === null);
  const at = done.filter((a) => a.target !== null);
  const count = (o: Outcome, list = at) => list.filter((a) => a.outcome === o).length;
  const tally = { arrows: at.length, struck: count('struck'), fallen: count('fallen'), dodged: count('dodged'), other: count('other'), blocked: count('blocked'), untargeted: done.length - at.length };
  for (const a of at.filter((x) => x.why !== undefined).slice(0, 4)) console.log('  ', a.outcome, a.why);
  return { arrows: at, tally, dodgeFrames, count };
}

/**
 * Every arrow loosed at a demon is accounted for, and almost all of them strike it or are dodged. Walls still stop
 * arrows, so an arrow whose target steps behind one after the loose ends in the wall (`blocked`), and one a demon
 * steps in front of strikes that demon (`other`); both stay rare.
 */
function accounted(t: { arrows: number; struck: number; fallen: number; dodged: number; other: number; blocked: number }) {
  expect(t.struck + t.fallen + t.dodged + t.other + t.blocked).toBe(t.arrows);
  expect(t.other + t.blocked).toBeLessThanOrEqual(Math.floor(t.arrows * 0.03));
}

/** The horde, its demons three times as hardy, so the fight lasts past sixty arrows. */
const hardy: StageDef = { ...horde, heroes: [horde.heroes[0]], encounter: { ...horde.encounter!, waves: horde.encounter!.waves.map((w) => ({ ...w, spawns: w.spawns.map((sp) => ({ ...sp, category: { ...sp.category, vitals: { ...sp.category.vitals, health: sp.category.vitals.health * 3 } } })) })) as unknown as EncounterDef['waves'] } };

describe('gate: every arrow at a demon strikes it or is dodged', () => {
  it('the gym: targets behind the walls and rocks as he runs a loop; training targets never dodge', async () => {
    const targets = [[0, 22], [-7, 29], [8, 34], [-3, 38]] as const;
    const stage: StageDef = { ...gym, mechanics: targets.map((at) => trainingTarget({ at: [...at], health: 3000 })) };
    const route: Vec2[] = [[0, 0], [10, 4], [12, 18], [-5, 19], [-5, 4]];
    const run = await play(stage, 80, (latch) => shooter(latch, { every: 0.5, aimed: 4, near: 0, centre: [0, 20], arena: 30, route }));
    console.log('gym', JSON.stringify(run.tally));
    expect(run.tally.arrows).toBeGreaterThanOrEqual(60);
    accounted(run.tally);
    expect(run.tally.dodged).toBe(0);
  }, 600_000);

  it('the horde: eight demons, two of each; the misses are dodges, and a dodged arrow passes him by', async () => {
    const run = await play(hardy, 150, (latch) => shooter(latch, { every: 0.45, aimed: 4, near: 5, centre: [0, 8], arena: 20 }), (f) => demons(f).length === 0 && f.tick > 60);
    console.log('horde', JSON.stringify(run.tally), 'by category', JSON.stringify(Object.fromEntries(['rk_sword', 'rk_spear', 'rk_archer', 'rk_brute'].map((m) => {
      const mine = run.arrows.filter((a) => a.file === m);
      return [m, `${run.count('dodged', mine)}/${mine.length}`];
    }))));
    expect(run.tally.arrows).toBeGreaterThanOrEqual(60);
    accounted(run.tally);
    expect(run.tally.dodged).toBeGreaterThan(0);
    expect(run.tally.dodged).toBeLessThan(run.tally.struck);
    expect(run.dodgeFrames.every((d) => d.move === 'dodge')).toBe(true);
    const passes = run.arrows.filter((a) => a.outcome === 'dodged').map((a) => a.closest);
    console.log('dodged arrows pass the chest by, m', JSON.stringify(passes.map((x) => +x.toFixed(2)).sort((a, b) => a - b)));
    expect(Math.min(...passes)).toBeGreaterThan(0.5);
  }, 600_000);
});

/** The gym's flat ground with nothing on it. */
const { arena: _blocks, ...bare } = gym;
const open: StageDef = { ...bare, scatter: [], mechanics: [], spawn: { at: [0, -4], yaw: 0 } };

/** A category that cannot die, so a duel runs long enough to count its dodges. */
const undying = (c: CategoryDef<string>): CategoryDef<string> => ({ ...c, vitals: { ...c.vitals, health: 1e7 } });

/**
 * The dodge band, per category: a duel on open flat ground (the gym's, its blocks and scatter taken away, so nothing
 * hides the demon), one undying demon against Ram shooting every 0.6 s and backing off when it closes. The band is what its chance and cooldown give at that cadence, with the time the demon spends in
 * its own attacks (when it cannot dodge) on top. Agile demons dodge more than heavy ones.
 */
const BAND: Readonly<Record<string, readonly [number, number]>> = { sword: [0.08, 0.25], spear: [0.05, 0.2], archer: [0.04, 0.18], brute: [0.01, 0.1] };

describe('gate: each category dodges inside its band', () => {
  const rates = new Map<string, number>();
  it.each([sword, spear, archer, brute].map((c) => [c.id, c] as const))('%s', async (_, category) => {
    const stage: StageDef = { ...open, encounter: defineEncounter({ waves: [{ name: 'duel', trigger: { kind: 'start' }, spawns: [{ category: undying(category), at: [1, 14] }] }], checkpoints: [] }) };
    const run = await play(stage, 150, (latch) => shooter(latch, { every: 0.6, aimed: 4, near: 5, centre: [0, 8], arena: 20 }));
    const rate = run.tally.dodged / run.tally.arrows;
    rates.set(category.id, rate);
    console.log(category.id, JSON.stringify(run.tally), 'rate', rate.toFixed(3), 'band', BAND[category.id]);
    expect(run.tally.arrows).toBeGreaterThanOrEqual(80);
    accounted(run.tally);
    expect(rate).toBeGreaterThanOrEqual(BAND[category.id]![0]);
    expect(rate).toBeLessThanOrEqual(BAND[category.id]![1]);
    if (rates.size === 4) expect(rates.get('sword')!).toBeGreaterThan(rates.get('brute')!);
  }, 600_000);
});
