import { wrapAngle, type Radians, type Vec2, type Vec3 } from '../math';
import { hasVerb } from '../input';
import { CENTRED, MOVE, speedFor } from '../move';
import type { Brain, HeroBrainCtx, Intent } from './actor';
import type ram from '../../heroes/ram-combat';

/**
 * Ram's brain: the player. It reads the input against last tick's camera and asks for moves by context, as
 * DESIGN_COMBAT section 3's table says. Its only state is the stick's camera basis.
 *
 * The basis: the stick is read against a camera yaw latched while the stick is held, re-read when the stick swings
 * more than RELATCH from where it was latched or the player turns the view. So an auto-recentring camera never bends
 * a run held straight, and a deliberate turn of the view steers.
 */
export type RamMove = keyof (typeof ram)['moves'];

const RELATCH: Radians = (35 * Math.PI) / 180;
/** Hip fire with nothing under the crosshair flies level along the view, this far. */
const HIP_RANGE = 40;
/** Height above the feet the bow is held at when aiming level. */
const BOW = 1.45;
/** A hostile this close turns Fire into the staff swing. */
const STAFF_REACH = 2.2;
/** A hostile within this angle of the view is what hip fire flies at. */
const HIP_CONE: Radians = 0.25;

export function createHeroBrain(): Brain<RamMove> {
  let basis: Radians | null = null;
  let latched: Radians | null = null;
  return {
    kind: 'hero',
    decide(ctx: HeroBrainCtx): Intent<RamMove> {
      const input = ctx.input;
      const view = ctx.view.yaw;
      const push = Math.min(1, Math.hypot(input.stick[0], input.stick[1]));
      const angle = Math.atan2(input.stick[0], input.stick[1]);
      const turning = hasVerb(input.held, 'orbitLeft') || hasVerb(input.held, 'orbitRight') || Math.abs(input.look) > 0.1;
      if (push <= CENTRED || basis === null) [basis, latched] = [view, push <= CENTRED ? null : angle];
      else if (turning || latched === null || Math.abs(wrapAngle(angle - latched)) > RELATCH) [basis, latched] = [view, angle];
      const heading = basis - angle;
      const dir: Vec2 = push > CENTRED ? [Math.sin(heading), Math.cos(heading)] : [0, 0];
      const sprint = push > CENTRED && hasVerb(input.held, 'dash');
      const kit = MOVE;

      const p = ctx.body.pos;
      const near = ctx.targets.find((t) => {
        const at = aimAt(ctx, t.off, t.dist);
        return Math.hypot(at[0] - p[0], at[2] - p[2]) <= STAFF_REACH;
      }) ?? null;
      let want: RamMove | null = null;
      if (hasVerb(input.pressed, 'dash')) want = 'roll';
      else if (hasVerb(input.pressed, 'attack')) want = near !== null ? (ctx.act.upper?.move === 'staff' ? 'staff2' : 'staff') : 'quickDraw';

      const hip = ctx.targets.find((t) => Math.hypot(t.off[0], t.off[1]) <= HIP_CONE) ?? null;
      const aim: Vec3 = hip !== null
        ? aimAt(ctx, hip.off, hip.dist)
        : [p[0] + Math.sin(view) * HIP_RANGE, p[1] + BOW, p[2] + Math.cos(view) * HIP_RANGE];

      return {
        move: { dir, speed: speedFor(kit, push, sprint), stance: sprint ? 'sprint' : 'stand' },
        aim,
        want,
        holding: false,
        target: null,
      };
    },
  };
}

/** The point `dist` along the crosshair ray turned by `off` (positive left and up) from the view. */
function aimAt(ctx: HeroBrainCtx, off: Vec2, dist: number): Vec3 {
  const yaw = ctx.view.yaw + off[0], pitch = ctx.view.pitch + off[1];
  const c = Math.cos(pitch);
  const e = ctx.view.eye;
  return [e[0] + Math.sin(yaw) * c * dist, e[1] + Math.sin(pitch) * dist, e[2] + Math.cos(yaw) * c * dist];
}
