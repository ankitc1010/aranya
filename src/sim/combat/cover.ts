import type { Radians, Vec2, Vec3 } from '../math';
import type { ActorId, Body } from './actor';
import type { CoverSpec } from './arena';

/**
 * The cover map, built once from the arena's cover specs and its solid props. Ids run 0, 1, 2... in build order:
 * specs in order, then solids in order. Yaw is atan2(dx, dz), so 0 faces +Z and positive turns toward +X.
 *
 * - An `edge` spec's from/to are a wall's centre line. Points sit on both sides, STANDOFF from it, spaced at most
 *   `every` apart with the first and last half a step from the ends. `out` faces away from the line.
 * - A solid taller than HIGH_SOLID is high cover (4 points at 90 degrees), else low (6 points at 60 degrees), each at
 *   radius + RING from its centre. Rock points are not vaultable.
 * - `links` are the neighbours along the same wall side, or round the same solid. A wall side does not wrap.
 * - `edges` are peek stands, with `side` as seen by an actor facing the obstacle. A high wall point has one only
 *   at its run's ends, PEEK_STEP past the wall's end. Every point round a high solid has a left and a right,
 *   PEEK_STEP sideways. Low cover has none.
 * - `protects` is a wall point's shooter on the far side with the line of fire crossing the run (END_SLACK past
 *   each end), or a solid point's shooter within SOLID_CONE of the direction to the centre.
 */
export const STANDOFF = 0.7;

const HIGH_SOLID = 1.4;
const RING = 0.45;
const PEEK_STEP = 0.6;
const END_SLACK = 0.3;
const SOLID_COS = Math.cos((40 * Math.PI) / 180);

export type CoverId = number & { readonly __cover: unique symbol };

export interface CoverPoint {
  readonly id: CoverId;
  /** Where the actor stands, on the ground. */
  readonly at: Vec3;
  /** Away from the obstacle: the side an actor in cover faces out of. */
  readonly out: Radians;
  /** Low cover is crouched behind and vaulted over; high cover is stood behind and peeked round. */
  readonly height: 'low' | 'high';
  /** The edges an actor can peek round, and where it stands to do it. Low cover also peeks over. */
  readonly edges: readonly { readonly side: 'left' | 'right'; readonly at: Vec3 }[];
  /** Low cover only: whether a vault crosses it here. */
  readonly vaultable: boolean;
  /** The next points along the same wall, for moving between cover without leaving it. */
  readonly links: readonly CoverId[];
}

export interface CoverMap {
  readonly points: readonly CoverPoint[];
  /** The best point within `radius` against a threat from `threat`. */
  best(from: Vec2, radius: number, threat: Vec3 | null, occupied: ReadonlySet<CoverId>): CoverPoint | null;
  /** Whether a point protects against a shooter at `from`: the obstacle is between them. */
  protects(point: CoverId, from: Vec3): boolean;
}

/** Who holds which cover, derived from the bodies. */
export function occupancy(bodies: ReadonlyMap<ActorId, Body>): ReadonlyMap<CoverId, ActorId> {
  const held = new Map<CoverId, ActorId>();
  for (const [actor, body] of bodies) if (body.cover !== null) held.set(body.cover, actor);
  return held;
}

type Shield =
  | { readonly kind: 'wall'; readonly ax: number; readonly az: number; readonly dx: number; readonly dz: number; readonly len: number; readonly sign: 1 | -1 }
  | { readonly kind: 'solid'; readonly cx: number; readonly cz: number };

type Edge = CoverPoint['edges'][number];

export function buildCover(
  specs: readonly CoverSpec[],
  solids: readonly { readonly at: Vec3; readonly radius: number; readonly height: number }[],
  ground: (x: number, z: number) => number = () => 0,
): CoverMap {
  const points: CoverPoint[] = [];
  const shields: Shield[] = [];
  const stand = (x: number, z: number): Vec3 => [x, ground(x, z), z];

  for (const spec of specs) {
    if (spec.kind !== 'edge') continue;
    const [ax, az] = spec.from;
    const len = Math.hypot(spec.to[0] - ax, spec.to[1] - az);
    const dx = len > 0 ? (spec.to[0] - ax) / len : 1;
    const dz = len > 0 ? (spec.to[1] - az) / len : 0;
    const count = Math.max(1, Math.ceil(len / spec.every));
    const step = len / count;
    for (const sign of [1, -1] as const) {
      const nx = -dz * sign;
      const nz = dx * sign;
      const out = Math.atan2(nx, nz);
      const first = points.length;
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) * step;
        const edges: Edge[] = [];
        if (spec.height === 'high') {
          // Facing the wall, along -n, left is (-nz, nx): positive yaw turns left, so +X is left when facing +Z.
          const alongIsLeft = dz * nx - dx * nz > 0;
          if (i === count - 1) edges.push({ side: alongIsLeft ? 'left' : 'right', at: stand(ax + dx * (len + PEEK_STEP) + nx * STANDOFF, az + dz * (len + PEEK_STEP) + nz * STANDOFF) });
          if (i === 0) edges.push({ side: alongIsLeft ? 'right' : 'left', at: stand(ax - dx * PEEK_STEP + nx * STANDOFF, az - dz * PEEK_STEP + nz * STANDOFF) });
        }
        const links: CoverId[] = [];
        if (i > 0) links.push((first + i - 1) as CoverId);
        if (i < count - 1) links.push((first + i + 1) as CoverId);
        points.push({
          id: points.length as CoverId,
          at: stand(ax + dx * t + nx * STANDOFF, az + dz * t + nz * STANDOFF),
          out,
          height: spec.height,
          edges,
          vaultable: spec.height === 'low' && spec.vaultable,
          links,
        });
        shields.push({ kind: 'wall', ax, az, dx, dz, len, sign });
      }
    }
  }

  for (const solid of solids) {
    const high = solid.height > HIGH_SOLID;
    const count = high ? 4 : 6;
    const ring = solid.radius + RING;
    const [cx, , cz] = solid.at;
    const first = points.length;
    for (let i = 0; i < count; i++) {
      const out = (i * 2 * Math.PI) / count;
      const sx = Math.sin(out);
      const sz = Math.cos(out);
      const px = cx + sx * ring;
      const pz = cz + sz * ring;
      points.push({
        id: points.length as CoverId,
        at: stand(px, pz),
        out,
        height: high ? 'high' : 'low',
        edges: high
          ? [
              { side: 'left', at: stand(px - sz * PEEK_STEP, pz + sx * PEEK_STEP) },
              { side: 'right', at: stand(px + sz * PEEK_STEP, pz - sx * PEEK_STEP) },
            ]
          : [],
        vaultable: false,
        links: [(first + ((i + count - 1) % count)) as CoverId, (first + ((i + 1) % count)) as CoverId],
      });
      shields.push({ kind: 'solid', cx, cz });
    }
  }

  const protects = (id: CoverId, from: Vec3): boolean => {
    const shield = shields[id];
    const point = points[id];
    if (shield === undefined || point === undefined) return false;
    const [px, , pz] = point.at;
    if (shield.kind === 'solid') {
      const sx = from[0] - px;
      const sz = from[2] - pz;
      const ox = shield.cx - px;
      const oz = shield.cz - pz;
      const norm = Math.hypot(sx, sz) * Math.hypot(ox, oz);
      return norm > 0 && sx * ox + sz * oz > norm * SOLID_COS;
    }
    const { ax, az, dx, dz, len, sign } = shield;
    const pd = ((px - ax) * -dz + (pz - az) * dx) * sign;
    const sd = ((from[0] - ax) * -dz + (from[2] - az) * dx) * sign;
    if (sd >= 0) return false;
    const pa = (px - ax) * dx + (pz - az) * dz;
    const sa = (from[0] - ax) * dx + (from[2] - az) * dz;
    const across = pa + (sa - pa) * (pd / (pd - sd));
    return across >= -END_SLACK && across <= len + END_SLACK;
  };

  return {
    points,
    protects,
    best(from, radius, threat, occupied) {
      let found: CoverPoint | null = null;
      let foundD = radius * radius;
      for (const point of points) {
        const d = (point.at[0] - from[0]) ** 2 + (point.at[2] - from[1]) ** 2;
        if (d > foundD || (found !== null && d === foundD)) continue;
        if (occupied.has(point.id)) continue;
        if (threat !== null && !protects(point.id, threat)) continue;
        found = point;
        foundD = d;
      }
      return found;
    },
  };
}
