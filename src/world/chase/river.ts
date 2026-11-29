import type { Vec2 } from '../../sim/math';
import { defineMechanic, type MechanicCtx } from '../../sim/mechanic';
import { along, RIVER } from './lane';

/** The ford's stepping stones, north bank to south: low enough to step onto, too far apart to walk. */
export const STONES: readonly Vec2[] = [
  [-0.9, 13.9], [1.3, 16.7], [-0.7, 19.4], [1.5, 22.1], [-0.3, 24.8],
].map(([east, z]) => along(z!, east!));

/** Below this he is wading: off the stones, in the Godavari. */
const WADING = RIVER.bed + 0.45;
const PUSH_EVERY = 0.55;

const TILE = 11.5;

/** The water, its tiles laid along the river across the lane, and the stones. */
export function riverProps() {
  const cz = (RIVER.north + RIVER.south) / 2;
  const cx = along(cz)[0];
  const tiles = [-2, -1, 0, 1, 2].map((i) => ({ kind: 'water' as const, at: [cx + i * TILE, cz] as Vec2 }));
  return [...tiles, ...STONES.map((at, i) => ({ kind: 'stone' as const, at, yaw: i * 1.3 }))];
}

/**
 * The current. Off the stones he is knee-deep, and every half second the river shoves him downstream and toward the
 * nearer bank, so a slip sends him back to try the stones again, or, past the middle, on to the far side.
 */
export const river = defineMechanic((_: void) => ({
  props: riverProps(),
  start() {
    let pushed = -Infinity;
    return {
      tick(ctx: MechanicCtx) {
        const h = ctx.hero;
        const z = h.pos[2];
        if (z < RIVER.north || z > RIVER.south || h.pos[1] > WADING || ctx.time - pushed < PUSH_EVERY) return;
        pushed = ctx.time;
        const toBank = z < (RIVER.north + RIVER.south) / 2 ? -1 : 1;
        const dir: Vec2 = [0.55, 0.85 * toBank];
        ctx.strike({ at: [h.pos[0] - dir[0] * 0.5, h.pos[1] + 0.9, z - dir[1] * 0.5], radius: 0.6, power: 0.8 });
        ctx.cue({ kind: 'vibrate', ms: 20 });
      },
    };
  },
}));
