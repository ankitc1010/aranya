import type { Vec3 } from './math';
import type { HeroHit } from './hero';
import type { Heightfield, Placement } from './stage';

/**
 * The one file that imports Rapier (@dimforge/rapier3d-compat, Apache 2.0, WASM inlined so it also runs in Node).
 * Everything else asks it questions in domain terms. The animator and the camera take only the narrow ports below,
 * so their tests run against analytic ground and walls without Rapier.
 *
 * Colliders: the terrain heightfield, and a cylinder per solid prop (stage.ts PROP_BODIES). Foliage has none, so the
 * camera and the feet ignore grass and bushes for free.
 */
export interface Physics extends Ground, Sweep {
  /** Moves the hero's capsule by `delta`: slides along walls, steps up 0.3 m, refuses slopes over 50°, snaps down. */
  moveHero(delta: Vec3): HeroContact;
  /** The hero's hit against props that belong to mechanics. */
  hitTest(hit: HeroHit): readonly { readonly placement: number; readonly at: Vec3 }[];
}

export interface HeroContact {
  readonly pos: Vec3;
  readonly grounded: boolean;
  readonly normal: Vec3;
}

/** The ground under a point: terrain and solid props, never the hero. Foot IK's port. */
export interface Ground {
  ground(x: number, z: number, fromY: number): { readonly y: number; readonly normal: Vec3 } | null;
}

/** First hit of a sphere moving from `from` to `to`, as a fraction of the way; never the hero. The camera's port. */
export interface Sweep {
  sweep(from: Vec3, to: Vec3, radius: number): number | null;
}

export async function createPhysics(
  ground: Heightfield,
  placements: readonly Placement[],
  hero: { readonly at: Vec3; readonly radius: number; readonly height: number },
): Promise<Physics> {
  throw new Error('not implemented');
}
