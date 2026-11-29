import { DT, wrapAngle, type Radians, type Seconds, type Vec2, type Vec3 } from '../math';
import { hasVerb } from '../input';
import { CENTRED, MOVE, speedFor } from '../move';
import type { ActorId, Brain, HeroBrainCtx, Intent } from './actor';
import type { Hud } from './world';
import { ASSIST, assistAim, lookDelta, type AimTarget } from './aim';
import type { CoverPoint } from './cover';
import { OWNER_CALLS } from './hero-calls';
import type ram from '../../heroes/ram-combat';

/**
 * Ram's brain: the player. It reads the input against last tick's camera and asks for moves by context, as
 * DESIGN_COMBAT section 3's table says:
 *
 *   Fire     drawing: release   a hostile inside STAFF_REACH, on his feet: staff (staff2 in its recovery)   else: quickDraw
 *   Aim      held: draw, holding at full draw; let go without Fire, the draw eases off
 *   Dodge    aiming: dive (the shoot-dodge)   sprinting: slide   else: roll toward the stick
 *   Jump     vaultable low cover ahead within VAULT_REACH, or in low cover: vault   else: jump
 *   Crouch   sprinting: slide   else: toggles the crouch stance
 *   stick    pushed into a cover wall for COVER_IN: coverEnter; in cover, pushed away for COVER_OUT: coverLeave
 *
 * Its state is the stick's camera basis, the view the player steers, the crouch, and the cover it is entering or
 * holding. After `decide`, `look` holds the view this tick asks the lens for.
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
  /** In cover, the shoulder the lens puts the camera over: the side he peeks round. */
  readonly cover: { readonly side: 1 | -1 } | null;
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
/** Cover: how near a point must be, how square the push into it, and how long the push lasts, to go in or out. */
const COVER = { reach: 1.1, square: Math.cos((50 * Math.PI) / 180), in: 0.15, out: 0.2 } as const;
/** A vault takes a vaultable point this near, ahead within this angle. */
const VAULT_REACH = 1.2;
const VAULT_CONE: Radians = (60 * Math.PI) / 180;
/** A stick within 60 degrees of the slide's way keeps it sliding. */
const SLIDE_KEEP = Math.cos(Math.PI / 3);
/** Crouched, he walks at this speed. */
const CROUCH_SPEED = 2;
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
  let crouched = false;
  let pushIn: { point: CoverPoint; for: Seconds } | null = null;
  let pushOut: Seconds = 0;
  let holdPoint: CoverPoint | null = null;
  let look: HeroLook = { view: null, aiming: false, cover: null, label: { fire: 'quickDraw', dodge: 'roll', jump: 'jump', crouch: 'crouch' }, reticle: { aiming: false, target: null, zone: null } };

  const brain: HeroBrain = {
    kind: 'hero',
    get look() {
      return look;
    },
    decide(ctx: HeroBrainCtx): Intent<RamMove> {
      const input = ctx.input;
      const body = ctx.body, p = body.pos;
      const upper = ctx.act.upper?.move ?? null;
      const bodyMove = ctx.act.body?.move ?? null;
      const inCover = bodyMove === 'cover' || bodyMove === 'coverEnter';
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
      const sprinting = !aiming && !crouched && push > CENTRED && input.sprint !== 'off';
      let speed = speedFor(MOVE, push, sprinting);

      // Cover: pushing into a wall enters it; in it, the stick shuffles along the wall and pushing away leaves it.
      const points = ctx.cover.points;
      let want: RamMove | null = null;
      let side: 1 | -1 = 1;
      if (inCover && holdPoint !== null) {
        const out: Vec2 = [Math.sin(holdPoint.out), Math.cos(holdPoint.out)];
        const away = dir[0] * out[0] + dir[1] * out[1];
        pushOut = push > CENTRED && away > COVER.square ? pushOut + DT : 0;
        if (pushOut >= COVER.out) want = 'coverLeave';
        const along: Vec2 = [out[1], -out[0]];
        const lateral = dir[0] * along[0] + dir[1] * along[1];
        const near = holdPoint.edges.reduce<CoverPoint['edges'][number] | null>((a, e) => (a === null || dist(e.at, p) < dist(a.at, p) ? e : a), null);
        side = near?.side === 'left' ? -1 : 1;
        const peek = aiming && holdPoint.height === 'high' && near !== null && dist(near.at, holdPoint.at) < 1.5 ? near.at : null;
        const goal = peek ?? holdPoint.at;
        const to: Vec2 = [goal[0] - p[0], goal[2] - p[2]];
        const off = Math.hypot(to[0], to[1]);
        if (Math.abs(lateral) > 0.2 && peek === null) {
          dir = [along[0] * Math.sign(lateral), along[1] * Math.sign(lateral)];
          speed = 1.6;
          const next = nearestAlong(points, holdPoint, dir, p);
          if (next !== null) holdPoint = next;
        } else if (off > 0.12) {
          dir = [to[0] / off, to[1] / off];
          speed = Math.min(1.6, off * 6);
        } else {
          dir = [0, 0];
          speed = 0;
        }
      } else {
        holdPoint = null;
        pushOut = 0;
        const target = OWNER_CALLS.cover === 'push' && push > CENTRED ? pointPushedInto(points, p, dir) : null;
        pushIn = target === null ? null : pushIn?.point.id === target.id ? { point: target, for: pushIn.for + DT } : { point: target, for: 0 };
        if (pushIn !== null && pushIn.for >= COVER.in && bodyMove === null) {
          want = 'coverEnter';
          holdPoint = pushIn.point;
          pushIn = null;
        }
      }
      if (bodyMove === 'coverEnter' && holdPoint === null) holdPoint = nearestPoint(points, p);

      // Presses, by context. A press outranks a held verb; the act system buffers what cannot start yet.
      const near = ctx.targets.find((t) => {
        const at = aimAt(ctx, t.off, t.dist);
        return Math.hypot(at[0] - p[0], at[2] - p[2]) <= STAFF_REACH;
      }) ?? null;
      const grounded = bodyMove === 'lastStand';
      if (hasVerb(input.pressed, 'fire')) want = upper === 'draw' ? 'release' : near !== null && !grounded ? (upper === 'staff' ? 'staff2' : 'staff') : 'quickDraw';
      else if (hasVerb(input.pressed, 'dodge')) want = aiming ? 'dive' : sprinting || bodyMove === 'slide' ? 'slide' : 'roll';
      else if (hasVerb(input.pressed, 'jump')) {
        const over = vaultable(points, p, dir, body.facing, holdPoint);
        if (over !== null) {
          want = 'vault';
          dir = over;
          speed = Math.max(speed, MOVE.run);
        } else want = 'jump';
      } else if (hasVerb(input.pressed, 'crouch')) {
        if (sprinting) want = 'slide';
        else crouched = !crouched;
      } else if (want === null && aimHeld && upper !== 'draw') want = 'draw';
      if (want === 'slide' || want === 'roll' || want === 'dive' || sprinting) crouched = false;
      // A stick held along a slide lets it run its length, as a thumb still on the sprint would; one pushed elsewhere
      // takes over at the slide's free mark.
      const slideDir = bodyMove === 'slide' ? ctx.act.body!.dir : null;
      if (slideDir !== null && want === null && dir[0] * slideDir[0] + dir[1] * slideDir[1] > SLIDE_KEEP) {
        dir = [0, 0];
        speed = 0;
      }
      if (crouched && !inCover) speed = Math.min(speed, CROUCH_SPEED);

      // Where the upper body points: along the crosshair ray when aiming, at a hip target, or level along the view.
      const hip = ctx.targets.find((t) => Math.hypot(t.off[0], t.off[1]) <= HIP_CONE) ?? null;
      const under = view !== null ? ctx.targets.find((t) => Math.hypot(t.off[0] - turn[0], t.off[1] - (aimPitch - ctx.view.pitch)) <= t.size * 1.5) ?? null : null;
      const aim: Vec3 = aiming
        ? along(ctx.view.eye, yaw, aimPitch, under?.dist ?? AIM_RANGE)
        : hip !== null
          ? aimAt(ctx, hip.off, hip.dist)
          : [p[0] + Math.sin(yaw) * HIP_RANGE, p[1] + BOW, p[2] + Math.cos(yaw) * HIP_RANGE];

      const vaultNow = vaultable(points, p, dir, body.facing, holdPoint) !== null;
      look = {
        view,
        aiming: aiming || (upper !== null && UPPER_DRAWING.has(upper) && aimHeld),
        cover: inCover ? { side } : null,
        label: {
          fire: upper === 'draw' ? 'fire' : near !== null && !grounded ? 'staff' : 'quickDraw',
          dodge: aiming ? 'dive' : sprinting ? 'slide' : 'roll',
          jump: vaultNow ? 'vault' : 'jump',
          crouch: sprinting ? 'slide' : crouched ? 'stand' : 'crouch',
        },
        reticle: { aiming, target: under !== null && under.id !== (0 as ActorId) ? under.id : null, zone: under === null ? null : under.zone },
      };
      return {
        move: { dir, speed, stance: sprinting ? 'sprint' : crouched || (inCover && holdPoint?.height === 'low' && !aiming) ? 'crouch' : 'stand' },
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

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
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

/** The cover point the stick pushes into: near, and the push square against its wall (into the point, against `out`). */
function pointPushedInto(points: readonly CoverPoint[], p: Vec3, dir: Vec2): CoverPoint | null {
  let best: CoverPoint | null = null, d: number = COVER.reach;
  for (const c of points) {
    const e = dist(c.at, p);
    if (e > d) continue;
    const into = -(dir[0] * Math.sin(c.out) + dir[1] * Math.cos(c.out));
    if (into < COVER.square) continue;
    [best, d] = [c, e];
  }
  return best;
}

function nearestPoint(points: readonly CoverPoint[], p: Vec3): CoverPoint | null {
  let best: CoverPoint | null = null, d: number = COVER.reach;
  for (const c of points) {
    const e = dist(c.at, p);
    if (e <= d) [best, d] = [c, e];
  }
  return best;
}

/** Shuffling along a wall: the linked point the move heads to once he is nearer it than his own. */
function nearestAlong(points: readonly CoverPoint[], from: CoverPoint, dir: Vec2, p: Vec3): CoverPoint | null {
  for (const id of from.links) {
    const c = points[id];
    if (c === undefined) continue;
    const to: Vec2 = [c.at[0] - from.at[0], c.at[2] - from.at[2]];
    if (to[0] * dir[0] + to[1] * dir[1] > 0 && dist(c.at, p) < dist(from.at, p)) return c;
  }
  return null;
}

/** The way over vaultable low cover ahead, or over the low cover he holds; null without any. */
function vaultable(points: readonly CoverPoint[], p: Vec3, dir: Vec2, facing: Radians, held: CoverPoint | null): Vec2 | null {
  if (held !== null && held.vaultable) return [-Math.sin(held.out), -Math.cos(held.out)];
  const ahead = Math.hypot(dir[0], dir[1]) > 0 ? Math.atan2(dir[0], dir[1]) : facing;
  for (const c of points) {
    if (!c.vaultable || dist(c.at, p) > VAULT_REACH) continue;
    const over = c.out + Math.PI;
    if (Math.abs(wrapAngle(over - ahead)) <= VAULT_CONE) return [Math.sin(over), Math.cos(over)];
  }
  return null;
}
