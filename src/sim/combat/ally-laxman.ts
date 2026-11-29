import { MOVE } from '../move';
import type { Seconds, Vec2, Vec3 } from '../math';
import type { ActorId, AllyBrainCtx, Brain, FoeView, Intent } from './actor';
import type { LaxmanMove } from './hero-laxman';
import { BEAT, SETTLE, chestOf, dirTo, flat, roll } from './brothers';


/**
 * Laxman as the brother the player is not playing (DESIGN_LAXMAN section 4): he stands between Ram and the demons,
 * runs out to meet a melee demon that is after Ram, fights it, and answers every attack aimed at him with a parry, a
 * block or an evade. Target and station are chosen on the beat and kept; the guard and the evade run every tick.
 */

const STAND: readonly [near: number, far: number] = [2.5, 4.5];
const STAND_AT = 3.5;
const LEASH = 10;
const INTERCEPT_WITHIN = 8;
const INTERCEPT_GAP = 1.4;
const SELF_WITHIN = 4;
const NEAREST_WITHIN = 10;
const STRIKE_REACH = 2.4;
const FIGHT_GAP = 1.5;
const PAUSE: Seconds = 0.35;
const CHARGE_FOR: Seconds = 0.3;
const HEAVY_REACH = 3.5;
const SWARM = { within: 6, count: 2 } as const;
const LUNGE_BAND: readonly [near: number, far: number] = [5, 9];
const FINISH_WITHIN = 2;
const PARRY_CHANCE = 0.6;
const PARRY_AT: Seconds = 0.16;
const BLOCK_AT: Seconds = 0.4;
const HOLD_AFTER: Seconds = 0.1;
const EVADE_CHANCE = 0.75;
const EVADE_AT: Seconds = 0.2;
const GUARD_WALK = 1.8;
const EVADE_ROOM = 3.4;
/** A strike's windup and active run 0.2 s before its recovery opens the guard 30% in: about this long. */
const HOLD_FOR: Seconds = 0.45;
/** A demon standing still is ordered by distance, as if it closed at this speed. */
const MIN_CLOSING = 2;
/** The heavy is for the brute, whose poise a light chain does not break. */
const BRUTE = 'rk_brute';

const PARRY = 1, EVADE = 2, SIDE = 3;

type Plan = { readonly kind: 'intercept' | 'fight'; readonly id: ActorId } | null;
interface Act {
  readonly want: LaxmanMove | null;
  /** The demon the move is for, when it is not the planned one. */
  readonly at?: FoeView;
  readonly holding?: boolean;
}

export function createAllyLaxman(): Extract<Brain<LaxmanMove>, { kind: 'ally' }> {
  let lastSince = Infinity;
  let beatAt: Seconds | null = null;
  let plan: Plan = null;
  let station: Vec3 | null = null;
  let chains = 0;
  let pauseUntil: Seconds = -Infinity;
  let striking = false;
  let holdUntil: Seconds = -Infinity;
  /** Attack instances decided (pass or fail) and acted on. */
  const verdicts = new Map<number, boolean>();
  const acted = new Set<number>();

  const reset = () => {
    beatAt = null;
    plan = null;
    station = null;
    chains = 0;
    pauseUntil = -Infinity;
    striking = false;
    holdUntil = -Infinity;
    verdicts.clear();
    acted.clear();
  };

  return {
    kind: 'ally',
    decide(ctx: AllyBrainCtx): Intent<LaxmanMove> {
      if (ctx.since < lastSince) reset();
      lastSince = ctx.since;
      const me = ctx.body.pos;
      const ram = ctx.brother.body.pos;
      const idle: Intent<LaxmanMove> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: null };
      if (ctx.vitals.state.kind !== 'up') return idle;

      const byId = new Map(ctx.foes.map((f) => [f.id, f] as const));
      if (beatAt === null || ctx.time - beatAt >= BEAT - 1e-6 || (plan !== null && !byId.has(plan.id))) {
        beatAt = ctx.time;
        plan = choose(ctx);
        station = standAt(ctx);
      }
      const foe = plan === null ? undefined : byId.get(plan.id);
      const quiet = ctx.since < SETTLE;
      const upper = ctx.act.upper?.move ?? null;
      const run = ctx.act.body?.move ?? null;
      const ready = (m: LaxmanMove) => (ctx.act.ready[m] ?? -Infinity) <= ctx.time;

      // The chain: a strike running marks it begun, and its end starts the pause.
      const strike = run !== null && /^strike[1-4]$/.test(run) ? Number(run.slice(6)) : 0;
      if (strike > 0) striking = true;
      else if (striking) {
        striking = false;
        chains++;
        pauseUntil = ctx.time + PAUSE;
      }

      // Defence, every tick.
      let act: Act = { want: null };
      let evadeDir: Vec2 | null = null;
      let guardFoe: FoeView | null = null;
      for (const f of ctx.foes) {
        const a = f.attack;
        if (a === null || a.target !== ctx.self) continue;
        const ep = a.instance;
        let pass = verdicts.get(ep);
        if (a.guard === 'parry') {
          if (pass === undefined) verdicts.set(ep, (pass = roll(ctx.seed, ctx.self, ep, PARRY) < PARRY_CHANCE));
          if (!acted.has(ep) && !quiet && a.liveIn <= (pass ? PARRY_AT : BLOCK_AT)) {
            acted.add(ep);
            if (upper !== 'guard' && upper !== 'block') act = { want: ready('guard') ? 'guard' : 'block' };
          }
          if (acted.has(ep)) {
            holdUntil = Math.max(holdUntil, ctx.time + a.doneIn + HOLD_AFTER);
            guardFoe = f;
          }
        } else {
          if (pass === undefined) verdicts.set(ep, (pass = roll(ctx.seed, ctx.self, ep, EVADE) < EVADE_CHANCE));
          if (pass && !acted.has(ep) && !quiet && a.liveIn <= EVADE_AT && ready('evade')) {
            acted.add(ep);
            act = { want: 'evade', at: f };
            evadeDir = across(ctx, f, ep);
          }
        }
      }
      const guarding = !quiet && holdUntil > ctx.time && act.want !== 'evade';
      if (!guarding) holdUntil = -Infinity;

      // Offence.
      const riposteAt = ctx.parried === null ? undefined : byId.get(ctx.parried);
      let charging = false;
      if (act.want === null && !quiet) {
        if (ctx.parried !== null) act = { want: 'riposte', ...(riposteAt === undefined ? {} : { at: riposteAt }) };
        else if (!guarding) {
          act = fight(ctx, foe, run, strike, ready);
          charging = act.holding === true;
        }
      }
      if (act.want === 'riposte') holdUntil = -Infinity;
      if (quiet) act = { want: null };

      // Where he goes.
      const goalFoe = act.at ?? foe;
      let dir: Vec2 = [0, 0];
      let speed = 0;
      const goal = goalOf(ctx, plan, foe, station);
      const gap = flat(me, goal);
      if (gap > 0.4 && !charging) [dir, speed] = [dirTo(me, goal), gap > 3 ? MOVE.run : MOVE.walk];
      if (flat(me, ram) > LEASH) [dir, speed] = [dirTo(me, ram), MOVE.run];
      if (evadeDir !== null) [dir, speed] = [evadeDir, MOVE.run];
      else if (act.at !== undefined && act.want !== null) [dir, speed] = [dirTo(me, act.at.pos), MOVE.run];
      if (guarding || upper === 'guard' || upper === 'block') speed = Math.min(speed, GUARD_WALK);
      const aimAt = guardFoe ?? goalFoe;
      return {
        move: { dir, speed, stance: 'stand' },
        aim: aimAt === undefined ? null : chestOf(aimAt.pos),
        want: act.want,
        holding: guarding || (charging && !quiet),
        target: aimAt?.id ?? null,
      };
    },
  };

  /** What he does with a free hand: the rekha, the lunge, a finisher, the heavy on a brute's recovery, the chain. */
  function fight(ctx: AllyBrainCtx, foe: FoeView | undefined, run: string | null, strike: number, ready: (m: LaxmanMove) => boolean): Act {
    const me = ctx.body.pos;
    const ram = ctx.brother.body.pos;
    if (run === 'charge') {
      const t = ctx.act.body?.t ?? 0;
      return t < CHARGE_FOR ? { want: null, holding: true } : { want: 'heavy' };
    }
    const meleeAtRam = ctx.foes.filter((f) => f.melee && flat(f.pos, ram) <= SWARM.within);
    if (meleeAtRam.length >= SWARM.count && ready('rekha') && !ctx.wards.some((w) => w.owner === ctx.self && w.until > ctx.time)) return { want: 'rekha' };
    if (meleeAtRam.length === 0 && ready('lunge')) {
      const archer = ctx.foes.find((f) => {
        const d = flat(f.pos, ram);
        return f.ranged && f.attack?.target === ctx.brother.id && d >= LUNGE_BAND[0] && d <= LUNGE_BAND[1];
      });
      if (archer !== undefined) return { want: 'lunge', at: archer };
    }
    const broken = ctx.foes.find((f) => f.broken && !f.last && flat(f.pos, me) <= FINISH_WITHIN);
    if (broken !== undefined && ready('finisher')) return { want: 'finisher', at: broken };
    if (foe === undefined || flat(me, foe.pos) > STRIKE_REACH) return { want: null };
    const a = foe.attack;
    const inRecovery = a !== null && foe.file === BRUTE && a.doneIn < 0 && flat(me, foe.pos) <= HEAVY_REACH;
    if (inRecovery && strike > 0) return { want: 'charge', holding: true };
    // A blow aimed at him that lands before a strike would let his guard up again: hold the strike and meet it instead.
    const incoming = ctx.foes.some((f) => f.attack !== null && f.attack.target === ctx.self && f.attack.guard !== 'none' && f.attack.liveIn > 0 && f.attack.liveIn <= HOLD_FOR);
    if (incoming) return { want: null };
    if (strike === 0) return ctx.time < pauseUntil ? { want: null } : { want: 'strike1' };
    if (strike === 1) return { want: 'strike2' };
    if (strike === 2) return { want: 'strike3' };
    return { want: strike === 3 && chains % 2 === 1 ? 'strike4' : null };
  }
}

/** The beat's target: the demon soonest to reach Ram, else one on him, else the one nearest Ram. */
function choose(ctx: AllyBrainCtx): Plan {
  const me = ctx.body.pos;
  const ram = ctx.brother.body.pos;
  let best: FoeView | null = null;
  let bestEta = Infinity;
  for (const f of ctx.foes) {
    if (!f.melee || f.target !== ctx.brother.id || flat(f.pos, ram) > INTERCEPT_WITHIN) continue;
    const to = dirTo(f.pos, ram);
    const eta = flat(f.pos, ram) / Math.max(MIN_CLOSING, f.vel[0] * to[0] + f.vel[2] * to[1]);
    if (eta < bestEta) [best, bestEta] = [f, eta];
  }
  if (best !== null) return { kind: 'intercept', id: best.id };
  const pick = (within: (f: FoeView) => boolean, from: Vec3): FoeView | null => {
    let out: FoeView | null = null;
    let d = Infinity;
    for (const f of ctx.foes) {
      const x = flat(f.pos, from);
      if (within(f) && x < d) [out, d] = [f, x];
    }
    return out;
  };
  const mine = pick((f) => f.target === ctx.self && flat(f.pos, me) <= SELF_WITHIN, me);
  if (mine !== null) return { kind: 'fight', id: mine.id };
  const near = pick((f) => flat(f.pos, ram) <= NEAREST_WITHIN, ram);
  return near === null ? null : { kind: 'fight', id: near.id };
}

/** Where he waits with nothing to fight: kept while he is already in the band on the demons' side of Ram. */
function standAt(ctx: AllyBrainCtx): Vec3 {
  const me = ctx.body.pos;
  const ram = ctx.brother.body.pos;
  let near: FoeView | null = null;
  let d = Infinity;
  for (const f of ctx.foes) {
    const x = flat(f.pos, ram);
    if (x < d) [near, d] = [f, x];
  }
  const mine = dirTo(ram, me);
  const side: Vec2 = near === null ? mine : dirTo(ram, near.pos);
  const from = flat(me, ram);
  const placed = from >= STAND[0] && from <= STAND[1] && (near === null || mine[0] * side[0] + mine[1] * side[1] >= 0.5);
  if (placed) return me;
  const u: Vec2 = side[0] === 0 && side[1] === 0 ? [1, 0] : side;
  return [ram[0] + u[0] * STAND_AT, me[1], ram[2] + u[1] * STAND_AT];
}

function goalOf(ctx: AllyBrainCtx, plan: Plan, foe: FoeView | undefined, station: Vec3 | null): Vec3 {
  const me = ctx.body.pos;
  const ram = ctx.brother.body.pos;
  if (plan === null || foe === undefined) return station ?? me;
  const u = plan.kind === 'intercept' ? dirTo(foe.pos, ram) : dirTo(foe.pos, me);
  const gap = plan.kind === 'intercept' ? INTERCEPT_GAP : FIGHT_GAP;
  const g: Vec3 = [foe.pos[0] + u[0] * gap, me[1], foe.pos[2] + u[1] * gap];
  const out = flat(g, ram);
  if (out <= LEASH) return g;
  const k = dirTo(ram, g);
  return [ram[0] + k[0] * LEASH, me[1], ram[2] + k[1] * LEASH];
}

/** Across an attack: sideways to the line from its attacker, to the side with room, else the rolled one. */
function across(ctx: AllyBrainCtx, f: FoeView, ep: number): Vec2 {
  const along = dirTo(f.pos, ctx.body.pos);
  const left: Vec2 = [-along[1], along[0]];
  const first = roll(ctx.seed, ctx.self, ep, SIDE) < 0.5 ? 1 : -1;
  const chest = chestOf(ctx.body.pos);
  for (const s of [first, -first]) {
    const d: Vec2 = [left[0] * s, left[1] * s];
    if (ctx.space.ray(chest, [chest[0] + d[0] * EVADE_ROOM, chest[1], chest[2] + d[1] * EVADE_ROOM]) === null) return d;
  }
  return [left[0] * first, left[1] * first];
}
