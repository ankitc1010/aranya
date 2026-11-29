import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import { parseCharacter, type Character } from '../../src/sim/character';
import { defineEncounter } from '../../src/sim/combat/encounter';
import { FOE_CLIPS, type CategoryDef } from '../../src/sim/combat/foe';
import type { WorldEvent, WorldFrame } from '../../src/sim/combat/world';
import { createGame } from '../../src/sim/game';
import { createLatch, type Latch } from '../../src/sim/input';
import type { StageDef } from '../../src/sim/stage';
import panchavati from '../../src/stages/02-panchavati';
import brute from '../../src/foes/brute';
import archer from '../../src/foes/archer';
import spear from '../../src/foes/spear';
import sword from '../../src/foes/sword';
import { busyHero, coverFacing, createThumb, groundOf, heroOf } from './driver';

const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const b = readFileSync(resolve(dir, `${file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(resolve(dir, `${file}.json`), 'utf8')), clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return r.value as unknown as Character;
}

/** Panchavati with the hero just south of the ashram's front wall and the given squad north of it. */
async function run(squad: readonly { category: CategoryDef<string>; at: Vec2 }[], seconds: number, driver: (cover: Awaited<ReturnType<typeof createGame>>['cover'], latch: Latch) => (f: WorldFrame, t: number) => void) {
  const stage: StageDef = { ...panchavati, spawn: { at: [3, -6], yaw: 0 }, encounter: defineEncounter({ waves: [{ name: 'squad', trigger: { kind: 'start' }, spawns: squad }], checkpoints: [] }) };
  const others = new Map<string, Character>();
  for (const c of new Set(squad.map((s) => s.category.model))) others.set(c, await load(c, FOE_CLIPS));
  const game = await createGame(stage, (await load('rama', panchavati.hero.clips)) as never, [], others);
  const latch = createLatch();
  const drive = driver(game.cover, latch);
  const log: { t: number; e: WorldEvent; heroAt: Vec2 }[] = [];
  const frames: WorldFrame[] = [];
  const ledger = createLedger(game.frames.cur.hero);
  for (let tick = 0; tick < seconds * 60; tick += 1) {
    drive(game.frames.cur, tick / 60);
    game.tick(latch.frame(tick));
    const f = game.frames.cur;
    const h = f.actors.find((a) => a.id === f.hero)!;
    for (const e of f.events) log.push({ t: tick / 60, e, heroAt: [h.pos[0], h.pos[2]] });
    ledger.step(f);
    frames.push({ ...f, actors: f.actors.map((a) => ({ ...a, pose: undefined as never })) });
  }
  return { game, log, frames, rows: ledger.rows, open: ledger.open };
}

/** Every attack instance the demons start, with the hit it lands or the world's miss for it, by move. */
function createLedger(hero: number) {
  const rows = new Map<string, { fired: number; hit: number; miss: number }>();
  const open = new Map<string, string>();
  const row = (m: string) => rows.get(m) ?? rows.set(m, { fired: 0, hit: 0, miss: 0 }).get(m)!;
  return {
    rows,
    open,
    step(f: WorldFrame) {
      for (const e of f.events) {
        if (e.kind === 'attack' && e.actor !== hero) {
          open.set(`${e.actor}:${e.instance}`, e.move);
          row(e.move).fired += 1;
        }
        const key = e.kind === 'hit' ? `${e.hit.by.actor}:${e.hit.by.instance}` : e.kind === 'miss' ? `${e.ref.actor}:${e.ref.instance}` : null;
        const move = key ? open.get(key) : undefined;
        if (key && move) {
          open.delete(key);
          row(move)[e.kind === 'hit' ? 'hit' : 'miss'] += 1;
        }
      }
    },
  };
}

describe('gate: every attack of each category fires on the real world, each landing or missing on the hero', () => {
  it.each([brute, archer, spear, sword].map((c) => [c.id, c] as const))('%s', async (_, category) => {
    const { log, rows, open } = await run([{ category, at: [-3, 12] }, { category, at: [4, 14] }], 300, (cover, latch) => busyHero(cover, latch, [3, -2], [-0.5, 6.2]));
    const table = category.attacks.map((a) => ({ attack: a.id, ...(rows.get(a.id) ?? { fired: 0, hit: 0, miss: 0 }) }));
    console.log(category.id, JSON.stringify(table), 'still running', open.size, 'hero downs', log.filter((l) => l.e.kind === 'heroDown').length);
    expect(table.filter((r) => r.fired === 0).map((r) => r.attack)).toEqual([]);
    expect(table.filter((r) => r.fired - r.hit - r.miss > 1).map((r) => r.attack)).toEqual([]);
    expect(open.size).toBeLessThanOrEqual(2);
  }, 600_000);
});

describe('gate: a squad flanks a hero who holds his cover, on the real world', () => {
  it('a flank event while he holds cover, then the flanker on ground his cover does not protect, while he still holds it', async () => {
    let post: ReturnType<typeof coverFacing> | null = null;
    const squad = [{ category: brute, at: [-3, 15] as Vec2 }, { category: sword, at: [3, 16] as Vec2 }, { category: archer, at: [-5, 22] as Vec2 }, { category: spear, at: [5, 20] as Vec2 }];
    const { game, log, frames } = await run(squad, 40, (cover, latch) => {
      const thumb = createThumb(latch);
      post = coverFacing(cover, [-0.5, 6.2], [0, 18]);
      return (f) => thumb(f, [post!.at[0], post!.at[2]], 0.1, 0.6);
    });
    const at: Vec2 = [post!.at[0], post!.at[2]];
    const holding = (f: WorldFrame) => Math.hypot(groundOf(heroOf(f))[0] - at[0], groundOf(heroOf(f))[1] - at[1]) <= 0.5;
    const flank = log.find((l) => l.e.kind === 'flank' && Math.hypot(l.heroAt[0] - at[0], l.heroAt[1] - at[1]) <= 0.5);
    expect(flank).toBeDefined();
    const who = (flank!.e as Extract<WorldEvent, { kind: 'flank' }>).actor;
    const exposed = frames.find((f) => f.tick / 60 >= flank!.t && holding(f) && f.actors.some((a) => a.id === who && a.health > 0 && !game.cover.protects(post!.id, [a.pos[0], a.pos[1] + 1.5, a.pos[2]])));
    const inCover = log.filter((l) => l.e.kind === 'flank').map((l) => l.t.toFixed(2));
    const firstHold = frames.find(holding);
    console.log('flank', JSON.stringify({ cover: post!.id, heroHolds: firstHold ? (firstHold.tick / 60).toFixed(2) : null, flankEvents: inCover, flanker: who, exposedAt: exposed ? (exposed.tick / 60).toFixed(2) : null, roles: log.filter((l) => l.e.kind === 'role').map((l) => `${(l.e as { actor: number }).actor}:${(l.e as { role: string }).role}@${l.t.toFixed(2)}`) }));
    expect(exposed).toBeDefined();
  }, 120_000);
});
