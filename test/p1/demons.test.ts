import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import panchavati from '../../src/stages/02-panchavati';
import { parseCharacter, type Character } from '../../src/sim/character';
import { createGame } from '../../src/sim/game';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import { createLatch } from '../../src/sim/input';
import type { WorldEvent } from '../../src/sim/combat/world';

/** The real world with F1's demons: Panchavati, C1's models, the hero standing his ground. */
const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const glb = readFileSync(resolve(dir, `${file}.glb`));
  const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), JSON.parse(readFileSync(resolve(dir, `${file}.json`), 'utf8')), clips);
  if (!parsed.ok) throw new Error(`${file}: ${JSON.stringify(parsed.errors)}`);
  return parsed.value as unknown as Character;
}

describe('the demons on the real world (P1 wiring of F1)', () => {
  it('Panchavati spawns its first wave, the demons perceive, take roles and attack, and the hero takes hits', async () => {
    const files = new Set(panchavati.encounter!.waves.flatMap((w) => w.spawns.map((s) => s.category.model)));
    const others = new Map<string, Character>();
    for (const f of files) others.set(f, await load(f, FOE_CLIPS));
    const ram = await load('rama', panchavati.heroes[0].clips);
    const game = await createGame({ ...panchavati, heroes: [panchavati.heroes[0]] }, ram as never, [], others);
    const latch = createLatch();
    const seen: WorldEvent[] = [];
    for (let t = 0; t < 60 * 30; t += 1) {
      game.tick(latch.frame(t));
      seen.push(...game.frames.cur.events);
    }
    const kinds = new Map<string, number>();
    for (const e of seen) kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
    console.log(JSON.stringify(Object.fromEntries(kinds)), 'actors', game.frames.cur.actors.length, 'hero health', game.frames.cur.hud.health);
    expect(kinds.get('wave') ?? 0).toBeGreaterThan(0);
    expect(game.frames.cur.actors.length).toBeGreaterThan(1);
    expect(kinds.get('attack') ?? 0).toBeGreaterThan(0);
    expect(kinds.get('telegraph') ?? 0).toBeGreaterThan(0);
    expect(kinds.get('hit') ?? 0).toBeGreaterThan(0);
  }, 120_000);
});
