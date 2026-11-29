import type { Vec2 } from '../math';
import type { ActorId, BrainCtx, Percept } from './actor';
import { DODGE_MOVE, type CategoryDef } from './foe';

/**
 * A demon's dodge, decided: it answers the first incoming attack in its percept whose roll passes, while it stands in
 * locomotion with the dodge off cooldown. The roll is a hash of the demon, the attack's instance and a salt, so one
 * attack is rolled once however many ticks it stays a threat, and a replay rolls the same. Perception decides what
 * counts as incoming: an arrow locked on it, any other projectile about to pass within reach, and a hostile's melee
 * hit about to go live with it inside the reach.
 */

export interface Dodge {
  /** Ground direction, unit: across the attack's path, or back from it and a little aside. */
  readonly dir: Vec2;
  /** The attacker, which the dodge keeps facing. */
  readonly from: ActorId;
}

/** Salts, so the roll and the side are independent draws. */
const ROLL = 1, SIDE = 2;
/** A back dodge also goes this far aside, radians. */
const BACK_ASIDE = 0.5;

/** A hash of three integers to [0, 1): splitmix-style mixing, fast and well spread. */
export function chance(actor: number, instance: number, salt: number): number {
  let h = Math.imul(actor ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(instance ^ 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(salt + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function dodgeOf(def: CategoryDef<string>, ctx: BrainCtx): Dodge | null {
  const d = def.dodge;
  if (ctx.vitals.state.kind !== 'up' || ctx.act.body !== null) return null;
  if ((ctx.act.ready[DODGE_MOVE] ?? -Infinity) > ctx.time) return null;
  const threat = ctx.percept.threats.find((t) => chance(ctx.self, t.move.instance, ROLL) < d.chance);
  if (threat === undefined) return null;
  return { dir: wayOf(d.way, ctx, threat), from: threat.from };
}

function wayOf(way: CategoryDef<string>['dodge']['way'], ctx: BrainCtx, t: Percept['threats'][number]): Vec2 {
  const src = ctx.percept.hostiles.find((h) => h.id === t.from)?.pos ?? null;
  const me = ctx.body.pos;
  const fx = Math.sin(ctx.body.facing), fz = Math.cos(ctx.body.facing);
  const dx = src === null ? -fx : me[0] - src[0], dz = src === null ? -fz : me[2] - src[2];
  const l = Math.hypot(dx, dz) || 1;
  const away: Vec2 = [dx / l, dz / l];
  const side = chance(ctx.self, t.move.instance, SIDE) < 0.5 ? 1 : -1;
  if (way === 'across') return [away[1] * side, -away[0] * side];
  const a = BACK_ASIDE * side, c = Math.cos(a), s = Math.sin(a);
  return [away[0] * c - away[1] * s, away[0] * s + away[1] * c];
}
