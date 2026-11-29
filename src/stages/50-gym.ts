import { defineStage } from '../sim/stage';
import { defineArena } from '../sim/combat/arena';
import ram from '../heroes/ram';
import { trainingTarget } from '../mechanics/training-target';

/**
 * The gym: flat ground where every move of Ram's can be driven and measured before the demons arrive. A waist-high
 * ruin to vault and crouch behind, a high wall to peek round, a log, rocks and trees, four targets at 22 to 38 m, and
 * a sparring target that swats on a beat. No encounter, so no demon code runs.
 */
export default defineStage({
  hero: ram,
  light: 'morning',
  seed: 50,
  ground: { size: 90, height: () => 0, pathWidth: 1.4 },
  path: [[0, -12], [0, 44]],
  spawn: { at: [0, 0], yaw: 0 },
  scatter: [
    { kind: 'tree', count: 10, ring: [14, 36], avoidPath: 4, gap: 5, scale: [0.9, 1.2] },
    { kind: 'rock', count: 6, ring: [10, 32], avoidPath: 3, gap: 4 },
    { kind: 'grass', count: 1400, ring: [0, 32], avoidPath: 0.6 },
  ],
  mechanics: [
    trainingTarget({ at: [0, 22] }),
    trainingTarget({ at: [-7, 29] }),
    trainingTarget({ at: [8, 34] }),
    trainingTarget({ at: [-3, 38] }),
    // Three swats down him; three quick-draws from the ground win the last stand back.
    trainingTarget({ at: [-7, 3], health: 50, spar: { every: 2.5, damage: 34 } }),
  ],
  arena: defineArena({
    blocks: [
      { at: [0, 0, 8], size: [6, 1.1, 0.6], yaw: 0, art: 'ruin' },
      { at: [8, 0, 13], size: [4, 2.4, 0.7], yaw: 0, art: 'wall' },
      { at: [-8, 0, 14], size: [4, 0.7, 0.6], yaw: 0.3, art: 'log' },
    ],
    cover: [
      { kind: 'edge', from: [-3, 8], to: [3, 8], height: 'low', every: 1.2, vaultable: true },
      { kind: 'edge', from: [6, 13], to: [10, 13], height: 'high', every: 1.2, vaultable: false },
      { kind: 'edge', from: [-9.9, 13.4], to: [-6.1, 14.6], height: 'low', every: 1.2, vaultable: true },
      { kind: 'props', kinds: ['tree', 'rock'] },
    ],
  }),
});
