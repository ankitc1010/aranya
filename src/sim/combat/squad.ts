import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { ActorId, Orders, Percept } from './actor';
import type { WorldEvent } from './world';

/**
 *   role      what its brain scores up                         given when
 *   pressure  close in, melee attacks, keep the hero moving    the nearest melee-capable demons, up to the melee tokens
 *   flank     reach `goal`, a point beside or behind the hero  the hero has been pinned longer than SQUAD.flankAfter
 *   hold      keep its spacing band and move, no goal          ranged demons not flanking
 *   free      its own utility, no token                        the hero, and a squad of one
 *
 * The hero is pinned while he stands nearly still or a melee-capable demon is on him.
 *
 * Tokens are leased per attack instance and come back when that instance ends or after its lease. Granting is
 * idempotent: asking again for the same instance returns the same lease.
 */

export type Role = 'pressure' | 'flank' | 'hold' | 'free';
export type TokenKind = 'melee' | 'ranged';

export interface SquadTuning {
  /** At most this many demons may hold each token at once. */
  readonly tokens: { readonly [K in TokenKind]: number };
  readonly lease: Seconds;
  /** Roles are recomputed this often. */
  readonly beat: Seconds;
  /** The hero pinned this long sends a flanker. */
  readonly flankAfter: Seconds;
}

export const SQUAD: SquadTuning = { tokens: { melee: 2, ranged: 2 }, lease: 2.5, beat: 0.75, flankAfter: 3 };

export interface Lease {
  readonly kind: TokenKind;
  readonly holder: ActorId;
  /** The brother the leased attack is for. */
  readonly target: ActorId;
  readonly instance: number;
  readonly until: Seconds;
}

interface Flank {
  readonly actor: ActorId;
  readonly goal: { readonly at: Vec2 };
}

export type SquadEvent = Extract<WorldEvent, { readonly kind: 'role' | 'flank' }>;

interface SquadFields {
  readonly leases: readonly Lease[];
  readonly roles: ReadonlyMap<ActorId, Orders>;
  readonly nextBeat: Seconds;
  readonly pinnedSince: Seconds | null;
  readonly flanks: readonly Flank[];
  readonly events: readonly SquadEvent[];
}

export type SquadState = SquadFields & { readonly __squad: unique symbol };

export interface DirectIn {
  readonly time: Seconds;
  /** The brothers. `speed` is ground speed, m/s; `ward` is the rekha round him, if one stands. */
  readonly heroes: readonly HeroIn[];
  readonly squad: readonly { readonly id: ActorId; readonly pos: Vec2; readonly percept: Percept; readonly melee: boolean; readonly ranged: boolean; readonly asking: { readonly kind: TokenKind; readonly instance: number } | null; readonly done: readonly number[] }[];
  /** This tick's hits, parries and ward strikes by a brother on a demon: they give the brother its aggro. */
  readonly struck: readonly { readonly by: ActorId; readonly to: ActorId }[];
}

export interface HeroIn {
  readonly id: ActorId;
  readonly pos: Vec2;
  readonly facing: Radians;
  readonly speed: number;
  readonly controlled: boolean;
  readonly up: boolean;
  readonly ward: { readonly at: Vec2; readonly radius: number } | null;
}

type Member = DirectIn['squad'][number];
/** The director's input with the controlled brother picked out. */
type Directed = DirectIn & { readonly hero: HeroIn };

const FLANK_NEAR = { melee: 3.5, ranged: 8 } as const;
/** Flank points sit at the hero's facing plus these: his right, behind him, his left. */
const FLANK_ANGLES: readonly Radians[] = [Math.PI / 2, Math.PI, -Math.PI / 2];
/** The hero is pinned under this ground speed, m/s, or with a melee-capable demon this close. */
const PINNED_SPEED = 1;
const ENGAGED = 3.5;
const TWO_FLANKERS = 5;
const ROLE_HYSTERESIS = 2.5;

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ground = (p: Vec3): Vec2 => [p[0], p[2]];

export function ordersOf(s: SquadState): ReadonlyMap<ActorId, Orders> {
  return s.roles;
}

export function squadEvents(s: SquadState): readonly SquadEvent[] {
  return s.events;
}

export function initSquad(): SquadState {
  const s: SquadFields = { leases: [], roles: new Map(), nextBeat: 0, pinnedSince: null, flanks: [], events: [] };
  return s as SquadState;
}

export function direct(s: SquadState, input: DirectIn): SquadState {
  const hero = input.heroes.find((h) => h.controlled);
  if (hero === undefined) throw new Error('direct: no controlled brother');
  if (input.heroes.length > 1) throw new Error('not implemented: X2 two brothers in the director');
  const i: Directed = { ...input, hero };
  const pinned = i.hero.speed < PINNED_SPEED || i.squad.some((m) => m.melee && dist(m.pos, i.hero.pos) <= ENGAGED);
  const pinnedSince = !pinned ? null : s.pinnedSince ?? i.time;
  const leases = settleLeases(s.leases, i);

  const beat = i.time >= s.nextBeat;
  const kept = beat ? null : s.roles;
  const assigned = kept ? null : assignRoles(s, i, pinnedSince);
  const flanks = assigned ? assigned.flanks : s.flanks.filter((f) => pinnedSince !== null && i.squad.some((m) => m.id === f.actor));

  const roles = new Map<ActorId, Orders>();
  for (const m of i.squad) {
    const was = (assigned?.roles ?? kept!).get(m.id);
    roles.set(m.id, { role: was?.role ?? 'free', goal: was?.goal ?? null, tokens: [], target: null });
  }
  const granted = grantTokens(roles, leases, i);
  for (const [who, o] of roles) roles.set(who, { ...o, tokens: granted.get(who) ?? [] });

  const events: SquadEvent[] = [];
  if (assigned) {
    for (const [who, o] of roles) if (s.roles.get(who)?.role !== o.role) events.push({ kind: 'role', actor: who, role: o.role });
    for (const f of flanks) if (!s.flanks.some((g) => g.actor === f.actor)) events.push({ kind: 'flank', actor: f.actor, at: f.goal.at });
  }

  const next: SquadFields = {
    leases,
    roles,
    nextBeat: beat ? i.time + SQUAD.beat : s.nextBeat,
    pinnedSince,
    flanks,
    events,
  };
  return next as SquadState;
}

function settleLeases(prev: readonly Lease[], i: Directed): readonly Lease[] {
  const members = new Map(i.squad.map((m) => [m.id, m]));
  const live = prev.filter((l) => l.until > i.time && members.has(l.holder) && !members.get(l.holder)!.done.includes(l.instance));
  const out = [...live];
  for (const m of i.squad) {
    const ask = m.asking;
    if (!ask || m.done.includes(ask.instance)) continue;
    if (out.some((l) => l.holder === m.id && l.instance === ask.instance)) continue;
    const held = out.filter((l) => l.kind === ask.kind);
    if (held.some((l) => l.holder === m.id)) continue;
    if (held.length < SQUAD.tokens[ask.kind]) out.push({ kind: ask.kind, holder: m.id, target: i.hero.id, instance: ask.instance, until: i.time + SQUAD.lease });
  }
  return out;
}

function grantTokens(roles: ReadonlyMap<ActorId, Orders>, leases: readonly Lease[], i: Directed): ReadonlyMap<ActorId, readonly TokenKind[]> {
  const out = new Map<ActorId, TokenKind[]>();
  const give = (who: ActorId, k: TokenKind) => out.set(who, [...(out.get(who) ?? []), k]);
  const PRIORITY: { readonly [K in TokenKind]: readonly Role[] } = {
    melee: ['pressure', 'flank', 'free', 'hold'],
    ranged: ['hold', 'flank', 'free', 'pressure'],
  };
  for (const kind of ['melee', 'ranged'] as const) {
    const holders = new Set(leases.filter((l) => l.kind === kind).map((l) => l.holder));
    for (const who of holders) give(who, kind);
    const able = i.squad.filter((m) => (kind === 'melee' ? m.melee : m.ranged) && !holders.has(m.id));
    const rank = (m: Member) => PRIORITY[kind].indexOf(roles.get(m.id)?.role ?? 'free');
    able.sort((a, b) => rank(a) - rank(b) || dist(a.pos, i.hero.pos) - dist(b.pos, i.hero.pos) || a.id - b.id);
    for (const m of able.slice(0, Math.max(0, SQUAD.tokens[kind] - holders.size))) give(m.id, kind);
  }
  return out;
}

function assignRoles(s: SquadState, i: Directed, since: Seconds | null): { readonly roles: ReadonlyMap<ActorId, Orders>; readonly flanks: readonly Flank[] } {
  const roles = new Map<ActorId, Orders>();
  const left = new Set(i.squad.map((m) => m.id));
  const set = (m: Member, role: Role, goal: Orders['goal'] = null) => { roles.set(m.id, { role, tokens: [], goal, target: null }); left.delete(m.id); };
  const byHero = (a: Member, b: Member) => dist(a.pos, i.hero.pos) - dist(b.pos, i.hero.pos) || a.id - b.id;
  const free = () => i.squad.filter((m) => left.has(m.id));
  const knows = (m: Member) => m.percept.hostiles.some((k) => k.id === i.hero.id);
  const sighting = freshest(i);

  if (i.squad.length === 1) {
    set(i.squad[0]!, 'free');
    return { roles, flanks: [] };
  }

  const goals: Flank[] = [];
  if (since !== null && i.time - since >= SQUAD.flankAfter) {
    const onHim = i.squad.filter((m) => m.melee).sort(byHero)[0];
    const eligible = i.squad.filter((m) => m !== onHim);
    const taken = new Set<number>();
    const place = (m: Member) => {
      const spot = nearestSpot(m, i, taken);
      taken.add(spot.index);
      goals.push({ actor: m.id, goal: { at: spot.at } });
    };
    const want = i.squad.length >= TWO_FLANKERS ? 2 : 1;
    for (const f of s.flanks) {
      const m = eligible.find((q) => q.id === f.actor);
      if (m && goals.length < want) place(m);
    }
    while (goals.length < want) {
      const pool = eligible.filter((m) => !goals.some((g) => g.actor === m.id));
      if (pool.length === 0) break;
      const pick = pool.map((m) => ({ m, spot: nearestSpot(m, i, taken) })).sort((a, b) => dist(a.m.pos, a.spot.at) - dist(b.m.pos, b.spot.at) || a.m.id - b.m.id)[0]!;
      place(pick.m);
    }
    for (const g of goals) set(i.squad.find((m) => m.id === g.actor)!, 'flank', g.goal);
  }

  const near = (m: Member) => dist(m.pos, i.hero.pos) - (s.roles.get(m.id)?.role === 'pressure' ? ROLE_HYSTERESIS : 0);
  for (const m of free().filter((m) => m.melee).sort((a, b) => Number(a.ranged) - Number(b.ranged) || near(a) - near(b) || a.id - b.id).slice(0, SQUAD.tokens.melee)) set(m, 'pressure');

  for (const m of free().filter((m) => m.ranged)) set(m, 'hold');
  for (const m of free()) set(m, 'free');
  if (sighting) for (const [who, o] of roles) if (o.goal === null && !knows(i.squad.find((m) => m.id === who)!)) roles.set(who, { ...o, goal: { at: sighting } });
  return { roles, flanks: goals };
}

function freshest(i: Directed): Vec2 | null {
  let best: { at: Vec2; seen: Seconds } | null = null;
  for (const m of i.squad) {
    const k = m.percept.hostiles.find((h) => h.id === i.hero.id);
    if (k && (best === null || k.seen < best.seen)) best = { at: ground(k.pos), seen: k.seen };
  }
  return best?.at ?? null;
}

/** The point beside or behind the hero nearest `m` that another flanker has not taken. A melee-only demon goes close, the rest stand off. */
function nearestSpot(m: Member, i: Directed, taken: ReadonlySet<number>): { readonly index: number; readonly at: Vec2 } {
  const range = m.melee && !m.ranged ? FLANK_NEAR.melee : FLANK_NEAR.ranged;
  const spots = FLANK_ANGLES.map((a, index) => {
    const yaw = i.hero.facing + a;
    return { index, at: [i.hero.pos[0] + Math.sin(yaw) * range, i.hero.pos[1] + Math.cos(yaw) * range] as Vec2 };
  }).filter((p) => !taken.has(p.index));
  return spots.sort((a, b) => dist(m.pos, a.at) - dist(m.pos, b.at) || a.index - b.index)[0]!;
}
