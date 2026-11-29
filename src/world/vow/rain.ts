import type { Vec2 } from '../../sim/math';
import { defineMechanic, type MechanicCtx } from '../../sim/mechanic';
import { seeded } from '../../sim/stage';
import { RAIN_DEPTH } from '../chase/art';

/**
 * What the story has told the world, read by its mechanics each tick: whether it rains, and how hard. A chapter's
 * beat sets it (the pyre's last lines bring the rain on; the vow is in it). A world cannot see the story otherwise.
 */
export const WEATHER = { rain: 0 };

const FALL = 9;
const TOP = 11;

/** Drops on a disc around `centre`, falling while WEATHER.rain is above 0, the share of them falling as it says. */
export const rain = defineMechanic((o: { readonly centre: Vec2; readonly radius: number; readonly count: number }) => {
  const rng = seeded(707);
  const drops: Vec2[] = Array.from({ length: o.count }, () => {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * o.radius;
    return [o.centre[0] + Math.sin(a) * r, o.centre[1] + Math.cos(a) * r];
  });
  return {
    props: drops.map((at) => ({ kind: 'raindrop' as const, at, yaw: 0 })),
    start() {
      return {
        tick(ctx: MechanicCtx) {
          if (WEATHER.rain <= 0) return;
          drops.forEach((_, i) => {
            if ((i * 0.6180339) % 1 > WEATHER.rain) return;
            const k = ((ctx.time * FALL) / TOP + i * 0.3819) % 1;
            ctx.pose(i, { tilt: [0.08, 0.05], lift: RAIN_DEPTH + TOP * (1 - k) });
          });
        },
      };
    },
  };
});
