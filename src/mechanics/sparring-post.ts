import { defineMechanic } from '../sim/mechanic';
import { spring, type Vec2 } from '../sim/math';

/**
 * A training post. It sways when struck, draws the hero's eye when he is near, and swings back on a beat, so the
 * slice has a target, a look-at point and a hazard to dash through.
 */
export const sparringPost = defineMechanic((o: { at: Vec2; swingEvery?: number }) => ({
  props: [{ kind: 'post', at: o.at }],
  start() {
    const every = o.swingEvery ?? 2.5;
    let sway = 0;
    let swayVel = 0;
    let next = every;
    return {
      tick(ctx) {
        ctx.offerLook([o.at[0], 1.4, o.at[1]], 7);
        if (ctx.struck.length > 0) {
          swayVel += 4;
          ctx.cue({ kind: 'vibrate', ms: 14 });
          ctx.cue({ kind: 'flash', at: ctx.struck[0]!.at });
        }
        if (ctx.time >= next) {
          next += every;
          swayVel -= 6;
          ctx.strike({ at: [o.at[0], 1, o.at[1]], radius: 1.7, power: 1 });
        }
        [sway, swayVel] = spring(sway, swayVel, 0, 0.25, ctx.dt);
        ctx.pose(0, { tilt: [sway * 0.2, 0], lift: 0 });
      },
    };
  },
}));
