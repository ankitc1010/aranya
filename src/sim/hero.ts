import { damp2, DT, springAngle, wrapAngle, type Radians, type Seconds, type Vec2, type Vec3 } from './math';
import { hasVerb, type InputFrame } from './input';
import type { Character, Clip, ClipNeed, CoreClip } from './character';
import type { ActClip } from './anim/animator';

/* ----------------------------------------------------------------------------------------------------------------
 * A hero file (src/heroes/ram.ts) is a HeroDef: which character file, which extra clips it needs, and its moves.
 * Times inside a clip are Moments that point at the sidecar's events, so a window follows C1's retiming.
 * -------------------------------------------------------------------------------------------------------------- */

export type Moment = Seconds | { readonly event: string; readonly plus?: Seconds } | 'end';

export interface DashDef {
  readonly distance: number;
  readonly duration: Seconds;
  /** Invulnerable from..to, seconds from the dash's first tick (which is t = 0). */
  readonly iframes: readonly [from: Seconds, to: Seconds];
  /** After the dash ends, before the next may start. */
  readonly cooldown: Seconds;
}

export type Reach =
  | { readonly kind: 'ray'; readonly range: number }
  /** `angle` is the arc's full width, centred on his facing. */
  | { readonly kind: 'arc'; readonly radius: number; readonly angle: Radians };

export interface AttackStep<C extends string> {
  readonly clip: C | CoreClip;
  readonly rate?: number;
  /** The body's blend halflife into this step; the animator's act default when absent. */
  readonly blend?: Seconds;
  /** When the hit is tested, once. Null for a step that only winds up. */
  readonly active: Moment | null;
  readonly reach?: Reach;
  /** A dash cuts the step anywhere in this window. */
  readonly dashCancel: readonly [from: Moment, to: Moment];
  /** From here on, the stick takes the hero back to running. */
  readonly moveCancel: Moment;
  /** `auto` flows into the next step at this clip's end; `press` needs A from `from` on. Absent on the last step. */
  readonly next?: { readonly on: 'auto' } | { readonly on: 'press'; readonly from: Moment };
}

export interface HeroDef<C extends string> {
  /** public/chars/<file>.glb and <file>.json. Swapping Ram in is replacing those two files. */
  readonly file: string;
  /** Clips this hero needs beyond the core set, and what to do if one is missing. */
  readonly clips: { readonly [K in C]: ClipNeed };
  readonly dash: DashDef;
  readonly attack: readonly AttackStep<C>[];
  readonly move?: Partial<MoveTuning>;
}

export function defineHero<C extends string>(def: HeroDef<C>): HeroDef<C> {
  return def;
}

/** The controller's numbers. The hero tests pin what they imply: time to run speed, stop distance, turn time. */
export interface MoveTuning {
  readonly walk: number;
  readonly run: number;
  readonly sprint: number;
  /** Stick length where walking becomes running. Below it speed scales with the stick. */
  readonly runFrom: number;
  /** Velocity damper halflives. Small is snappy, large is heavy. */
  readonly accelHalflife: Seconds;
  readonly brakeHalflife: Seconds;
  /**
   * The most his feet can push sideways or back, m/s²: about what a body sells with planted feet and a lean. A turn
   * at speed widens and a stop lengthens to stay inside them; a slow one feels neither.
   */
  readonly maxTurn: number;
  readonly maxBrake: number;
  /** The least he brakes by while slowing, m/s², so a stop ends instead of creeping on. */
  readonly minBrake: number;
  /** Facing spring halflife, lerped by speed from standing to running. */
  readonly turnHalflife: { readonly still: Seconds; readonly run: Seconds };
  /** How fast a moving hero's heading swings toward the stick. The speed damps on its own, so a curve keeps its pace. */
  readonly steerHalflife: Seconds;
  /**
   * A stick further than this off his heading is a reversal: he plants and brakes along his heading, then pivots
   * where he stops and runs back, instead of carving round.
   */
  readonly pivotFrom: Radians;
  /**
   * Slow, with the stick further than pivotHold off his facing, he turns on his planted feet before he pushes off,
   * creeping toward the stick at no more than pivotCreep so the stick still moves him on its tick.
   */
  readonly pivotHold: Radians;
  readonly pivotCreep: number;
  readonly gravity: number;
  readonly airControl: number;
}

const G = 9.81;

export const MOVE: MoveTuning = {
  walk: 1.7,
  run: 5.6,
  sprint: 7.8,
  runFrom: 0.55,
  accelHalflife: 0.07,
  brakeHalflife: 0.05,
  maxTurn: 2.5 * G,
  maxBrake: 2.5 * G,
  minBrake: 1 * G,
  turnHalflife: { still: 0.05, run: 0.05 },
  steerHalflife: 0.05,
  pivotFrom: 2,
  pivotHold: 1.05,
  pivotCreep: 0.15,
  gravity: 24,
  airControl: 0.35,
};

/* ----------------------------------------------------------------------------------------------------------------
 * The action state machine. Locomotion is one state: starts, stops and turns belong to the animator and never gate
 * the capsule, which is why control is never late. `RULES` below is this table as code.
 *
 *              A pressed               B pressed                 a strike reaches him        its time runs out
 *   move       attack step 0           dash (cooldown allowing)  hurt                        -
 *   dash       buffer                  buffer                    dodged inside iframes,      move; sprint while B is
 *                                                                else hurt                   held and the stick is out
 *   attack i   step i+1 inside `next`, dash inside dashCancel,   hurt                        step i+1 (auto) or move;
 *              else buffer             else buffer                                           the stick after moveCancel
 *   hurt       buffer                  dash after `recover`      hurt again                  move
 *
 * A press the current state cannot take is buffered for 9 ticks (150 ms) and fires on the first tick it is legal.
 * -------------------------------------------------------------------------------------------------------------- */

export type Action =
  | { readonly kind: 'move'; readonly sprint: boolean }
  /** `exit` is the speed the dash eases into: sprint when the stick was out at the press, else 0. */
  | { readonly kind: 'dash'; readonly t: Seconds; readonly dir: Vec2; readonly exit: number; readonly id: number }
  | { readonly kind: 'attack'; readonly step: number; readonly t: Seconds; readonly id: number; readonly hit: boolean }
  | { readonly kind: 'hurt'; readonly t: Seconds; readonly from: Vec2; readonly id: number };

export interface HeroState {
  readonly action: Action;
  /** The capsule's velocity after the last physics step: what happened, walls included. */
  readonly vel: Vec3;
  readonly facing: Radians;
  readonly facingVel: number;
  /**
   * The camera yaw the stick is read against. It follows the camera while the stick is centred, while the player
   * orbits the camera, or when the stick swings more than 35° from where it was latched. So an auto-recentring
   * camera never bends a run the player holds straight, and a deliberate orbit steers.
   */
  readonly basis: Radians;
  /** The stick's camera-space angle when the basis was last latched; null while the stick is centred. */
  readonly latched: Radians | null;
  readonly buffered: { readonly verb: 'attack' | 'dash'; readonly until: number } | null;
  /** The first tick a new dash may start. */
  readonly dashReady: number;
  readonly nextId: number;
}

/** A hazard a mechanic aimed at the hero. The hero's step alone decides whether it lands. */
export interface Strike {
  readonly at: Vec3;
  readonly radius: number;
  readonly power: number;
}

/** The hero's hit on the tick it is active; the game tests it against mechanics' props. */
export type HeroHit =
  | { readonly kind: 'ray'; readonly from: Vec3; readonly dir: Vec3; readonly range: number }
  | { readonly kind: 'arc'; readonly centre: Vec3; readonly facing: Radians; readonly radius: number; readonly angle: Radians };

/** One-shot facts for cues and the probe. `buffered` presses are left out of input-to-motion. */
export type HeroEvent = 'dash' | 'attack' | 'hurt' | 'dodged' | 'buffered';

export interface HeroWorld {
  readonly tick: number;
  readonly def: ResolvedHero;
  /** Last tick's camera yaw. */
  readonly cameraYaw: Radians;
  readonly pos: Vec3;
  readonly grounded: boolean;
  /** Last tick's strikes from every mechanic. */
  readonly strikes: readonly Strike[];
  /** Where the head is looking, if anywhere: the bow turns him toward it. */
  readonly look: Vec3 | null;
}

export interface HeroStep {
  readonly state: HeroState;
  /** Wanted velocity for this tick, before collision. */
  readonly want: Vec3;
  /** What the stick asks for in world space: a unit direction (zero when centred) and the speed it maps to. */
  readonly intent: { readonly dir: Vec2; readonly speed: number };
  /** The one-shot the body should show, at clip time; null while moving, and while hurt without a hurt clip. */
  readonly act: ActClip | null;
  readonly hit: HeroHit | null;
  readonly invulnerable: boolean;
  readonly events: readonly HeroEvent[];
}

/** A HeroDef with every Moment resolved against the loaded clips. Built once at load; the step reads only this. */
export interface ResolvedHero {
  readonly height: number;
  /** The capsule's radius. */
  readonly radius: number;
  readonly move: MoveTuning;
  readonly dash: DashDef & { readonly clip: Clip };
  /** Every time in a step is clip time: the step's clock runs at its `rate`. */
  readonly attack: readonly {
    readonly clip: Clip;
    readonly rate: number;
    readonly blend: Seconds | undefined;
    readonly length: Seconds;
    readonly active: Seconds | null;
    readonly reach: Reach | null;
    readonly dashCancel: readonly [Seconds, Seconds];
    readonly moveCancel: Seconds;
    readonly next: { readonly on: 'auto' } | { readonly on: 'press'; readonly from: Seconds } | null;
  }[];
  readonly hurt: { readonly clip: Clip | null; readonly length: Seconds; readonly recover: Seconds };
}

const BUFFER_TICKS = 9;
/** Below this length the stick counts as centred. The input latch has already cut its deadzone. */
const CENTRED = 0.02;
const RELATCH = (35 * Math.PI) / 180;
/** Below this ground speed he faces where the stick points rather than where he is going. */
const FACE_STICK_BELOW = 0.3;
/** Braking out of a reversal, below this ground speed he pivots on his planted feet to face the stick. */
const PIVOT_BELOW = 0.75;
/** Knockback speed per unit of strike power, m/s. */
const KNOCKBACK = 5;
/** The capsule's radius as a share of his height: 0.30 m for Ram's 1.82 m. */
const RADIUS_PER_HEIGHT = 0.165;
/** Below this speed there is no heading to steer, so the velocity damps straight to the goal. */
const STEER_FROM = 0.5;
const HURT_DEFAULT: Seconds = 0.45;
const HURT_RECOVER: Seconds = 0.3;
/** The bow and the blade start at the chest. */
const CHEST = 0.75;

/** Fails at load, naming the hero file and the step, when a Moment names an event its clip's sidecar lacks. */
export function resolveHero<C extends string>(def: HeroDef<C>, ch: Character<HeroDef<C>['clips']>): ResolvedHero {
  const clips = ch.clips as Readonly<Record<string, Clip | null>>;
  const clipOf = (name: string, where: string): Clip => {
    const c = clips[name];
    if (!c) throw new Error(`${def.file}: ${where} plays clip "${name}", which ${def.file}.glb does not have`);
    return c;
  };
  const at = (m: Moment, clip: Clip, where: string): Seconds => {
    if (m === 'end') return clip.duration;
    if (typeof m === 'number') return m;
    const e = clip.events[m.event];
    if (e === undefined) throw new Error(`${def.file}: ${where} names event "${m.event}", which clip "${clip.name}" in ${def.file}.json lacks`);
    return e + (m.plus ?? 0);
  };
  return {
    height: ch.height,
    radius: ch.height * RADIUS_PER_HEIGHT,
    move: { ...MOVE, ...def.move },
    dash: { ...def.dash, clip: clipOf('dash', 'the dash') },
    attack: def.attack.map((s, i) => {
      const where = `attack step ${i}`;
      const clip = clipOf(s.clip, where);
      return {
        clip,
        rate: s.rate ?? 1,
        blend: s.blend,
        length: clip.duration,
        active: s.active === null ? null : at(s.active, clip, where),
        reach: s.reach ?? null,
        dashCancel: [at(s.dashCancel[0], clip, where), at(s.dashCancel[1], clip, where)] as const,
        moveCancel: at(s.moveCancel, clip, where),
        next: s.next === undefined ? null : s.next.on === 'auto' ? s.next : { on: 'press' as const, from: at(s.next.from, clip, where) },
      };
    }),
    hurt: { clip: clips.hurt ?? null, length: clips.hurt?.duration ?? HURT_DEFAULT, recover: HURT_RECOVER },
  };
}

export function initHero(facing: Radians, cameraYaw: Radians): HeroState {
  return {
    action: { kind: 'move', sprint: false },
    vel: [0, 0, 0],
    facing,
    facingVel: 0,
    basis: cameraYaw,
    latched: null,
    buffered: null,
    dashReady: 0,
    nextId: 1,
  };
}

/** What a step reads besides the action: one tick's facts, gathered once. */
interface Tick {
  readonly w: HeroWorld;
  readonly def: ResolvedHero;
  readonly input: InputFrame;
  /** The stick's length, 0..1. */
  readonly push: number;
  readonly wish: Vec2;
  readonly facing: Radians;
  readonly dashReady: number;
  readonly id: () => number;
}

type Verb = 'attack' | 'dash';
type Of<K extends Action['kind']> = Extract<Action, { kind: K }>;
interface Rule<A extends Action> {
  /** What the verb turns this action into this tick, or null when the press must wait in the buffer. */
  readonly attack: (a: A, k: Tick) => Action | null;
  readonly dash: (a: A, k: Tick) => Action | null;
  /** What the action becomes on its own this tick: its time ran out, or the stick cancelled it. Itself otherwise. */
  readonly end: (a: A, k: Tick) => Action;
}

const ticksOf = (s: Seconds) => Math.round(s / DT);
/** The share of the way a first-order damper with this halflife covers in one tick, as damp2 does. */
const gain = (halflife: Seconds) => 1 - Math.exp((-Math.LN2 * DT) / Math.max(halflife, 1e-5));
const EPS = 1e-6;

function startDash(k: Tick): Action | null {
  if (k.w.tick < k.dashReady) return null;
  const dir: Vec2 = k.push > CENTRED ? k.wish : [Math.sin(k.facing), Math.cos(k.facing)];
  return { kind: 'dash', t: 0, dir, exit: k.push > CENTRED ? k.def.move.sprint : 0, id: k.id() };
}

const startAttack = (step: number, k: Tick): Action => ({ kind: 'attack', step, t: 0, id: k.id(), hit: false });
const sprintHeld = (k: Tick) => k.push > CENTRED && hasVerb(k.input.held, 'dash');

const RULES: { readonly [K in Action['kind']]: Rule<Of<K>> } = {
  move: {
    attack: (_a, k) => startAttack(0, k),
    dash: (_a, k) => startDash(k),
    end: (a, k) => (a.sprint && !sprintHeld(k) ? { kind: 'move', sprint: false } : a),
  },
  dash: {
    attack: () => null,
    dash: () => null,
    end: (a, k) => (a.t >= ticksOf(k.def.dash.duration) * DT - EPS ? { kind: 'move', sprint: sprintHeld(k) } : a),
  },
  attack: {
    attack: (a, k) => {
      const s = k.def.attack[a.step]!;
      return s.next?.on === 'press' && a.t >= s.next.from - EPS && a.step + 1 < k.def.attack.length ? startAttack(a.step + 1, k) : null;
    },
    dash: (a, k) => {
      const [from, to] = k.def.attack[a.step]!.dashCancel;
      return a.t >= from - EPS && a.t <= to + EPS ? startDash(k) : null;
    },
    end: (a, k) => {
      const s = k.def.attack[a.step]!;
      if (a.t >= s.length - EPS) {
        return s.next?.on === 'auto' && a.step + 1 < k.def.attack.length ? startAttack(a.step + 1, k) : { kind: 'move', sprint: false };
      }
      return a.t >= s.moveCancel - EPS && k.push > CENTRED ? { kind: 'move', sprint: false } : a;
    },
  },
  hurt: {
    attack: () => null,
    dash: (a, k) => (a.t >= k.def.hurt.recover - EPS ? startDash(k) : null),
    end: (a, k) => (a.t >= k.def.hurt.length - EPS ? { kind: 'move', sprint: false } : a),
  },
};

function rule<A extends Action>(a: A): Rule<A> {
  return RULES[a.kind] as unknown as Rule<A>;
}

function advance(a: Action, def: ResolvedHero): Action {
  switch (a.kind) {
    case 'move':
      return a;
    case 'attack':
      return { ...a, t: a.t + DT * def.attack[a.step]!.rate };
    default:
      return { ...a, t: a.t + DT };
  }
}

/** The dash's speed on the tick starting at `t`: the exact mean of an ease-out over that tick, so the ticks sum to `distance`. */
function dashSpeed(d: DashDef, exit: number, t: Seconds): number {
  const T = ticksOf(d.duration) * DT;
  // v(u) = exit + (peak - exit)(1 - u³); its integral over [0, T] is T·exit + T·(peak - exit)·¾ = distance.
  const peak = exit + (d.distance / T - exit) / 0.75;
  const area = (u: number) => u - u ** 4 / 4;
  const u0 = t / T, u1 = Math.min(1, (t + DT) / T);
  return exit + ((peak - exit) * (area(u1) - area(u0))) / (u1 - u0);
}

/** The speed one tick of slowing toward `to` leaves: the damper's step, held between minBrake and maxBrake. */
function brakeStep(m: MoveTuning, speed: number, to: number, aloft: number): number {
  const step = (speed - to) * gain(m.brakeHalflife / aloft);
  return Math.max(to, speed - Math.min(Math.max(step, m.minBrake * aloft * DT), m.maxBrake * aloft * DT));
}

/**
 * The move state's velocity law, one tick. The velocity answers the stick on this tick, inside the caps.
 *   stopping   the stick centred: brake along the heading
 *   reversal   the stick past pivotFrom off the heading: brake along the heading, as stopping does; once he is slower
 *              than STEER_FROM he pivots, the velocity damping straight to the new goal
 *   carving    speed and heading converge on the stick, the heading turning no faster than maxTurn allows at speed
 *   pivoting   below STEER_FROM with the stick past pivotHold off his facing: he creeps toward it while he turns
 *   slow       below STEER_FROM there is no heading to keep: the velocity damps straight to the goal
 */
export function moveVelocity(m: MoveTuning, vel: Vec2, wish: Vec2, asked: number, facing: Radians, aloft = 1): Vec2 {
  const speed = Math.hypot(vel[0], vel[1]);
  const now = Math.atan2(vel[0], vel[1]);
  const along = (v: number): Vec2 => [Math.sin(now) * v, Math.cos(now) * v];
  if (asked <= 0) return speed > 0 ? along(brakeStep(m, speed, 0, aloft)) : [0, 0];
  const off = wrapAngle(Math.atan2(wish[0], wish[1]) - now);
  if (speed > STEER_FROM && Math.abs(off) > m.pivotFrom) return along(brakeStep(m, speed, 0, aloft));
  if (speed <= STEER_FROM && Math.abs(wrapAngle(Math.atan2(wish[0], wish[1]) - facing)) > m.pivotHold) {
    const creep = Math.min(asked, m.pivotCreep);
    return [wish[0] * creep, wish[1] * creep];
  }
  if (speed <= STEER_FROM) return damp2(vel, [wish[0] * asked, wish[1] * asked], m.accelHalflife / aloft, DT);
  const v = asked > speed ? speed + (asked - speed) * gain(m.accelHalflife / aloft) : brakeStep(m, speed, asked, aloft);
  const turn = Math.min(Math.abs(off) * gain(m.steerHalflife / aloft), (m.maxTurn * aloft * DT) / speed);
  const h = now + Math.sign(off) * turn;
  return [Math.sin(h) * v, Math.cos(h) * v];
}

/** How far braking carries him from `speed` to a halt on the ground, tick by tick as moveVelocity moves him. */
export function coastDistance(m: MoveTuning, speed: number): number {
  let v = speed, d = 0;
  while (v > 0) {
    v = brakeStep(m, v, 0, 1);
    d += v * DT;
  }
  return d;
}

export function speedFor(m: MoveTuning, push: number, sprint: boolean): number {
  if (push <= CENTRED) return 0;
  return push < m.runFrom ? (m.walk * push) / m.runFrom : sprint ? m.sprint : m.run;
}

function invulnerable(a: Action, def: ResolvedHero): boolean {
  return a.kind === 'dash' && a.t >= def.dash.iframes[0] - EPS && a.t < def.dash.iframes[1] - EPS;
}

/** Whether a strike's sphere reaches the capsule standing at `pos`. */
function reaches(s: Strike, pos: Vec3, def: ResolvedHero): boolean {
  const lo = pos[1] + def.radius, hi = pos[1] + def.height - def.radius;
  const y = Math.max(lo, Math.min(hi, s.at[1]));
  return Math.hypot(s.at[0] - pos[0], s.at[1] - y, s.at[2] - pos[2]) <= s.radius + def.radius;
}

/**
 * One tick of the hero, pure. Velocity answers the input on this same tick, which is what makes input-to-motion
 * zero ticks.
 */
export function stepHero(s: HeroState, input: InputFrame, w: HeroWorld): HeroStep {
  const def = w.def, m = def.move;
  const events: HeroEvent[] = [];
  let nextId = s.nextId;
  let dashReady = s.dashReady;

  // The basis and the stick in world space. World yaw = basis - stick angle, since positive yaw turns left.
  const push = Math.min(1, Math.hypot(input.stick[0], input.stick[1]));
  const angle = Math.atan2(input.stick[0], input.stick[1]);
  const orbiting = hasVerb(input.held, 'orbitLeft') || hasVerb(input.held, 'orbitRight') || Math.abs(input.look) > 0.1;
  let basis = s.basis, latched = s.latched;
  if (push <= CENTRED) [basis, latched] = [w.cameraYaw, null];
  else if (orbiting || latched === null || Math.abs(wrapAngle(angle - latched)) > RELATCH) [basis, latched] = [w.cameraYaw, angle];
  const heading = basis - angle;
  const wish: Vec2 = push > CENTRED ? [Math.sin(heading), Math.cos(heading)] : [0, 0];

  const k: Tick = { w, def, input, push, wish, facing: s.facing, dashReady: s.dashReady, id: () => nextId++ };

  // 1 clock, 2 ends.
  let a = advance(s.action, def);
  a = rule(a).end(a, k);

  // 3 strikes. They were aimed last tick, so they meet the capsule where it stands now.
  let vel: Vec3 = s.vel;
  const landed = w.strikes.find((st) => reaches(st, w.pos, def));
  if (landed !== undefined) {
    if (invulnerable(a, def)) events.push('dodged');
    else {
      let ax = w.pos[0] - landed.at[0], az = w.pos[2] - landed.at[2];
      const d = Math.hypot(ax, az);
      [ax, az] = d > 1e-6 ? [ax / d, az / d] : [-Math.sin(s.facing), -Math.cos(s.facing)];
      a = { kind: 'hurt', t: 0, from: [landed.at[0], landed.at[2]], id: nextId++ };
      vel = [ax * KNOCKBACK * landed.power, vel[1], az * KNOCKBACK * landed.power];
      events.push('hurt');
    }
  }

  // 4 verbs: a buffered press while it is fresh (it came first), then this tick's presses, dash first.
  let buffered = s.buffered !== null && w.tick <= s.buffered.until ? s.buffered : null;
  const take = (verb: Verb): boolean => {
    const next = rule(a)[verb](a, k);
    if (next === null) return false;
    a = next;
    if (next.kind === 'dash') {
      dashReady = w.tick + ticksOf(def.dash.duration) + ticksOf(def.dash.cooldown);
      events.push('dash');
    } else events.push('attack');
    return true;
  };
  const presses = (['dash', 'attack'] as const).filter((v) => hasVerb(input.pressed, v));
  if (buffered !== null && !presses.includes(buffered.verb) && take(buffered.verb)) buffered = null;
  for (const verb of presses) {
    if (take(verb)) {
      if (buffered?.verb === verb) buffered = null;
    } else {
      buffered = { verb, until: w.tick + BUFFER_TICKS };
      events.push('buffered');
    }
  }

  // 5 velocity and 6 facing, by action.
  const speed = Math.hypot(vel[0], vel[2]);
  const ground: Vec2 = [vel[0], vel[2]];
  const aloft = w.grounded ? 1 : m.airControl;
  let want: Vec2;
  let faceGoal: Radians | null;
  let turn = m.turnHalflife.still;
  let hit: HeroHit | null = null;
  let act: ActClip | null = null;
  const sprint = a.kind === 'move' && a.sprint;
  const asked = speedFor(m, push, sprint);
  switch (a.kind) {
    case 'move': {
      want = moveVelocity(m, ground, wish, asked, s.facing, aloft);
      const moving = Math.hypot(want[0], want[1]);
      const pivoting = asked > 0 && moving < PIVOT_BELOW && Math.abs(wrapAngle(heading - Math.atan2(vel[0], vel[2]))) > m.pivotFrom;
      faceGoal = moving >= FACE_STICK_BELOW && !pivoting ? Math.atan2(want[0], want[1]) : push > CENTRED ? heading : null;
      turn = m.turnHalflife.still + (m.turnHalflife.run - m.turnHalflife.still) * Math.min(1, moving / m.run);
      break;
    }
    case 'dash': {
      const v = dashSpeed(def.dash, a.exit, a.t);
      want = [a.dir[0] * v, a.dir[1] * v];
      faceGoal = Math.atan2(a.dir[0], a.dir[1]);
      const T = ticksOf(def.dash.duration) * DT;
      act = { clip: def.dash.clip, t: (a.t / T) * def.dash.clip.duration, id: a.id, flight: T };
      break;
    }
    case 'attack': {
      const st = def.attack[a.step]!;
      want = moveVelocity(m, ground, [0, 0], 0, s.facing, aloft);
      faceGoal = w.look !== null ? Math.atan2(w.look[0] - w.pos[0], w.look[2] - w.pos[2]) : push > CENTRED ? heading : null;
      act = st.blend === undefined ? { clip: st.clip, t: a.t, id: a.id } : { clip: st.clip, t: a.t, id: a.id, blend: st.blend };
      if (!a.hit && st.active !== null && st.reach !== null && a.t >= st.active - EPS) {
        hit = aim(st.reach, w, def, faceGoal ?? s.facing);
        a = { ...a, hit: true };
      }
      break;
    }
    case 'hurt': {
      want = moveVelocity(m, ground, [0, 0], 0, s.facing, aloft);
      faceGoal = null;
      act = def.hurt.clip === null ? null : { clip: def.hurt.clip, t: a.t, id: a.id };
      break;
    }
  }
  const vy = w.grounded ? 0 : vel[1] - m.gravity * DT;
  const [facing, facingVel] = faceGoal === null ? spinDown(s.facing, s.facingVel, turn) : springAngle(s.facing, s.facingVel, faceGoal, turn, DT);

  return {
    state: { action: a, vel, facing, facingVel, basis, latched, buffered, dashReady, nextId },
    want: [want[0], vy, want[1]],
    intent: { dir: wish, speed: asked },
    act,
    hit,
    invulnerable: invulnerable(a, def),
    events,
  };
}

/** With nothing to face, the facing coasts to where its spin carries it rather than stopping dead. */
function spinDown(a: Radians, v: number, halflife: Seconds): readonly [Radians, number] {
  // Aiming the spring at a + v/y, with y its damping, leaves it nothing to correct: it glides there without reversing.
  return springAngle(a, v, a + (v * halflife) / (2 * Math.LN2), halflife, DT);
}

function aim(r: Reach, w: HeroWorld, def: ResolvedHero, facing: Radians): HeroHit {
  const from: Vec3 = [w.pos[0], w.pos[1] + def.height * CHEST, w.pos[2]];
  if (r.kind === 'arc') return { kind: 'arc', centre: from, facing, radius: r.radius, angle: r.angle };
  const dir: Vec3 = w.look !== null ? [w.look[0] - from[0], w.look[1] - from[1], w.look[2] - from[2]] : [Math.sin(facing), 0, Math.cos(facing)];
  return { kind: 'ray', from, dir, range: r.range };
}
