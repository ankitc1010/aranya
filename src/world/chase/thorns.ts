import type { Vec2 } from '../../sim/math';
import { defineMechanic, type MechanicCtx } from '../../sim/mechanic';
import { shove } from './fire';
import { along, floorHalf } from './lane';

/** A thicket across the lane at `z`: two staggered rows of clumps, each `hp` blows to cut. */
export interface ThornWall {
  readonly z: number;
  readonly hp: number;
}

const ROLLS = new Set(['roll', 'dive', 'evade', 'slide', 'evadeStrike', 'slideSweep']);
const REACH = 1.3;
const CUT = 0.45;

/** Every clump of every wall, in prop order. */
export function thornClumps(walls: readonly ThornWall[]): { readonly at: Vec2; readonly wall: number }[] {
  return walls.flatMap((w, wall) => {
    const cx = along(w.z)[0];
    const half = floorHalf(w.z) + 1.2;
    const out: { at: Vec2; wall: number }[] = [];
    for (const [row, dz, shift] of [[0, 0, 0], [1, 1.35, 0.85]] as const) {
      for (let x = -half + shift; x <= half; x += 1.7) out.push({ at: [cx + x + Math.sin((x + row) * 3.1) * 0.25, w.z + dz], wall });
    }
    return out;
  });
}

/**
 * The thorns. An uncut clump hurts and throws back whoever pushes into it. A blow cuts it a little (Laxman's sword,
 * Ram's staff: the world hands this mechanic the brothers' blows on its props), and so does a roll into it; at no
 * health left it falls aside and the way through it is open.
 */
export const thorns = defineMechanic((walls: readonly ThornWall[]) => {
  const clumps = thornClumps(walls);
  return {
    props: clumps.map((c, i) => ({ kind: 'thorns' as const, at: c.at, yaw: i * 2.3, scale: 0.9 + ((i * 7) % 5) * 0.06 })),
    start() {
      const hp = clumps.map((c) => walls[c.wall]!.hp);
      const cutAt = clumps.map(() => -1);
      const hitAt = clumps.map(() => -Infinity);
      const away = clumps.map(() => 0);
      let hurt = -Infinity;
      return {
        tick(ctx: MechanicCtx) {
          const h = ctx.hero;
          const blow = (i: number, gap: number, damage: number) => {
            if (hp[i]! <= 0 || ctx.time - hitAt[i]! < gap) return;
            hitAt[i] = ctx.time;
            hp[i] = hp[i]! - damage;
            ctx.cue({ kind: 'vibrate', ms: 25 });
            if (hp[i]! <= 0) {
              cutAt[i] = ctx.time;
              away[i] = Math.atan2(clumps[i]!.at[0] - h.pos[0], clumps[i]!.at[1] - h.pos[2]);
            }
          };
          for (const s of ctx.struck) blow(s.prop, 0.2, 1);
          clumps.forEach((c, i) => {
            const d = Math.hypot(h.pos[0] - c.at[0], h.pos[2] - c.at[1]);
            // A roll crashes through a clump at once: Ram's way through, his staff being for demons.
            if (hp[i]! > 0 && d < REACH + 0.2 && ROLLS.has(h.action)) blow(i, 0.5, 2);
            if (hp[i]! > 0 && d < REACH && !h.invulnerable && ctx.time - hurt > 0.45) {
              hurt = ctx.time;
              // Back the way he came: out of the thicket on the side he entered it.
              const mid = walls[c.wall]!.z + 0.67;
              shove(ctx, [h.pos[0], h.pos[2] < mid ? h.pos[2] + 1 : h.pos[2] - 1], 0.9);
            }
            const shaken = ctx.time - hitAt[i]!;
            if (cutAt[i]! >= 0) {
              const k = Math.min(1, (ctx.time - cutAt[i]!) / CUT);
              ctx.pose(i, { tilt: [Math.cos(away[i]!) * 1.25 * k, -Math.sin(away[i]!) * 1.25 * k], lift: -1.1 * k });
            } else if (shaken < 0.25) {
              ctx.pose(i, { tilt: [Math.sin(shaken * 60) * 0.12, Math.cos(shaken * 50) * 0.1], lift: 0 });
            }
          });
        },
      };
    },
  };
});
