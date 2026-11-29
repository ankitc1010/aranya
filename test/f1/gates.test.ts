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
import { busyHero } from './driver';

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
  const ledger = createLedger(game.frames.cur.hero);
  for (let tick = 0; tick < seconds * 60; tick += 1) {
    drive(game.frames.cur, tick / 60);
    game.tick(latch.frame(tick));
    const f = game.frames.cur;
    const h = f.actors.find((a) => a.id === f.hero)!;
    for (const e of f.events) log.push({ t: tick / 60, e, heroAt: [h.pos[0], h.pos[2]] });
    ledger.step(f);
  }
  return { game, log, rows: ledger.rows, open: ledger.open };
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
