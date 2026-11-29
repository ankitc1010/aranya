import type { Seconds, Vec2 } from '../math';
import type { Stance } from '../anim/motion';
import type { ActorId, Body, Faction, Orders, Percept, Vitals } from './actor';
import type { CoverMap } from './cover';
import { encounterEvents, restartEncounter, stepEncounter, type EncounterDef, type EncounterOut, type EncounterState } from './encounter';
import type { ActState, Kit, MoveRef } from './moves';
import { perceive } from './perceive';
import type { Projectile } from './resolve';
import type { CombatSpace } from './space';
import { direct, ordersOf, squadEvents, type DirectIn, type SquadState, type TokenKind } from './squad';
import type { WorldEvent } from './world';

/**
 * Systems 0 to 2 in one call for the world: encounter, perceive, direct, in that order, each writing only its own table.
 * The world passes last tick's tables and gets this tick's back, so wiring the demons is one call in `createWorld`.
 */
export interface FoesIn {
  readonly time: Seconds;
  readonly tick: number;
  readonly hero: ActorId;
  /** Every actor in the roster with last tick's body, vitals and act state; `height` and `stance` are the capsule's now. */
  readonly actors: readonly {
    readonly id: ActorId;
    readonly faction: Faction;
    readonly body: Body;
    readonly vitals: Vitals;
    readonly act: ActState<string>;
    readonly kit: Kit<string>;
    readonly height: number;
    readonly stance: Stance;
  }[];
  readonly projectiles: readonly Projectile[];
  /** Attacks that started last tick. */
  readonly started: readonly MoveRef[];
  readonly cover: CoverMap;
  readonly space: CombatSpace;
  readonly percepts: ReadonlyMap<ActorId, Percept>;
  readonly squad: SquadState;
  readonly encounter: { readonly def: EncounterDef; readonly state: EncounterState } | null;
  /** The hero died for good this tick (his last stand ran out): the encounter rewinds to its checkpoint. */
  readonly heroDied: boolean;
}

export interface FoesOut {
  readonly encounter: EncounterOut | null;
  readonly percepts: ReadonlyMap<ActorId, Percept>;
  readonly squad: SquadState;
  readonly orders: ReadonlyMap<ActorId, Orders>;
  /** This tick's wave, checkpoint, role and flank events. */
  readonly events: readonly WorldEvent[];
}

function running(a: FoesIn['actors'][number]): { readonly kind: TokenKind; readonly instance: number } | null {
  for (const r of [a.act.body, a.act.upper]) {
    const token = r ? a.kit.moves[r.move]?.token : undefined;
    if (r && token) return { kind: token, instance: r.instance };
  }
  return null;
}

export function stepFoes(i: FoesIn): FoesOut {
  const heroActor = i.actors.find((a) => a.id === i.hero);
  const heroAt: Vec2 = heroActor ? [heroActor.body.pos[0], heroActor.body.pos[2]] : [0, 0];
  const dead = i.actors.filter((a) => a.vitals.state.kind === 'dead').map((a) => a.id);
  const encounter = i.encounter === null ? null : i.heroDied ? restartEncounter(i.encounter.def, i.encounter.state, i.time) : stepEncounter(i.encounter.def, i.encounter.state, i.time, heroAt, dead);

  const living = i.actors.filter((a) => a.vitals.state.kind !== 'dead');
  const percepts = perceive({
    time: i.time,
    actors: living.map((a) => ({ id: a.id, faction: a.faction, body: a.body, senses: a.kit.senses, height: a.height, stance: a.stance })),
    last: i.percepts,
    projectiles: i.projectiles,
    started: i.started,
    cover: i.cover,
    space: i.space,
    tick: i.tick,
  });

  const squad: DirectIn['squad'] = living.filter((a) => a.id !== i.hero && a.faction !== heroActor?.faction).map((a) => {
    const asking = running(a);
    const held = i.squad.leases.filter((l) => l.holder === a.id && l.instance !== asking?.instance).map((l) => l.instance);
    const tokens = Object.values(a.kit.moves).map((m) => m.token);
    return { id: a.id, pos: [a.body.pos[0], a.body.pos[2]], percept: percepts.get(a.id)!, melee: tokens.includes('melee'), ranged: tokens.includes('ranged'), asking, done: held };
  });
  const next = direct(i.squad, { time: i.time, hero: { id: i.hero, pos: heroAt, covered: heroActor?.body.cover != null }, squad, cover: i.cover });

  return {
    encounter,
    percepts,
    squad: next,
    orders: ordersOf(next),
    events: [...(encounter ? encounterEvents(encounter.state) : []), ...squadEvents(next)],
  };
}
