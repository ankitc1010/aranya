import type { Radians, Vec2, Vec3 } from '../math';
import type { ActorId, Body } from './actor';
import type { CoverSpec } from './encounter';

/**
 * Cover points, one map for the hero and the demons alike. Built once at load from the encounter's cover specs and
 * from solid props that are tall enough (a tree trunk is high cover with two edges). A point is a place to stand
 * with its back to an obstacle: Ram presses against it, a demon archer crouches behind it.
 *
 * Occupancy is not stored here. Each actor's body says which cover it holds (Body.cover, written by its own move
 * step); the map derives who is where at read time, so the hero and a demon can never both "own" a write.
 */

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
  /** The best point within `radius` against a threat from `threat`, for the hero's cover button and a demon's goal. */
  best(from: Vec2, radius: number, threat: Vec3 | null, occupied: ReadonlySet<CoverId>): CoverPoint | null;
  /** Whether a point protects against a shooter at `from`: the obstacle is between them. */
  protects(point: CoverId, from: Vec3): boolean;
  /** Points that see past `point`'s obstacle to whoever stands in it: where a flanker goes. */
  flanks(point: CoverId, minDist: number): readonly CoverPoint[];
}

/** Who holds which cover, derived from the bodies: the one place occupancy is computed. */
export function occupancy(bodies: ReadonlyMap<ActorId, Body>): ReadonlyMap<CoverId, ActorId> {
  void bodies;
  throw new Error('not implemented: F1');
}

export function buildCover(specs: readonly CoverSpec[], solids: readonly { readonly at: Vec3; readonly radius: number; readonly height: number }[]): CoverMap {
  void specs;
  void solids;
  throw new Error('not implemented: F1');
}
