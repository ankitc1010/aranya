import type { Vec2 } from '../../sim/math';
import { defineMechanic, type MechanicSpec } from '../../sim/mechanic';
import { defineArena, type Box } from '../../sim/combat/arena';
import type { EncounterDef } from '../../sim/combat/encounter';
import { defineStage, hills, seeded, type PanchavatiKind, type StageDef } from '../../sim/stage';
import { along, BROOK, CLEARINGS, distTo, MARKS, RIVER_X, TRAIL, type MarkName } from './layout';

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const HILLS = hills({ amp: 1.7, scale: 24, seed: 30 });

/** Rolling forest floor, laid flat round the hut, the glade and the clearing, cut by the brook's bed, falling to the river. */
function groundHeight(x: number, z: number): number {
  let flat = 1;
  for (const [cx, cz, r] of Object.values(CLEARINGS)) flat = Math.min(flat, smooth(r * 0.6, r * 1.4, Math.hypot(x - cx, z - cz)));
  const bed = 0.5 * (1 - smooth(0.9, 2.6, distTo(BROOK, x, z)));
  const bank = 1.6 * smooth(RIVER_X + 14, RIVER_X + 5, x);
  return HILLS(x, z) * flat - bed - bank;
}

type Prop = { readonly kind: PanchavatiKind; readonly at: Vec2; readonly yaw?: number; readonly scale?: number };

/** The hand-placed scenery: the hut, Sita's ashoka, the brook and its reeds, the bamboo grove, the plantains, the river. */
function scenery(): readonly Prop[] {
  const out: Prop[] = [];
  const r = seeded(31);
  // The door faces the yard, north-east.
  out.push({ kind: 'hut', at: MARKS.hut, yaw: Math.atan2(MARKS.yard[0] - MARKS.hut[0], MARKS.yard[1] - MARKS.hut[1]) });
  out.push({ kind: 'ashoka', at: MARKS.ashoka, yaw: 0.4, scale: 1.1 });
  out.push({ kind: 'ashoka', at: [-46, -30], yaw: 2, scale: 0.95 }, { kind: 'ashoka', at: [-27, -44], yaw: 4 });
  for (const p of along(BROOK, 1.15)) out.push({ kind: 'brook', at: p.at, yaw: p.yaw + Math.PI / 2 });
  for (const p of along(BROOK, 2.3)) {
    const side = r() < 0.5 ? -1 : 1;
    const off = 1.4 + r() * 0.6;
    if (Math.hypot(p.at[0] - MARKS.brook[0], p.at[1] - MARKS.brook[1]) < 3) continue;
    out.push({ kind: 'reed', at: [p.at[0] + Math.cos(p.yaw) * off * side, p.at[1] - Math.sin(p.yaw) * off * side], yaw: r() * 6.28, scale: 0.8 + r() * 0.5 });
  }
  // The bamboo grove crowds the trail on both sides from the thicket to the glade's edge.
  for (const p of along([MARKS.thicket, MARKS.bamboo, [16, 12.5], MARKS.gladeEdge], 2.6)) {
    for (const side of [-1, 1]) {
      const off = 3.2 + r() * 2.4;
      out.push({ kind: 'bamboo', at: [p.at[0] + Math.cos(p.yaw) * off * side, p.at[1] - Math.sin(p.yaw) * off * side], yaw: r() * 6.28, scale: 0.85 + r() * 0.35 });
    }
  }
  // The glade of illusions: a floor of moss and strange flowers inside a broken ring of standing stones.
  out.push({ kind: 'moss', at: MARKS.glade, yaw: 0.3 });
  for (let i = 0; i < 9; i += 1) {
    if (i === 6) continue;
    const a = (i / 9) * Math.PI * 2 + 0.2;
    out.push({ kind: 'stone', at: [MARKS.glade[0] + Math.sin(a) * 8.6, MARKS.glade[1] + Math.cos(a) * 8.6], yaw: a + Math.PI, scale: 0.85 + r() * 0.35 });
  }
  for (const [i, at] of ([[-31.5, -40], [-28.5, -41.5], [-30.5, -44.5], [-27.5, -45]] as const).entries()) out.push({ kind: 'plantain', at, yaw: i * 1.7, scale: 0.9 + i * 0.05 });
  for (let z = -68; z <= 68; z += 6) out.push({ kind: 'river', at: [RIVER_X + Math.sin(z * 0.05) * 2.5, z], yaw: Math.PI / 2 });
  for (let d = -64; d <= 64; d += 4) out.push({ kind: 'bound', at: [d, 65] }, { kind: 'bound', at: [d, -65] }, { kind: 'bound', at: [65, d] }, { kind: 'bound', at: [-65, d] });
  for (let z = -60; z <= 30; z += 3.4) out.push({ kind: 'reed', at: [RIVER_X + 6.8 + r() * 1.4, z + r()], yaw: r() * 6.28, scale: 0.9 + r() * 0.5 });
  return out;
}

/** The scenery is a mechanic that only places props: the world's own way to put a prop at a point, with its collider. */
const decor = defineMechanic((props: readonly Prop[]): MechanicSpec => ({ props, start: () => ({ tick: () => undefined }) }));

const log = (at: Vec2, length: number, yaw: number): Box => ({ at: [at[0], 0, at[1]], size: [length, 0.7, 0.6], yaw, art: 'log' });
const boulder = (at: Vec2, yaw: number, s = 1): Box => ({ at: [at[0], 0, at[1]], size: [2.4 * s, 1.8 * s, 2.1 * s], yaw, art: 'boulder' });
const ruin = (at: Vec2, size: Box['size'], yaw: number): Box => ({ at: [at[0], 0, at[1]], size, yaw, art: 'ruin' });

/** A log at `at` lying square to the trail's way on toward `next`. */
function across(at: Vec2, next: Vec2, length: number): Box {
  return log(at, length, Math.atan2(next[0] - at[0], next[1] - at[1]));
}

/** What the hunt leaps: a fallen sal at the treeline, two at the brook's far side, culms down in the bamboo, a trunk before the clearing. */
export const HUNT_LOGS: readonly Box[] = [
  across([-24.5, -21.5], MARKS.bend, 7),
  across([2.5, 1.5], MARKS.thicket, 7.5),
  across([9.2, 6.6], MARKS.bamboo, 7),
  across([14.2, 10.8], [16, 12.5], 6.5),
  across([32.2, 28.5], MARKS.clearingEdge, 8),
];

/** Cover in the fights: boulders and a broken shrine in the glade, boulders round the clearing, rocks at the brook. */
const COVER: readonly Box[] = [
  boulder([-3, 3.5], 0.5, 0.8), boulder([3.5, -4.5], 1.4, 0.7),
  boulder([20.5, 23.5], 0.3), boulder([29.5, 18.5], 1.1), ruin([25.5, 15.5], [3.6, 1.1, 0.6], 0.6), ruin([22, 26.5], [0.6, 1.2, 3], 0.2),
  boulder([34, 40.5], 0.8), boulder([46.5, 33.5], 1.9), boulder([41, 30], 2.6, 0.75),
  // The yard: a woodpile and the hearth's low wall, cover when the scouts come.
  log([-33.6, -27.4], 2.6, 0.9), ruin([-41.5, -29.5], [2.4, 0.9, 0.5], 0.3),
];

/** The brook's water and the river: no grass grows through them. */
const WET: readonly (readonly [number, number, number])[] = [
  ...along(BROOK, 1.2).map((p) => [p.at[0], p.at[1], 1.5] as const),
  ...Array.from({ length: 24 }, (_, i) => [RIVER_X, -70 + i * 6, 9] as const),
];

/** Bare ground for the scatter: the clearings, the brook's banks, the river and the grove's bamboo. */
const AVOID: readonly (readonly [number, number, number])[] = [
  ...Object.values(CLEARINGS),
  ...along(BROOK, 2.5).map((p) => [p.at[0], p.at[1], 2.6] as const),
  ...Array.from({ length: 24 }, (_, i) => [RIVER_X, -70 + i * 6, 12] as const),
];

export interface PanchavatiOptions<C extends string> {
  readonly heroes: StageDef<C>['heroes'];
  readonly at: MarkName;
  readonly face: MarkName;
  readonly encounter?: EncounterDef;
  /** Mechanics this path adds to the scenery: Laxman's practice posts. */
  readonly mechanics?: readonly MechanicSpec[];
}

/** Panchavati as a stage for one path: the heroes it plays, where he starts, and the fights the beats bring in. */
export function panchavati<C extends string>(o: PanchavatiOptions<C>): StageDef<C> {
  const at = MARKS[o.at], face = MARKS[o.face];
  return defineStage({
    heroes: o.heroes,
    light: 'morning',
    seed: 30,
    ground: { size: 140, height: groundHeight, pathWidth: 1.7 },
    path: TRAIL,
    spawn: { at, yaw: Math.atan2(face[0] - at[0], face[1] - at[1]) },
    scatter: [
      { kind: 'tree', count: 190, ring: [6, 130], avoidPath: 4.2, gap: 2.9, scale: [0.9, 1.35], avoid: AVOID },
      { kind: 'rock', count: 34, ring: [8, 120], avoidPath: 3, gap: 4, avoid: AVOID },
      { kind: 'bush', count: 90, ring: [4, 110], avoidPath: 1.8, avoid: AVOID },
      { kind: 'grass', count: 2600, ring: [0, 95], avoidPath: 0.6, avoid: WET },
    ],
    mechanics: [decor(scenery()), ...(o.mechanics ?? [])],
    arena: defineArena({ blocks: [...HUNT_LOGS, ...COVER] }),
    ...(o.encounter ? { encounter: o.encounter } : {}),
  });
}
