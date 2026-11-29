import type { Seconds } from '../math';
import type { ActorId, Body, Faction, Percept, Senses } from './actor';
import type { CoverMap } from './cover';
import type { MoveRef } from './moves';
import type { Projectile } from './resolve';
import type { CombatSpace } from './space';

/**
 * Perception: the only writer of percepts. Each actor sees hostiles inside its cone and range with a clear ray from
 * eye to chest, hears shots and impacts inside its hearing radius, and remembers a lost hostile's last known place for
 * `memory` seconds. It runs for demons only: the hero's percept is empty and his targets come from `aimTargets` (aim.ts), P1's.
 *
 * It reads last tick's bodies and this tick's nothing else, so it can run first and every brain sees one consistent
 * world. Rays are capped per tick (RAYS_PER_TICK), round-robin over pairs, because eight demons times one hero is
 * cheap but eight times eight allies later is not.
 */

export interface PerceiveIn {
  readonly time: Seconds;
  readonly actors: readonly { readonly id: ActorId; readonly faction: Faction; readonly body: Body; readonly senses: Senses; readonly height: number }[];
  readonly last: ReadonlyMap<ActorId, Percept>;
  readonly projectiles: readonly Projectile[];
  /** Attacks that started last tick, so a demon can see a shot coming. */
  readonly started: readonly MoveRef[];
  readonly cover: CoverMap;
  readonly space: CombatSpace;
  readonly tick: number;
}

export function perceive(i: PerceiveIn): ReadonlyMap<ActorId, Percept> {
  void i;
  throw new Error('not implemented: F1');
}

export const RAYS_PER_TICK = 16;
