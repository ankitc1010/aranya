import type { Parsed } from './character';

/**
 * The part of a .glb the simulation needs: the one skin's joints, their parents and rest pose, and every animation
 * as raw tracks. Meshes, materials and images are the renderer's; three's GLTFLoader reads the same bytes. Only
 * character.ts imports this file.
 *
 * It decodes KHR_mesh_quantization (normalized integer rotations) and EXT_meshopt_compression (gltfpack's default)
 * with meshoptimizer's decoder (MIT, no DOM, runs in Node), so the seam test reads C1's file exactly as shipped.
 */

export interface GlbSkin {
  readonly names: readonly string[];
  /** Parent index into the skin's joints, -1 at roots. */
  readonly parent: Int16Array;
  readonly restRot: Float32Array;
  readonly restPos: Float32Array;
}

export interface GlbTrack {
  /** Index into the skin's joints. Channels on nodes outside the skin are dropped with a warning. */
  readonly joint: number;
  /** Scale channels are dropped with a warning: the film's rig never scales a bone. */
  readonly path: 'rotation' | 'translation';
  readonly times: Float32Array;
  readonly values: Float32Array;
  readonly interp: 'LINEAR' | 'STEP' | 'CUBICSPLINE';
}

export interface GlbAnimation {
  readonly name: string;
  readonly tracks: readonly GlbTrack[];
}

export interface GlbContent {
  readonly skin: GlbSkin;
  readonly animations: readonly GlbAnimation[];
  readonly materials: readonly string[];
  readonly images: readonly string[];
}

/** Fails when the file has no skin or more than one: the seam is one skinned character per file. */
export async function readGlb(bytes: ArrayBuffer): Promise<Parsed<GlbContent>> {
  throw new Error('not implemented');
}
