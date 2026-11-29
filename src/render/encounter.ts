import type { Scene } from 'three';
import type { Character } from '../sim/character';
import type { ArenaDef } from '../sim/combat/arena';
import type { WorldFrame } from '../sim/combat/world';
import type { FilmLight } from './toon';

/** Draws every actor that is not the hero, the arena's blocks, and every projectile not fired by the hero, from WorldFrames. */
export interface EncounterView {
  draw(prev: WorldFrame, cur: WorldFrame, alpha: number): void;
  /** Its share of the GPU budget. */
  readonly gpuBytes: number;
}

/** `light` is the stage's film light, the one the hero is shaded under, so demons and blocks share his look. */
export async function createEncounterView(scene: Scene, chars: ReadonlyMap<string, { readonly glb: ArrayBuffer; readonly character: Character }>, arena: ArenaDef | null, light: FilmLight): Promise<EncounterView> {
  throw new Error('not implemented: F1');
}
