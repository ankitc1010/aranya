import type { Vec2 } from '../../sim/math';
import { defineMechanic } from '../../sim/mechanic';
import { nearestOnPath, seeded, type PropKind } from '../../sim/stage';
import type { Box } from '../../sim/combat/arena';
import { along, CHASE_MARKS, floorHalf, LANE, RIDGE, RIVER, SIZE } from './lane';

type Prop = { readonly kind: PropKind; readonly at: Vec2; readonly yaw?: number; readonly scale?: number };

/** The stretch of the chase a z is in: what grows and burns there. */
function zoneOf(z: number): 'yard' | 'fire' | 'thorns' | 'hollow' | 'valley' | 'last' | 'ridge' {
  if (z < -84) return 'yard';
  if (z < -44) return 'fire';
  if (z < -16) return 'thorns';
  if (z < RIVER.north - 4) return 'hollow';
  if (z < RIVER.south + 6) return 'valley';
  if (z < RIDGE.foot) return 'last';
  return 'ridge';
}

/** Trees for each stretch, nearest the lane first: the forest the Pushpaka's fire has reached, or has not yet. */
const STANDS: Record<ReturnType<typeof zoneOf>, readonly PropKind[]> = {
  yard: ['tree', 'tree', 'tree'],
  fire: ['burning', 'charred', 'burning', 'tree'],
  thorns: ['charred', 'tree', 'burning', 'tree'],
  hollow: ['charred', 'tree', 'tree'],
  valley: ['tree', 'tree', 'tree'],
  last: ['burning', 'charred', 'tree', 'tree'],
  ridge: ['charred', 'tree'],
};

/**
 * Every prop of the chase that nothing moves, placed by hand-written rules from one seed rather than the stage's
 * scatter rings, so a beat that starts the hero further south does not move a single tree.
 */
export function chaseDressing(): Prop[] {
  const rng = seeded(5150);
  const out: Prop[] = [];
  const keep: Vec2[] = [CHASE_MARKS.hut, CHASE_MARKS.yard];
  const clear = (x: number, z: number, r: number) => keep.every(([kx, kz]) => Math.hypot(kx - x, kz - z) > r);
  for (let z = -104; z < RIDGE.edge + 14; z += 2.5) {
    const half = floorHalf(z);
    const zone = zoneOf(z);
    const inValley = z > RIVER.north - 2 && z < RIVER.south + 2;
    for (const side of [-1, 1]) {
      // A row on the gully's lip, a row on its rim, and the forest behind.
      for (const [d0, d1, kinds] of [[half + 2.9, half + 4.5, 0], [half + 5, half + 9, 1], [half + 10, half + 34, 2]] as const) {
        if (rng() < (kinds === 2 ? 0.8 : kinds === 1 ? 0.3 : 0.12)) continue;
        const d = d0 + rng() * (d1 - d0);
        const [x] = along(z, side * d);
        const zz = z + (rng() - 0.5) * 1.6;
        if (inValley && Math.abs(d) < RIVER.valley + 3) continue;
        if (Math.abs(x) > SIZE / 2 - 4 || zz < -SIZE / 2 + 4 || !clear(x, zz, 9)) continue;
        const stand = STANDS[zone];
        const kind = kinds === 2 ? (zone === 'fire' || zone === 'last' ? (rng() < 0.5 ? 'charred' : 'burning') : rng() < 0.3 ? 'charred' : 'tree') : stand[Math.floor(rng() * stand.length)]!;
        out.push({ kind, at: [x, zz], yaw: rng() * 6.28, scale: 0.85 + rng() * 0.45 });
      }
      // Rocks at the foot of the gully's wall, and bushes or thorns between them.
      if (rng() < 0.35 && !inValley) out.push({ kind: 'rock', at: along(z, side * (half + 0.9 + rng() * 0.9)), yaw: rng() * 6.28, scale: 0.7 + rng() * 0.9 });
      if (rng() < 0.55 && !inValley) {
        const kind: PropKind = zone === 'thorns' || zone === 'last' ? (rng() < 0.5 ? 'thorns' : 'bush') : 'bush';
        out.push({ kind, at: along(z + rng(), side * (half + 0.2 + rng() * 1.2)), yaw: rng() * 6.28, scale: 0.6 + rng() * 0.5 });
      }
    }
  }
  // The valley's trees stand back from the water, with reeds and rocks along both banks.
  for (let x = -RIVER.valley + 2; x < RIVER.valley - 2; x += 1.6) {
    const cx = along(RIVER.north)[0];
    for (const [z, d] of [[RIVER.north - 1.2, -1], [RIVER.south + 1.2, 1]] as const) {
      if (Math.abs(x) < 4) continue;
      if (rng() < 0.6) out.push({ kind: 'bush', at: [cx + x, z + d * rng() * 1.5], yaw: rng() * 6.28, scale: 0.5 + rng() * 0.4 });
      if (rng() < 0.15) out.push({ kind: 'rock', at: [cx + x, z + d * (1 + rng() * 2)], yaw: rng() * 6.28, scale: 0.6 + rng() * 0.6 });
      if (rng() < 0.3 && Math.abs(x) > 8) out.push({ kind: 'tree', at: [cx + x, z + d * (5 + rng() * 6)], yaw: rng() * 6.28, scale: 0.9 + rng() * 0.4 });
    }
  }
  out.push(...RIDGE_ROCKS);
  // Scorched ground down the lane wherever the ship's fire has fallen.
  for (let z = -82; z < RIDGE.foot; z += 1.9) {
    const zone = zoneOf(z);
    if (zone !== 'fire' && zone !== 'thorns' && zone !== 'last') continue;
    if (rng() < 0.35) continue;
    out.push({ kind: 'ash', at: along(z + rng(), (rng() - 0.5) * 2 * (floorHalf(z) - 1)), yaw: rng() * 6.28, scale: 0.8 + rng() * 1.4 });
  }
  // The plain below the ridge, seen from its edge: the forest the Pushpaka escapes over, far down.
  for (let x = -66; x <= 66; x += 7) {
    for (const z of [101.5, 106]) {
      if (rng() < 0.25) continue;
      out.push({ kind: rng() < 0.3 ? 'charred' : 'tree', at: [x + (rng() - 0.5) * 4, z + (rng() - 0.5) * 2], yaw: rng() * 6.28, scale: 1.8 + rng() * 0.8 });
    }
  }
  // The yard: the hut, its broken line, her seat and flowers, ashoka and kadamba standing over it, grass.
  const [hx, hz] = CHASE_MARKS.hut;
  out.push({ kind: 'leafhut', at: CHASE_MARKS.hut, yaw: 0 }, { kind: 'rekha', at: CHASE_MARKS.hut, yaw: 0 });
  out.push({ kind: 'seat', at: CHASE_MARKS.seat, yaw: 0.6 });
  for (let i = 0; i < 7; i += 1) out.push({ kind: 'flowers', at: [CHASE_MARKS.flowers[0] + (rng() - 0.5) * 3.2, CHASE_MARKS.flowers[1] + (rng() - 0.5) * 2.2], yaw: rng() * 6.28, scale: 0.8 + rng() * 0.5 });
  for (const [x, z] of [[-8, -100], [7.5, -101], [-10.5, -92], [10, -93.5], [-6.5, -84], [8, -84.5]] as const) out.push({ kind: 'tree', at: [hx + x, hz + z + 97], yaw: x, scale: 1.25 });
  for (let i = 0; i < 260; i += 1) {
    const a = rng() * 6.28, r = 3 + rng() * 11;
    const at: Vec2 = [hx + Math.sin(a) * r, hz + 6 + Math.cos(a) * r];
    if (nearestOnPath(LANE, at[0], at[1]).dist > 1.2 && Math.hypot(at[0] - hx, at[1] - hz) > 3.4) out.push({ kind: 'grass', at, yaw: a });
  }
  return out;
}

/**
 * A wall of great rocks around a square clearing, `inset` metres in from the world's edge: colliders a leap cannot
 * clear and a slope cannot outflank, so nobody walks off the world.
 */
export function rockRing(size: number, inset: number, seed: number): Prop[] {
  const rng = seeded(seed);
  const h = size / 2 - inset;
  const out: Prop[] = [];
  for (let t = -h; t < h; t += 3.4) {
    for (const [x, z] of [[t, -h], [h, t], [-t, h], [-h, -t]] as const) out.push({ kind: 'rock', at: [x + (rng() - 0.5) * 0.6, z + (rng() - 0.5) * 0.6], yaw: rng() * 6.28, scale: 2.5 + rng() * 0.6 });
  }
  return out;
}

/** The dressing as a mechanic with no behaviour: its props are fixed, and it is the one way to place them by hand. */
export const dressing = defineMechanic((props: readonly Prop[]) => ({ props, start: () => ({ tick: () => undefined }) }));

const log = (z: number, east: number, length: number, yaw: number): Box => {
  const [x] = along(z, east);
  return { at: [x, 0, z], size: [length, 0.7, 0.62], yaw, art: 'log' };
};
const boulder = (z: number, east: number, yaw: number, s = 1): Box => {
  const [x] = along(z, east);
  return { at: [x, 0, z], size: [2.4 * s, 1.8 * s, 2.1 * s], yaw, art: 'boulder' };
};
const ruin = (z: number, east: number, size: Box['size'], yaw: number): Box => {
  const [x] = along(z, east);
  return { at: [x, 0, z], size, yaw, art: 'ruin' };
};

/**
 * The solid blocks: charred logs across the lane to leap (the leap is the chase's verb), each leaving a way round at
 * one end for a brother who does not leap, the hollow's cover for the ambush, and logs past the river. Every one stands where the gully's floor is flat at height 0: the renderer draws a
 * block at its given height and physics sets it on the ground, and only there do the two agree.
 */
export const CHASE_BLOCKS: readonly Box[] = [
  log(-74.5, 1.6, 8, 0.12), log(-61, -1.8, 8, -0.15), log(-50.5, 1.5, 8, 0.2),
  log(-31, -1.6, 7.5, -0.1), log(-26, 2.5, 4.5, 0.6),
  boulder(-9, -8.5, 0.4), boulder(-1, 9, 0.9), boulder(4.5, -6, 2.2, 0.8),
  log(-6, 3.5, 4.2, 0.8), log(1.5, -2.5, 4, -0.5), ruin(-3.5, -11, [4.5, 1.15, 0.6], 0.3), ruin(5, 11.5, [0.6, 1.1, 4.5], 0.1),
  log(31, 2, 7.5, -0.2), log(45, -1.6, 8, 0.1), log(51, 1.5, 6, -0.4), log(70.5, 1.6, 8, 0.15),
];

/**
 * The ridge's edge, walled with great rocks too tall to leap: props, not blocks, because blocks are drawn at the
 * height they are given while the world puts their colliders on the ground, and the ridge stands 6 m up.
 */
export const RIDGE_ROCKS: readonly Prop[] = [-16, -13.1, -10.2, -7.3, -4.4, -1.5, 1.4, 4.3, 7.2, 10.1, 13, 15.9].map((e, i) => ({ kind: 'rock', at: along(RIDGE.edge - 0.4 + (i % 2) * 0.6, e), yaw: i * 1.9, scale: 2.1 + (i % 3) * 0.25 }));
