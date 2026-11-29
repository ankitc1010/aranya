import { DT, wrapAngle, type Radians, type Seconds, type Vec3 } from '../math';
import type { Stance } from '../anim/motion';
import { HOSTILE, type ActorId, type Body, type Faction, type Known, type Percept, type Senses } from './actor';
import type { MoveRef } from './moves';
import type { Projectile } from './resolve';
import type { CombatSpace } from './space';


export interface PerceiveIn {
  readonly time: Seconds;
  readonly actors: readonly { readonly id: ActorId; readonly faction: Faction; readonly body: Body; readonly senses: Senses; readonly height: number; readonly stance: Stance }[];
  readonly last: ReadonlyMap<ActorId, Percept>;
  readonly projectiles: readonly Projectile[];
  /** Attacks that started last tick, so a demon can see a shot coming. */
  readonly started: readonly MoveRef[];
  /**
   * Each actor's next hit still to come: where its user stands and faces, how far the hit reaches, and the user's
   * seconds until it goes live. A shot names its `target`, which alone sees it coming; a melee blow threatens whoever
   * stands inside its reach in front of its user.
   */
  readonly blows: readonly Blow[];
  readonly space: CombatSpace;
  readonly tick: number;
}

export interface Blow {
  readonly ref: MoveRef;
  readonly at: Vec3;
  readonly facing: Radians;
  readonly reach: number;
  readonly live: Seconds;
  readonly target: ActorId | null;
}

export const RAYS_PER_TICK = 16;

const PERCEIVERS: readonly Faction[] = ['rakshasa'];
const EYE = 0.92, CHEST = 0.7;
const WHIZ = 4;
const THREAT_RADIUS = 1.2, REACT: Seconds = 0.6;
/** A blow threatens a demon this far past its reach (its body's width), and this far round from its user's facing. */
const STRIKE_SLACK = 0.6, STRIKE_CONE: Radians = (110 * Math.PI) / 180;

export const NO_PERCEPT: Percept = { hostiles: [], threats: [] };

type Actor = PerceiveIn['actors'][number];

const at = (a: Actor, share: number): Vec3 => [a.body.pos[0], a.body.pos[1] + a.height * share, a.body.pos[2]];
const flat = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[2] - a[2]);

function inCone(p: Actor, h: Actor): boolean {
  const d = flat(p.body.pos, h.body.pos);
  if (d > p.senses.sight) return false;
  if (d < 1e-6) return true;
  const bearing = Math.atan2(h.body.pos[0] - p.body.pos[0], h.body.pos[2] - p.body.pos[2]);
  return Math.abs(wrapAngle(bearing - p.body.facing)) <= p.senses.fov / 2;
}

export function perceive(i: PerceiveIn): ReadonlyMap<ActorId, Percept> {
  const byId = new Map(i.actors.map((a) => [a.id, a]));
  const hostile = (p: Actor, h: Actor) => (HOSTILE[p.faction] as readonly Faction[]).includes(h.faction);
  const perceivers = i.actors.filter((a) => PERCEIVERS.includes(a.faction));

  const pairs: (readonly [Actor, Actor])[] = [];
  for (const p of perceivers) for (const h of i.actors) if (hostile(p, h) && inCone(p, h)) pairs.push([p, h]);
  const rayed = new Map<string, boolean>();
  const budget = Math.min(RAYS_PER_TICK, pairs.length);
  const start = pairs.length === 0 ? 0 : (i.tick * RAYS_PER_TICK) % pairs.length;
  for (let k = 0; k < budget; k += 1) {
    const [p, h] = pairs[(start + k) % pairs.length]!;
    rayed.set(`${p.id}:${h.id}`, i.space.ray(at(p, EYE), at(h, CHEST)) === null);
  }

  const heardBy = (p: Actor): ReadonlySet<ActorId> => {
    const heard = new Set<ActorId>();
    for (const ref of i.started) {
      const h = byId.get(ref.actor);
      if (h && hostile(p, h) && flat(p.body.pos, h.body.pos) <= p.senses.hearing) heard.add(h.id);
    }
    for (const pr of i.projectiles) {
      const h = byId.get(pr.owner);
      if (h && hostile(p, h) && flat(p.body.pos, pr.pos) <= Math.min(WHIZ, p.senses.hearing)) heard.add(h.id);
    }
    return heard;
  };

  const out = new Map<ActorId, Percept>();
  for (const a of i.actors) if (!PERCEIVERS.includes(a.faction)) out.set(a.id, NO_PERCEPT);
  for (const p of perceivers) {
    const last = new Map((i.last.get(p.id)?.hostiles ?? []).map((k) => [k.id, k]));
    const heard = heardBy(p);
    const hostiles: Known[] = [];
    for (const h of i.actors) {
      if (!hostile(p, h)) continue;
      const before = last.get(h.id);
      const sees = inCone(p, h) && (rayed.get(`${p.id}:${h.id}`) ?? before?.visible ?? false);
      if (sees) hostiles.push({ id: h.id, pos: h.body.pos, visible: true, seen: 0, stance: h.stance });
      else if (heard.has(h.id)) hostiles.push({ id: h.id, pos: h.body.pos, visible: false, seen: 0, stance: h.stance });
      else if (before && before.seen + DT <= p.senses.memory) hostiles.push({ ...before, visible: false, seen: before.seen + DT });
    }
    hostiles.sort((x, y) => Number(y.visible) - Number(x.visible) || flat(p.body.pos, x.pos) - flat(p.body.pos, y.pos) || x.id - y.id);
    out.set(p.id, { hostiles, threats: threatsTo(p, i.projectiles, i.blows, byId, hostile) });
  }
  return out;
}

/**
 * What will reach this actor soon: a shot drawn at it, from the start of the draw; an arrow locked on it, whenever it
 * lands (it follows him); any other projectile whose straight path passes within THREAT_RADIUS inside REACT (a guided
 * one locked on someone else, or whose lock a dodge broke, is no threat to it); and a hostile's melee blow that goes
 * live inside REACT with it in reach, in front.
 */
function threatsTo(p: Actor, projectiles: readonly Projectile[], blows: readonly Blow[], byId: ReadonlyMap<ActorId, Actor>, hostile: (p: Actor, h: Actor) => boolean): Percept['threats'] {
  const c = at(p, CHEST * 0.8);
  const out: { from: ActorId; eta: Seconds; move: MoveRef }[] = [];
  for (const s of blows) {
    const owner = byId.get(s.ref.actor);
    if (!owner || !hostile(p, owner) || s.live < 0 || s.live > REACT) continue;
    if (s.target !== null) {
      if (s.target === p.id) out.push({ from: s.ref.actor, eta: s.live, move: s.ref });
      continue;
    }
    const d = flat(s.at, p.body.pos);
    const bearing = Math.atan2(p.body.pos[0] - s.at[0], p.body.pos[2] - s.at[2]);
    if (d <= s.reach + STRIKE_SLACK && (d < 1e-6 || Math.abs(wrapAngle(bearing - s.facing)) <= STRIKE_CONE)) out.push({ from: s.ref.actor, eta: s.live, move: s.ref });
  }
  for (const pr of projectiles) {
    const owner = byId.get(pr.owner);
    if (!owner || !hostile(p, owner)) continue;
    if (pr.guide !== null) {
      const g = pr.guide;
      if (g.goal.kind === 'actor' && g.goal.actor === p.id) out.push({ from: pr.owner, eta: Math.max(0, g.until - pr.age), move: pr.ref });
      continue;
    }
    const d: Vec3 = [c[0] - pr.pos[0], c[1] - pr.pos[1], c[2] - pr.pos[2]];
    const vv = pr.vel[0] ** 2 + pr.vel[1] ** 2 + pr.vel[2] ** 2;
    if (vv < 1e-6) continue;
    const t = (d[0] * pr.vel[0] + d[1] * pr.vel[1] + d[2] * pr.vel[2]) / vv;
    if (t < 0 || t > REACT) continue;
    const miss = Math.hypot(d[0] - pr.vel[0] * t, d[1] - pr.vel[1] * t, d[2] - pr.vel[2] * t);
    if (miss <= THREAT_RADIUS) out.push({ from: pr.owner, eta: t, move: pr.ref });
  }
  return out.sort((a, b) => a.eta - b.eta);
}
