import { MOVE } from '../move';
import type { Seconds, Vec2, Vec3 } from '../math';
import type { BrainCtx, Intent, Known } from './actor';
import type { AttackDef, CategoryDef } from './foe';

const ATTACK_FLOOR = 0.3;
const BREATHER: Seconds = 0.5;
const NOVELTY = { fresh: 1.3, used: 0.6 } as const;
const NOVELTY_REGROW: Seconds = 12;
const MOMENTUM = 0.15;
/** A role's favoured attacks score this much more: enough to lean on them, not so much that a fresh attack never wins. */
const FAVOUR = 1.25;
const STRAFE_SWAP: Seconds = 3;
const GOAL_RADIUS = 1;
const PEEK_RADIUS = 0.3;
/** With no hostile known, a demon in cover watches this far out across it. */
const WATCH = 10;
const LOB_FRESH: Seconds = 4;
const WAIT_RING = 1.5;
const CHEST = 1.2;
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

const isRanged = (a: AttackDef) => a.hits.some((h) => h.shape.kind === 'missile');

/** World time the attack last ended: the act sets its cooldown from the end, so `ready` is that end plus the cooldown. */
function lastEnd(a: AttackDef, ctx: BrainCtx): Seconds | null {
  const ready = ctx.act.ready[a.id];
  return ready === undefined ? null : ready - a.cooldown;
}

function versusCover(a: AttackDef, t: Known, role: string): number {
  if (!t.covered) return 1;
  const missile = a.hits[0].shape.kind === 'missile' ? a.hits[0].shape : null;
  if (a.hits.every((h) => h.throughCover)) return 2.4;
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
  const pierces = a.hits.every((h) => h.throughCover);
  if (!t.visible && !((lob || pierces) && t.seen <= LOB_FRESH)) return 0;
  const since = lastEnd(a, ctx);
  const novelty = since === null ? NOVELTY.fresh : clamp(NOVELTY.used + (ctx.time - since) / NOVELTY_REGROW, NOVELTY.used, NOVELTY.fresh);
  const favour = a.favours?.includes(ctx.orders.role) ? FAVOUR : 1;
  const hurt = ctx.vitals.health / def.vitals.health < 0.3 && !isRanged(a) ? 0.7 : 1;
  return a.weight * novelty * favour * hurt * versusCover(a, t, ctx.orders.role);
}

function free(def: CategoryDef<string>, ctx: BrainCtx): boolean {
  if (ctx.act.body !== null || ctx.act.upper !== null) return false;
  const ended = def.attacks.map((a) => lastEnd(a, ctx) ?? -Infinity);
  return ctx.time - Math.max(...ended) >= BREATHER;
}

function engageAt(def: CategoryDef<string>, ctx: BrainCtx): readonly [number, number] {
  const melee = def.attacks.filter((a) => !isRanged(a) && a.token === 'melee');
  const canMelee = melee.length > 0 && ctx.orders.tokens.includes('melee');
  if (canMelee && (ctx.orders.role === 'pressure' || ctx.orders.role === 'free' || ctx.orders.role === 'flank')) {
    const reach = Math.min(...melee.map((a) => a.range[1]));
    return [Math.min(...melee.map((a) => a.range[0])), reach * 0.85];
  }
  if (melee.length > 0 && !def.attacks.some(isRanged)) return [def.spacing[1], def.spacing[1] + WAIT_RING];
  return def.spacing;
}

function wide(me: Vec2, goal: Vec2, hero: Vec2): Vec2 {
  const toGoal = unit(sub(goal, me));
  const away = sub(me, hero);
  const d = len(away);
  if (d >= FLANK_WIDE) return toGoal;
  const push = (FLANK_WIDE - d) / FLANK_WIDE;
  const a = unit(away);
  return unit([toGoal[0] + a[0] * push * 1.5, toGoal[1] + a[1] * push * 1.5]);
}

/** Behind low cover a demon stands up while a shot is running or ready, to see over it, and ducks while it reloads. */
function peeking(def: CategoryDef<string>, ctx: BrainCtx): boolean {
  if (ctx.act.upper !== null || (ctx.act.body !== null && def.attacks.some((a) => a.id === ctx.act.body!.move))) return true;
  return def.attacks.some((a) => isRanged(a) && (ctx.act.ready[a.id] ?? -Infinity) <= ctx.time && (!a.token || ctx.orders.tokens.includes(a.token))) && free(def, ctx);
}

/** A demon holding cover with no hostile known looks out across the cover, the side threats come from. */
function watching(ctx: BrainCtx): Vec3 | null {
  const id = ctx.orders.goal?.cover;
  const p = id == null ? undefined : ctx.cover.points.find((q) => q.id === id);
  if (!p || len(sub(ground(p.at), ground(ctx.body.pos))) > GOAL_RADIUS * 2) return null;
  return [p.at[0] - Math.sin(p.out) * WATCH, p.at[1] + 1.5, p.at[2] - Math.cos(p.out) * WATCH];
}

function movementOptions(def: CategoryDef<string>, ctx: BrainCtx, t: Known | null): Option[] {
  const sp = speeds(def);
  const me = ground(ctx.body.pos);
  const goal = ctx.orders.goal;
  const out: Option[] = [{ name: 'idle', score: 0.05, move: STILL }];
  const toGoal = goal ? sub(goal.at, me) : null;
  const atGoal = toGoal !== null && len(toGoal) <= GOAL_RADIUS;

  const point = goal?.cover != null && ctx.orders.role !== 'flank' ? ctx.cover.points.find((p) => p.id === goal.cover) ?? null : null;
  if (goal && point) {
    const peek = peeking(def, ctx);
    const toward = t ? ground(t.pos) : goal.at;
    const stands = point.height === 'high' && peek ? point.edges.map((e) => ground(e.at)) : [];
    const stand = stands.sort((a, b) => len(sub(a, toward)) - len(sub(b, toward)))[0] ?? null;
    const go = sub(stand ?? goal.at, me);
    if (len(go) > (stand ? PEEK_RADIUS : GOAL_RADIUS)) out.push({ name: 'takeCover', score: 1.2, move: { dir: unit(go), speed: sp.run, stance: 'stand' } });
    else out.push({ name: 'holdCover', score: 1.1, move: { ...STILL, stance: point.height === 'low' && !peek ? 'crouch' : 'stand' } });
  } else if (goal && !atGoal) {
    const role = ctx.orders.role;
    const score = role === 'flank' ? 2 : role === 'hold' || role === 'suppress' ? 1.2 : 0.6;
    const heading = role === 'flank' && t ? wide(me, goal.at, ground(t.pos)) : unit(toGoal!);
    out.push({ name: role === 'flank' ? 'flank' : goal.cover === null ? 'search' : 'takeCover', score, move: { dir: heading, speed: role === 'flank' ? sp.sprint : sp.run, stance: role === 'flank' ? 'sprint' : 'stand' } });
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

/** `holding` is set whenever the demon has somewhere to look: the act turns a body to its aim in locomotion only while held. */
export function decideFoe(def: CategoryDef<string>, ctx: BrainCtx): Intent<string> {
  if (ctx.vitals.state.kind === 'dead') return { move: STILL, aim: null, want: null, holding: false, target: null };
  const t = ctx.percept.hostiles[0] ?? null;
  const lastDir = ctx.last?.move.dir ?? [0, 0];
  const moves = movementOptions(def, ctx, t).map((o) => ({ ...o, score: o.score + MOMENTUM * Math.max(0, dot(o.move.dir, lastDir)) }));
  const move = moves.reduce((a, b) => (b.score > a.score ? b : a)).move;
  if (!t) {
    const watch = watching(ctx);
    return { move, aim: watch, want: null, holding: watch !== null, target: null };
  }

  const d = len(sub(ground(t.pos), ground(ctx.body.pos)));
  let want: string | null = null, best = ATTACK_FLOOR;
  for (const a of def.attacks) {
    if (!free(def, ctx)) continue;
    const s = scoreAttack(def, a, ctx, t, d);
    if (s > best) { best = s; want = a.id; }
  }
  const looking = want !== null || move.stance !== 'sprint';
  return { move, aim: looking ? [t.pos[0], t.pos[1] + CHEST, t.pos[2]] : null, want, holding: looking, target: t.id };
}
