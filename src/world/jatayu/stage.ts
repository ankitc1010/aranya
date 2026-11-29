import type { Vec2 } from '../../sim/math';
import { defineMechanic, type MechanicCtx } from '../../sim/mechanic';
import { defineStage, hills, nearestOnPath, seeded, type PropKind } from '../../sim/stage';
import { defineArena, type Box } from '../../sim/combat/arena';
import ram from '../../heroes/ram';
import laxman from '../../heroes/laxman';
import { BLAZE_DEPTH, EMBER_DEPTH } from '../chase/art';
import { dressing, rockRing } from '../chase/dress';
import { rain } from '../vow/rain';
import { probe } from '../chase/probe';

/** The archive's 500 px square at 0.14 m a pixel, centred: the trail of the fight runs south (+z) to where he fell. */
const px = (x: number, z: number): Vec2 => [(x - 250) * 0.14, (z - 250) * 0.14];

export const JATAYU_MARKS = {
  start: px(250, 60),
  broken: px(238, 170),
  wing: px(262, 290),
  near: px(268, 318),
  nearL: px(286, 316),
  jatayu: px(282, 352),
  kneel: px(296, 384),
  beside: px(262, 388),
  pyre: px(350, 372),
  byPyre: px(330, 396),
  pyreView: px(300, 420),
  sky: [px(250, 250)[0], 14, px(250, 250)[1]],
} as const;

export type JatayuMark = keyof typeof JATAYU_MARKS;

const TRAIL: readonly Vec2[] = [JATAYU_MARKS.start, JATAYU_MARKS.broken, JATAYU_MARKS.wing, JATAYU_MARKS.jatayu];
const SIZE = 90;

/**
 * What the story has told this world. The pyre stands only once the brothers have built it, and burns once lit: a
 * beat sets it, the pyre mechanic reads it every tick.
 */
export const PYRE = { state: 'none' as 'none' | 'built' | 'lit', litAt: -1 };

const LAND = hills({ amp: 1.2, scale: 14, seed: 61 });
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A burnt clearing in the forest, a little higher toward its rim, and too steep to leave at the edge. */
function height(x: number, z: number): number {
  const fromCentre = Math.hypot(x - 2, z - 2);
  return LAND(x, z) * smooth(22, 36, fromCentre) + 14 * smooth(SIZE / 2 - 7, SIZE / 2 - 4, Math.max(Math.abs(x), Math.abs(z)));
}

type Prop = { readonly kind: PropKind; readonly at: Vec2; readonly yaw?: number; readonly scale?: number };

function jatayuDressing(): Prop[] {
  const rng = seeded(6060);
  const out: Prop[] = [];
  const [jx, jz] = JATAYU_MARKS.jatayu;
  // The forest around the clearing: green at the edge, burnt where the fight passed over it. It keeps back from the
  // trail and from every place a scene is played and shot, so no trunk stands between the camera and the brothers.
  const open = (at: Vec2) => nearestOnPath(TRAIL, at[0], at[1]).dist > 9 && Object.values(JATAYU_MARKS).every((m) => Math.hypot(m[0] - at[0], (m.length === 3 ? m[2] : m[1]) - at[1]) > 9);
  for (let i = 0; i < 320; i += 1) {
    const at: Vec2 = [(rng() - 0.5) * (SIZE - 18), (rng() - 0.5) * (SIZE - 18)];
    if (!open(at)) continue;
    const burnt = nearestOnPath(TRAIL, at[0], at[1]).dist < 18;
    out.push({ kind: burnt ? (rng() < 0.6 ? 'charred' : 'tree') : 'tree', at, yaw: rng() * 6.28, scale: 0.9 + rng() * 0.5 });
  }
  // Broken trees beside the trail: snapped trunks, as stumps, low enough to see over.
  for (const [x, z, s] of [[-7.5, -19, 0.3], [7, -12, 0.25], [-6.5, -4, 0.3], [8, 2, 0.28], [-5.5, 9, 0.22], [11.5, 6.5, 0.3]] as const) out.push({ kind: 'charred', at: [x, z], yaw: x * z, scale: s });
  // His feathers along the way, thicker toward him, and a drift of them where he lies.
  for (const [x, z] of [[-0.8, -18.3], [-2.4, -7.6], [0.8, -0.8], [2.2, 8.4], [3.6, 11.5], [1.4, 13.2]] as const) out.push({ kind: 'feather', at: [x, z], yaw: x * 2.1 + z, scale: 1.1 });
  for (let i = 0; i < 16; i += 1) {
    const a = rng() * Math.PI * 2, r = 1.8 + rng() * 3.5;
    out.push({ kind: 'feather', at: [jx + Math.sin(a) * r, jz + Math.cos(a) * r], yaw: rng() * 6.28, scale: 0.7 + rng() * 0.5 });
  }
  for (let i = 0; i < 26; i += 1) {
    const a = rng() * Math.PI * 2, r = 4 + rng() * 14;
    const at: Vec2 = [2 + Math.sin(a) * r, 2 + Math.cos(a) * r];
    if (nearestOnPath(TRAIL, at[0], at[1]).dist > 2.5 && Math.hypot(at[0] - jx, at[1] - jz) > 4) out.push({ kind: rng() < 0.5 ? 'rock' : 'bush', at, yaw: rng() * 6.28, scale: 0.6 + rng() * 0.6 });
  }
  for (let i = 0; i < 300; i += 1) {
    const a = rng() * Math.PI * 2, r = 3 + rng() * 17;
    const at: Vec2 = [2 + Math.sin(a) * r, 2 + Math.cos(a) * r];
    if (nearestOnPath(TRAIL, at[0], at[1]).dist > 1.4 && Math.hypot(at[0] - jx, at[1] - jz) > 5) out.push({ kind: 'grass', at, yaw: a });
  }
  return out;
}

const log = (x: number, z: number, length: number, yaw: number): Box => ({ at: [x, 0, z], size: [length, 0.7, 0.62], yaw, art: 'log' });

/** The pyre, its fire and its sparks: hidden until the story builds it, burning once it is lit. */
const pyre = defineMechanic((at: Vec2) => {
  const fires: Vec2[] = [[0, 0], [0.6, 0.3], [-0.5, -0.3], [0.2, -0.6]].map(([x, z]) => [at[0] + x!, at[1] + z!]);
  const sparks: Vec2[] = Array.from({ length: 22 }, (_, i) => [at[0] + Math.sin(i * 2.4) * 0.9, at[1] + Math.cos(i * 2.4) * 0.7]);
  return {
    props: [{ kind: 'pyre' as const, at, yaw: 0.5 }, ...fires.map((f, i) => ({ kind: 'blaze' as const, at: f, yaw: i, scale: i === 0 ? 1.3 : 0.9 })), ...sparks.map((p) => ({ kind: 'ember' as const, at: p }))],
    start() {
      return {
        tick(ctx: MechanicCtx) {
          if (PYRE.state === 'none') ctx.pose(0, { tilt: [0, 0], lift: -2.5 });
          if (PYRE.state !== 'lit') return;
          if (PYRE.litAt < 0) PYRE.litAt = ctx.time;
          const k = Math.min(1, (ctx.time - PYRE.litAt) / 2.5);
          fires.forEach((_, i) => {
            const f = Math.sin(ctx.time * 17 + i * 2) * 0.05;
            ctx.pose(1 + i, { tilt: [f, Math.cos(ctx.time * 11 + i) * 0.05], lift: BLAZE_DEPTH * k + 0.9 * k + f });
          });
          sparks.forEach((_, i) => {
            const u = ((ctx.time * (0.6 + (i % 5) * 0.1) + i * 0.41) % 1);
            ctx.pose(1 + fires.length + i, { tilt: [Math.sin(ctx.time + i) * 0.05 * u, 0], lift: k < 0.5 ? 0 : EMBER_DEPTH + 1 + u * (6 + (i % 4)) });
          });
        },
      };
    },
  };
});

/** Jatayu's clearing under the red sky: the trail of broken trees and feathers to where he fell, and the pyre. */
export default defineStage({
  heroes: [ram, laxman],
  light: 'red-sky',
  seed: 61,
  ground: { size: SIZE, height, pathWidth: 1.6 },
  path: TRAIL,
  spawn: { at: JATAYU_MARKS.start, yaw: 0 },
  scatter: [],
  mechanics: [dressing([...jatayuDressing(), ...rockRing(SIZE, 8, 6161)]), pyre(JATAYU_MARKS.pyre), rain({ centre: JATAYU_MARKS.byPyre, radius: 16, count: 360 }), probe([...TRAIL, JATAYU_MARKS.kneel, JATAYU_MARKS.byPyre])],
  arena: defineArena({ blocks: [log(-4.6, -15, 6, 0.7), log(5.8, -6.5, 5.5, -1.1), log(-3.8, 2.4, 7, 0.35)] }),
});
