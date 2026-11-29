import type { Vec2 } from '../../sim/math';
import { defineStage, hills, seeded, type PropKind } from '../../sim/stage';
import ram from '../../heroes/ram';
import laxman from '../../heroes/laxman';
import { dressing, rockRing } from '../chase/dress';
import { rain } from './rain';
import { probe } from '../chase/probe';

/** The archive's 300 px square at 0.14 m a pixel, centred: the hut north, the way south behind them. */
const px = (x: number, z: number): Vec2 => [(x - 150) * 0.14, (z - 150) * 0.14];

export const VOW_MARKS = {
  hut: px(150, 120),
  door: px(150, 137),
  firepit: px(150, 142),
  stand: px(160, 172),
  beside: px(184, 178),
  south: px(160, 250),
  path: px(158, 214),
  pathB: px(176, 222),
  farPath: px(150, 290),
} as const;

export type VowMark = keyof typeof VOW_MARKS;

const SIZE = 70;
const LAND = hills({ amp: 1, scale: 12, seed: 71 });
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

type Prop = { readonly kind: PropKind; readonly at: Vec2; readonly yaw?: number; readonly scale?: number };

function vowDressing(): Prop[] {
  const rng = seeded(7070);
  const [hx, hz] = VOW_MARKS.hut;
  const out: Prop[] = [
    { kind: 'leafhut', at: VOW_MARKS.hut, yaw: 0 },
    { kind: 'rekha', at: VOW_MARKS.hut, yaw: 0 },
    { kind: 'seat', at: [hx - 3.4, hz + 4.6], yaw: 0.6 },
  ];
  for (let i = 0; i < 6; i += 1) out.push({ kind: 'flowers', at: [hx + 2.8 + (rng() - 0.5) * 3, hz + 5.4 + (rng() - 0.5) * 2], yaw: rng() * 6.28, scale: 0.8 + rng() * 0.4 });
  // The monsoon forest: banyan, mango and palm in the archive; trees here, thick behind the hut and either side.
  for (let i = 0; i < 120; i += 1) {
    const a = rng() * Math.PI * 2, r = 12 + rng() * 20;
    const at: Vec2 = [hx + Math.sin(a) * r, hz + 3 + Math.cos(a) * r];
    if (Math.max(Math.abs(at[0]), Math.abs(at[1])) > SIZE / 2 - 3) continue;
    if (Math.abs(at[0] - VOW_MARKS.south[0]) < 4 && at[1] > hz + 8) continue;
    out.push({ kind: 'tree', at, yaw: rng() * 6.28, scale: 1 + rng() * 0.5 });
  }
  for (let i = 0; i < 40; i += 1) {
    const a = rng() * Math.PI * 2, r = 6 + rng() * 12;
    out.push({ kind: 'bush', at: [hx + Math.sin(a) * r, hz + 3 + Math.cos(a) * r], yaw: rng() * 6.28, scale: 0.7 + rng() * 0.5 });
  }
  for (let i = 0; i < 380; i += 1) {
    const a = rng() * Math.PI * 2, r = 3.5 + rng() * 15;
    out.push({ kind: 'grass', at: [hx + Math.sin(a) * r, hz + 4 + Math.cos(a) * r], yaw: a });
  }
  return out;
}

/** The hut at Panchavati in the rain, where they came back. */
export default defineStage({
  heroes: [ram, laxman],
  light: 'rain',
  seed: 71,
  ground: {
    size: SIZE,
    height: (x, z) => LAND(x, z) * smooth(9, 20, Math.hypot(x, z - 2)) + 14 * smooth(SIZE / 2 - 6, SIZE / 2 - 3, Math.max(Math.abs(x), Math.abs(z))),
    pathWidth: 1.4,
  },
  path: [VOW_MARKS.door, VOW_MARKS.stand, VOW_MARKS.path, VOW_MARKS.south, VOW_MARKS.farPath],
  spawn: { at: VOW_MARKS.stand, yaw: Math.PI },
  scatter: [],
  mechanics: [dressing([...vowDressing(), ...rockRing(SIZE, 7, 7171)]), rain({ centre: VOW_MARKS.stand, radius: 18, count: 420 }), probe([VOW_MARKS.path, VOW_MARKS.stand])],
});
