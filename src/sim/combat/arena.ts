import type { Radians, Vec2, Vec3 } from '../math';

export interface Box {
  readonly at: Vec3;
  readonly size: Vec3;
  readonly yaw: Radians;
  readonly art: 'wall' | 'ruin' | 'log' | 'boulder';
}

/** `every` spaces the points along it. */
export type CoverSpec =
  | { readonly kind: 'edge'; readonly from: Vec2; readonly to: Vec2; readonly height: 'low' | 'high'; readonly every: number; readonly vaultable: boolean }
  /** Solid scatter props of these kinds become cover: a tree is high cover with two edges, a rock low cover. */
  | { readonly kind: 'props'; readonly kinds: readonly ('tree' | 'rock')[] };

export interface ArenaDef { readonly blocks: readonly Box[]; readonly cover: readonly CoverSpec[] }

export function defineArena(def: ArenaDef): ArenaDef { return def; }
