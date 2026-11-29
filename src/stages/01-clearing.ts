import { defineStage, hills } from '../sim/stage';
import ram from '../heroes/ram';
import { sparringPost } from '../mechanics/sparring-post';

/** The slice: a small clearing in the morning light, a path through it, and two posts to strike and dash past. */
export default defineStage({
  heroes: [ram],
  light: 'morning',
  seed: 7,
  ground: { size: 96, height: hills({ amp: 1.8, scale: 30, seed: 7 }), pathWidth: 1.6 },
  path: [[-40, -10], [-12, -2], [0, 0], [16, 8], [40, 6]],
  spawn: { at: [0, 0], yaw: 0 },
  scatter: [
    { kind: 'tree', count: 70, ring: [14, 46], avoidPath: 3, gap: 2.5, scale: [0.8, 1.3] },
    { kind: 'rock', count: 14, ring: [8, 40], avoidPath: 2 },
    { kind: 'bush', count: 40, ring: [6, 44], avoidPath: 1.5 },
    { kind: 'grass', count: 2400, ring: [0, 30], avoidPath: 0.6 },
  ],
  mechanics: [sparringPost({ at: [6, 9] }), sparringPost({ at: [-9, 5], swingEvery: 1.8 })],
});
