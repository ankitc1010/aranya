import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import clearing from '../../src/stages/01-clearing';
import { defineStage } from '../../src/sim/stage';
import { parseCharacter } from '../../src/sim/character';
import { createGame } from '../../src/sim/game';
import { createLatch } from '../../src/sim/input';
import { DEFAULT_SETTINGS } from '../../src/sim/combat/controls';

/**
 * The aim gate on C1's Ram: Aim held and the bow drawn, the legs running in each of eight directions, the thumb swings
 * the aim 30 degrees in one tick. The probe times how long the bow takes to come within 3 degrees of the new aim and
 * stay there (SimMetrics.aimSettle).
 */
const dir = resolve(import.meta.dirname, '..', '..', 'public', 'chars');
const present = existsSync(resolve(dir, 'rama.glb'));
const STEP = 30;
/** Open flat ground: nothing to run into, so only the aim moves the bow. */
const open = defineStage({ ...clearing, ground: { size: 96, height: () => 0, pathWidth: 1 }, scatter: [], mechanics: [] });

describe.skipIf(!present)('the aim settles while the legs run (P1)', () => {
  it('in each of eight directions, the bow is within 3 degrees of a new aim inside 150 ms', async () => {
    const glb = readFileSync(resolve(dir, 'rama.glb'));
    const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), JSON.parse(readFileSync(resolve(dir, 'rama.json'), 'utf8')), clearing.heroes[0].clips);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const rows: string[] = [];
    let worst = 0;
    const results: ReturnType<Awaited<ReturnType<typeof createGame>>['probe']['read']>['aimSettle'][] = [];
    for (let k = 0; k < 8; k += 1) {
      const game = await createGame(open, parsed.value, parsed.warnings);
      const latch = createLatch();
      const a = (k * Math.PI) / 4;
      latch.press('touch', 'aim');
      let t = 0;
      for (; t < 40; t += 1) game.tick(latch.frame(t));
      latch.stick('touch', [Math.sin(a) * 0.9, Math.cos(a) * 0.9]);
      for (; t < 70; t += 1) game.tick(latch.frame(t));
      game.probe.reset();
      // A swing the height of the screen turns aimLook degrees, so this drag turns the aim STEP degrees right.
      for (const side of [1, -1, 1]) {
        latch.drag((side * STEP) / DEFAULT_SETTINGS.aimLook, 0);
        for (let i = 0; i < 30; i += 1, t += 1) game.tick(latch.frame(t));
      }
      const m = game.probe.read().aimSettle;
      const v = game.frames.cur.actors[0]!, u = game.frames.prev.actors[0]!;
      const speed = Math.hypot(v.pos[0] - u.pos[0], v.pos[2] - u.pos[2]) * 60;
      // The legs run: the capsule strafes at the run's speed whichever way the stick points from the aim.
      expect(speed, `direction ${k * 45} runs`).toBeGreaterThan(5);
      rows.push(`${k * 45}deg at ${speed.toFixed(1)} m/s: ${m.samples} aims, settle max ${m.maxMs.toFixed(0)} ms, settled within ${m.settledDeg.toFixed(2)} deg`);
      results.push(m);
      worst = Math.max(worst, m.maxMs);
    }
    console.log(rows.join('\n'));
    for (const [k, m] of results.entries()) {
      expect(m.samples, `direction ${k * 45}`).toBe(3);
      expect(m.maxMs, `direction ${k * 45}`).toBeLessThanOrEqual(150);
      expect(m.settledDeg, `direction ${k * 45}`).toBeLessThan(3);
    }
  }, 120_000);

  it('letting go of Aim while running eases the chest back, with no pose jump past the gate', async () => {
    const glb = readFileSync(resolve(dir, 'rama.glb'));
    const parsed = await parseCharacter(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), JSON.parse(readFileSync(resolve(dir, 'rama.json'), 'utf8')), clearing.heroes[0].clips);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const rows: string[] = [];
    for (let k = 0; k < 8; k += 1) {
      const game = await createGame(open, parsed.value, parsed.warnings);
      const latch = createLatch();
      const a = (k * Math.PI) / 4;
      latch.press('touch', 'aim');
      latch.stick('touch', [Math.sin(a) * 0.9, Math.cos(a) * 0.9]);
      let t = 0;
      for (; t < 70; t += 1) game.tick(latch.frame(t));
      game.probe.reset();
      latch.release('touch', 'aim');
      for (; t < 130; t += 1) game.tick(latch.frame(t));
      const j = game.probe.read().poseJumpDeg;
      rows.push(`${k * 45}deg: worst ratio ${j.worstRatio.toFixed(2)} (${j.worst?.joint} ${j.worst?.from} -> ${j.worst?.to})`);
      expect(j.worstRatio, `direction ${k * 45}`).toBeLessThanOrEqual(1.5);
    }
    console.log(rows.join('\n'));
  }, 120_000);
});
