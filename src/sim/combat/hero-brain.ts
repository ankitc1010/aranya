import { DT, wrapAngle, type Radians, type Vec2, type Vec3 } from '../math';
import { hasVerb } from '../input';
import { CENTRED, MOVE, speedFor } from '../move';
import type { ActorId, Brain, HeroBrainCtx, Intent } from './actor';
import type { Hud } from './world';
import { lookDelta, SWITCH } from './aim';
import { BOW } from './resolve';
import { leapable } from './hero-leap';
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
 * Every arrow flies at the nearest hostile he can see (`ctx.targets`, nearest first): `Intent.target` names it and
 * `Intent.aim` is its chest for a quick-draw, its head while he draws. With none in sight he shoots where the view
 * looks.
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

/** A brother's player brain: the world reads its look, and resets it when a swap hands it the player. */
export type PlayerBrain<M extends string = string> = Extract<Brain<M>, { readonly kind: 'hero' }> & { readonly look: HeroLook; reset(): void };

export type HeroBrain = PlayerBrain<RamMove>;

const RELATCH: Radians = (35 * Math.PI) / 180;
/** Hip fire with nothing under the crosshair flies level along the view, this far. */
const HIP_RANGE = 40;
/** The crosshair ray meets the world this far when nothing is under it. */
const AIM_RANGE = 60;
/** A hostile this close turns Fire into the staff swing. */
const STAFF_REACH = 2.2;
/** With no hostile in sight, a look point within this angle of the view is what hip fire flies at. */
const HIP_CONE: Radians = 0.25;
/** The crosshair is on a look point within this many metres of it, at its distance. */
const PROP_REACH = 0.4;
/** A stick within 60 degrees of the slide's way keeps it sliding. */
const SLIDE_KEEP = Math.cos(Math.PI / 3);
/** The pitch the aim starts at when Aim is pressed: level, whatever the follow camera's framing. */
const AIM_PITCH: Radians = 0;

const UPPER_DRAWING = new Set<string>(['draw', 'release', 'quickDraw']);
/** The upper moves that strike: while one runs, or is asked for, his upper body turns to the target. */
const STRIKES = new Set<string>([...UPPER_DRAWING, 'staff', 'staff2']);

export function createHeroBrain(): HeroBrain {
  let basis: Radians | null = null;
  let latched: Radians | null = null;
  let aimPitch: Radians = AIM_PITCH;
  let wasAiming = false;
  let lastTarget: ActorId | null = null;
  let look: HeroLook = { view: null, aiming: false, label: { hero: 'ram', fire: 'quickDraw', dodge: 'roll', jump: 'jump' }, reticle: { aiming: false, target: null, zone: null } };

  const brain: HeroBrain = {
    kind: 'hero',
    get look() {
      return look;
    },
    reset() {
      basis = latched = lastTarget = null;
      aimPitch = AIM_PITCH;
      wasAiming = false;
    },
    decide(ctx: HeroBrainCtx): Intent<RamMove> {
      const input = ctx.input;
      const p = ctx.body.pos;
      const upper = ctx.act.upper?.move ?? null;
      const bodyMove = ctx.act.body?.move ?? null;
      const aimHeld = hasVerb(input.held, 'aim');
      const aiming = aimHeld || upper === 'draw';

      // The look: the drag and the pad, through sensitivity. The follow camera keeps its own framing pitch; the aim
      // starts level when Aim is pressed and then goes where the thumb puts it.
      const turn = lookDelta(input.look, ctx.settings, aiming, DT);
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

      const seen = ctx.targets.filter((t) => t.kind === 'actor');
      const held = seen.find((t) => t.id === lastTarget) ?? null;
      const demon = held !== null && held.dist <= seen[0]!.dist + SWITCH ? held : seen[0] ?? null;
      lastTarget = demon?.id ?? null;

      let want: RamMove | null = null;
      // Presses, by context. A press outranks a held verb; the act system buffers what cannot start yet.
      const near = ctx.targets.find((t) => t.dist <= STAFF_REACH) ?? null;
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

      // Where the upper body points: at the target while he strikes at it, its head while he draws; else along the
      // crosshair ray when aiming, at a look point near the view, or level along the view. A body move that frees the
      // upper track faces the aim, so a leap or a slide never turns him to a demon he is not shooting.
      const striking = aiming || (upper !== null && STRIKES.has(upper)) || (want !== null && STRIKES.has(want));
      const props = ctx.targets.filter((t) => t.kind === 'prop');
      const hip = props.find((t) => Math.hypot(t.off[0], t.off[1]) <= HIP_CONE) ?? null;
      const under = view !== null ? props.find((t) => Math.hypot(t.off[0] - turn[0], t.off[1] - (aimPitch - ctx.view.pitch)) <= Math.atan2(PROP_REACH, t.dist)) ?? null : null;
      const aim: Vec3 = demon !== null && striking
        ? aiming ? demon.head : demon.chest
        : aiming
          ? along(ctx.view.eye, yaw, aimPitch, under === null ? AIM_RANGE : Math.hypot(under.chest[0] - ctx.view.eye[0], under.chest[1] - ctx.view.eye[1], under.chest[2] - ctx.view.eye[2]))
          : hip !== null
            ? hip.chest
            : [p[0] + Math.sin(yaw) * HIP_RANGE, p[1] + BOW.height, p[2] + Math.cos(yaw) * HIP_RANGE];

      look = {
        view,
        aiming: aiming || (upper !== null && UPPER_DRAWING.has(upper) && aimHeld),
        label: {
          hero: 'ram',
          fire: upper === 'draw' ? 'fire' : near !== null && !grounded ? 'staff' : 'quickDraw',
          dodge: aiming ? 'dive' : sprinting ? 'slide' : 'roll',
          jump: over !== null ? 'leap' : 'jump',
        },
        reticle: { aiming, target: demon?.id ?? null, zone: demon === null ? null : aiming ? 'head' : 'torso' },
      };
      return {
        move: { dir, speed, stance: sprinting ? 'sprint' : 'stand' },
        aim,
        want,
        holding: aimHeld,
        target: demon?.id ?? null,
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
