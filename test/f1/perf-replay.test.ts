import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCharacter, type Character } from '../../src/sim/character';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import { createGame } from '../../src/sim/game';
import { createLatch } from '../../src/sim/input';
import horde from '../../src/stages/49-horde';
import { measuredTicks, PERF } from './perf-window.mjs';

/**
 * The frame-rate gate's world, replayed: in Chrome the hero stands still, so the same stage with no input in Node is the
 * same world tick for tick. Eight demons must be alive over the ticks test/f1/perf.mjs measures, which perf-window.mjs
 * gives both files with the hero's health for the run, so he stands throughout and it is eight demons fighting him.
 */
const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const b = readFileSync(resolve(dir, `${file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(resolve(dir, `${file}.json`), 'utf8')), clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return r.value as unknown as Character;
}

describe('the frame-rate gate replayed', () => {
  it('keeps eight demons alive and fighting through the window perf.mjs measures', async () => {
    const models = [...new Set(horde.encounter!.waves[0].spawns.map((s) => s.category.model))];
    const others = new Map<string, Character>();
    for (const m of models) others.set(m, await load(m, FOE_CLIPS));
    const game = await createGame({ ...horde, heroes: [horde.heroes[0]] }, (await load('rama', horde.heroes[0].clips)) as never, [], others, undefined, { heroHealth: PERF.heroHealth });
    const latch = createLatch();
    let fewest = Infinity, attacks = 0;
    const [from, to] = measuredTicks();
    for (let tick = 0; tick <= to; tick += 1) {
      game.tick(latch.frame(tick));
      const f = game.frames.cur;
      if (tick < from) continue;
      fewest = Math.min(fewest, f.actors.filter((a) => a.id !== f.hero && a.health > 0).length);
      attacks += f.events.filter((e) => e.kind === 'attack').length;
    }
    console.log(`fewest demons alive over ticks ${from}..${to}:`, fewest, 'attacks started:', attacks);
    expect(fewest).toBe(8);
    expect(attacks).toBeGreaterThanOrEqual(8);
  }, 120_000);
});
