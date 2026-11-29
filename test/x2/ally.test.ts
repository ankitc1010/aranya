import { describe, expect, it } from 'vitest';
import gym from '../../src/stages/50-gym';
import ram from '../../src/heroes/ram';
import laxman from '../../src/heroes/laxman';
import sword from '../../src/foes/sword';
import { defineStage, type StageDef } from '../../src/sim/stage';
import { defineEncounter } from '../../src/sim/combat/encounter';
import type { HeroDef } from '../../src/sim/hero';
import type { ActorId } from '../../src/sim/combat/actor';
import type { CategoryDef } from '../../src/sim/combat/foe';
import type { WorldFrame } from '../../src/sim/combat/world';
import { play } from './game';

/**
 * The brothers' AI on the real world (DESIGN_LAXMAN section 4), on the gym's flat ground with its blocks and targets
 * cleared: the brother the player plays stands still, his brother runs on his ally brain, and one demon comes on.
 */
const still = (h: HeroDef<string>): HeroDef<string> => ({ file: h.file, clips: h.clips, kit: h.kit, brain: h.brain });
const DEMON = 100 as ActorId;
const at = (f: WorldFrame, id: ActorId) => f.actors.find((a) => a.id === id)!;
const flat = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);

function arena(heroes: StageDef['heroes'], demon: CategoryDef<string>, from: readonly [number, number]): StageDef {
  const { arena: _, ...open } = gym;
  return defineStage({
    ...open, heroes, mechanics: [], scatter: [], spawn: { at: [0, 0], yaw: 0 },
    encounter: defineEncounter({ waves: [{ name: 'one', trigger: { kind: 'start' }, spawns: [{ category: demon, at: from }] }], checkpoints: [] }),
  });
}

describe("Laxman's AI protects Ram", () => {
  it('meets a sword demon that runs at a still Ram between them, and the demon turns on him', async () => {
    const RAM = 1 as ActorId, LAX = 2 as ActorId;
    const p = await play(arena([still(ram), laxman], sword, [0, 14]));
    let closeAt: number | null = null, metAt: number | null = null, turnedAt: number | null = null;
    p.run(60 * 8, () => {
      const f = p.cur();
      if (f.tick < 0) return;
      const r = at(f, RAM).pos, l = at(f, LAX).pos, d = at(f, DEMON)?.pos;
      if (d === undefined) return;
      if (closeAt === null && flat(d, r) <= 8) closeAt = f.tick;
      const between = flat(d, l) < flat(d, r) && flat(d, l) <= 2.5;
      if (closeAt !== null && metAt === null && between) metAt = f.tick;
      if (metAt !== null && turnedAt === null && at(f, DEMON).target === LAX) turnedAt = f.tick;
    });
    expect(closeAt).not.toBeNull();
    expect(metAt, 'Laxman between them').not.toBeNull();
    expect((metAt! - closeAt!) / 60).toBeLessThanOrEqual(2.5);
    expect(turnedAt, 'the demon after Laxman').not.toBeNull();
  });
});

describe("Ram's AI keeps his distance", () => {
  it('holds 9 to 15 m from a demon that walks at him', async () => {
    const LAX = 1 as ActorId, RAM = 2 as ActorId;
    // It walks, and strikes only from close in, so nothing it does carries it across the band in one bound.
    const walker = { ...sword, locomotion: { walk: 1.4, run: 1.4, sprint: 1.4 }, attacks: sword.attacks.map((a) => ({ ...a, range: [0, 2] as const })) } as unknown as CategoryDef<string>;
    const p = await play(arena([still(laxman), ram], walker, [1.4, -14]));
    const gaps: number[] = [];
    p.run(60 * 9, () => {
      const f = p.cur();
      const d = at(f, DEMON);
      if (f.tick >= 120 && d !== undefined) gaps.push(flat(d.pos, at(f, RAM).pos));
    });
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8.5);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(15.5);
    expect(flat(at(p.cur(), RAM).pos, at(p.cur(), LAX).pos)).toBeLessThanOrEqual(16.5);
  });
});
