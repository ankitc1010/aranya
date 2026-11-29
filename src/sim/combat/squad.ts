import type { Seconds, Vec2 } from '../math';
import type { ActorId, Orders, Percept } from './actor';
import type { CoverId, CoverMap, CoverPoint } from './cover';

/**
 *   role      what its brain scores up                         given when
 *   pressure  close in, melee attacks, keep the hero moving    the nearest melee-capable demons, up to the melee tokens
 *   suppress  ranged fire at the hero's cover edge             the hero is in cover; one ranged demon with sight of it
 *   flank     reach `goal`, a point that sees past the cover   the hero has stayed in cover longer than SQUAD.flankAfter
 *   hold      take cover, fire when the hero is exposed        ranged demons not suppressing
 *   free      its own utility, no token                        the hero, and a squad of one
 *
 * Tokens are leased per attack instance and come back when that instance ends or after its lease. Granting is
 * idempotent: asking again for the same instance returns the same lease.
 */

export type Role = 'pressure' | 'suppress' | 'flank' | 'hold' | 'free';
export type TokenKind = 'melee' | 'ranged';

export interface SquadTuning {
  /** At most this many demons may hold each token at once. */
  readonly tokens: { readonly [K in TokenKind]: number };
  readonly lease: Seconds;
  /** Roles are recomputed this often. */
  readonly beat: Seconds;
  /** The hero in cover this long sends a flanker. */
  readonly flankAfter: Seconds;
}

export const SQUAD: SquadTuning = { tokens: { melee: 2, ranged: 2 }, lease: 2.5, beat: 0.75, flankAfter: 3 };

export interface Lease {
  readonly kind: TokenKind;
  readonly holder: ActorId;
  /** The attack instance it was granted for. */
  readonly instance: number;
  readonly until: Seconds;
}

interface SquadFields {
  readonly leases: readonly Lease[];
  readonly roles: ReadonlyMap<ActorId, Orders>;
  readonly nextBeat: Seconds;
  /** World time the hero entered his current cover, or null when out of cover. */
  readonly heroCoveredSince: Seconds | null;
}

export type SquadState = SquadFields & { readonly __squad: unique symbol };

export interface DirectIn {
  readonly time: Seconds;
  readonly hero: { readonly id: ActorId; readonly pos: Vec2; readonly covered: boolean };
  readonly squad: readonly { readonly id: ActorId; readonly pos: Vec2; readonly percept: Percept; readonly melee: boolean; readonly ranged: boolean; readonly asking: { readonly kind: TokenKind; readonly instance: number } | null; readonly done: readonly number[] }[];
  readonly cover: CoverMap;
}

export function direct(s: SquadState, i: DirectIn): SquadState {
  throw new Error('not implemented: F1');
}

export function initSquad(): SquadState {
  const s: SquadFields = { leases: [], roles: new Map(), nextBeat: 0, heroCoveredSince: null };
  return s as SquadState;
}

/** Points that see past `point`'s obstacle to whoever stands in it, at least `minDist` from it: where a flanker goes. */
export function flankPoints(map: CoverMap, point: CoverId, minDist: number): readonly CoverPoint[] {
  throw new Error('not implemented: F1');
}
