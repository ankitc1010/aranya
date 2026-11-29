import type { Vec2 } from '../../sim/math';
import { defineMechanic, type MechanicCtx } from '../../sim/mechanic';

/** What test/s4/play.mjs reads to steer: the hero's place and facing, and the world's route in order. */
interface Probe {
  pos?: readonly number[];
  facing?: number;
  vel?: readonly number[];
  route?: readonly Vec2[];
}

/**
 * The headless browser run's eyes. The driver defines `globalThis.__s4probe` before the page loads; without it (the
 * game, Node) this does nothing.
 */
export const probe = defineMechanic((route: readonly Vec2[]) => ({
  props: [],
  start() {
    return {
      tick(ctx: MechanicCtx) {
        const p = (globalThis as { __s4probe?: Probe }).__s4probe;
        if (p === undefined) return;
        p.pos = ctx.hero.pos;
        p.facing = ctx.hero.facing;
        p.vel = ctx.hero.vel;
        p.route = route;
      },
    };
  },
}));
