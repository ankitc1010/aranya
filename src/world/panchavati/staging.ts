import type { Vec2 } from '../../sim/math';

/** `n` ground points evenly round `centre` at `radius`, the first `turn` radians from north (+z). */
export function ring(centre: Vec2, radius: number, n: number, turn = 0): readonly Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = turn + (i / n) * Math.PI * 2;
    return [centre[0] + Math.sin(a) * radius, centre[1] + Math.cos(a) * radius] as const;
  });
}
