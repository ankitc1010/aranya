import type { Vec2 } from '../../sim/math';

/**
 * Panchavati in metres, reimagined from the archive's two maps (30-panchavati-ram.ts at 0.1 m a pixel, the Laxman
 * map folded onto the same hut). The leaf hut stands at the south-west by the Godavari; the deer's trail runs
 * north-east from its door through the treeline, over a fallen trunk, across the brook, through the bamboo, into the
 * glade of illusions and out to the clearing where Maricha is revealed. +z is north, +x east.
 */
export const MARKS = {
  hut: [-40, -38],
  /** Just outside the veranda's eave, where Sita stands. */
  door: [-37.3, -34.8],
  porch: [-36.3, -33.6],
  yard: [-34.6, -31.4],
  hutSide: [-43.6, -34.2],
  /** The morning's places: Laxman beside Ram in the yard, Sita by the ashoka, Laxman stepping toward the deer. */
  laxmanStand: [-36.7, -30.3],
  sitaAshoka: [-32.6, -33.5],
  laxmanWarn: [-33.2, -29.4],
  /** Sita's ashoka by the path, in flower. */
  ashoka: [-31.5, -35.5],
  /** Where Laxman practises: plantains to the east of the hut and a sparring post. */
  grove: [-30, -42],
  hearth: [-37.7, -33.9],
  /** The bank of the Godavari, west of the hut. */
  godavari: [-53, -36],
  edge: [-27, -24],
  bend: [-18, -16],
  brookNear: [-10, -9],
  brook: [-7, -6],
  brookFar: [-1.5, -0.5],
  thicket: [6, 4],
  bamboo: [12, 9],
  gladeEdge: [19.5, 15.5],
  glade: [25, 21],
  gladeFar: [30, 26],
  clearingEdge: [34.5, 31],
  clearing: [40, 37],
  clearingFar: [45, 42],
} as const satisfies Record<string, Vec2>;

export type MarkName = keyof typeof MARKS;

/** The deer's trail, door to clearing. The ground flattens under it and the renderer paints it. */
export const TRAIL: readonly Vec2[] = [
  MARKS.door, MARKS.yard, [-31, -28], MARKS.edge, [-22, -19], MARKS.bend, [-13, -12], MARKS.brookNear, MARKS.brook,
  MARKS.brookFar, [2.5, 1.5], MARKS.thicket, MARKS.bamboo, [16, 12.5], MARKS.gladeEdge, MARKS.glade, MARKS.gladeFar,
  MARKS.clearingEdge, MARKS.clearing, MARKS.clearingFar,
];

/** The brook's centre line, north-west to south-east, crossing the trail at `brook`. */
export const BROOK: readonly Vec2[] = [[-26, 14], [-17, 4], [-11, -1.5], MARKS.brook, [-2.5, -11], [3, -18], [10, -27]];

/** The Godavari's centre line, beyond the bank west of the hut. */
export const RIVER_X = -60;

/** Open ground: no tree, rock or bush scatters here. */
export const CLEARINGS = {
  hut: [MARKS.hut[0] + 4, MARKS.hut[1] + 3, 16],
  grove: [MARKS.grove[0], MARKS.grove[1], 6],
  glade: [MARKS.glade[0], MARKS.glade[1], 10],
  clearing: [MARKS.clearing[0], MARKS.clearing[1], 11],
} as const satisfies Record<string, readonly [number, number, number]>;

/** Laxman draws the line this far from the hut's centre. The archive's line was 75 px. */
export const REKHA_RADIUS = 7.5;

/** Points `step` metres apart along a polyline. */
export function along(line: readonly Vec2[], step: number): { readonly at: Vec2; readonly yaw: number }[] {
  const out: { at: Vec2; yaw: number }[] = [];
  let carry = 0;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const [ax, az] = line[i]!, [bx, bz] = line[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(bx - ax, bz - az);
    for (let d = carry; d < len; d += step) out.push({ at: [ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len], yaw });
    carry = (carry - len) % step;
    if (carry < 0) carry += step;
  }
  return out;
}

/** Distance from a point to a polyline. */
export function distTo(line: readonly Vec2[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const [ax, az] = line[i]!, [bx, bz] = line[i + 1]!;
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** `n` ground points evenly round `centre` at `radius`, the first `turn` radians from north (+z). */
export function ring(centre: Vec2, radius: number, n: number, turn = 0): readonly Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = turn + (i / n) * Math.PI * 2;
    return [centre[0] + Math.sin(a) * radius, centre[1] + Math.cos(a) * radius] as const;
  });
}
