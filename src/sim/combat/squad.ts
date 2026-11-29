import type { Seconds, Vec2, Vec3 } from '../math';
import type { ActorId, Orders, Percept } from './actor';
import type { CoverId, CoverMap, CoverPoint } from './cover';
import type { WorldEvent } from './world';

/**
 *   role      what its brain scores up                         given when
 *   pressure  close in, melee attacks, keep the hero moving    the nearest melee-capable demons, up to the melee tokens
 *   suppress  ranged fire at the hero's cover edge             the hero is in cover; one ranged demon that knows he is there, in front of it first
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

/** The flank in progress: who goes, to where, against which cover. */
interface Flank {
  readonly actor: ActorId;
  readonly against: CoverId;
  readonly goal: { readonly at: Vec2; readonly cover: CoverId | null };
}

export type SquadEvent = Extract<WorldEvent, { readonly kind: 'role' | 'flank' }>;

interface SquadFields {
  readonly leases: readonly Lease[];
  readonly roles: ReadonlyMap<ActorId, Orders>;
  readonly nextBeat: Seconds;
  /** World time the hero entered his current cover, or null when out of cover. */
  readonly heroCoveredSince: Seconds | null;
  readonly heroCover: CoverId | null;
  readonly flanks: readonly Flank[];
  /** The role and flank events of the call that made this state. */
  readonly events: readonly SquadEvent[];
}

export type SquadState = SquadFields & { readonly __squad: unique symbol };

export interface DirectIn {
  readonly time: Seconds;
  readonly hero: { readonly id: ActorId; readonly pos: Vec2; readonly covered: boolean };
  readonly squad: readonly { readonly id: ActorId; readonly pos: Vec2; readonly percept: Percept; readonly melee: boolean; readonly ranged: boolean; readonly asking: { readonly kind: TokenKind; readonly instance: number } | null; readonly done: readonly number[] }[];
  readonly cover: CoverMap;
}

type Member = DirectIn['squad'][number];

/** The hero holds the cover point nearest him within this, metres. */
const HOLDS_COVER = 1.5;
/** A flanker's goal stands at least this far from the hero's cover: inside a melee reach for a blade, at bow range for a bow. */
const FLANK_NEAR = { melee: 3.5, ranged: 8 } as const;
/** With no cover point to flank from, the flanker goes this far out to the side of the hero's cover. */
const FLANK_OUT = 6;
/** A holder looks for cover this far from where it stands. */
const HOLD_RADIUS = 14;
/** Squads this large send two flankers. */
const TWO_FLANKERS = 5;
/** A demon keeps its role against a rival this much nearer the hero, metres, so roles do not flip between beats. */
const STICK = 2.5;

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ground = (p: Vec3): Vec2 => [p[0], p[2]];

/** The orders the director gave each demon, for the world's orders table. */
export function ordersOf(s: SquadState): ReadonlyMap<ActorId, Orders> {
  return s.roles;
}

/** The role changes and flanks this state's `direct` call made, for the frame's events. */
export function squadEvents(s: SquadState): readonly SquadEvent[] {
  return s.events;
}

export function initSquad(): SquadState {
  const s: SquadFields = { leases: [], roles: new Map(), nextBeat: 0, heroCoveredSince: null, heroCover: null, flanks: [], events: [] };
  return s as SquadState;
}

/** The one writer of roles, goals and tokens. Roles change on the beat; tokens every tick. Pure. */
export function direct(s: SquadState, i: DirectIn): SquadState {
  const heroCover = i.hero.covered ? nearestPoint(i.cover, i.hero.pos, HOLDS_COVER) : null;
  const heroCoveredSince = heroCover === null ? null : sameWall(i.cover, heroCover, s.heroCover) && s.heroCoveredSince !== null ? s.heroCoveredSince : i.time;
  const leases = settleLeases(s.leases, i);

  const beat = i.time >= s.nextBeat;
  const kept = beat ? null : s.roles;
  const assigned = kept ? null : assignRoles(s, i, heroCover, heroCoveredSince);
  const flanks = assigned ? assigned.flanks : s.flanks.filter((f) => f.against === heroCover && i.squad.some((m) => m.id === f.actor));

  const roles = new Map<ActorId, Orders>();
  for (const m of i.squad) {
    const was = (assigned?.roles ?? kept!).get(m.id);
    roles.set(m.id, { role: was?.role ?? 'free', goal: was?.goal ?? null, tokens: [] });
  }
  const granted = grantTokens(roles, leases, i);
  for (const [who, o] of roles) roles.set(who, { ...o, tokens: granted.get(who) ?? [] });

  const events: SquadEvent[] = [];
  if (assigned) {
    for (const [who, o] of roles) if (s.roles.get(who)?.role !== o.role) events.push({ kind: 'role', actor: who, role: o.role });
    for (const f of flanks) if (!s.flanks.some((g) => g.actor === f.actor && g.against === f.against)) events.push({ kind: 'flank', actor: f.actor, cover: f.against });
  }

  const next: SquadFields = {
    leases,
    roles,
    nextBeat: beat ? i.time + SQUAD.beat : s.nextBeat,
    heroCoveredSince,
    heroCover,
    flanks,
    events,
  };
  return next as SquadState;
}

/** The same point, or the next one along its wall: moving along a wall is still staying in cover. */
function sameWall(map: CoverMap, a: CoverId, b: CoverId | null): boolean {
  if (b === null) return false;
  return a === b || (map.points.find((p) => p.id === b)?.links.includes(a) ?? false);
}

function nearestPoint(map: CoverMap, at: Vec2, within: number): CoverId | null {
  let best: CoverId | null = null, bestD = within;
  for (const p of map.points) {
    const d = dist(ground(p.at), at);
    if (d <= bestD) { best = p.id; bestD = d; }
  }
  return best;
}

/** Drops leases whose holder is gone, whose instance ended or whose time ran out, then leases each new ask while the cap allows. */
function settleLeases(prev: readonly Lease[], i: DirectIn): readonly Lease[] {
  const members = new Map(i.squad.map((m) => [m.id, m]));
  const live = prev.filter((l) => l.until > i.time && members.has(l.holder) && !members.get(l.holder)!.done.includes(l.instance));
  const out = [...live];
  for (const m of i.squad) {
    const ask = m.asking;
    if (!ask || m.done.includes(ask.instance)) continue;
    if (out.some((l) => l.holder === m.id && l.instance === ask.instance)) continue;
    const held = out.filter((l) => l.kind === ask.kind);
    if (held.some((l) => l.holder === m.id)) continue;
    if (held.length < SQUAD.tokens[ask.kind]) out.push({ kind: ask.kind, holder: m.id, instance: ask.instance, until: i.time + SQUAD.lease });
  }
  return out;
}

/** Who may start a token attack now: lease holders keep theirs, and the free slots go by role, then by distance to the hero. */
function grantTokens(roles: ReadonlyMap<ActorId, Orders>, leases: readonly Lease[], i: DirectIn): ReadonlyMap<ActorId, readonly TokenKind[]> {
  const out = new Map<ActorId, TokenKind[]>();
  const give = (who: ActorId, k: TokenKind) => out.set(who, [...(out.get(who) ?? []), k]);
  const PRIORITY: { readonly [K in TokenKind]: readonly Role[] } = {
    melee: ['pressure', 'flank', 'free', 'hold', 'suppress'],
    ranged: ['suppress', 'hold', 'flank', 'free', 'pressure'],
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

function assignRoles(s: SquadState, i: DirectIn, heroCover: CoverId | null, since: Seconds | null): { readonly roles: ReadonlyMap<ActorId, Orders>; readonly flanks: readonly Flank[] } {
  const roles = new Map<ActorId, Orders>();
  const left = new Set(i.squad.map((m) => m.id));
  const set = (m: Member, role: Role, goal: Orders['goal'] = null) => { roles.set(m.id, { role, tokens: [], goal }); left.delete(m.id); };
  const byHero = (a: Member, b: Member) => dist(a.pos, i.hero.pos) - dist(b.pos, i.hero.pos) || a.id - b.id;
  const free = () => i.squad.filter((m) => left.has(m.id));
  const knows = (m: Member) => m.percept.hostiles.some((k) => k.id === i.hero.id);
  const sighting = freshest(i);

  if (i.squad.length === 1) {
    set(i.squad[0]!, 'free');
    return { roles, flanks: [] };
  }

  if (heroCover !== null) {
    const facing = (m: Member) => Number(!i.cover.protects(heroCover, [m.pos[0], 1.6, m.pos[1]]));
    const was = (m: Member) => Number(s.roles.get(m.id)?.role !== 'suppress');
    const suppressor = free().filter((m) => m.ranged && knows(m)).sort((a, b) => was(a) - was(b) || facing(a) - facing(b) || byHero(a, b))[0];
    if (suppressor) set(suppressor, 'suppress', s.roles.get(suppressor.id)?.goal ?? null);
  }

  const goals: Flank[] = [];
  const pinned = heroCover !== null && since !== null && i.time - since >= SQUAD.flankAfter;
  if (pinned) {
    for (const f of s.flanks) if (f.against === heroCover && left.has(f.actor)) goals.push(f);
    const want = i.squad.length >= TWO_FLANKERS ? 2 : 1;
    const taken = new Set(goals.map((g) => g.goal.cover).filter((c): c is CoverId => c !== null));
    while (goals.length < want) {
      const pick = pickFlanker(free().filter((m) => !goals.some((g) => g.actor === m.id)), i, heroCover!, taken);
      if (!pick) break;
      goals.push(pick);
      if (pick.goal.cover !== null) taken.add(pick.goal.cover);
    }
    for (const g of goals) set(i.squad.find((m) => m.id === g.actor)!, 'flank', g.goal);
  }

  const near = (m: Member) => dist(m.pos, i.hero.pos) - (s.roles.get(m.id)?.role === 'pressure' ? STICK : 0);
  for (const m of free().filter((m) => m.melee).sort((a, b) => Number(a.ranged) - Number(b.ranged) || near(a) - near(b) || a.id - b.id).slice(0, SQUAD.tokens.melee)) set(m, 'pressure');

  const claimed = new Set([...roles.values()].map((o) => o.goal?.cover).filter((c): c is CoverId => c != null));
  if (heroCover !== null) claimed.add(heroCover);
  const hero3: Vec3 = [i.hero.pos[0], 1.4, i.hero.pos[1]];
  for (const m of free().filter((m) => m.ranged).sort(byHero)) {
    const had = s.roles.get(m.id)?.goal?.cover ?? null;
    const keep = had !== null && !claimed.has(had) && i.cover.protects(had, hero3) ? had : null;
    const spot = keep !== null ? i.cover.points.find((p) => p.id === keep)! : i.cover.best(m.pos, HOLD_RADIUS, hero3, claimed);
    if (spot) claimed.add(spot.id);
    set(m, 'hold', spot ? { at: ground(spot.at), cover: spot.id } : null);
  }
  for (const m of free()) set(m, 'free');
  if (sighting) for (const [who, o] of roles) if (o.goal === null && !knows(i.squad.find((m) => m.id === who)!)) roles.set(who, { ...o, goal: { at: sighting, cover: null } });
  return { roles, flanks: goals };
}

/** Where the squad last placed the hero: the freshest sighting any member has, which the members who lost him go to. */
function freshest(i: DirectIn): Vec2 | null {
  let best: { at: Vec2; seen: Seconds } | null = null;
  for (const m of i.squad) {
    const k = m.percept.hostiles.find((h) => h.id === i.hero.id);
    if (k && (best === null || k.seen < best.seen)) best = { at: ground(k.pos), seen: k.seen };
  }
  return best?.at ?? null;
}

/** The demon closest to a point that sees past the hero's cover, and that point; with no such point, a spot out to the side. */
function pickFlanker(candidates: readonly Member[], i: DirectIn, heroCover: CoverId, taken: ReadonlySet<CoverId>): Flank | null {
  const hc = i.cover.points.find((p) => p.id === heroCover);
  if (!hc || candidates.length === 0) return null;
  let best: Flank | null = null, bestD = Infinity;
  for (const m of candidates) {
    const near = m.melee && !m.ranged ? FLANK_NEAR.melee : FLANK_NEAR.ranged;
    for (const p of flankPoints(i.cover, heroCover, near)) {
      if (taken.has(p.id)) continue;
      const d = dist(m.pos, ground(p.at));
      if (d < bestD) { bestD = d; best = { actor: m.id, against: heroCover, goal: { at: ground(p.at), cover: p.id } }; }
    }
  }
  if (best) return best;
  const m = [...candidates].sort((a, b) => dist(a.pos, i.hero.pos) - dist(b.pos, i.hero.pos) || a.id - b.id)[0]!;
  const sides = [hc.out + Math.PI / 2, hc.out - Math.PI / 2].map((yaw): Vec2 => [hc.at[0] + Math.sin(yaw) * FLANK_OUT, hc.at[2] + Math.cos(yaw) * FLANK_OUT]);
  const at = dist(m.pos, sides[0]!) <= dist(m.pos, sides[1]!) ? sides[0]! : sides[1]!;
  return { actor: m.id, against: heroCover, goal: { at, cover: null } };
}

/** Points that see past `point`'s obstacle to whoever stands in it, at least `minDist` from it: where a flanker goes. Nearest first. */
export function flankPoints(map: CoverMap, point: CoverId, minDist: number): readonly CoverPoint[] {
  const p = map.points.find((q) => q.id === point);
  if (!p) return [];
  const eye = (q: CoverPoint): Vec3 => [q.at[0], q.at[1] + 1.5, q.at[2]];
  const d = (q: CoverPoint) => dist(ground(q.at), ground(p.at));
  return map.points
    .filter((q) => q.id !== point && d(q) >= minDist && !map.protects(point, eye(q)))
    .sort((a, b) => d(a) - d(b) || a.id - b.id);
}
