import { DT, wrapAngle, type Radians, type Vec2, type Vec3 } from '../math';
import { hasVerb } from '../input';
import { CENTRED, MOVE, speedFor } from '../move';
import type { ActorId, Brain, HeroBrainCtx, Intent } from './actor';
import type { Hud } from './world';
import { ASSIST, assistAim, lookDelta, type AimTarget } from './aim';
import { leapable } from './hero-leap';
import { OWNER_CALLS } from './hero-calls';
import type ram from '../../heroes/ram-combat';

/**
 * Ram's brain: the player. It reads the input against last tick's camera and asks for moves by context, as
 * DESIGN_COMBAT section 3's table says:
 *
 *   Fire     drawing: release   a hostile inside STAFF_REACH, on his feet: staff (staff2 in its recovery)   else: quickDraw
 *   Aim      held: draw, holding at full draw; let go without Fire, the draw eases off
 *   Dodge    aiming: dive (the shoot-dodge)   sprinting: slide   else: roll toward the stick
 *   Jump     running at a log, rock or low wall that `leapable` finds ahead along the stick: leap   else: jump
 *
 * Its state is the stick's camera basis and the view the player steers. After `decide`, `look` holds the view this tick asks the lens for.
 *
 * The basis: the stick is read against a camera yaw latched while the stick is held, re-read when the stick swings
 * more than RELATCH from where it was latched or the player turns the view. So an auto-recentring camera never bends
 * a run held straight, and a deliberate turn steers.
 */
export type RamMove = keyof (typeof ram)['moves'];

export interface HeroLook {
  /** The view the player steered to this tick, or null: the follow camera may recentre. Always set while aiming. */
  readonly view: { readonly yaw: Radians; readonly pitch: Radians } | null;
  readonly aiming: boolean;
  /** What each contextual button does now, and what the crosshair is on: the HUD's. */
  readonly label: Hud['label'];
  readonly reticle: Hud['reticle'];
}

export type HeroBrain = Extract<Brain<RamMove>, { readonly kind: 'hero' }> & { readonly look: HeroLook };

const RELATCH: Radians = (35 * Math.PI) / 180;
/** Hip fire with nothing under the crosshair flies level along the view, this far. */
const HIP_RANGE = 40;
/** The crosshair ray meets the world this far when nothing is under it. */
const AIM_RANGE = 60;
/** Height above the feet the bow is held at. */
const BOW = 1.45;
/** A hostile this close turns Fire into the staff swing. */
const STAFF_REACH = 2.2;
/** A hostile within this angle of the view is what hip fire flies at. */
const HIP_CONE: Radians = 0.25;
/** A stick within 60 degrees of the slide's way keeps it sliding. */
const SLIDE_KEEP = Math.cos(Math.PI / 3);
/** The pitch the aim starts at when Aim is pressed: level, whatever the follow camera's framing. */
const AIM_PITCH: Radians = 0;
/** Ram's arrow, for OWNER_CALLS.assistDrop. */
const ARROW = { speed: 62, gravity: 5.5 } as const;

const UPPER_DRAWING = new Set<string>(['draw', 'release', 'quickDraw']);

export function createHeroBrain(): HeroBrain {
  let basis: Radians | null = null;
  let latched: Radians | null = null;
  let aimPitch: Radians = AIM_PITCH;
  let wasAiming = false;
  let look: HeroLook = { view: null, aiming: false, label: { fire: 'quickDraw', dodge: 'roll', jump: 'jump' }, reticle: { aiming: false, target: null, zone: null } };

  const brain: HeroBrain = {
    kind: 'hero',
    get look() {
      return look;
    },
    decide(ctx: HeroBrainCtx): Intent<RamMove> {
      const input = ctx.input;
      const p = ctx.body.pos;
      const upper = ctx.act.upper?.move ?? null;
      const bodyMove = ctx.act.body?.move ?? null;
      const aimHeld = hasVerb(input.held, 'aim');
      const aiming = aimHeld || upper === 'draw';
      const aimPressed = hasVerb(input.pressed, 'aim');

      // The look: the drag and the pad, through sensitivity and assist. The follow camera keeps its own framing pitch;
      // the aim starts level when Aim is pressed and then goes where the thumb puts it.
      const raw = lookDelta(input.look, ctx.settings, aiming, DT);
      const strafe = heroStrafe(ctx);
      const targets = OWNER_CALLS.assistDrop ? ctx.targets.map(withDrop) : ctx.targets;
      const turn = assistAim(raw, targets, ASSIST[ctx.settings.aimAssist], { aimPressed, heroStrafe: aiming ? strafe : 0 });
      if (aiming && !wasAiming) aimPitch = AIM_PITCH;
      wasAiming = aiming;
      const steered = turn[0] !== 0 || turn[1] !== 0;
      const yaw = wrapAngle(ctx.view.yaw + turn[0]);
      let view: HeroLook['view'] = null;
      if (aiming) {
        aimPitch = Math.max(-1.1, Math.min(0.85, aimPitch + turn[1]));
        view = { yaw, pitch: aimPitch };
      } else if (steered) view = { yaw, pitch: ctx.view.pitch + turn[1] };

      // The stick against the camera's basis.
      const push = Math.min(1, Math.hypot(input.stick[0], input.stick[1]));
      const angle = Math.atan2(input.stick[0], input.stick[1]);
      if (push <= CENTRED || basis === null) [basis, latched] = [yaw, push <= CENTRED ? null : angle];
      else if (steered || latched === null || Math.abs(wrapAngle(angle - latched)) > RELATCH) [basis, latched] = [yaw, angle];
      const heading = basis - angle;
      let dir: Vec2 = push > CENTRED ? [Math.sin(heading), Math.cos(heading)] : [0, 0];
      const sprinting = !aiming && push > CENTRED && input.sprint !== 'off';
      let speed = speedFor(MOVE, push, sprinting);
      const over = push > CENTRED && ctx.body.grounded ? leapable(ctx.space, p, dir) : null;

      let want: RamMove | null = null;
      // Presses, by context. A press outranks a held verb; the act system buffers what cannot start yet.
      const near = ctx.targets.find((t) => {
        const at = aimAt(ctx, t.off, t.dist);
        return Math.hypot(at[0] - p[0], at[2] - p[2]) <= STAFF_REACH;
      }) ?? null;
      const grounded = bodyMove === 'lastStand';
      if (hasVerb(input.pressed, 'fire')) want = upper === 'draw' ? 'release' : near !== null && !grounded ? (upper === 'staff' ? 'staff2' : 'staff') : 'quickDraw';
      else if (hasVerb(input.pressed, 'dodge')) want = aiming ? 'dive' : sprinting || bodyMove === 'slide' ? 'slide' : 'roll';
      else if (hasVerb(input.pressed, 'jump')) want = over !== null ? 'leap' : 'jump';
      else if (aimHeld && upper !== 'draw') want = 'draw';
      // A stick held along a slide lets it run its length, as a thumb still on the sprint would; one pushed elsewhere
      // takes over at the slide's free mark.
      const slideDir = bodyMove === 'slide' ? ctx.act.body!.dir : null;
      if (slideDir !== null && want === null && dir[0] * slideDir[0] + dir[1] * slideDir[1] > SLIDE_KEEP) {
        dir = [0, 0];
        speed = 0;
      }

      // Where the upper body points: along the crosshair ray when aiming, at a hip target, or level along the view.
      const hip = ctx.targets.find((t) => Math.hypot(t.off[0], t.off[1]) <= HIP_CONE) ?? null;
      const under = view !== null ? ctx.targets.find((t) => Math.hypot(t.off[0] - turn[0], t.off[1] - (aimPitch - ctx.view.pitch)) <= t.size * 1.5) ?? null : null;
      const aim: Vec3 = aiming
        ? along(ctx.view.eye, yaw, aimPitch, under?.dist ?? AIM_RANGE)
        : hip !== null
          ? aimAt(ctx, hip.off, hip.dist)
          : [p[0] + Math.sin(yaw) * HIP_RANGE, p[1] + BOW, p[2] + Math.cos(yaw) * HIP_RANGE];

      look = {
        view,
        aiming: aiming || (upper !== null && UPPER_DRAWING.has(upper) && aimHeld),
        label: {
          fire: upper === 'draw' ? 'fire' : near !== null && !grounded ? 'staff' : 'quickDraw',
          dodge: aiming ? 'dive' : sprinting ? 'slide' : 'roll',
          jump: over !== null ? 'leap' : 'jump',
        },
        reticle: { aiming, target: under !== null && under.id !== (0 as ActorId) ? under.id : null, zone: under === null ? null : under.zone },
      };
      return {
        move: { dir, speed, stance: sprinting ? 'sprint' : 'stand' },
        aim,
        want,
        holding: aimHeld,
        target: null,
      };
    },
  };
  return brain;
}

/** The world reads the lens's steer through this: a hero brain's look, or none for any other brain. */
export function heroLook(b: Brain<string>): HeroLook | null {
  return 'look' in b ? (b as HeroBrain).look : null;
}

/** A point `d` along the ray from `eye` at this yaw and pitch. */
function along(eye: Vec3, yaw: Radians, pitch: Radians, d: number): Vec3 {
  const c = Math.cos(pitch);
  return [eye[0] + Math.sin(yaw) * c * d, eye[1] + Math.sin(pitch) * d, eye[2] + Math.cos(yaw) * c * d];
}

/** The point `dist` along the crosshair ray turned by `off` (positive left and up) from the view. */
function aimAt(ctx: HeroBrainCtx, off: Vec2, d: number): Vec3 {
  return along(ctx.view.eye, ctx.view.yaw + off[0], ctx.view.pitch + off[1], d);
}

/** The hero's sideways drift of the nearest target this tick, radians: what assist's strafe pull answers. */
function heroStrafe(ctx: HeroBrainCtx): number {
  const t = ctx.targets[0];
  if (t === undefined) return 0;
  const rx = -Math.cos(ctx.view.yaw), rz = Math.sin(ctx.view.yaw);
  return ((ctx.body.vel[0] * rx + ctx.body.vel[2] * rz) * DT) / Math.max(t.dist, 1);
}

/** A target lifted by the drop of Ram's arrow over its distance, so assist pulls to where the arrow will land on it. */
function withDrop(t: AimTarget): AimTarget {
  const flight = t.dist / ARROW.speed;
  const lift = (0.5 * ARROW.gravity * flight * flight) / Math.max(t.dist, 1);
  return { ...t, off: [t.off[0], t.off[1] + lift], head: [t.head[0], t.head[1] + lift] };
}
