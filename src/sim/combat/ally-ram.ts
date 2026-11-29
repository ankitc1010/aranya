import { MOVE } from '../move';
import type { Seconds, Vec2, Vec3 } from '../math';
import type { ActorId, AllyBrainCtx, Brain, FoeView, Intent } from './actor';
import type { RamMove } from './hero-brain';
import { BEAT, SETTLE, chestOf, dirTo, flat, roll } from './brothers';

/**
 * Ram as the brother the player is not playing (DESIGN_LAXMAN section 4): he shoots the nearest demon he has a clear
 * line to, keeps 9 to 15 m from the nearest one and within 16 m of Laxman, and rolls across an attack aimed at him.
 * Target and goal are chosen on the beat and kept; the roll across an attack is checked every tick.
 */

const BAND: readonly [near: number, far: number] = [9, 15];
const ROLL_AWAY = 6;
const TETHER = 16;
const CLOSE_IN = 6;
const STAFF_REACH = 2.2;
const BACK_ROOM = 2;
const DODGE_WITHIN: Seconds = 0.3;
const DODGE_SLACK = 0.5;
const DODGE_CHANCE = 0.7;
const WARD_INSET = 0.8;
/** Draw's pull ends at 0.46 s of its own time, where its clock holds while he holds; he holds full draw 0.3 s. */
const FULL_AT: Seconds = 0.46;
const HOLD_FULL: Seconds = 0.3;
const ROLL_ROOM = 4.5;
const NEAR_BONUS = { ally: 4, last: 2 } as const;

const ROLL = 1, SIDE = 2;

type Goal = 'hold' | 'back' | 'approach' | 'home';

export function createAllyRam(): Extract<Brain<RamMove>, { kind: 'ally' }> {
  let lastSince = Infinity;
  let beatAt: Seconds | null = null;
  let target: ActorId | null = null;
  let nearest: ActorId | null = null;
  let goal: Goal = 'hold';
  /** The roll decided on a beat, fired once. */
  let rollAway = false;
  /** World time his draw reached full, while it holds there. */
  let fullSince: Seconds | null = null;
  const dodges = new Map<number, boolean>();

  const reset = () => {
    beatAt = null;
    target = null;
    nearest = null;
    goal = 'hold';
    rollAway = false;
    fullSince = null;
    dodges.clear();
  };

  return {
    kind: 'ally',
    decide(ctx: AllyBrainCtx): Intent<RamMove> {
      if (ctx.since < lastSince) reset();
      lastSince = ctx.since;
      const me = ctx.body.pos;
      const bro = ctx.brother.body.pos;
      const chest = chestOf(me);
      const idle: Intent<RamMove> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: null };
      if (ctx.vitals.state.kind !== 'up') return idle;

      const byId = new Map(ctx.foes.map((f) => [f.id, f] as const));
      let foe = target === null ? undefined : byId.get(target);
      if (beatAt === null || ctx.time - beatAt >= BEAT - 1e-6 || (target !== null && foe === undefined) || (nearest !== null && !byId.has(nearest))) {
        beatAt = ctx.time;
        const picked = think(ctx, chest, target);
        target = picked.target;
        nearest = picked.nearest?.id ?? null;
        goal = picked.goal;
        rollAway = picked.rollAway;
        foe = target === null ? undefined : byId.get(target);
      }
      const near = nearest === null ? undefined : byId.get(nearest);
      const upper = ctx.act.upper;
      const quiet = ctx.since < SETTLE;

      // Where he goes.
      let dir: Vec2 = [0, 0];
      let speed = 0;
      if (goal === 'home') [dir, speed] = [dirTo(me, bro), MOVE.run];
      else if (near !== undefined && goal === 'back') [dir, speed] = [dirTo(near.pos, me), MOVE.walk];
      else if (near !== undefined && goal === 'approach') [dir, speed] = [dirTo(me, near.pos), MOVE.run];
      const ward = ctx.wards.find((w) => w.until > ctx.time && (w.owner === ctx.self || w.owner === ctx.brother.id) && Math.hypot(me[0] - w.at[0], me[2] - w.at[1]) <= w.radius);
      if (ward !== undefined) {
        const inner = ward.radius - WARD_INSET;
        const ahead = Math.hypot(me[0] + dir[0] * speed * BEAT - ward.at[0], me[2] + dir[1] * speed * BEAT - ward.at[1]);
        if (ahead > inner) {
          const back = Math.hypot(me[0] - ward.at[0], me[2] - ward.at[1]) > inner;
          dir = back ? dirTo(me, [ward.at[0], me[1], ward.at[1]]) : [0, 0];
          speed = back ? MOVE.walk : 0;
        }
      }

      // What he asks for.
      const rollReady = ctx.act.body === null && (ctx.act.ready.roll ?? -Infinity) <= ctx.time && ward === undefined;
      let want: RamMove | null = null;
      let rollDir: Vec2 | null = null;
      for (const f of ctx.foes) {
        const a = f.attack;
        if (a === null || a.target !== ctx.self) continue;
        const ep = a.instance;
        let pass = dodges.get(ep);
        if (pass === undefined) dodges.set(ep, (pass = roll(ctx.seed, ctx.self, ep, ROLL) < DODGE_CHANCE));
        if (pass && rollReady && a.liveIn >= 0 && a.liveIn <= DODGE_WITHIN && flat(me, f.pos) <= a.reach + DODGE_SLACK) {
          rollDir = across(ctx, f, ep, chest);
          break;
        }
      }
      if (rollDir === null && rollAway && near !== undefined && rollReady) {
        rollDir = clearAway(ctx, chest, dirTo(near.pos, me));
      }
      rollAway = false;
      const nearD = near === undefined ? Infinity : flat(me, near.pos);
      const draw = upper?.move === 'draw';
      if (!draw) fullSince = null;
      else if (fullSince === null && upper!.t >= FULL_AT - 1e-6) fullSince = ctx.time;
      let holding = false;
      if (rollDir !== null) {
        want = 'roll';
        [dir, speed] = [rollDir, MOVE.run];
      } else if (near !== undefined && nearD <= STAFF_REACH) {
        want = upper?.move === 'staff' ? 'staff2' : 'staff';
      } else if (foe !== undefined) {
        const away = near === undefined ? ([0, 0] as Vec2) : dirTo(near.pos, me);
        const cornered = nearD <= CLOSE_IN && ctx.space.ray(chest, [chest[0] + away[0] * BACK_ROOM, chest[1], chest[2] + away[1] * BACK_ROOM]) !== null;
        if (draw && upper !== null) {
          // Still held on the tick he looses, as a player's Aim is: a draw let go ends before the release can cut it.
          const loose = fullSince !== null && ctx.time - fullSince >= HOLD_FULL;
          holding = true;
          want = loose ? 'release' : null;
        } else if (cornered) want = 'quickDraw';
        else {
          want = 'draw';
          holding = true;
        }
      }
      if (quiet) {
        want = null;
        holding = false;
      }
      return { move: { dir, speed, stance: 'stand' }, aim: foe === undefined ? null : chestOf(foe.pos), want, holding, target: foe?.id ?? null };
    },
  };
}

/** The beat's choices: whom to shoot, which demon sets his distance, where to go, whether to roll away. */
function think(ctx: AllyBrainCtx, chest: Vec3, last: ActorId | null) {
  const me = ctx.body.pos;
  let nearest: FoeView | null = null;
  let best: FoeView | null = null;
  let bestScore = Infinity;
  let nearestD = Infinity;
  for (const f of ctx.foes) {
    const d = flat(me, f.pos);
    if (d < nearestD) [nearest, nearestD] = [f, d];
    if (ctx.space.ray(chest, chestOf(f.pos)) !== null) continue;
    const onBrother = f.attack !== null && (f.attack.target ?? f.target) === ctx.brother.id;
    const score = d - (onBrother ? NEAR_BONUS.ally : 0) - (f.id === last ? NEAR_BONUS.last : 0);
    if (score < bestScore) [best, bestScore] = [f, score];
  }
  let goal: Goal = 'hold';
  let rollAway = false;
  if (flat(me, ctx.brother.body.pos) > TETHER) goal = 'home';
  else if (nearest !== null) {
    if (nearestD < BAND[0]) goal = 'back';
    else if (nearestD > BAND[1]) goal = 'approach';
    rollAway = nearestD < ROLL_AWAY;
  }
  return { target: best?.id ?? null, nearest, goal, rollAway };
}

/** Across an attack: sideways to the line from the attacker, to the side with room, else the rolled side. */
function across(ctx: AllyBrainCtx, f: FoeView, ep: number, chest: Vec3): Vec2 {
  const along = dirTo(f.pos, ctx.body.pos);
  const left: Vec2 = [-along[1], along[0]];
  const first = roll(ctx.seed, ctx.self, ep, SIDE) < 0.5 ? 1 : -1;
  for (const s of [first, -first]) {
    const d: Vec2 = [left[0] * s, left[1] * s];
    if (ctx.space.ray(chest, [chest[0] + d[0] * ROLL_ROOM, chest[1], chest[2] + d[1] * ROLL_ROOM]) === null) return d;
  }
  return [left[0] * first, left[1] * first];
}

/** Directly away from the demon if there is room, else along the wall to the freer side. */
function clearAway(ctx: AllyBrainCtx, chest: Vec3, away: Vec2): Vec2 {
  const free = (d: Vec2) => ctx.space.ray(chest, [chest[0] + d[0] * ROLL_ROOM, chest[1], chest[2] + d[1] * ROLL_ROOM]) === null;
  if (free(away)) return away;
  const l: Vec2 = [-away[1], away[0]], r: Vec2 = [away[1], -away[0]];
  return free(l) ? l : free(r) ? r : away;
}
