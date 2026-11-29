import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseCharacter, type Character } from '../../src/sim/character';
import { createGame, heroOf, type Game } from '../../src/sim/game';
import { createLatch, type Button, type Latch } from '../../src/sim/input';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import type { StageDef } from '../../src/sim/stage';
import type { WorldFrame } from '../../src/sim/combat/world';
import type { Vec2 } from '../../src/sim/math';

const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');

export async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const glb = readFileSync(resolve(dir, `${file}.glb`));
  const p = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), JSON.parse(readFileSync(resolve(dir, `${file}.json`), 'utf8')), clips);
  if (!p.ok) throw new Error(`${file}: ${JSON.stringify(p.errors)}`);
  return p.value as unknown as Character;
}

/** Every character a stage names, parsed as the shell parses them: the first hero's apart, the rest by file. */
export async function charactersOf(stage: StageDef): Promise<{ first: Character; others: Map<string, Character> }> {
  const first = await load(stage.heroes[0].file, stage.heroes[0].clips);
  const others = new Map<string, Character>();
  for (const h of stage.heroes.slice(1)) others.set(h.file, await load(h.file, h.clips));
  const models = new Set([...(stage.encounter?.waves.flatMap((w) => w.spawns.map((s) => s.category.model)) ?? []), ...stage.mechanics.flatMap((m) => (m.actors ?? []).map((a) => a.file))]);
  for (const m of models) if (!others.has(m)) others.set(m, await load(m, FOE_CLIPS));
  return { first, others };
}

/** A game and a thumb: `tap` presses for four ticks, `hold` and `lift` keep a button down, `stick` pushes, `run` ticks. */
export async function play(stage: StageDef, measure: Parameters<typeof createGame>[5] = {}) {
  const { first, others } = await charactersOf(stage);
  const game: Game = await createGame(stage, first as never, [], others, undefined, measure);
  const latch: Latch = createLatch();
  const frames: WorldFrame[] = [];
  let t = 0;
  const taps: { b: Button; until: number }[] = [];
  const run = (ticks: number, each?: (i: number) => void) => {
    for (let i = 0; i < ticks; i += 1) {
      each?.(i);
      for (const k of taps.filter((x) => x.until === t)) latch.release('touch', k.b);
      game.tick(latch.frame(t++));
      frames.push(structuredClone(game.frames.cur));
    }
  };
  const tap = (b: Button) => { latch.press('touch', b); taps.push({ b, until: t + 4 }); };
  const hold = (b: Button) => latch.press('touch', b);
  const lift = (b: Button) => latch.release('touch', b);
  const stick = (v: Vec2, sprint: 'off' | 'held' = 'off') => latch.stick('touch', v, sprint);
  return { game, latch, frames, run, tap, hold, lift, stick, hero: () => heroOf(game.frames.cur), cur: () => game.frames.cur, tick: () => t };
}
