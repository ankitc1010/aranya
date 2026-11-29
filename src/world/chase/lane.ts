import type { Vec2 } from '../../sim/math';
import { hills, nearestOnPath } from '../../sim/stage';

/**
 * The chase runs south (+z) down a gully through burning forest: 0.07 m for each of the archive's 3000 px of strip,
 * its meander doubled. The gully's walls are too steep to climb, so the lane is the archive's thicket in 3D. It opens
 * into the yard at the hut, the hollow of the ambush, the valley of the river, and the ridge at the south end.
 */
export const LANE: readonly Vec2[] = [
  [0, -92], [1, -80], [-3, -68], [2, -56], [4, -44], [0, -32], [-3, -20], [0, -8], [2, 4], [0, 16], [-2, 28], [1, 40], [4, 52], [0, 64], [-3, 76], [0, 86], [0, 97],
];

export const SIZE = 220;
const HALF_WORLD = SIZE / 2;

/** The archive's z in px to the lane's z in metres. */
export const zOf = (px: number): number => px * 0.07 - 100;

/** The lane's centre at `z`, `east` metres off it (east is +x). */
export function along(z: number, east = 0): Vec2 {
  for (let i = 1; i < LANE.length; i += 1) {
    const a = LANE[i - 1]!, b = LANE[i]!;
    if (z <= b[1]) return [a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + east, z];
  }
  return [LANE[LANE.length - 1]![0] + east, z];
}

export const RIVER = { north: 12, south: 26, bed: -0.85, valley: 32 } as const;
export const RIDGE = { foot: 70, crest: 91, top: 6, edge: 95.5 } as const;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (a: number, b: number, c: number, d: number, x: number) => smooth(a, b, x) * (1 - smooth(c, d, x));

/** Half the gully floor's width at `z`: the yard and the hollow open out; the ridge's top is wide. */
export function floorHalf(z: number): number {
  return 6.5 + 6 * (1 - smooth(-86, -80, z)) + 9 * bump(-20, -12, 6, 12, z) + 4 * smooth(80, 88, z);
}

const FOREST = hills({ amp: 1.6, scale: 17, seed: 51 });
const FLOOR = hills({ amp: 0.35, scale: 7, seed: 52 });

/** The river's channel depth profile across z: 0 on the banks, 1 on the bed. */
export function riverDepth(x: number, z: number): number {
  const cx = along(z)[0];
  return bump(RIVER.north - 0.5, RIVER.north + 1.6, RIVER.south - 1.6, RIVER.south + 0.5, z) * (1 - smooth(RIVER.valley - 4, RIVER.valley, Math.abs(x - cx)));
}

/** The ground. Physics and the renderer both sample this through the stage, eased flat under the lane's centre. */
export function chaseHeight(x: number, z: number): number {
  const { dist } = nearestOnPath(LANE, x, z);
  const half = floorHalf(z);
  const cx = along(z)[0];
  const inValley = bump(RIVER.north - 4, RIVER.north - 1, RIVER.south + 1, RIVER.south + 4, z);
  const gully = 5.5 * smooth(half, half + 2.6, dist) * (1 - inValley * (1 - smooth(RIVER.valley - 2, RIVER.valley + 1, Math.abs(x - cx))));
  const rim = FOREST(x, z) * smooth(half + 2, half + 9, dist);
  const floor = FLOOR(x, z) * (1 - smooth(half - 2, half, dist)) * (1 - inValley);
  const river = RIVER.bed * riverDepth(x, z);
  // The lane climbs to the ridge, whose far side falls sheer to the plain the Pushpaka escapes over.
  const ridge = RIDGE.top * smooth(RIDGE.foot, RIDGE.crest, z) - (RIDGE.top + 13) * smooth(RIDGE.edge + 0.5, RIDGE.edge + 6, z);
  const ridgeSides = 4 * smooth(RIDGE.foot, RIDGE.crest, z) * smooth(16, 21, Math.abs(x - cx)) * (1 - smooth(RIDGE.edge, RIDGE.edge + 3, z));
  const edge = 10 * smooth(HALF_WORLD - 7, HALF_WORLD - 1, Math.max(Math.abs(x), -z));
  return floor + gully + rim + river + ridge + ridgeSides + edge;
}

/** The archive's marks, in metres on the lane; the ship's are its stations, `SHIP_UP` above the ground. */
export const SHIP_UP = 13;
const AHEAD = 30;

export const CHASE_MARKS = {
  hut: [0, -97],
  door: [0, -94.6],
  seat: [-3.4, -92.4],
  flowers: [2.8, -91.6],
  yard: along(zOf(165)),
  meet: along(zOf(172), 2.4),
  look: along(zOf(330)),
  sky: [along(zOf(330))[0], SHIP_UP + 4, zOf(330)],
  fell1: along(zOf(420)),
  fell2: along(zOf(640)),
  brake: along(zOf(790)),
  overBrake: [along(zOf(790) + AHEAD)[0], SHIP_UP, zOf(790) + AHEAD],
  thornsA: along(zOf(880)),
  anklet: along(zOf(1010), 4.2),
  thornsB: along(zOf(1120)),
  hollow: along(zOf(1250)),
  overHollow: [along(zOf(1250) + AHEAD)[0], SHIP_UP, zOf(1250) + AHEAD],
  ambush: along(zOf(1400)),
  overAmbush: [along(zOf(1400))[0], SHIP_UP + 3, zOf(1400) + 12],
  bank: along(RIVER.north - 3.5),
  overFord: [along(RIVER.south)[0], SHIP_UP, RIVER.south + 8],
  ford: along((RIVER.north + RIVER.south) / 2),
  farBank: along(RIVER.south + 3),
  overBank: [along(RIVER.south + AHEAD)[0], SHIP_UP, RIVER.south + AHEAD],
  armlet: along(RIVER.south + 5, -3.6),
  rise: along(36.5),
  overRise: [along(36.5 + AHEAD)[0], SHIP_UP, 36.5 + AHEAD],
  thornsC: along(57.5),
  earring: along(69, 3.6),
  lastFoes: along(76),
  overThorns: [along(60)[0], SHIP_UP, 66],
  overLast: [along(80)[0], SHIP_UP + 2, 86],
  ridgeFoot: along(RIDGE.foot + 4),
  ridge: along(RIDGE.crest + 1.5),
  ridgeL: along(RIDGE.crest + 2.5, -2.2),
  ridgeR: along(RIDGE.crest + 2.5, 2.2),
  overRidge: [along(RIDGE.edge)[0], SHIP_UP, RIDGE.edge + 8],
  beyond: [along(RIDGE.edge)[0] + 6, 40, HALF_WORLD + 60],
} as const satisfies Record<string, Vec2 | readonly [number, number, number]>;

export type ChaseMark = keyof typeof CHASE_MARKS;
