import type { Vec2 } from '../../sim/math';
import { defineStage } from '../../sim/stage';
import { defineArena } from '../../sim/combat/arena';
import ram from '../../heroes/ram';
import laxman from '../../heroes/laxman';
import { CHASE_BLOCKS, chaseDressing, dressing } from './dress';
import { embers, fellings, ornaments, shipFire, type Felling } from './fire';
import { along, CHASE_MARKS, chaseHeight, floorHalf, LANE, SIZE } from './lane';
import { river } from './river';
import { thorns, type ThornWall } from './thorns';
import { probe } from './probe';

/** The burning trees that crash across the lane: the archive's fell1 and fell2, and the ones by the river and on the last run. */
export const FELLINGS: readonly Felling[] = [
  { base: along(-70.6, 5.8), toward: -1, scale: 1.6 },
  { base: along(-55.2, -5.8), toward: 1, scale: 1.6 },
  { base: along(-46.5, 5.6), toward: -1, scale: 1.55 },
  { base: along(31.5, -5.8), toward: 1, scale: 1.6 },
  { base: along(47, 5.8), toward: -1, scale: 1.6 },
];

export const THORN_WALLS: readonly ThornWall[] = [{ z: -38.4, hp: 2 }, { z: -21.6, hp: 3 }, { z: 57.5, hp: 2 }];

const DRESSING = chaseDressing();

/** Where the ship's fire may land: three files down the lane through every stretch it burns. */
function fireSpots(from: number, to: number): Vec2[] {
  const out: Vec2[] = [];
  let i = 0;
  for (let z = from; z < to; z += 2.6, i += 1) out.push(along(z, [-3.2, 0.4, 3.4][i % 3]! + Math.sin(z) * 0.6));
  return out;
}
const SPOTS = [...fireSpots(-82, -14), ...fireSpots(33, 84)];

/** Embers over the lane wherever a tree burns near it. */
const EMBERS: Vec2[] = [...DRESSING, ...FELLINGS.map((f) => ({ kind: 'burning' as const, at: f.base }))]
  .filter((p) => p.kind === 'burning')
  .flatMap((p, i) => [0, 1].map((k): Vec2 => [p.at[0] + Math.sin(i * 3.7 + k * 2) * 1.6, p.at[1] + Math.cos(i * 2.9 + k * 2) * 1.6]))
  .filter(([x, z]) => Math.abs(x - along(z)[0]) < floorHalf(z) + 7);

/** The chase's world: the gully from the empty hut south through fire, thorns, the hollow, the river and the last run to the ridge. */
export default defineStage({
  heroes: [ram, laxman],
  light: 'red-sky',
  seed: 51,
  ground: { size: SIZE, height: chaseHeight, pathWidth: 2 },
  path: LANE,
  spawn: { at: CHASE_MARKS.yard, yaw: 0 },
  scatter: [],
  mechanics: [
    dressing(DRESSING),
    fellings(FELLINGS),
    shipFire({ spots: SPOTS, zones: [{ from: -82, to: -45, every: 2.4 }, { from: -45, to: -16, every: 3 }, { from: 33, to: 83, every: 2.6 }] }),
    embers(EMBERS),
    thorns(THORN_WALLS),
    river(undefined),
    ornaments([{ at: CHASE_MARKS.anklet }, { at: CHASE_MARKS.armlet }, { at: CHASE_MARKS.earring }]),
    probe(LANE),
  ],
  arena: defineArena({ blocks: CHASE_BLOCKS }),
});
