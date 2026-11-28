import { defineMechanic } from '../sim/mechanic';
import { spring, type Vec2 } from '../sim/math';

/**
 * A training post. It sways when struck, draws the hero's eye when he is near, and swings on a beat, so the slice has
 * a target, a look-at point and a hazard to dash through. Before each swing it leans back for `WINDUP`, which is the
 * player's cue to dash.
 */
const WINDUP = 0.45;
const REACH = 1.7;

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
        const swing = ctx.time >= next;
        const winding = !swing && ctx.time >= next - WINDUP;
        if (swing) {
          next += every;
          swayVel += 9;
          ctx.strike({ at: [o.at[0], 1, o.at[1]], radius: REACH, power: 1 });
        }
        [sway, swayVel] = spring(sway, swayVel, winding ? -0.35 : 0, winding ? 0.12 : 0.25, ctx.dt);
        ctx.pose(0, { tilt: [sway, 0], lift: 0 });
      },
    };
  },
}));
