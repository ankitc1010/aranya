import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCharacter, type Character } from '../../src/sim/character';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import { createGame } from '../../src/sim/game';
import { createLatch } from '../../src/sim/input';
import horde from '../../src/stages/49-horde';

/**
 * The frame-rate gate's world, replayed: in Chrome the hero stands still, so the same stage with no input in Node is the
 * same world tick for tick. Eight demons must be alive over the ticks test/f1/perf.mjs measures (it logs them; with a
 * 1.5 s settle and an 8 s window they fall inside the first 12 s).
 */
const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const b = readFileSync(resolve(dir, `${file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(resolve(dir, `${file}.json`), 'utf8')), clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return r.value as unknown as Character;
}

describe('the frame-rate gate replayed', () => {
  it('keeps eight demons alive and fighting through the measured window', async () => {
    const models = [...new Set(horde.encounter!.waves[0].spawns.map((s) => s.category.model))];
    const others = new Map<string, Character>();
    for (const m of models) others.set(m, await load(m, FOE_CLIPS));
    const game = await createGame(horde, (await load('rama', horde.hero.clips)) as never, [], others);
    const latch = createLatch();
    let fewest = Infinity, attacks = 0;
    for (let tick = 0; tick < 60 * 12; tick += 1) {
      game.tick(latch.frame(tick));
      const f = game.frames.cur;
      if (tick < 60) continue;
      fewest = Math.min(fewest, f.actors.filter((a) => a.id !== f.hero && a.health > 0).length);
      attacks += f.events.filter((e) => e.kind === 'attack').length;
    }
    console.log('fewest demons alive over ticks 60..720:', fewest, 'attacks started:', attacks);
    expect(fewest).toBe(8);
    expect(attacks).toBeGreaterThanOrEqual(8);
  }, 120_000);
});
