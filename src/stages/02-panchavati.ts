import { defineStage, edgeOf, hills } from '../sim/stage';
import { defineArena, type Box } from '../sim/combat/arena';
import { defineEncounter } from '../sim/combat/encounter';
import ram from '../heroes/ram';
import brute from '../foes/brute';
import archer from '../foes/archer';
import spear from '../foes/spear';
import sword from '../foes/sword';

const log = (x: number, z: number, length: number, yaw: number): Box => ({ at: [x, 0, z], size: [length, 0.7, 0.6], yaw, art: 'log' });
const boulder = (x: number, z: number, yaw: number): Box => ({ at: [x, 0, z], size: [2.4, 1.8, 2.1], yaw, art: 'boulder' });
const ruin = (x: number, z: number, size: Box['size'], yaw: number): Box => ({ at: [x, 0, z], size, yaw, art: 'ruin' });
const wall = (x: number, z: number, size: Box['size'], yaw: number): Box => ({ at: [x, 0, z], size, yaw, art: 'wall' });

/** Logs across the way in, the ruined ashram's broken front wall across the clearing, and its back wall and sides at the far end. */
const LOGS = [log(-3, -12, 4.2, 0.35), log(7, -6, 3.6, -0.5), log(-5, 17, 4, 0.9)];
const BOULDERS = [boulder(-9, -2, 0.4), boulder(11, 14, 0.8)];
const LOW_RUINS = [ruin(-7, 6, [5, 1.1, 0.6], 0.1), ruin(6, 6.5, [4, 1.1, 0.6], -0.15), ruin(-6, 24, [0.6, 1.2, 5], 0), ruin(6.5, 23.5, [0.6, 1.1, 4], 0.1)];
const HIGH_WALLS = [wall(-0.5, 7, [4.5, 2.4, 0.7], -0.05), wall(0, 28, [10, 2.6, 0.7], 0)];

/** The ashram's clearing is flat ground, so every block stands at y 0; the forest's hills rise around it. */
const CLEARING = [0, 8] as const;
const FOREST = hills({ amp: 1.4, scale: 26, seed: 23 });
const ramp = (d: number) => {
  const t = Math.max(0, Math.min(1, (d - 22) / 12));
  return t * t * (3 - 2 * t);
};

/**
 * The forest near Panchavati at dusk: rakshasas hold the ruined ashram across the clearing. Four waves, a checkpoint after
 * the second and the third. The last wave comes round the ashram's back wall while two of the third may still stand, so up
 * to eight demons fight at once.
 */
export default defineStage({
  hero: ram,
  light: 'dusk',
  seed: 23,
  ground: { size: 100, height: (x, z) => FOREST(x, z) * ramp(Math.hypot(x - CLEARING[0], z - CLEARING[1])), pathWidth: 1.8 },
  path: [[0, -46], [0, -28], [2, -14], [3, 0], [3, 7], [1, 16], [0, 22], [0, 26]],
  spawn: { at: [0, -28], yaw: 0 },
  scatter: [
    { kind: 'tree', count: 70, ring: [10, 48], avoidPath: 4, gap: 2.6, scale: [0.85, 1.3] },
    { kind: 'rock', count: 18, ring: [8, 46], avoidPath: 2.5, gap: 3 },
    { kind: 'bush', count: 36, ring: [6, 46], avoidPath: 1.6 },
    { kind: 'grass', count: 1600, ring: [0, 40], avoidPath: 0.6 },
  ],
  mechanics: [],
  arena: defineArena({
    blocks: [...LOGS, ...BOULDERS, ...LOW_RUINS, ...HIGH_WALLS],
    cover: [
      { kind: 'props', kinds: ['tree', 'rock'] },
      ...[...LOGS, ...LOW_RUINS].map((b) => edgeOf(b, { height: 'low', vaultable: true })),
      ...[...BOULDERS, ...HIGH_WALLS].map((b) => edgeOf(b, { height: 'high', vaultable: false })),
    ],
  }),
  encounter: defineEncounter({
    waves: [
      { name: 'scouts', trigger: { kind: 'start' }, spawns: [{ category: archer, at: [-6, 10] }, { category: archer, at: [7, 11] }, { category: brute, at: [0, 14] }] },
      { name: 'pack', trigger: { kind: 'cleared', left: 1 }, spawns: [{ category: sword, at: [14, 2], role: 'flank' }, { category: sword, at: [12, -4] }, { category: spear, at: [-13, 8] }] },
      { name: 'warband', trigger: { kind: 'enter', at: [2, 12], radius: 6 }, spawns: [{ category: brute, at: [0, 24] }, { category: spear, at: [-3, 25] }, { category: archer, at: [4, 25] }, { category: sword, at: [-11, 20] }] },
      {
        name: 'horde', trigger: { kind: 'cleared', left: 2 },
        spawns: [{ category: brute, at: [-8, 34] }, { category: brute, at: [8, 34] }, { category: archer, at: [-13, 31] }, { category: archer, at: [13, 31] }, { category: spear, at: [0, 38] }, { category: sword, at: [15, 22] }],
      },
    ],
    checkpoints: [{ after: 'pack', at: [3, -2], yaw: 0 }, { after: 'warband', at: [2, 12], yaw: 0 }],
  }),
});
