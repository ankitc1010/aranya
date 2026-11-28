import type { GearString, Look } from '../sim/character';

type RGB = readonly [number, number, number];

/** The film world's unit in metres (rama.json `metresPerFilmUnit`). A vessel or creature may be built at its own. */
export const METRES_PER_FILM_UNIT = 0.11290322580645161;

/**
 * How the renderer draws one film character beyond its textures: the sidecar's `material`, `face` and `gear` rules as
 * C1's proof renderer (aranya-chars bake/proof/proof.js) applies them. A rule a character does not name is off, so the
 * next character needs no renderer change.
 */
export interface FilmLook {
  readonly face: FaceRules;
  /** Class 4 texels store their colour divided by this (the Pushpaka's lamps); 1 when the sidecar names none. */
  readonly emissiveScale: number;
  /** Class 0 is no surface and is discarded in every pass (Jatayu's feather vanes). */
  readonly cutout: boolean;
  /** COLOR_0.b is a burn threshold, driven by a clip's `burn` curve (the deer struck). */
  readonly burn: boolean;
  /** The glb carries a gild threshold map, driven by a clip's `gild` curve (Maricha's reveal). */
  readonly gild: boolean;
  readonly string: BowString | null;
  /** The character's own film unit, which C1's gild pattern is measured in. */
  readonly metresPerFilmUnit: number;
}

export interface FaceRules {
  readonly grid: readonly [cols: number, rows: number];
  readonly cells: Readonly<Record<string, number>>;
  readonly shadowTint: RGB;
  /** Where decal alpha times the mask passes this, the face is flat paint (class 6). */
  readonly flatAbove: number;
  /** The decal's alpha goes through smoothstep(lo, hi) first (Jatayu, the deer). */
  readonly alphaRamp: readonly [lo: number, hi: number] | null;
  /** The mouth morph and its weight per expression; null without a jaw. */
  readonly jaw: { readonly morph: string; readonly mouth: Readonly<Record<string, number>> } | null;
}

/** The bow string as the seam reads it from `gear.string`. */
export type BowString = GearString;

export function filmLook(look: Look): FilmLook {
  const f = look.face;
  return {
    face: {
      grid: f.grid,
      cells: f.cells,
      shadowTint: f.shadowTint,
      flatAbove: f.flatAbove,
      alphaRamp: f.alphaRamp,
      jaw: f.jawMorph ? { morph: f.jawMorph, mouth: f.mouth } : null,
    },
    emissiveScale: look.material.emissiveScale,
    cutout: look.material.cutout,
    burn: look.material.burn,
    gild: look.material.gild,
    string: look.string,
    metresPerFilmUnit: look.metresPerFilmUnit ?? METRES_PER_FILM_UNIT,
  };
}

/** Classes are stored as alpha = class / 8. */
export const CLASS_STEPS = 8;

/** The film class of a shade texel from its alpha in 0..1. The shader reads it with texelFetch, so classes never blend. */
export function filmClass(alpha: number): number {
  return Math.floor(alpha * CLASS_STEPS + 0.5);
}

/** The atlas rectangle of expression `cell` as [u0, v0, du, dv]: cells run along a row, rows run down (v down, as glTF). */
export function atlasCell(cell: number, grid: readonly [cols: number, rows: number]): readonly [number, number, number, number] {
  const [cols, rows] = grid;
  return [(cell % cols) / cols, Math.floor(cell / cols) / rows, 1 / cols, 1 / rows];
}

/** The jaw morph's weight for an expression: 0 for one the sidecar gives no mouth. */
export function jawWeight(face: FaceRules, expression: string): number {
  return face.jaw?.mouth[expression] ?? 0;
}
