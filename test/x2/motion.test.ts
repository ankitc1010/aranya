import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import gym from '../../src/stages/50-gym';
import laxman from '../../src/heroes/laxman';
import ram from '../../src/heroes/ram';
import { defineStage } from '../../src/sim/stage';
import type { HeroDef } from '../../src/sim/hero';
import type { Vec2 } from '../../src/sim/math';
import { play } from './game';

/**
 * Laxman's motion in the game. His clips' own gates (feet, pose jumps, soles, lean) are M1's, in test/m1/laxman.test.ts,
 * on his real kit. Here: the file the game ships is the file M5 baked, and a guard let go eases back to his arms without
 * a jump, the case M5's eased release left untested. Judged by the world's own probe, from the tick Aim is let go.
 */
const still = (h: HeroDef<string>): HeroDef<string> => ({ file: h.file, clips: h.clips, kit: h.kit, brain: h.brain });
const chars = (dir: string, f: string) => readFileSync(resolve(import.meta.dirname, '..', '..', dir, 'chars', f));

describe("Laxman's motion", () => {
  it('ships the clips M5 baked, byte for byte', () => {
    for (const f of ['laxman.glb', 'laxman.json']) expect(chars('public', f).equals(chars('assets', f)), f).toBe(true);
  });

  it.each([
    ['standing', null, null],
    ['strafing right', [1, 0], null],
    ['strafing back, then still as it drops', [0, -1], 70],
  ] as const)('a guard let go %s: pose jump at most 1.5 from that tick on', async (_, stick, stop) => {
    const p = await play(defineStage({ ...gym, heroes: [still(laxman), still(ram)], mechanics: [] }));
    p.run(20);
    if (stick !== null) p.stick(stick as Vec2);
    p.run(20);
    p.hold('aim');
    p.run(50);
    expect(['guard', 'block']).toContain(p.hero().upper);
    p.game.probe.reset();
    p.lift('aim');
    p.run(90, (i) => { if (i === stop) p.stick([0, 0]); });
    expect(p.hero().upper ?? null).toBeNull();
    const j = p.game.probe.read().poseJumpDeg;
    const w = j.worst;
    console.log(`[guard release] ratio ${j.worstRatio.toFixed(2)}${w ? ` (${w.jumpDeg.toFixed(2)} deg on ${w.joint}, ${w.from} -> ${w.to})` : ''}`);
    expect(j.worstRatio).toBeLessThanOrEqual(1.5);
  });
});
