import type { Radians, Vec2, Vec3 } from '../math';

/* Owner: P1. The stage's combat geometry, split from the encounter so P1 builds physics and cover while F1 builds waves. */

/** A solid box: a ruined wall, a fallen log, a boulder's core. Physics collides it; cover and vaults can sit on it. */
export interface Box {
  readonly at: Vec3;
  readonly size: Vec3;
  readonly yaw: Radians;
  readonly art: 'wall' | 'ruin' | 'log' | 'boulder';
}

/** A run of cover along an edge of a box, or round a prop. `every` spaces the points along it. */
export type CoverSpec =
  | { readonly kind: 'edge'; readonly from: Vec2; readonly to: Vec2; readonly height: 'low' | 'high'; readonly every: number; readonly vaultable: boolean }
  /** Solid scatter props of these kinds become cover: a tree is high cover with two edges, a rock low cover. */
  | { readonly kind: 'props'; readonly kinds: readonly ('tree' | 'rock')[] };

/** A stage's combat geometry: solid blocks (walls, ruins, logs, boulders) and where cover and vaults are. P1 builds physics statics and the cover map from it. A stage with an arena and no encounter is a gym: no demon code runs. */
export interface ArenaDef { readonly blocks: readonly Box[]; readonly cover: readonly CoverSpec[] }

export function defineArena(def: ArenaDef): ArenaDef { return def; }
