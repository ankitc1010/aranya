import { TICK_HZ, wrapAngle, type Radians, type Seconds, type Vec2, type Vec3 } from '../math';
import { MOVE, coastDistance, moveVelocity, type MoveTuning } from '../move';
import type { BodyMotion, MotionNeed, MotionRequest, UpperMotion } from '../anim/motion';
import type { ActorId, Body, HurtboxDef, Intent, Senses, Vitals, VitalsDef } from './actor';
import type { TelegraphCue } from './foe';
import type { Hit, ProjectileSpec } from './resolve';
import type { TokenKind } from './squad';

/**
 * Locomotion is the body track with nothing running (`ActState.body` null), and anything may start from it, cooldowns
 * and tokens allowing. Two transitions are not cancels but forced by vitals: `lastStand` when the hero's health first
 * reaches zero, `death` when an actor dies. Incoming reactions cut any move whose iframes do not cover the tick.
 *
 * Phase lengths are seconds of actor time in the Kit.
 */

export type PhaseName = string;

export interface Phase {
  readonly name: PhaseName;
  readonly dur: Seconds;
}

/** A point in a move: a phase and a share of it, 0..1. `[phase, 0]` is the phase's first tick. */
export type Mark = readonly [phase: PhaseName, u: number];

/** A window from one mark to another, inclusive; `'end'` runs to the move's end. `'any'` is the whole move. */
export type Window = readonly [from: Mark, to: Mark | 'end'] | 'any';

export type HitShape =
  /** A capsule on a bone, swept from last tick's place to this one's. */
  | { readonly kind: 'blade'; readonly bone: HurtboxDef['bone']; readonly from: Vec3; readonly to: Vec3; readonly radius: number }
  /** A horizontal arc in front, `angle` its full width, between two heights above the feet; `inner` is a dead zone inside it, 0 for none. */
  | { readonly kind: 'arc'; readonly inner: number; readonly radius: number; readonly angle: Radians; readonly height: readonly [lo: number, hi: number] }
  /** A straight thrust: a box `length` long and `width` wide along the facing. */
  | { readonly kind: 'line'; readonly length: number; readonly width: number; readonly height: readonly [lo: number, hi: number] }
  /** A ring on the ground around a point ahead of the user: slams and stamps. `inner` > 0 leaves a safe centre. */
  | { readonly kind: 'ring'; readonly ahead: number; readonly inner: number; readonly outer: number; readonly height: number }
  /**
   * A projectile, spawned at the bone, aimed by `aim`: `guided` locks onto the user's target and flies an arc that
   * ends on the zone of its hurtboxes nearest the aim point, wherever the target moves, unless the target dodges.
   */
  | { readonly kind: 'missile'; readonly bone: HurtboxDef['bone']; readonly projectile: ProjectileSpec; readonly aim: 'direct' | 'lead' | 'lob' | 'guided'; readonly count?: number; readonly spread?: Radians }
  /**
   * A standing ring of light on the ground, spawned on the window's first tick round the caster's brother where he
   * stands, or round the caster with no brother up. For `life` world seconds it strikes each hostile inside it at most
   * once in `every`, and burns hostile missiles that cross its wall below `height`.
   */
  | { readonly kind: 'ward'; readonly around: 'brother'; readonly radius: number; readonly height: number; readonly life: Seconds; readonly every: Seconds };

/** What a landed hit does to the victim's body, before poise escalates it. */
export type Reaction = 'flinch' | 'stagger' | 'knockdown' | 'launch' | 'grab';

export interface HitSpec {
  readonly shape: HitShape;
  /** A missile spawns on the window's first tick. */
  readonly live: Window;
  readonly damage: number;
  readonly poise: number;
  readonly reaction: Reaction;
  /** Knockback speed along the hit's direction, m/s. */
  readonly push: number;
  /** Passes walls, rocks and trees. */
  readonly throughWalls?: boolean;
  /** Strikes only `intent.target`, through its iframes: the finisher's paired hits. */
  readonly execute?: true;
}

/** A guard: hits from inside the front arc are blocked, or parried inside `parry`. */
export interface Guard {
  readonly window: Window;
  /** Full width of the guarded arc, centred on the facing. */
  readonly arc: Radians;
  /** Share of a blocked hit's damage that still lands. */
  readonly chip: number;
  /** Share of a blocked hit's poise damage that still lands; poise at zero breaks the guard. */
  readonly poise: number;
  /** A guardable melee hit meeting the guard inside this window is parried. */
  readonly parry?: Window;
}

/** What a guard can do against a hit: parry or block it, only block it, or nothing (DESIGN_LAXMAN section 1). */
export type GuardClass = 'parry' | 'block' | 'none';

/** A guarded hit resolve logged for this actor last tick; the act step starts `Kit.guarded[kind]` from it. */
export interface Guarded {
  readonly kind: 'block' | 'parry' | 'broken';
  /** World direction the hit travelled, unit. */
  readonly dir: Vec3;
  readonly push: number;
}

/** `lead` is seconds before the hit goes live. */
export interface Telegraph {
  readonly cue: TelegraphCue;
  readonly lead: Seconds;
}

export interface MoveDef<M extends string> {
  readonly track: 'body' | 'upper';
  readonly phases: readonly [Phase, ...Phase[]];
  /** Body moves only: whether the upper track stays free for aiming and firing during it. */
  readonly upper?: 'free' | 'claimed';
  /** The moves that may cut this one, and when. A move absent here cannot cut it. */
  readonly cancels: { readonly [K in NoInfer<M>]?: Window };
  /** Where it goes on its own when its last phase ends. Absent: locomotion (body) or nothing (upper). */
  readonly then?: NoInfer<M>;
  /** From here on the stick takes the body back to locomotion. Absent: only at the end. */
  readonly free?: Mark;
  /** This phase lasts while the brain holds (a full draw) or until something cuts it (a last stand). */
  readonly holds?: PhaseName;
  /** Invulnerable inside this window: the dodge's iframes. */
  readonly iframes?: Window;
  /** Poise damage taken is scaled by `scale` inside `window`: hyper armour on a brute's charge. */
  readonly armour?: { readonly window: Window; readonly scale: number };
  readonly hits?: readonly HitSpec[];
  /** While its window runs, hits from inside its arc are blocked or parried. */
  readonly guard?: Guard;
  /** An attack's warning, carried into the `started` event. */
  readonly telegraph?: Telegraph;
  /** Ground motion the move imposes, in its own frame: a dodge's lunge, a charge, a slide's decay. */
  readonly drive?: Drive;
  /** Turn rate toward the target or aim while it runs: tracking during a windup, none once live. */
  readonly tracking?: { readonly window: Window; readonly rate: number };
  readonly cooldown?: Seconds;
  readonly token?: TokenKind;
  readonly motion: MotionNeed;
}

/** How a move moves the capsule. `stick` keeps the locomotion law with a speed cap; the rest ignore the stick. */
export type Drive =
  | { readonly kind: 'stick'; readonly maxSpeed: number }
  /** `from`: the lunge starts at that phase's start and the body stands rooted before it, as a dodge's flinch does. */
  /** `steer` is the stick if pushed, else toward `intent.target`, else the facing. `until: 'hit'` ends the drive once one of its hits lands: a charge that stops in the body it meets. */
  | { readonly kind: 'lunge'; readonly distance: number; readonly dir: 'stick' | 'facing' | 'target' | 'steer'; readonly air?: Seconds; readonly from?: PhaseName; readonly until?: 'hit' }
  /** Slide: speed decays from the entry speed by `friction` m/s². */
  | { readonly kind: 'slide'; readonly friction: number; readonly minEntry: number }
  /**
   * `up` is the take-off speed; gravity is up over the first phase. With `carry` it is a leap: the least ground speed
   * it keeps along the way it started, until it lands. The stick no longer steers it.
   */
  | { readonly kind: 'jump'; readonly up: number; readonly carry?: number }
  | { readonly kind: 'rooted' };

export interface Kit<M extends string = string> {
  /** The kit's move ids are inferred from these keys alone; every other mention of a move is checked against them. */
  readonly moves: { readonly [K in M]: MoveDef<M> };
  readonly vitals: VitalsDef;
  readonly hurtboxes: readonly HurtboxDef[];
  readonly senses: Senses;
  readonly locomotion: Partial<MoveTuning>;
  /** The moves that may start from locomotion, and when. A move absent here never starts from locomotion: a release needs a draw. */
  readonly fromLocomotion: { readonly [K in NoInfer<M>]?: 'any' | 'sprinting' };
  /** Which move each reaction plays. */
  readonly reactions: { readonly [R in Reaction]: NoInfer<M> };
  readonly death: NoInfer<M>;
  /** The hero's only: the move vitals force when health first reaches zero. */
  readonly lastStand?: NoInfer<M>;
  /** The moves a guarded hit starts: a block's jolt, a parry's deflect, a broken guard. */
  readonly guarded?: { readonly block: NoInfer<M>; readonly parry: NoInfer<M>; readonly broken: NoInfer<M> };
  /** A brother's only: the move vitals force while he is down, waiting for his brother. */
  readonly down?: NoInfer<M>;
  /** The track that runs fast in slow motion while he is controlled. Absent: `upper`, Ram's edge. */
  readonly fast?: 'upper' | 'body';
}

export interface MoveRef {
  readonly actor: ActorId;
  readonly move: string;
  readonly instance: number;
}

/** A running move. `t` is actor time since it began; the phase and its share derive from the kit's phases. */
export interface Running<M extends string> {
  readonly move: M;
  readonly t: Seconds;
  /** A fresh number per start, so a second slam is a new motion source and a new hit. */
  readonly instance: number;
  /** The direction it was started toward, for lunges and directional rolls. */
  readonly dir: Vec2;
  /** Hits of this instance already landed, by the hit's place in its move and the victim: each hit strikes each victim once, so a two-hit slash lands both. */
  readonly struck: readonly Struck[];
  /** The ground speed the stick asked for as it started: a lunge eases out to it, fixed for the whole move. 0 when absent. */
  readonly speed?: number;
}

/** One of a move's hits, by its index in `MoveDef.hits`, landed on one victim. */
export interface Struck {
  readonly part: number;
  readonly to: ActorId;
}

export interface ActState<M extends string> {
  readonly body: Running<M> | null;
  readonly upper: Running<M> | null;
  /** A want that could not start, and the real-time tick it expires on. */
  readonly buffered: { readonly want: M; readonly until: number } | null;
  /** World time each move may start again. */
  readonly ready: { readonly [K in M]?: Seconds };
  readonly nextInstance: number;
}

export interface ActOut<M extends string> {
  readonly state: ActState<M>;
  /** The velocity the actor's feet ask for, before collision. The move system integrates it. */
  readonly want: Vec3;
  readonly facing: { readonly goal: Radians | null; readonly halflife: Seconds };
  readonly invulnerable: boolean;
  /** Poise damage scale this tick (armour), 1 without. */
  readonly armour: number;
  /** The guard up this tick, from the running move on either track, and whether it parries now. */
  readonly guard: (Omit<Guard, 'parry'> & { readonly parry: boolean }) | null;
  /** Hits live this tick; `part` is the hit's index in its move's `hits`. */
  readonly live: readonly { readonly ref: MoveRef; readonly hit: HitSpec; readonly part: number; readonly first: boolean }[];
  readonly motion: Omit<MotionRequest, 'root' | 'dt'>;
  readonly events: readonly ActEvent[];
}

export type ActEvent =
  | { readonly kind: 'started'; readonly ref: MoveRef; readonly telegraph: Telegraph | null }
  | { readonly kind: 'buffered'; readonly want: string }
  | { readonly kind: 'cancelled'; readonly ref: MoveRef; readonly by: string }
  | { readonly kind: 'dodged'; readonly ref: MoveRef };

/** A reaction the victim takes this tick, from a hit resolve logged last tick. */
export interface Incoming {
  readonly reaction: Reaction;
  /** World direction the hit travelled, unit: the reaction plays from the side it came from. */
  readonly dir: Vec3;
  readonly push: number;
  /** An `execute` hit's reaction: it lands inside the body move's iframes. */
  readonly sure?: true;
}

export interface ActCtx<M extends string> {
  readonly kit: Kit<M>;
  readonly intent: Intent<M>;
  readonly incoming: readonly Incoming[];
  /** The guarded hits resolve logged for this actor last tick, delivered beside `incoming`. Absent: none. */
  readonly guarded?: readonly Guarded[];
  readonly vitals: Vitals;
  readonly body: Body;
  /** This actor's dt for each track, time scale applied (time.ts). */
  readonly dt: { readonly body: Seconds; readonly upper: Seconds };
  readonly time: Seconds;
  /** Real ticks, for the input buffer. */
  readonly tick: number;
  /** The body of `intent.target`, for tracking through a windup and a lunge toward it; null without a target. */
  readonly target: { readonly pos: Vec3; readonly vel: Vec3 } | null;
  /** The hits this actor landed last tick: the act step adds them to `Running.struck`, and resolve skips a victim that hit of that instance already struck. */
  readonly landed: readonly Hit[];
}

/**
 * One tick of one actor's moves, pure. Order inside: advance clocks, end finished phases, take incoming reactions
 * (they cancel anything, iframes aside), take the buffered want then this tick's want by the cancel table, then
 * drive, facing, live hits and the motion request. Running twice on the same inputs gives the same output.
 *
 * Rules the cancel table leaves to the interpreter:
 *   start    A body move starts from locomotion when `fromLocomotion` allows it and its cooldown is over, or cuts a
 *            running body move inside that move's window for it. An upper move needs an idle upper track and
 *            `fromLocomotion`, or a window in the running upper move. While a body move that claims the upper
 *            track runs, an upper move also needs that body move's window, and cuts it. A body move that claims the
 *            upper track cuts any upper move when it starts. A body move that frees the upper track lets every upper
 *            move start beside it, unless its `cancels` name upper moves: then only those, inside their windows, as
 *            the last stand allows the bow but not the staff. A cancel window is its own gate: cooldowns gate starts
 *            from locomotion and from an idle upper track only.
 *   holds    A body move's `holds` phase lasts until something cuts it; an upper move's lasts while the brain holds.
 *            The last stand's lasts while the vitals say so.
 *   free     Past `free`, a pushed stick ends the body move.
 *   forced   Vitals start `death`, `lastStand` and `down`, cutting both tracks. An incoming reaction whose move is a body
 *            move cuts both tracks and pushes; one whose move is an upper move (a demon's flinch) runs on the upper
 *            track and cuts only the upper move, so only a stagger or worse, a poise break, stops a body attack.
 *            Neither lands inside the body move's iframes, and neither cuts a forced move.
 *   live     A hit is live on the ticks whose stretch of move time, (t - dt, t] or [0, 0] on its first tick, meets
 *            its window, so a window that is one instant still fires exactly once at any time scale.
 */
export function stepAct<M extends string>(s: ActState<M>, ctx: ActCtx<M>): ActOut<M> {
  const kit = ctx.kit;
  const events: ActEvent[] = [];
  const ready: { [K in M]?: Seconds } = { ...s.ready };
  let nextInstance = s.nextInstance;
  const ground = Math.hypot(ctx.body.vel[0], ctx.body.vel[2]);
  const def = (m: M) => kit.moves[m];
  const ref = (r: Running<M>): MoveRef => ({ actor: SELF, move: r.move, instance: r.instance });

  /** The stretch of move time each track covered this tick, for live hits. */
  const span = { body: null as Span | null, upper: null as Span | null };

  const ended = (r: Running<M>) => {
    const cd = def(r.move).cooldown;
    if (cd !== undefined) ready[r.move] = ctx.time + cd;
  };

  const advance = (r: Running<M> | null, dt: Seconds, holding: boolean): Running<M> | null => {
    if (r === null) return null;
    const d = def(r.move);
    let t = r.t + dt;
    if (d.holds !== undefined) {
      const h = startOf(d.phases, d.holds);
      if (r.t <= h + EPS && t > h && holding) t = h;
    }
    return { ...withStruck(r, ctx.landed), t };
  };

  const vital = ctx.vitals.state.kind;
  const forcedHold = (m: M | null) => m !== null && (m === kit.death || (m === kit.lastStand && vital === 'lastStand') || (m === kit.down && vital === 'down'));
  const holdsBody = (r: Running<M> | null) => r !== null && def(r.move).holds !== undefined && (r.move !== kit.lastStand || vital === 'lastStand') && (r.move !== kit.down || vital === 'down');

  // 1 clocks.
  let body = advance(s.body, ctx.dt.body, holdsBody(s.body));
  let upper = advance(s.upper, ctx.dt.upper, ctx.intent.holding);
  if (s.body !== null && body !== null) span.body = [s.body.t, body.t, false];
  if (s.upper !== null && upper !== null) span.upper = [s.upper.t, upper.t, false];
  if (body !== null) body = landJump(body, def(body.move), ctx.body.grounded);

  // 2 ends: a finished phase list, then `then`; past `free`, a pushed stick.
  const start = (m: M, dir: Vec2): Running<M> => {
    const r: Running<M> = { move: m, t: 0, instance: nextInstance++, dir, struck: [], speed: ctx.intent.move.speed };
    events.push({ kind: 'started', ref: ref(r), telegraph: def(m).telegraph ?? null });
    return r;
  };
  if (body !== null && phaseAt(def(body.move).phases, body.t) === null) {
    ended(body);
    const then = def(body.move).then;
    body = then === undefined ? null : start(then, body.dir);
    if (body !== null) span.body = [0, 0, true];
  }
  if (upper !== null && phaseAt(def(upper.move).phases, upper.t) === null) {
    ended(upper);
    const then = def(upper.move).then;
    upper = then === undefined ? null : start(then, upper.dir);
    if (upper !== null) span.upper = [0, 0, true];
  }
  const pushed = Math.hypot(ctx.intent.move.dir[0], ctx.intent.move.dir[1]) > 0;
  if (body !== null && pushed) {
    const free = def(body.move).free;
    if (free !== undefined && body.t >= markTime(def(body.move).phases, free) - EPS) {
      ended(body);
      body = null;
    }
  }

  const facingDir: Vec2 = [Math.sin(ctx.body.facing), Math.cos(ctx.body.facing)];
  const stickDir = (): Vec2 => (pushed ? ctx.intent.move.dir : facingDir);
  const cut = (r: Running<M>, by: string) => {
    ended(r);
    events.push({ kind: 'cancelled', ref: ref(r), by });
  };
  let push: Vec2 | null = null;

  // 3 forced by vitals, then incoming reactions.
  const forced = vital === 'dead' ? kit.death : vital === 'lastStand' ? kit.lastStand ?? null : vital === 'down' ? kit.down ?? null : null;
  if (forced !== null && body?.move !== forced) {
    if (body !== null) cut(body, forced);
    if (upper !== null && def(forced).upper !== 'free') {
      cut(upper, forced);
      upper = null;
    }
    body = start(forced, facingDir);
    span.body = [0, 0, true];
  }
  const invulnerable = () => body !== null && def(body.move).iframes !== undefined && inWindow(def(body.move).phases, def(body.move).iframes!, body.t);
  const flat = (v: Vec3): Vec2 => {
    const len = Math.hypot(v[0], v[2]);
    return len > 1e-6 ? [v[0] / len, v[2] / len] : [-facingDir[0], -facingDir[1]];
  };
  const startBody = (m: M, dir: Vec2) => {
    if (body !== null) cut(body, m);
    if (upper !== null) cut(upper, m);
    upper = null;
    body = start(m, dir);
    span.body = [0, 0, true];
  };
  // Inside iframes only an `execute` hit's reaction lands.
  const reacting = invulnerable() ? ctx.incoming.filter((i) => i.sure) : ctx.incoming;
  if (ctx.incoming.length > 0 && reacting.length === 0 && !forcedHold(body?.move ?? null)) events.push({ kind: 'dodged', ref: ref(body!) });
  // A guarded hit: a parry wins the tick (deflect's iframes cover the rest), a body reaction wins over a broken guard,
  // a broken guard over a block, and a block drops a flinch beside it.
  const guarded = kit.guarded === undefined || forcedHold(body?.move ?? null) ? [] : ctx.guarded ?? [];
  const bodyReaction = reacting.some((i) => def(kit.reactions[i.reaction]).track === 'body');
  const guard = guarded.find((g) => g.kind === 'parry') ?? (bodyReaction ? undefined : guarded.find((g) => g.kind === 'broken') ?? guarded.find((g) => g.kind === 'block'));
  if (guard !== undefined) {
    const dir = flat(guard.dir);
    startBody(kit.guarded![guard.kind], dir);
    if (guard.kind !== 'parry') push = [dir[0] * guard.push, dir[1] * guard.push];
  }
  if (reacting.length > 0 && (guard === undefined || guard.kind === 'parry') && !forcedHold(body?.move ?? null)) {
    if (invulnerable() && !reacting.some((i) => i.sure)) events.push({ kind: 'dodged', ref: ref(body!) });
    else {
      const worst = reacting.reduce((a, b) => (RANK[b.reaction] > RANK[a.reaction] ? b : a));
      const dir = flat(worst.dir);
      const m = kit.reactions[worst.reaction];
      if (def(m).track === 'upper') {
        if (upper !== null) cut(upper, m);
        upper = start(m, dir);
        span.upper = [0, 0, true];
      } else {
        startBody(m, dir);
        push = [dir[0] * worst.push, dir[1] * worst.push];
      }
    }
  }

  const namesUpper = (d: MoveDef<M>) => (Object.keys(d.cancels) as M[]).some((k) => def(k).track === 'upper');

  // 4 wants: the buffered one first, then this tick's.
  const sprinting = ctx.intent.move.stance === 'sprint';
  const fromLoco = (m: M) => {
    const f = kit.fromLocomotion[m];
    return (f === 'any' || (f === 'sprinting' && sprinting)) && (ready[m] ?? -Infinity) <= ctx.time + EPS;
  };
  const opens = (r: Running<M>, m: M) => {
    const w = def(r.move).cancels[m];
    return w !== undefined && inWindow(def(r.move).phases, w, r.t);
  };
  const entryOk = (m: M) => {
    const d = def(m).drive;
    return d?.kind !== 'slide' || ground >= d.minEntry - EPS;
  };
  const dirFor = (m: M): Vec2 => {
    const d = def(m).drive;
    if (d?.kind === 'lunge' && d.dir === 'facing') return facingDir;
    if (d?.kind === 'lunge' && d.dir === 'steer' && pushed) return stickDir();
    if (d?.kind === 'lunge' && (d.dir === 'target' || d.dir === 'steer') && ctx.target !== null) {
      const dx = ctx.target.pos[0] - ctx.body.pos[0], dz = ctx.target.pos[2] - ctx.body.pos[2];
      const l = Math.hypot(dx, dz);
      if (l > 1e-6) return [dx / l, dz / l];
    }
    if (d?.kind === 'slide') {
      return ground > 1e-6 ? [ctx.body.vel[0] / ground, ctx.body.vel[2] / ground] : facingDir;
    }
    if (d?.kind === 'lunge' && d.dir === 'steer') return facingDir;
    return stickDir();
  };
  const tryStart = (m: M): boolean => {
    const d = def(m);
    if (!entryOk(m)) return false;
    if (d.track === 'body') {
      if (body !== null ? !opens(body, m) : !fromLoco(m)) return false;
      if (body !== null) cut(body, m);
      if (upper !== null && d.upper !== 'free') {
        cut(upper, m);
        upper = null;
      }
      body = start(m, dirFor(m));
      span.body = [0, 0, true];
      return true;
    }
    if (body !== null && def(body.move).upper === 'free' && namesUpper(def(body.move)) && !opens(body, m)) return false;
    if (upper !== null) {
      if (!opens(upper, m)) return false;
      cut(upper, m);
    } else {
      if (!fromLoco(m)) return false;
      if (body !== null && def(body.move).upper !== 'free') {
        if (!opens(body, m)) return false;
        cut(body, m);
        body = null;
      }
    }
    upper = start(m, dirFor(m));
    span.upper = [0, 0, true];
    return true;
  };
  const BUFFER_TICKS = Math.round(BUFFER * TICK_HZ);
  let buffered = s.buffered !== null && ctx.tick <= s.buffered.until ? s.buffered : null;
  const want = ctx.intent.want;
  if (buffered !== null && buffered.want !== want && tryStart(buffered.want)) buffered = null;
  if (want !== null) {
    if (tryStart(want)) {
      if (buffered?.want === want) buffered = null;
    } else {
      buffered = { want, until: ctx.tick + BUFFER_TICKS };
      events.push({ kind: 'buffered', want });
    }
  }

  // 5 drive and facing.
  const tuning: MoveTuning = { ...MOVE, ...kit.locomotion };
  // Facing an aim, he strafes: the body keeps to the aim, and the velocity goes straight to the stick.
  const strafe = ctx.intent.aim !== null && (upper !== null || ctx.intent.holding);
  const velocity = drive(tuning, body === null ? null : { r: body, d: def(body.move) }, ctx, push, span.body, strafe);
  const facing = faceGoal(tuning, body === null ? null : { r: body, d: def(body.move) }, ctx, velocity, upper !== null);

  // 6 live hits.
  const live: { ref: MoveRef; hit: HitSpec; part: number; first: boolean }[] = [];
  for (const [r, sp] of [[body, span.body], [upper, span.upper]] as const) {
    if (r === null || sp === null) continue;
    for (const [part, hit] of (def(r.move).hits ?? []).entries()) {
      const [a, b] = windowTimes(def(r.move).phases, hit.live);
      const [t0, t1, fresh] = sp;
      const meets = fresh ? a <= t1 + EPS && b >= t1 - EPS : a <= t1 + EPS && b > t0 + EPS;
      if (!meets) continue;
      const first = fresh ? a <= t1 + EPS : a > t0 + EPS;
      live.push({ ref: ref(r), hit, part, first });
    }
  }

  const bodyDef = body === null ? null : def(body.move);
  const armour = bodyDef?.armour !== undefined && inWindow(bodyDef.phases, bodyDef.armour.window, body!.t) ? bodyDef.armour.scale : 1;
  const guardOf = (r: Running<M> | null): ActOut<M>['guard'] => {
    const g = r === null ? undefined : def(r.move).guard;
    if (g === undefined || !inWindow(def(r!.move).phases, g.window, r!.t)) return null;
    return { ...g, parry: g.parry !== undefined && inWindow(def(r!.move).phases, g.parry, r!.t) };
  };
  const state: ActState<M> = { body, upper, buffered, ready, nextInstance };
  return {
    state,
    want: velocity,
    facing,
    invulnerable: invulnerable(),
    armour,
    guard: guardOf(upper) ?? guardOf(body),
    live,
    motion: motionOf(tuning, body, upper, kit, ctx, velocity, facing.goal),
    events,
  };
}

/** The actor field of a MoveRef. The act step does not know its own id; the world stamps it. */
const SELF = -1 as ActorId;

/** A reaction that outranks another takes the tick when both arrive at once. */
const RANK = { flinch: 0, stagger: 1, knockdown: 2, launch: 3, grab: 4 } as const satisfies Record<Reaction, number>;

const EPS = 1e-6;

/** [t0, t1, fresh]: the move time a track covered this tick; fresh is a move's first tick, which covers [0, 0]. */
type Span = readonly [t0: Seconds, t1: Seconds, fresh: boolean];

function withStruck<M extends string>(r: Running<M>, landed: readonly Hit[]): Running<M> {
  const add = landed.filter((h) => h.by.instance === r.instance && !r.struck.some((x) => x.part === h.part && x.to === h.to)).map((h) => ({ part: h.part, to: h.to }));
  return add.length === 0 ? r : { ...r, struck: [...r.struck, ...add] };
}

function total(phases: readonly Phase[]): Seconds {
  return phases.reduce((n, p) => n + p.dur, 0);
}

function startOf(phases: readonly Phase[], name: PhaseName): Seconds {
  let acc = 0;
  for (const p of phases) {
    if (p.name === name) return acc;
    acc += p.dur;
  }
  return acc;
}

/** A mark's move time: its phase's start plus its share of the phase. */
export function markTime(phases: readonly Phase[], m: Mark): Seconds {
  const p = phases.find((x) => x.name === m[0]);
  return startOf(phases, m[0]) + (p?.dur ?? 0) * m[1];
}

/** A window's start and end in move time. */
export function windowSpan(phases: readonly Phase[], w: Window): readonly [Seconds, Seconds] {
  return windowTimes(phases, w);
}

function windowTimes(phases: readonly Phase[], w: Window): readonly [Seconds, Seconds] {
  if (w === 'any') return [0, total(phases)];
  return [markTime(phases, w[0]), w[1] === 'end' ? total(phases) : markTime(phases, w[1])];
}

/** A jump's air phases end when the ground comes back after the first; its last phase waits for the ground. */
function landJump<M extends string>(r: Running<M>, d: MoveDef<M>, grounded: boolean): Running<M> {
  if (d.drive?.kind !== 'jump' || d.phases.length < 2) return r;
  const land = startOf(d.phases, d.phases[d.phases.length - 1]!.name);
  const up = d.phases[0].dur;
  if (grounded && r.t > up + EPS && r.t < land) return { ...r, t: land };
  if (!grounded && r.t > land) return { ...r, t: land };
  return r;
}

/** The velocity this tick's body move, or locomotion, asks for. */
function drive<M extends string>(m: MoveTuning, run: { readonly r: Running<M>; readonly d: MoveDef<M> } | null, ctx: ActCtx<M>, push: Vec2 | null, sp: Span | null, strafe: boolean): Vec3 {
  const dt = ctx.dt.body;
  const v: Vec2 = [ctx.body.vel[0], ctx.body.vel[2]];
  const aloft = ctx.body.grounded ? 1 : m.airControl;
  const fall = ctx.body.grounded ? 0 : ctx.body.vel[1] - m.gravity * dt;
  const flat = (g: Vec2, y = fall): Vec3 => [g[0], y, g[1]];
  const brake = () => flat(moveVelocity(m, v, [0, 0], 0, ctx.body.facing, aloft, dt));
  if (push !== null) return flat(push);
  const intent = ctx.intent.move;
  if (run === null) return flat(moveVelocity(m, v, intent.dir, intent.speed, ctx.body.facing, aloft, dt, strafe));
  const { r, d } = run;
  const k = d.drive;
  if (k === undefined || k.kind === 'rooted') return brake();
  switch (k.kind) {
    case 'stick':
      return flat(moveVelocity(m, v, intent.dir, Math.min(intent.speed, k.maxSpeed), ctx.body.facing, aloft, dt, strafe));
    case 'lunge': {
      const last = d.phases[d.phases.length - 1]!;
      const end = total(d.phases) - last.dur;
      const begin = k.from === undefined ? 0 : startOf(d.phases, k.from);
      if (r.t >= end - EPS) return flat(moveVelocity(m, v, intent.dir, intent.speed, ctx.body.facing, aloft, dt));
      if (r.t < begin - EPS) return brake();
      if (k.until === 'hit' && r.struck.length > 0) return flat([0, 0], ctx.body.grounded ? 0 : fall);
      const T = end - begin;
      // v(u) = exit + (peak - exit)(1 - u³): it eases out to the speed the stick asked for at the start, and its mean
      // over T is distance / T. Fixing the exit at the start keeps the curve smooth when the stick changes mid-lunge.
      const exit = Math.min(r.speed ?? 0, (0.9 * k.distance) / T);
      const peak = exit + (k.distance / T - exit) / 0.75;
      // This tick moves the capsule over [t, t + dt] of the lunge, so the ticks sum to `distance` at any time scale.
      const t0 = Math.max(0, r.t - begin), t1 = Math.min(T, r.t - begin + dt);
      const area = (u: number) => u - u ** 4 / 4;
      const u0 = Math.min(1, t0 / T), u1 = Math.min(1, t1 / T);
      const speed = u1 > u0 ? exit + ((peak - exit) * (area(u1) - area(u0))) / (u1 - u0) : exit;
      return flat([r.dir[0] * speed, r.dir[1] * speed], ctx.body.grounded ? 0 : fall);
    }
    case 'slide': {
      const along = Math.max(0, v[0] * r.dir[0] + v[1] * r.dir[1]);
      const fresh = sp !== null && sp[2];
      const speed = fresh ? along : Math.max(0, along - k.friction * dt);
      return flat([r.dir[0] * speed, r.dir[1] * speed]);
    }
    case 'jump': {
      const up = d.phases[0].dur;
      const g = k.up / up;
      // The rise follows the move's own clock, not the capsule's measured speed: the controller climbing an edge it
      // was pushed into adds upward speed, and feeding that back would carry it to the apex.
      const y = ctx.body.grounded && r.t > up ? 0 : k.up - g * r.t;
      if (k.carry !== undefined && r.t < startOf(d.phases, d.phases[d.phases.length - 1]!.name) - EPS) {
        const speed = Math.max(r.speed ?? 0, k.carry);
        return flat([r.dir[0] * speed, r.dir[1] * speed], y);
      }
      return flat(moveVelocity(m, v, intent.dir, intent.speed, ctx.body.facing, m.airControl, dt), y);
    }
  }
}

/** Below this ground speed he faces where the stick points rather than where he is going. */
const FACE_STICK_BELOW = 0.3;
/** Braking out of a reversal, below this ground speed he pivots on his planted feet to face the stick. */
const PIVOT_BELOW = 0.75;
/** How fast a body turns to face a lunge or the aim, and how fast tracking's goal is chased. */
const MOVE_TURN: Seconds = 0.05;

function faceGoal<M extends string>(m: MoveTuning, run: { readonly r: Running<M>; readonly d: MoveDef<M> } | null, ctx: ActCtx<M>, want: Vec3, upperRunning: boolean): ActOut<M>['facing'] {
  const aim = ctx.intent.aim;
  const aimYaw = aim === null ? null : Math.atan2(aim[0] - ctx.body.pos[0], aim[2] - ctx.body.pos[2]);
  const moving = Math.hypot(want[0], want[2]);
  if (run !== null) {
    const { r, d } = run;
    if (d.tracking !== undefined && inWindow(d.phases, d.tracking.window, r.t)) {
      const goalYaw = ctx.target !== null ? Math.atan2(ctx.target.pos[0] - ctx.body.pos[0], ctx.target.pos[2] - ctx.body.pos[2]) : aimYaw;
      if (goalYaw === null) return { goal: null, halflife: MOVE_TURN };
      const step = Math.max(-d.tracking.rate * ctx.dt.body, Math.min(d.tracking.rate * ctx.dt.body, wrapAngle(goalYaw - ctx.body.facing)));
      return { goal: ctx.body.facing + step, halflife: 0.01 };
    }
    const k = d.drive?.kind;
    if (k === 'stick') return { goal: aimYaw ?? (moving >= FACE_STICK_BELOW ? Math.atan2(want[0], want[2]) : null), halflife: MOVE_TURN };
    if (d.upper === 'free' && aimYaw !== null && k !== 'slide') return { goal: aimYaw, halflife: MOVE_TURN };
    const leaping = d.drive?.kind === 'jump' && d.drive.carry !== undefined;
    if (k === 'lunge' || k === 'slide' || leaping) return { goal: Math.atan2(r.dir[0], r.dir[1]), halflife: MOVE_TURN };
    return { goal: null, halflife: m.turnHalflife.still };
  }
  if (aimYaw !== null && (upperRunning || ctx.intent.holding)) return { goal: aimYaw, halflife: MOVE_TURN };
  const vel = ctx.body.vel;
  const intent = ctx.intent.move;
  const pushed = intent.speed > 0 && Math.hypot(intent.dir[0], intent.dir[1]) > 0;
  const heading = Math.atan2(intent.dir[0], intent.dir[1]);
  const pivoting = intent.speed > 0 && moving < PIVOT_BELOW && Math.abs(wrapAngle(heading - Math.atan2(vel[0], vel[2]))) > m.pivotFrom;
  const goal = moving >= FACE_STICK_BELOW && !pivoting ? Math.atan2(want[0], want[2]) : pushed ? heading : null;
  return { goal, halflife: m.turnHalflife.still + (m.turnHalflife.run - m.turnHalflife.still) * Math.min(1, moving / m.run) };
}

function motionOf<M extends string>(m: MoveTuning, body: Running<M> | null, upper: Running<M> | null, kit: Kit<M>, ctx: ActCtx<M>, want: Vec3, goal: Radians | null): ActOut<M>['motion'] {
  const facing = goal ?? ctx.body.facing;
  const future = [0.2, 0.4, 0.6].map((tau) => ({ at: [ctx.body.pos[0] + want[0] * tau, ctx.body.pos[2] + want[2] * tau] as Vec2, facing }));
  let bodyMotion: BodyMotion;
  if (body === null) {
    bodyMotion = { kind: 'loco', stance: ctx.intent.move.stance, intent: { dir: ctx.intent.move.dir, speed: ctx.intent.move.speed }, stopDistance: coastDistance(m, Math.hypot(ctx.body.vel[0], ctx.body.vel[2])) };
  } else {
    const d = kit.moves[body.move];
    const at = phaseAt(d.phases, body.t) ?? [d.phases[d.phases.length - 1]!.name, 1];
    const flight = d.drive?.kind === 'lunge' && d.drive.air !== undefined ? d.drive.air : null;
    bodyMotion = { kind: 'move', tag: d.motion.tag, instance: body.instance, phase: at[0], u: at[1], t: body.t, dir: body.dir, flight };
  }
  let upperMotion: UpperMotion | null = null;
  if (upper !== null) {
    const d = kit.moves[upper.move];
    const at = phaseAt(d.phases, upper.t) ?? [d.phases[d.phases.length - 1]!.name, 1];
    const aim = ctx.intent.aim;
    const chest = ctx.body.pos[1] + 1.4;
    const pitch = aim === null ? 0 : Math.atan2(aim[1] - chest, Math.hypot(aim[0] - ctx.body.pos[0], aim[2] - ctx.body.pos[2]));
    const draw = d.holds !== undefined ? Math.min(1, upper.t / Math.max(EPS, startOf(d.phases, d.holds))) : 0;
    upperMotion = { tag: d.motion.tag, instance: upper.instance, phase: at[0], u: at[1], pitch, draw };
  }
  return { body: bodyMotion, upper: upperMotion, future };
}

export function initAct<M extends string>(): ActState<M> {
  return { body: null, upper: null, buffered: null, ready: {}, nextInstance: 1 };
}

/** The phase and its share at actor time `t`, or null once the last phase is over. A zero-length phase holds only its instant. */
export function phaseAt(phases: readonly Phase[], t: Seconds): Mark | null {
  let acc = 0;
  for (const p of phases) {
    if (p.dur > 0 ? t < acc + p.dur - EPS : t <= acc + EPS) return [p.name, p.dur > 0 ? Math.max(0, (t - acc) / p.dur) : 0];
    acc += p.dur;
  }
  return null;
}

/** Whether `t` lies inside `w` on this move's timeline, both ends inclusive. */
export function inWindow(phases: readonly Phase[], w: Window, t: Seconds): boolean {
  if (w === 'any') return phaseAt(phases, t) !== null;
  const [a, b] = windowTimes(phases, w);
  return t >= a - EPS && t <= b + EPS;
}

/** Input presses wait this long, real time, for the move they ask for to become legal. */
export const BUFFER: Seconds = 0.15;

export type KitError =
  | { readonly kind: 'unknownPhase'; readonly move: string; readonly phase: string }
  | { readonly kind: 'badDuration'; readonly move: string; readonly phase: string };

/** A window, `holds`, `free` or a lunge's `from` naming a phase the move lacks; a negative duration, or a zero one outside `holds`. */
export function checkKit(kit: Kit<string>, file: string): readonly KitError[] {
  void file;
  const errors: KitError[] = [];
  for (const [move, d] of Object.entries(kit.moves) as [string, MoveDef<string>][]) {
    const names = new Set(d.phases.map((p) => p.name));
    const need = (phase: string) => {
      if (!names.has(phase)) errors.push({ kind: 'unknownPhase', move, phase });
    };
    const window = (w: Window | undefined) => {
      if (w === undefined || w === 'any') return;
      need(w[0][0]);
      if (w[1] !== 'end') need(w[1][0]);
    };
    for (const w of Object.values(d.cancels) as Window[]) window(w);
    window(d.iframes);
    window(d.armour?.window);
    window(d.tracking?.window);
    window(d.guard?.window);
    window(d.guard?.parry);
    for (const h of d.hits ?? []) window(h.live);
    if (d.holds !== undefined) need(d.holds);
    if (d.free !== undefined) need(d.free[0]);
    if (d.drive?.kind === 'lunge' && d.drive.from !== undefined) need(d.drive.from);
    for (const p of d.phases) if (p.dur < 0 || (p.dur === 0 && p.name !== d.holds)) errors.push({ kind: 'badDuration', move, phase: p.name });
  }
  return errors;
}

export function defineKit<M extends string>(kit: Kit<M>): Kit<M> {
  return kit;
}
