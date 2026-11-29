import ram from '../heroes/ram';
import { defineEncounter } from '../sim/combat/encounter';
import shade from '../foes/shade';
import maricha from '../foes/maricha';
import { panchavati } from '../world/panchavati/world';
import { MARKS, type MarkName } from '../world/panchavati/layout';

/**
 * Chapter 1's hunt as a plain stage, `?stage=hunt`: the world and its fights without the story, for proofs and stills.
 * `&at=<mark>&face=<mark>` starts the hero elsewhere; `&fight=brook|ring|maricha` starts that fight at once.
 */
const search = (globalThis as { location?: { search: string } }).location?.search ?? '';
const mark = (key: string, fallback: MarkName): MarkName => {
  const asked = new RegExp(`[?&]${key}=(\\w+)`).exec(search)?.[1];
  return asked !== undefined && asked in MARKS ? (asked as MarkName) : fallback;
};

const FIGHTS = {
  brook: [{ category: shade, at: [4, 3] }, { category: shade, at: [-4, 5] }, { category: shade, at: [2, -5] }],
  ring: [0, 1, 2, 3, 4, 5].map((i) => ({ category: shade, at: [MARKS.glade[0] + Math.sin(i * 1.047) * 6, MARKS.glade[1] + Math.cos(i * 1.047) * 6] as const })),
  maricha: [{ category: maricha, at: MARKS.clearingFar }],
} as const;
const fight = /[?&]fight=(\w+)/.exec(search)?.[1];

export default panchavati({
  heroes: [ram],
  at: mark('at', 'yard'),
  face: mark('face', 'edge'),
  encounter: defineEncounter({
    waves: fight !== undefined && fight in FIGHTS
      ? [{ name: fight, trigger: { kind: 'start' }, spawns: FIGHTS[fight as keyof typeof FIGHTS] }]
      : [
          { name: 'brook', trigger: { kind: 'enter', at: MARKS.brookFar, radius: 7 }, spawns: FIGHTS.brook },
          { name: 'ring', trigger: { kind: 'enter', at: MARKS.glade, radius: 8 }, spawns: FIGHTS.ring },
          { name: 'maricha', trigger: { kind: 'enter', at: MARKS.clearing, radius: 9 }, spawns: FIGHTS.maricha },
        ],
    checkpoints: [],
  }),
});
