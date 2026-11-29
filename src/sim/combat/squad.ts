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

/** A brother who struck, parried or warded a demon holds its attention for AGGRO. */
interface Aggro {
  readonly demon: ActorId;
  readonly brother: ActorId;
  readonly until: Seconds;
}

interface SquadFields {
  readonly leases: readonly Lease[];
  readonly roles: ReadonlyMap<ActorId, Orders>;
  /** The brother each demon is after: one writer for who attacks whom. */
  readonly targets: ReadonlyMap<ActorId, ActorId>;
  readonly aggro: readonly Aggro[];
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

/**
 * Two brothers (DESIGN_LAXMAN section 4): per beat each melee-capable demon is paired with a brother who is up, cheapest
 * first and at most MELEE_PER to each, the cost being the distance less AGGRO_PULL toward a brother it has aggro for,
 * less KEEP for its current target, plus WARD_COST when that brother stands inside a rekha the demon is outside. Token
 * caps are per brother.
 */
const AGGRO: Seconds = 4;
const AGGRO_PULL = 6;
const KEEP = 2;
const WARD_COST = 8;
const MELEE_PER = 2;
const ALLY_TOKENS: { readonly [K in TokenKind]: number } = { melee: 2, ranged: 1 };
const ground = (p: Vec3): Vec2 => [p[0], p[2]];

export function ordersOf(s: SquadState): ReadonlyMap<ActorId, Orders> {
  return s.roles;
}

export function squadEvents(s: SquadState): readonly SquadEvent[] {
  return s.events;
}

export function initSquad(): SquadState {
  const s: SquadFields = { leases: [], roles: new Map(), targets: new Map(), aggro: [], nextBeat: 0, pinnedSince: null, flanks: [], events: [] };
  return s as SquadState;
}

export function direct(s: SquadState, input: DirectIn): SquadState {
  const hero = input.heroes.find((h) => h.controlled);
  if (hero === undefined) throw new Error('direct: no controlled brother');
  const i: Directed = { ...input, hero };
  const up = input.heroes.filter((h) => h.up);
  const aggro = [
    ...s.aggro.filter((a) => a.until > i.time && !input.struck.some((x) => x.to === a.demon && x.by === a.brother)),
    ...input.struck.map((x) => ({ demon: x.to, brother: x.by, until: i.time + AGGRO })),
  ];
  const pinned = i.hero.speed < PINNED_SPEED || i.squad.some((m) => m.melee && dist(m.pos, i.hero.pos) <= ENGAGED);
  const pinnedSince = !pinned ? null : s.pinnedSince ?? i.time;

  const beat = i.time >= s.nextBeat;
  const kept = beat ? null : s.roles;
  // One brother: the director as it always was, everyone after him. Two: each demon is paired with a brother.
  const assigned = kept ? null : up.length <= 1 ? { ...assignRoles(s, i, pinnedSince), targets: new Map(i.squad.map((m) => [m.id, (up[0] ?? hero).id] as const)) } : pairBrothers(s, i, up, aggro);
  const flanks = assigned ? assigned.flanks : s.flanks.filter((f) => pinnedSince !== null && i.squad.some((m) => m.id === f.actor));
  // A demon mid token attack keeps its brother until the attack ends; one after a brother who is down looks again.
  const upIds = new Set(up.map((h) => h.id));
  const nearest = (m: Member) => up.reduce<HeroIn | null>((a, b) => (a === null || dist(m.pos, b.pos) < dist(m.pos, a.pos) ? b : a), null);
  const targets = new Map<ActorId, ActorId>();
  for (const m of i.squad) {
    const leased = s.leases.find((l) => l.holder === m.id && l.until > i.time && !m.done.includes(l.instance));
    const t = leased !== undefined && upIds.has(leased.target) ? leased.target : (assigned?.targets ?? s.targets).get(m.id);
    const pick = t !== undefined && upIds.has(t) ? t : nearest(m)?.id;
    if (pick !== undefined) targets.set(m.id, pick);
  }
  const leases = settleLeases(s.leases, i, targets);

  const roles = new Map<ActorId, Orders>();
  for (const m of i.squad) {
    const was = (assigned?.roles ?? kept!).get(m.id);
    roles.set(m.id, { role: was?.role ?? 'free', goal: was?.goal ?? null, tokens: [], target: targets.get(m.id) ?? null });
  }
  const granted = grantTokens(roles, leases, i, targets);
  for (const [who, o] of roles) roles.set(who, { ...o, tokens: granted.get(who) ?? [] });

  const events: SquadEvent[] = [];
  if (assigned) {
    for (const [who, o] of roles) if (s.roles.get(who)?.role !== o.role) events.push({ kind: 'role', actor: who, role: o.role });
    for (const f of flanks) if (!s.flanks.some((g) => g.actor === f.actor)) events.push({ kind: 'flank', actor: f.actor, at: f.goal.at });
  }

  const next: SquadFields = {
    leases,
    roles,
    targets,
    aggro,
    nextBeat: beat ? i.time + SQUAD.beat : s.nextBeat,
    pinnedSince,
    flanks,
    events,
  };
  return next as SquadState;
}

/** A brother's token cap: the controlled brother's are SQUAD.tokens, the other's ALLY_TOKENS. */
function capOf(i: Directed, target: ActorId, kind: TokenKind): number {
  return target === i.hero.id ? SQUAD.tokens[kind] : ALLY_TOKENS[kind];
}

function settleLeases(prev: readonly Lease[], i: Directed, targets: ReadonlyMap<ActorId, ActorId>): readonly Lease[] {
  const members = new Map(i.squad.map((m) => [m.id, m]));
  const live = prev.filter((l) => l.until > i.time && members.has(l.holder) && !members.get(l.holder)!.done.includes(l.instance));
  const out = [...live];
  for (const m of i.squad) {
    const ask = m.asking;
    if (!ask || m.done.includes(ask.instance)) continue;
    if (out.some((l) => l.holder === m.id && l.instance === ask.instance)) continue;
    const target = targets.get(m.id) ?? i.hero.id;
    if (out.some((l) => l.kind === ask.kind && l.holder === m.id)) continue;
    const held = out.filter((l) => l.kind === ask.kind && l.target === target);
    if (held.length < capOf(i, target, ask.kind)) out.push({ kind: ask.kind, holder: m.id, target, instance: ask.instance, until: i.time + SQUAD.lease });
  }
  return out;
}

function grantTokens(roles: ReadonlyMap<ActorId, Orders>, leases: readonly Lease[], i: Directed, targets: ReadonlyMap<ActorId, ActorId>): ReadonlyMap<ActorId, readonly TokenKind[]> {
  const out = new Map<ActorId, TokenKind[]>();
  const give = (who: ActorId, k: TokenKind) => out.set(who, [...(out.get(who) ?? []), k]);
  const PRIORITY: { readonly [K in TokenKind]: readonly Role[] } = {
    melee: ['pressure', 'flank', 'free', 'hold'],
    ranged: ['hold', 'flank', 'free', 'pressure'],
  };
  for (const kind of ['melee', 'ranged'] as const) {
    const holders = new Set(leases.filter((l) => l.kind === kind).map((l) => l.holder));
    for (const who of holders) give(who, kind);
    for (const b of i.heroes) {
      const held = leases.filter((l) => l.kind === kind && l.target === b.id).length;
      const able = i.squad.filter((m) => (kind === 'melee' ? m.melee : m.ranged) && !holders.has(m.id) && targets.get(m.id) === b.id);
      const rank = (m: Member) => PRIORITY[kind].indexOf(roles.get(m.id)?.role ?? 'free');
      able.sort((x, y) => rank(x) - rank(y) || dist(x.pos, b.pos) - dist(y.pos, b.pos) || x.id - y.id);
      for (const m of able.slice(0, Math.max(0, capOf(i, b.id, kind) - held))) give(m.id, kind);
    }
  }
  return out;
}

/**
 * The beat with two brothers up: melee pairs by cost (DESIGN_LAXMAN section 4), the pressure role for the paired, a
 * ranged demon after the brother it has aggro toward else the controlled one, and the rest after the nearer brother.
 * A demon that has lost its brother searches where it last saw him. Nobody flanks while a brother guards the other.
 */
function pairBrothers(s: SquadState, i: Directed, up: readonly HeroIn[], aggro: readonly Aggro[]): { readonly roles: ReadonlyMap<ActorId, Orders>; readonly flanks: readonly Flank[]; readonly targets: ReadonlyMap<ActorId, ActorId> } {
  const roles = new Map<ActorId, Orders>();
  const targets = new Map<ActorId, ActorId>();
  const angry = (m: ActorId, b: ActorId) => aggro.some((a) => a.demon === m && a.brother === b);
  const inside = (w: HeroIn['ward'], p: Vec2) => w !== null && dist(w.at, p) <= w.radius;
  const pairs: { m: Member; b: HeroIn; cost: number }[] = [];
  for (const m of i.squad.filter((x) => x.melee)) {
    for (const b of up) {
      const cost = dist(m.pos, b.pos) - (angry(m.id, b.id) ? AGGRO_PULL : 0) - (s.targets.get(m.id) === b.id ? KEEP : 0) + (inside(b.ward, b.pos) && !inside(b.ward, m.pos) ? WARD_COST : 0);
      pairs.push({ m, b, cost });
    }
  }
  pairs.sort((x, y) => x.cost - y.cost || x.m.id - y.m.id || x.b.id - y.b.id);
  const count = new Map<ActorId, number>();
  for (const p of pairs) {
    if (targets.has(p.m.id) || (count.get(p.b.id) ?? 0) >= MELEE_PER) continue;
    targets.set(p.m.id, p.b.id);
    count.set(p.b.id, (count.get(p.b.id) ?? 0) + 1);
    roles.set(p.m.id, { role: 'pressure', tokens: [], goal: null, target: p.b.id });
  }
  const nearest = (m: Member) => up.reduce((a, b) => (dist(m.pos, b.pos) < dist(m.pos, a.pos) ? b : a));
  for (const m of i.squad) {
    if (targets.has(m.id)) continue;
    const toward = m.ranged && !m.melee ? up.find((b) => angry(m.id, b.id)) ?? up.find((b) => b.controlled) ?? nearest(m) : nearest(m);
    targets.set(m.id, toward.id);
    roles.set(m.id, { role: m.ranged ? 'hold' : 'free', tokens: [], goal: null, target: toward.id });
  }
  for (const m of i.squad) {
    const t = targets.get(m.id)!;
    if (m.percept.hostiles.some((k) => k.id === t)) continue;
    const seen = i.squad.flatMap((x) => x.percept.hostiles.filter((k) => k.id === t)).sort((a, b) => a.seen - b.seen)[0];
    if (seen !== undefined) roles.set(m.id, { ...roles.get(m.id)!, goal: { at: ground(seen.pos) } });
  }
  return { roles, flanks: [], targets };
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
