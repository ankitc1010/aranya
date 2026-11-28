import type * as THREE from 'three';
import type { Vec3 } from '../sim/math';
import type { LightKey } from '../sim/stage';

type RGB = readonly [number, number, number];

/** One film light, parsed from src/look/lights.json at load. Field names follow the bake's file. */
export interface FilmLight {
  readonly key: Vec3;
  readonly keyCol: RGB;
  readonly amb: RGB;
  readonly rim: Vec3;
  readonly rimCol: RGB;
  readonly bounce: Vec3;
  readonly bounceCol: RGB;
  /** Where lit turns to shadow on N·L, and how soft the step is. */
  readonly edge: number;
  readonly soft: number;
  /** Ink width in px at 1080p, and its colour. */
  readonly ink: number;
  readonly inkCol: RGB;
  readonly fogCol: RGB;
  /** The film's four fog numbers; their meaning comes from the film's shader (lau/glsl) when this is built. */
  readonly fog: readonly [number, number, number, number];
}

export function parseFilmLight(raw: unknown, key: LightKey): FilmLight {
  throw new Error('not implemented');
}

/**
 * The film's toon: N·L stepped at `edge` (smoothed by `soft`) between a material's base and shade colours (the
 * sidecar's palette, or a prop's art), plus ambient, bounce and a rim on the far side of the key. One shadow map from
 * the key, read through the same step. Built with onBeforeCompile over MeshLambertMaterial so skinning, instancing
 * and fog come from three.
 */
export function toonMaterial(light: FilmLight, colours: { readonly base: RGB; readonly shade: RGB }): THREE.Material {
  throw new Error('not implemented');
}

/**
 * Inverted-hull ink: a back-face copy pushed out along normals by `ink` scaled to screen space, drawn in the ink
 * colour. One more draw per inked mesh and no full-screen pass, which a phone's fill rate cannot spare at 4x throttle.
 * Works on skinned and instanced meshes because it shares their geometry.
 */
export function inkHull(mesh: THREE.Mesh, light: FilmLight, ink?: RGB): THREE.Mesh {
  throw new Error('not implemented');
}
