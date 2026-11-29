import type { Scene } from 'three';
import type { Character } from '../sim/character';
import type { ArenaDef } from '../sim/combat/arena';
import type { WorldFrame } from '../sim/combat/world';

/* Owner: F1. */

/** Draws every actor that is not the hero, the arena's blocks, and every projectile not fired by the hero, from WorldFrames. P1's renderer creates it once and calls draw each frame, so F1 never edits renderer.ts. */
export interface EncounterView {
  draw(prev: WorldFrame, cur: WorldFrame, alpha: number): void;
  /** Its share of the GPU budget, for RenderStats. */
  readonly gpuBytes: number;
}

export async function createEncounterView(scene: Scene, chars: ReadonlyMap<string, { readonly glb: ArrayBuffer; readonly character: Character }>, arena: ArenaDef | null): Promise<EncounterView> {
  void scene;
  void chars;
  void arena;
  throw new Error('not implemented: F1');
}
