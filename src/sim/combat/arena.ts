import type { Radians, Vec3 } from '../math';

export interface Box {
  readonly at: Vec3;
  readonly size: Vec3;
  readonly yaw: Radians;
  readonly art: 'wall' | 'ruin' | 'log' | 'boulder';
}

export interface ArenaDef { readonly blocks: readonly Box[] }

export function defineArena(def: ArenaDef): ArenaDef { return def; }
