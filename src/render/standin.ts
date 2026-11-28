import type { Look } from '../sim/character';
import type { BowString, LookAhead } from './film';

/**
 * Dev harness only (look.html and its proof mode). The sidecar keys `LookAhead` names are not read by the seam yet, so
 * the harness reads them here to show and measure the whole port. Delete this file once src/sim/character.ts puts them
 * on `Look`; the game never imports it.
 */
export function withSidecarRules(look: Look, sidecar: unknown): Look & LookAhead {
  const sc = sidecar as {
    metresPerFilmUnit?: number;
    face?: { jawMorph?: string; mouth?: Record<string, number>; alphaRamp?: [number, number] };
    material?: { emissiveScale?: number; cutout?: unknown; burn?: unknown; gild?: unknown };
    gear?: { string?: { bones: [string, string, string]; points: BowString['points']; radiusM: number; colour: string } };
  };
  const s = sc.gear?.string;
  const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  return {
    ...look,
    face: { ...look.face, jawMorph: sc.face?.jawMorph ?? null, mouth: sc.face?.mouth ?? {}, alphaRamp: sc.face?.alphaRamp ?? null },
    material: {
      emissiveScale: sc.material?.emissiveScale ?? 1,
      cutout: sc.material?.cutout !== undefined,
      burn: sc.material?.burn !== undefined,
      gild: sc.material?.gild !== undefined,
    },
    gear: { string: s ? { bones: s.bones, points: s.points, radiusM: s.radiusM, colour: hex(s.colour) } : null },
    ...(sc.metresPerFilmUnit === undefined ? {} : { metresPerFilmUnit: sc.metresPerFilmUnit }),
  };
}
