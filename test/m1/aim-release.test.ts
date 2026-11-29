import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/sim/math';
import { parseCharacter, type Character } from '../../src/sim/character';
import { FOE_CLIPS } from '../../src/sim/combat/foe';
import { createGame, heroOf } from '../../src/sim/game';
import { createLatch } from '../../src/sim/input';
import type { StageDef } from '../../src/sim/stage';
import { trainingTarget } from '../../src/mechanics/training-target';
import gym from '../../src/stages/50-gym';
import { createThumb } from '../f1/driver';

/*
 * The gym drive's worst pose jump after A1: Aim let go with the bow drawn at a target, the upper body coming back to
 * the legs' pose over a still idle. Played on the real world in Node, judged by the world's own probe from the tick
 * Aim is let go. Run: npx vitest run test/m1/aim-release.test.ts --silent=false
 */

const chars = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
async function load(file: string, clips: Parameters<typeof parseCharacter>[2]): Promise<Character> {
  const b = readFileSync(resolve(chars, `${file}.glb`));
  const r = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), JSON.parse(readFileSync(resolve(chars, `${file}.json`), 'utf8')), clips);
  if (!r.ok) throw new Error(`${file}: ${JSON.stringify(r.errors)}`);
  return r.value as unknown as Character;
}

interface Script { readonly spawn: Vec2; readonly yaw: number; readonly targets: StageDef['mechanics']; readonly run: { readonly to: Vec2; readonly from: number; readonly until: number }; readonly aim: number; readonly fire: number | null; readonly letGo: number }

async function letGo(s: Script) {
  const stage: StageDef = { ...gym, spawn: { at: s.spawn, yaw: s.yaw }, mechanics: s.targets };
  const game = await createGame(stage, (await load('rama', stage.heroes[0].clips)) as never, [], new Map([['rk_archer', await load('rk_archer', FOE_CLIPS)]]), undefined, { heroHealth: 100_000 });
  const latch = createLatch(), thumb = createThumb(latch);
  let drawn = false;
  for (let tick = 0; tick < s.letGo + 90; tick += 1) {
    thumb(game.frames.cur, tick >= s.run.from && tick < s.run.until ? s.run.to : null);
    if (tick === s.aim) latch.press('pad', 'aim');
    if (tick === s.fire) latch.press('pad', 'fire');
    if (s.fire !== null && tick === s.fire + 1) latch.release('pad', 'fire');
    if (tick === s.letGo) {
      drawn = heroOf(game.frames.cur).upper === 'draw';
      latch.release('pad', 'aim');
      game.probe.reset();
    }
    game.tick(latch.frame(tick));
  }
  return { drawn, upper: heroOf(game.frames.cur).upper ?? null, jump: game.probe.read().poseJumpDeg };
}

describe('gate: letting go of Aim with the bow drawn, pose jump at most 1.5 from that tick on', () => {
  it.each([
    // The drive's draw while running: north at a run, Aim, stop, loose, the bow drawn again, Aim let go standing.
    ['drawn at the target ahead after a run and a loose', { spawn: [0, 10], yaw: 0, targets: gym.mechanics, run: { to: [0, 60], from: 0, until: 60 }, aim: 30, fire: 96, letGo: 138 }],
    // Standing, the bow drawn at a target behind him and to his left, so he turns to it before he lets go.
    ['drawn at a target behind him, standing', { spawn: [0, 0], yaw: 0, targets: [trainingTarget({ at: [-8, -8], health: 1e6 })], run: { to: [0, 60], from: 0, until: 40 }, aim: 50, fire: null, letGo: 150 }],
  ] as const)('%s', async (name, s) => {
    const r = await letGo(s as Script);
    const w = r.jump.worst;
    console.log(`[aim release] ${name}: ratio ${r.jump.worstRatio.toFixed(2)}${w ? ` (${w.jumpDeg.toFixed(2)} deg on ${w.joint}, ${w.from} -> ${w.to})` : ''}`);
    expect([name, r.drawn, r.upper]).toEqual([name, true, null]);
    expect([name, r.jump.worstRatio <= 1.5]).toEqual([name, true]);
  });
});
