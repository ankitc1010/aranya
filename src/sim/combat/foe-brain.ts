import { MOVE } from '../move';
import type { Seconds, Vec2, Vec3 } from '../math';
import type { BrainCtx, Intent, Known } from './actor';
import type { AttackDef, CategoryDef } from './foe';

/**
 * Tuning of the demon brain. Scores are relative: the movement option and the attack with the highest score win, and an
 * attack starts only above ATTACK_FLOOR.
 */
const ATTACK_FLOOR = 0.3;
/** After an attack ends a demon waits this long before starting another, so attacks read one at a time. */
const BREATHER: Seconds = 0.5;
/** An attack never used scores this much more than one just used; the bonus regrows over NOVELTY_REGROW. */
const NOVELTY = { fresh: 1.3, used: 0.6 } as const;
const NOVELTY_REGROW: Seconds = 12;
/** The bonus for keeping last tick's heading, so a demon does not dither between two near-equal moves. */
const MOMENTUM = 0.15;
/** A demon strafes one way for this long, then the other. */
const STRAFE_SWAP: Seconds = 3;
/** Reached its goal when this close. */
const AT_GOAL = 1;
/** A last known place this fresh is good enough to lob at. */
const LOB_FRESH: Seconds = 2;
/** Without a token a melee demon waits this far beyond its spacing, ringing the fight. */
const WAIT_OUT = 1.5;
/** Chest height of the hero, for aim. */
const CHEST = 1.2;
/** A flanker on its way keeps at least this far from the hero, curving round him instead of running past his cover. */
const FLANK_WIDE = 5;

type Move = Intent['move'];
interface Option { readonly name: string; readonly score: number; readonly move: Move }

const STILL: Move = { dir: [0, 0], speed: 0, stance: 'stand' };

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const len = (v: Vec2) => Math.hypot(v[0], v[1]);
const unit = (v: Vec2): Vec2 => {
  const l = len(v);
  return l < 1e-6 ? [0, 0] : [v[0] / l, v[1] / l];
};
const ground = (p: Vec3): Vec2 => [p[0], p[2]];
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];

function speeds(def: CategoryDef<string>) {
  return { walk: def.locomotion.walk ?? MOVE.walk, run: def.locomotion.run ?? MOVE.run, sprint: def.locomotion.sprint ?? MOVE.sprint };
}

const lengthOf = (a: AttackDef) => a.windup + a.active + a.recover;
const isRanged = (a: AttackDef) => a.hits.some((h) => h.shape.kind === 'missile');

/** World time an attack last started, from its cooldown, or null if it never has. */
function lastStart(a: AttackDef, ctx: BrainCtx): Seconds | null {
  const ready = ctx.act.ready[a.id];
  return ready === undefined ? null : ready - a.cooldown;
}

/** How much the hero's cover changes an attack's worth: cover stops a plain shot, a lob falls behind it, a piercing shot ignores it. */
function versusCover(a: AttackDef, t: Known, role: string): number {
  if (!t.covered) return 1;
  const missile = a.hits[0].shape.kind === 'missile' ? a.hits[0].shape : null;
  if (a.hits.every((h) => h.throughCover)) return 1.6;
  if (missile?.aim === 'lob') return 1.5;
  if (missile) return role === 'suppress' ? 0.8 : 0.15;
  return 1;
}

function scoreAttack(def: CategoryDef<string>, a: AttackDef, ctx: BrainCtx, t: Known, d: number): number {
  const ready = ctx.act.ready[a.id];
  if (ready !== undefined && ready > ctx.time) return 0;
  if (a.token && !ctx.orders.tokens.includes(a.token)) return 0;
  if (d < a.range[0] || d > a.range[1]) return 0;
  const lob = isRanged(a) && a.hits.some((h) => h.shape.kind === 'missile' && h.shape.aim === 'lob');
  if (!t.visible && !(lob && t.seen <= LOB_FRESH)) return 0;
  const since = lastStart(a, ctx);
  const novelty = since === null ? NOVELTY.fresh : clamp(NOVELTY.used + (ctx.time - since) / NOVELTY_REGROW, NOVELTY.used, NOVELTY.fresh);
  const favour = a.favours?.includes(ctx.orders.role) ? 1.5 : 1;
  const hurt = ctx.vitals.health / def.vitals.health < 0.3 && !isRanged(a) ? 0.7 : 1;
  return a.weight * novelty * favour * hurt * versusCover(a, t, ctx.orders.role);
}

/** Whether a new attack may start on this track now: nothing running that it would collide with, and the breather over. */
function free(def: CategoryDef<string>, ctx: BrainCtx, track: 'body' | 'upper'): boolean {
  if (ctx.act.body !== null) return false;
  if (track === 'upper' && ctx.act.upper !== null) return false;
  const ended = def.attacks.map((a) => {
    const s = lastStart(a, ctx);
    return s === null ? -Infinity : s + lengthOf(a);
  });
  return ctx.time - Math.max(...ended) >= BREATHER;
}

/** The distance this demon wants to fight from now: in reach with a token, ringing the fight without one, at range for a bow. */
function engageAt(def: CategoryDef<string>, ctx: BrainCtx): readonly [number, number] {
  const melee = def.attacks.filter((a) => !isRanged(a) && a.token === 'melee');
  const canMelee = melee.length > 0 && ctx.orders.tokens.includes('melee');
  if (canMelee && (ctx.orders.role === 'pressure' || ctx.orders.role === 'free' || ctx.orders.role === 'flank')) {
    const reach = Math.min(...melee.map((a) => a.range[1]));
    return [Math.min(...melee.map((a) => a.range[0])), reach * 0.85];
  }
  if (melee.length > 0 && !def.attacks.some(isRanged)) return [def.spacing[1], def.spacing[1] + WAIT_OUT];
  return def.spacing;
}

/** Toward `goal`, bent away from `hero` while inside FLANK_WIDE of him, so the way round is a curve that stays out of reach. */
function wide(me: Vec2, goal: Vec2, hero: Vec2): Vec2 {
  const toGoal = unit(sub(goal, me));
  const away = sub(me, hero);
  const d = len(away);
  if (d >= FLANK_WIDE) return toGoal;
  const push = (FLANK_WIDE - d) / FLANK_WIDE;
  const a = unit(away);
  return unit([toGoal[0] + a[0] * push * 1.5, toGoal[1] + a[1] * push * 1.5]);
}

function movementOptions(def: CategoryDef<string>, ctx: BrainCtx, t: Known | null): Option[] {
  const sp = speeds(def);
  const me = ground(ctx.body.pos);
  const goal = ctx.orders.goal;
  const out: Option[] = [{ name: 'idle', score: 0.05, move: STILL }];
  const toGoal = goal ? sub(goal.at, me) : null;
  const atGoal = toGoal !== null && len(toGoal) <= AT_GOAL;

  if (goal && !atGoal) {
    const role = ctx.orders.role;
    const score = role === 'flank' ? 2 : role === 'hold' || role === 'suppress' ? 1.2 : 0.6;
    const heading = role === 'flank' && t ? wide(me, goal.at, ground(t.pos)) : unit(toGoal!);
    out.push({ name: role === 'flank' ? 'flank' : goal.cover === null ? 'search' : 'takeCover', score, move: { dir: heading, speed: role === 'flank' ? sp.sprint : sp.run, stance: role === 'flank' ? 'sprint' : 'stand' } });
  }
  if (goal && atGoal && goal.cover !== null && ctx.orders.role !== 'flank') {
    const low = ctx.cover.points.find((p) => p.id === goal.cover)?.height === 'low';
    out.push({ name: 'holdCover', score: 1.1, move: { ...STILL, stance: low ? 'crouch' : 'stand' } });
  }
  if (!t) return out;

  const toT = sub(ground(t.pos), me);
  const d = len(toT);
  const dir = unit(toT);
  const [near, far] = engageAt(def, ctx);
  const pressing = ctx.orders.role === 'pressure' ? 1.4 : 1;
  if (d > far) out.push({ name: 'approach', score: clamp((d - far) / 4, 0.3, 1) * pressing, move: { dir, speed: d > 12 ? sp.sprint : sp.run, stance: d > 12 ? 'sprint' : 'stand' } });
  if (d < near) {
    const hurt = ctx.vitals.health / def.vitals.health < 0.25 ? 1.3 : 1;
    out.push({ name: 'retreat', score: clamp((2 * (near - d)) / Math.max(near, 1), 0.3, 1) * hurt, move: { dir: [-dir[0], -dir[1]], speed: sp.run, stance: 'stand' } });
  }
  const side = Math.floor(ctx.time / STRAFE_SWAP + (ctx.self % 7) / 7) % 2 === 0 ? 1 : -1;
  const tangent: Vec2 = [dir[1] * side, -dir[0] * side];
  const pull = clamp((d - (near + far) / 2) / Math.max(far - near, 1), -0.6, 0.6);
  out.push({ name: 'strafe', score: 0.45, move: { dir: unit([tangent[0] + dir[0] * pull, tangent[1] + dir[1] * pull]), speed: sp.walk * 1.4, stance: 'stand' } });
  return out;
}

/**
 * The decision model: utility over the category's options, every tick, pure. Options are each attack (when in range,
 * off cooldown, and holding its token if it needs one), plus `approach`, `strafe`, `takeCover`, `flank`, `retreat`.
 * Each scores base weight times considerations (distance against the band, line of sight, role, health, the hero's
 * stance and cover), with a small bonus for the option chosen last tick.
 */
export function decideFoe(def: CategoryDef<string>, ctx: BrainCtx): Intent<string> {
  if (ctx.vitals.state.kind === 'dead') return { move: STILL, aim: null, want: null, holding: false, target: null };
  const t = ctx.percept.hostiles[0] ?? null;
  const lastDir = ctx.last?.move.dir ?? [0, 0];
  const moves = movementOptions(def, ctx, t).map((o) => ({ ...o, score: o.score + MOMENTUM * Math.max(0, dot(o.move.dir, lastDir)) }));
  const move = moves.reduce((a, b) => (b.score > a.score ? b : a)).move;
  if (!t) return { move, aim: null, want: null, holding: false, target: null };

  const d = len(sub(ground(t.pos), ground(ctx.body.pos)));
  let want: string | null = null, best = ATTACK_FLOOR;
  for (const a of def.attacks) {
    if (!free(def, ctx, a.track ?? 'body')) continue;
    const s = scoreAttack(def, a, ctx, t, d);
    if (s > best) { best = s; want = a.id; }
  }
  const looking = want !== null || move.stance !== 'sprint';
  return { move, aim: looking ? [t.pos[0], t.pos[1] + CHEST, t.pos[2]] : null, want, holding: false, target: t.id };
}
