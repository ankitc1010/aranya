import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import { parseCharacter, type Character } from '../../src/sim/character';
import { defineEncounter } from '../../src/sim/combat/encounter';
import { checkCategory, DODGE_MOVE, FOE_CLIPS, type CategoryDef } from '../../src/sim/combat/foe';
import type { WorldFrame } from '../../src/sim/combat/world';
import { createGame } from '../../src/sim/game';
import { createLatch, type Latch } from '../../src/sim/input';
import type { StageDef } from '../../src/sim/stage';
import panchavati from '../../src/stages/02-panchavati';
import maricha from '../../src/foes/maricha';
import shade from '../../src/foes/shade';
import { busyHero } from '../f1/driver';

const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
const sidecar = (model: string) => JSON.parse(readFileSync(resolve(dir, `${model}.json`), 'utf8'));
const rolesOf = (model: string) => new Set(Object.keys((sidecar(model) as { skeleton: { roles: object } }).skeleton.roles));

async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const b = readFileSync(resolve(dir, `${file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), sidecar(file), clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return r.value as unknown as Character;
}

/** A hero who never swings but looses an arrow every few seconds, so the demons have something to dodge. */
function archerBusyHero(latch: Latch, open: Vec2, rest: Vec2) {
  const move = busyHero(latch, open, rest);
  return (f: WorldFrame, t: number) => {
    move(f, t);
    const phase = t % 3;
    if (phase < 0.05) latch.press('pad', 'fire');
    else if (phase < 0.1) latch.release('pad', 'fire');
  };
}

async function gate(category: CategoryDef<string>, at: readonly Vec2[], seconds: number) {
  const stage: StageDef = { ...panchavati, heroes: [panchavati.heroes[0]], spawn: { at: [3, -6], yaw: 0 }, encounter: defineEncounter({ waves: [{ name: 'squad', trigger: { kind: 'start' }, spawns: at.map((p) => ({ category, at: p })) }], checkpoints: [] }) };
  const game = await createGame(stage, (await load('rama', panchavati.heroes[0].clips)) as never, [], new Map([[category.model, await load(category.model, FOE_CLIPS)]]), undefined, { heroHealth: 100_000 });
  const latch = createLatch();
  const drive = archerBusyHero(latch, [3, -2], [-0.5, 6.2]);
  const rows = new Map(category.attacks.map((a) => [a.id, { fired: 0, hit: 0, miss: 0 }]));
  const open = new Map<string, string>();
  let dodges = 0;
  const wasDodging = new Set<number>();
  for (let tick = 0; tick < seconds * 60; tick += 1) {
    drive(game.frames.cur, tick / 60);
    game.tick(latch.frame(tick));
    const f = game.frames.cur;
    for (const a of f.actors) {
      if (a.id === f.hero) continue;
      if (a.move === DODGE_MOVE && !wasDodging.has(a.id)) dodges += 1;
      if (a.move === DODGE_MOVE) wasDodging.add(a.id);
      else wasDodging.delete(a.id);
    }
    for (const e of f.events) {
      if (e.kind === 'attack' && e.actor !== f.hero) {
        open.set(`${e.actor}:${e.instance}`, e.move);
        rows.get(e.move)!.fired += 1;
      }
      const key = e.kind === 'hit' ? `${e.hit.by.actor}:${e.hit.by.instance}` : e.kind === 'miss' ? `${e.ref.actor}:${e.ref.instance}` : null;
      const move = key ? open.get(key) : undefined;
      if (key && move) {
        open.delete(key);
        rows.get(move)![e.kind === 'hit' ? 'hit' : 'miss'] += 1;
      }
    }
  }
  return { table: category.attacks.map((a) => ({ attack: a.id, ...rows.get(a.id)! })), open: open.size, dodges };
}

describe.each([[shade.id, shade, [[-3, 12], [4, 14]] as Vec2[]], [maricha.id, maricha, [[0, 14]] as Vec2[]]] as const)('%s', (_, category, at) => {
  it('passes the category check against its rig', () => {
    expect(checkCategory(category, rolesOf(category.model))).toEqual([]);
  });

  it('fires every attack on the real world, each ending in a hit or a miss, and dodges', async () => {
    const { table, open, dodges } = await gate(category, at, 60);
    console.log(category.id, JSON.stringify(table), 'dodges', dodges, 'still running', open);
    expect(table.filter((r) => r.fired === 0).map((r) => r.attack)).toEqual([]);
    expect(table.filter((r) => r.fired - r.hit - r.miss > at.length).map((r) => r.attack)).toEqual([]);
    expect(dodges).toBeGreaterThan(0);
  }, 120_000);
});
