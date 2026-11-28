import type { Look } from '../sim/character';

/**
 * Proof harness only: a `Look` for C1's non-human cast (the deer, Jatayu, the Pushpaka), which the seam does not parse
 * because it reads human rigs. Ram and the game take their `Look` from parseCharacter; nothing in the game imports this.
 */
export function castLook(sidecar: unknown): Look {
  const sc = sidecar as {
    metresPerFilmUnit?: number;
    face?: Partial<Pick<Look['face'], 'grid' | 'cells' | 'shadowTint' | 'flatAbove' | 'mouth'>> & { jawMorph?: string; alphaRamp?: [number, number] };
    material?: { emissiveScale?: number; cutout?: unknown; burn?: unknown; gild?: unknown };
    gear?: { string?: { bones: [string, string, string]; points: [[number, number, number], [number, number, number], [number, number, number]]; radiusM: number; colour: string } };
  };
  const f = sc.face;
  const s = sc.gear?.string;
  const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  return {
    face: {
      texture: 'face',
      cellPx: 0,
      clips: {},
      // A figure without a face atlas gets a one-cell stand-in, which it never samples.
      grid: f?.grid ?? [1, 1],
      cells: f?.cells ?? { neutral: 0 },
      shadowTint: f?.shadowTint ?? [1, 1, 1],
      flatAbove: f?.flatAbove ?? 1,
      mouth: f?.mouth ?? {},
      jawMorph: f?.jawMorph ?? null,
      alphaRamp: f?.alphaRamp ?? null,
    },
    palette: {},
    material: {
      emissiveScale: sc.material?.emissiveScale ?? 1,
      cutout: sc.material?.cutout !== undefined,
      burn: sc.material?.burn !== undefined,
      gild: sc.material?.gild !== undefined,
    },
    string: s ? { bones: s.bones, points: s.points, radiusM: s.radiusM, colour: hex(s.colour) } : null,
    metresPerFilmUnit: sc.metresPerFilmUnit ?? null,
  };
}
