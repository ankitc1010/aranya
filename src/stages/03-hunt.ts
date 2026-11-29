import ram from '../heroes/ram';
import { defineEncounter } from '../sim/combat/encounter';
import shade from '../foes/shade';
import maricha from '../foes/maricha';
import { panchavati } from '../world/panchavati/world';
import { MARKS, type MarkName } from '../world/panchavati/layout';

/**
 * Chapter 1's hunt as a plain stage, `?stage=hunt`: the world and its fights without the story, for proofs and stills.
 * `&at=<mark>&face=<mark>` starts the hero elsewhere.
 */
const search = (globalThis as { location?: { search: string } }).location?.search ?? '';
const mark = (key: string, fallback: MarkName): MarkName => {
  const asked = new RegExp(`[?&]${key}=(\\w+)`).exec(search)?.[1];
  return asked !== undefined && asked in MARKS ? (asked as MarkName) : fallback;
};

export default panchavati({
  heroes: [ram],
  at: mark('at', 'yard'),
  face: mark('face', 'edge'),
  encounter: defineEncounter({
    waves: [
      { name: 'brook', trigger: { kind: 'enter', at: MARKS.brookFar, radius: 7 }, spawns: [{ category: shade, at: [4, 3] }, { category: shade, at: [-4, 5] }, { category: shade, at: [2, -5] }] },
      { name: 'ring', trigger: { kind: 'enter', at: MARKS.glade, radius: 8 }, spawns: [0, 1, 2, 3, 4, 5].map((i) => ({ category: shade, at: [MARKS.glade[0] + Math.sin(i * 1.047) * 6, MARKS.glade[1] + Math.cos(i * 1.047) * 6] as const })) },
      { name: 'maricha', trigger: { kind: 'enter', at: MARKS.clearing, radius: 9 }, spawns: [{ category: maricha, at: MARKS.clearingFar }] },
    ],
    checkpoints: [{ after: 'brook', at: MARKS.brookFar, yaw: 0.8 }, { after: 'ring', at: MARKS.gladeFar, yaw: 0.8 }],
  }),
});
