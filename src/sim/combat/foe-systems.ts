import type { Seconds, Vec2 } from '../math';
import type { Stance } from '../anim/motion';
import type { ActorId, Body, Faction, Orders, Percept, Vitals } from './actor';
import { encounterEvents, restartEncounter, stepEncounter, type EncounterDef, type EncounterOut, type EncounterState } from './encounter';
import type { ActState, Kit, MoveRef } from './moves';
import { perceive, type Blow } from './perceive';
import { shapeReach } from './foe';
import { windowSpan } from './moves';
import type { Projectile, Ward } from './resolve';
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
  /**
   * Every actor in the roster with last tick's body, vitals and act state; `height` and `stance` are the capsule's now,
   * and `target` the one its last intent named: whom its shots fly at.
   */
  readonly actors: readonly {
    readonly id: ActorId;
    readonly faction: Faction;
    readonly body: Body;
    readonly vitals: Vitals;
    readonly act: ActState<string>;
    readonly kit: Kit<string>;
    readonly height: number;
    readonly stance: Stance;
    readonly target: ActorId | null;
  }[];
  readonly projectiles: readonly Projectile[];
  /** Attacks that started last tick. */
  readonly started: readonly MoveRef[];
  readonly space: CombatSpace;
  readonly percepts: ReadonlyMap<ActorId, Percept>;
  readonly squad: SquadState;
  readonly encounter: { readonly def: EncounterDef; readonly state: EncounterState } | null;
  /** The hero died for good this tick (his last stand ran out): the encounter rewinds to its checkpoint. */
  readonly heroDied: boolean;
  /** The rekhas standing, each round its brother. */
  readonly wards: readonly Ward[];
  /** Last tick's hits, parries and ward strikes by a brother on a demon. */
  readonly struck: readonly { readonly by: ActorId; readonly to: ActorId }[];
}

export interface FoesOut {
  readonly encounter: EncounterOut | null;
  readonly percepts: ReadonlyMap<ActorId, Percept>;
  readonly squad: SquadState;
  readonly orders: ReadonlyMap<ActorId, Orders>;
  /** This tick's wave, checkpoint, role and flank events. */
  readonly events: readonly WorldEvent[];
}

/**
 * Each actor's next hit still to come on either track: what perception shows a demon as a blow coming at it. A shot
 * (a missile hit) is aimed at its user's target alone, from the start of its draw; a melee hit at whoever is in reach.
 */
function blowsOf(actors: FoesIn['actors']): Blow[] {
  const out: Blow[] = [];
  for (const a of actors) {
    for (const r of [a.act.body, a.act.upper]) {
      const d = r === null ? undefined : a.kit.moves[r.move];
      if (r === null || d === undefined) continue;
      const lunge = d.drive?.kind === 'lunge' ? d.drive.distance : 0;
      let next: Blow | null = null;
      for (const h of d.hits ?? []) {
        const shot = h.shape.kind === 'missile';
        if (shot && a.target === null) continue;
        const live = windowSpan(d.phases, h.live)[0] - r.t;
        if (live < -1e-6 || (next !== null && live >= next.live)) continue;
        next = { ref: { actor: a.id, move: r.move, instance: r.instance }, at: a.body.pos, facing: a.body.facing, reach: lunge + shapeReach(h.shape), live: Math.max(0, live), target: shot ? a.target : null };
      }
      if (next !== null) out.push(next);
    }
  }
  return out;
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
  const brothers = i.actors.filter((a) => a.faction === heroActor?.faction);
  const isUp = (a: FoesIn['actors'][number]) => a.vitals.state.kind !== 'down' && a.vitals.state.kind !== 'dead';
  const dead = i.actors.filter((a) => a.vitals.state.kind === 'dead').map((a) => a.id);
  const at = (a: FoesIn['actors'][number]): Vec2 => [a.body.pos[0], a.body.pos[2]];
  const encounter = i.encounter === null ? null : i.heroDied ? restartEncounter(i.encounter.def, i.encounter.state, i.time) : stepEncounter(i.encounter.def, i.encounter.state, i.time, brothers.filter(isUp).map(at), dead);

  const living = i.actors.filter((a) => a.vitals.state.kind !== 'dead');
  const percepts = perceive({
    time: i.time,
    actors: living.map((a) => ({ id: a.id, faction: a.faction, body: a.body, senses: a.kit.senses, height: a.height, stance: a.stance })),
    last: i.percepts,
    projectiles: i.projectiles,
    started: i.started,
    blows: blowsOf(i.actors),
    space: i.space,
    tick: i.tick,
  });

  const squad: DirectIn['squad'] = living.filter((a) => a.id !== i.hero && a.faction !== heroActor?.faction).map((a) => {
    const asking = running(a);
    const held = i.squad.leases.filter((l) => l.holder === a.id && l.instance !== asking?.instance).map((l) => l.instance);
    const tokens = Object.values(a.kit.moves).map((m) => m.token);
    return { id: a.id, pos: [a.body.pos[0], a.body.pos[2]], percept: percepts.get(a.id)!, melee: tokens.includes('melee'), ranged: tokens.includes('ranged'), asking, done: held };
  });
  const heroes = brothers.map((b) => {
    const w = i.wards.find((x) => x.around === b.id);
    return { id: b.id, pos: at(b), facing: b.body.facing, speed: Math.hypot(b.body.vel[0], b.body.vel[2]), controlled: b.id === i.hero, up: isUp(b), ward: w === undefined ? null : { at: w.at, radius: w.radius } };
  });
  const next = direct(i.squad, { time: i.time, heroes, squad, struck: i.struck });

  return {
    encounter,
    percepts,
    squad: next,
    orders: ordersOf(next),
    events: [...(encounter ? encounterEvents(encounter.state) : []), ...squadEvents(next)],
  };
}
