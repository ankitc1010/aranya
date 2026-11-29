import type { Seconds, Vec2, Vec3 } from '../math';
import { wrapAngle } from '../math';
import { HOSTILE, ZONE_DAMAGE, type ActorId, type Body, type BoneRole, type Faction, type HurtZone, type Intent, type Vitals, type VitalState } from './actor';
import { FOCUS } from './time';
import type { ActOut, GuardClass, HitShape, HitSpec, Kit, MoveRef, Reaction, Telegraph } from './moves';
import type { CombatSpace } from './space';

/**
 * Each tick resolve places every live hit shape (bone shapes from the final pose, root shapes from the body), steps
 * every projectile with gravity and sweeps it, tests both against hostile hurtboxes placed from the final pose, and
 * logs a Hit per landing. Iframes and armour are this tick's, from the act step.
 *
 * A Hit changes the victim's vitals now and its body next tick: the act step reads it as an Incoming reaction.
 */

export interface ProjectileSpec {
  /** An art key: the hero's renderer draws the hero's arrows, `render/encounter.ts` draws the rest by this key, and an unknown key draws a plain dart. */
  readonly kind: string;
  readonly speed: number;
  /** Downward acceleration, m/s². */
  readonly gravity: number;
  readonly radius: number;
  readonly life: Seconds;
  /** Pierces this many bodies before it stops. */
  readonly pierce: number;
}

export interface Projectile {
  readonly id: number;
  readonly owner: ActorId;
  readonly faction: Faction;
  readonly spec: ProjectileSpec;
  readonly hit: HitSpec;
  /** The hit's index in its move's `hits`. */
  readonly part: number;
  readonly ref: MoveRef;
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly age: Seconds;
  readonly struck: readonly ActorId[];
  /** A guided arrow's flight; null for a ballistic one, and once a guided one has arrived. */
  readonly guide: Guide | null;
}

/**
 * A guided arrow's flight: a parabola under `drop` m/s² that ends on its goal at age `until`, solved again each tick so
 * a goal that moves is still met. The goal is one zone of its target's hurtboxes until the target dodges (iframes break
 * the lock); then it is a point beside where the target was, on the side away from the dodge. Past `until` the arrow
 * flies free under its spec's gravity.
 */
export interface Guide {
  readonly goal: { readonly kind: 'actor'; readonly actor: ActorId; readonly zone: HurtZone } | { readonly kind: 'point'; readonly at: Vec3 };
  readonly until: Seconds;
  readonly drop: number;
}

/** Where a projectile stopped this tick: in a body, by the bone of the hurtbox it met, or against the world. */
export interface Impact {
  readonly projectile: number;
  readonly owner: ActorId;
  readonly ref: MoveRef;
  readonly at: Vec3;
  /** The way it was flying, unit. */
  readonly dir: Vec3;
  readonly into: { readonly actor: ActorId; readonly bone: BoneRole } | null;
}

/**
 * A standing ring of light (a `ward` hit): `struck` holds the world time each hostile was last struck. It ends at
 * `until`, world time.
 */
export interface Ward {
  readonly id: number;
  readonly owner: ActorId;
  readonly faction: Faction;
  readonly ref: MoveRef;
  readonly hit: HitSpec;
  /** The brother it rings, or its caster with no brother up. */
  readonly around: ActorId;
  readonly at: Vec2;
  /** The height of the ground it stands on: its wall rises `height` from here. */
  readonly floor: number;
  readonly radius: number;
  readonly height: number;
  readonly every: Seconds;
  readonly until: Seconds;
  readonly struck: ReadonlyMap<ActorId, Seconds>;
}

/** A landed hit. `dir` is the direction it travelled, unit; `part` is which of its move's hits landed. */
export interface Hit {
  readonly by: MoveRef;
  readonly part: number;
  readonly to: ActorId;
  readonly zone: HurtZone;
  readonly at: Vec3;
  readonly dir: Vec3;
  readonly damage: number;
  readonly poise: number;
  readonly reaction: Reaction;
  readonly push: number;
  /** The victim's health reached zero on this hit. */
  readonly lethal: boolean;
  /** It met the victim's guard: blocked with the chip, or blocked and broke the guard. */
  readonly guarded?: 'block' | 'broken';
  /** It lands inside the victim's iframes: an `execute` hit, or a parry's stagger. */
  readonly sure?: true;
}

/** One hurtbox in the world this tick. */
export interface PlacedHurtbox {
  readonly actor: ActorId;
  readonly zone: HurtZone;
  readonly bone: BoneRole;
  readonly a: Vec3;
  readonly b: Vec3;
  readonly radius: number;
}

export interface ResolveIn {
  readonly time: Seconds;
  readonly dt: Seconds;
  /**
   * `kit` gives the vitals' limits, poise regen and whether this actor goes down into a last stand; `intent` gives
   * where a missile aims (the hero's aim point, a demon's target).
   */
  readonly actors: readonly { readonly id: ActorId; readonly faction: Faction; readonly body: Body; readonly vitals: Vitals; readonly act: ActOut<string>; readonly kit: Kit<string>; readonly intent: Intent<string>; readonly shielded: boolean; readonly ai?: { readonly deals: number; readonly takes: number } }[];
  readonly hurtboxes: readonly PlacedHurtbox[];
  readonly projectiles: readonly Projectile[];
  readonly space: CombatSpace;
  /** A point in a bone's own space, in the world, from this tick's final pose or last tick's: blades sweep between them, missiles spawn at now. */
  bone(actor: ActorId, bone: BoneRole, local: Vec3, when: 'now' | 'last'): Vec3;
  /** The demon whose death ends the encounter, which the kill cam watches; null without one. */
  readonly last: ActorId | null;
  /** The brother the player plays. */
  readonly controlled: ActorId;
  readonly wards: readonly Ward[];
}

export interface ResolveOut {
  readonly vitals: ReadonlyMap<ActorId, Vitals>;
  readonly projectiles: readonly Projectile[];
  readonly hits: readonly Hit[];
  /** Hits that met a victim inside its iframes: the perfect dodges the meter rewards. */
  readonly dodges: readonly { readonly by: MoveRef; readonly to: ActorId }[];
  /** A projectile that will land a lethal hit on the encounter's last demon within KILLCAM_LEAD. */
  readonly finishing: { readonly projectile: number; readonly victim: ActorId; readonly eta: Seconds } | null;
  /** Every projectile that stopped this tick, in a body or against the world. */
  readonly impacts: readonly Impact[];
  /** Guided projectiles whose target dodged them this tick: the lock broke, and they fly past. */
  readonly evaded: readonly { readonly by: MoveRef; readonly projectile: number; readonly to: ActorId }[];
  readonly wards: readonly Ward[];
  /** Perfect parries this tick: `by` is the guard's move, `to` the attacker it staggered. */
  readonly parries: readonly { readonly by: MoveRef; readonly to: ActorId }[];
}

export function resolve(i: ResolveIn): ResolveOut {
  const byId = new Map(i.actors.map((a) => [a.id, a] as const));
  const vitals = new Map(i.actors.map((a) => [a.id, a.vitals] as const));
  const boxes = new Map<ActorId, PlacedHurtbox[]>();
  for (const h of i.hurtboxes) {
    const list = boxes.get(h.actor);
    if (list) list.push(h);
    else boxes.set(h.actor, [h]);
  }
  const hits: Hit[] = [];
  const dodges: { by: MoveRef; to: ActorId }[] = [];
  const parries: { by: MoveRef; to: ActorId }[] = [];
  /** Victims each hit of each instance struck this tick, by `instance:part`, beside the ones its Running already lists. */
  const struck = new Map<string, Set<ActorId>>();
  const isStruck = (a: Actor, ref: MoveRef, part: number, victim: ActorId) => {
    const r = a.act.state.body?.instance === ref.instance ? a.act.state.body : a.act.state.upper?.instance === ref.instance ? a.act.state.upper : null;
    return (r?.struck.some((x) => x.part === part && x.to === victim) ?? false) || (struck.get(`${ref.instance}:${part}`)?.has(victim) ?? false);
  };

  const strikes = (by: MoveRef, part: number, victim: ActorId) => {
    const key = `${by.instance}:${part}`;
    let set = struck.get(key);
    if (!set) struck.set(key, (set = new Set()));
    set.add(victim);
  };

  /**
   * Lands a hit, or logs a dodge inside the victim's iframes, or meets his guard. `from` is the way back to the hit's
   * source on the ground, for the guard's arc. A hit on a last stand reaches only a parry.
   */
  const land = (by: MoveRef, part: number, from: Actor, spec: HitSpec, victim: Actor, zone: HurtZone, at: Vec3, dir: Vec3, back: Vec2 | null, shot = false): Landing => {
    const v = vitals.get(victim.id)!;
    if (victim.shielded || (v.state.kind !== 'up' && v.state.kind !== 'lastStand')) return 'missed';
    if (victim.act.invulnerable && !spec.execute) {
      if (v.state.kind === 'up') dodges.push({ by, to: victim.id });
      return 'missed';
    }
    const g = victim.act.guard;
    const cls = guardClassOf(from.kit.moves[by.move]?.telegraph ?? null, spec);
    const facing = victim.body.facing;
    const inArc = g !== null && back !== null && Math.abs(wrapAngle(Math.atan2(back[0], back[1]) - facing)) <= g.arc / 2;
    if (inArc && g.parry && cls === 'parry') {
      const guardRef = guardRefOf(victim);
      const away = Math.hypot(from.body.pos[0] - victim.body.pos[0], from.body.pos[2] - victim.body.pos[2]);
      const toward: Vec3 = away > 1e-6 ? [(from.body.pos[0] - victim.body.pos[0]) / away, 0, (from.body.pos[2] - victim.body.pos[2]) / away] : [Math.sin(facing), 0, Math.cos(facing)];
      const fv = vitals.get(from.id)!;
      const left = fv.poise - PARRY.poise;
      vitals.set(from.id, { ...fv, poise: left <= 0 ? from.kit.vitals.poise : left, lastHit: i.time });
      hits.push({ by: guardRef, part: 0, to: from.id, zone: 'torso', at: [from.body.pos[0], from.body.pos[1] + CHEST, from.body.pos[2]], dir: toward, damage: 0, poise: PARRY.poise, reaction: 'stagger', push: PARRY.push, lethal: false, sure: true });
      parries.push({ by: guardRef, to: from.id });
      strikes(by, part, victim.id);
      return 'guarded';
    }
    if (v.state.kind !== 'up') return 'missed';
    const blocked = inArc && cls !== 'none';
    // A blocked blow meets the sword before the chest, whatever it would have struck.
    const raw = damageOf(spec, blocked ? 'torso' : zone, victim.act.armour);
    const scaled = raw.damage * (from.ai?.deals ?? 1) * (victim.ai?.takes ?? 1);
    const damage = blocked ? scaled * g!.chip : scaled;
    const poise = blocked ? raw.poise * g!.poise : raw.poise;
    // The last demon falls only to the player: his arrow or his finisher. Any other killing blow leaves it at 1, staggered.
    const spared = victim.id === i.last && v.health - damage <= 0 && !(from.id === i.controlled && (shot || spec.execute));
    const health = spared ? 1 : Math.max(0, v.health - damage);
    const left = v.poise - poise;
    const reaction = spared ? 'stagger' : reactionOf(spec, left);
    const lethal = health <= 0;
    const state: VitalState = !lethal ? v.state : victim.kit.lastStand !== undefined ? { kind: 'lastStand', by: from.id, until: i.time + LAST_STAND } : fallen(victim);
    vitals.set(victim.id, { health, poise: left <= 0 ? victim.kit.vitals.poise : left, lastHit: i.time, state });
    const guarded = blocked ? { guarded: left <= 0 ? 'broken' as const : 'block' as const } : {};
    hits.push({ by, part, to: victim.id, zone, at, dir, damage, poise, reaction, push: blocked ? spec.push * PARRY.blockPush : spec.push, lethal, ...guarded, ...(spec.execute ? { sure: true as const } : {}) });
    strikes(by, part, victim.id);
    return blocked ? 'guarded' : 'landed';
  };

  const hostiles = (a: Actor) => i.actors.filter((b) => (HOSTILE[a.faction] as readonly Faction[]).includes(b.faction));
  /** A brother is an actor whose kit can go down; his brothers are the others on his side who can. */
  const brothersOf = (a: Actor) => i.actors.filter((b) => b.id !== a.id && b.faction === a.faction && b.kit.down !== undefined);
  const sameSide = (a: Actor, id: ActorId) => byId.get(id)?.faction === a.faction;
  /** At zero health with no last stand: down while a brother is up, else dead. */
  const fallen = (a: Actor): VitalState => {
    const standing = a.kit.down !== undefined && brothersOf(a).some((b) => { const k = vitals.get(b.id)!.state.kind; return k === 'up' || k === 'lastStand'; });
    return standing ? { kind: 'down', at: i.time, revive: 0 } : { kind: 'dead', at: i.time };
  };
  const projectiles: Projectile[] = [];
  const survivors: Projectile[] = [];
  /** The rekhas standing this tick, and those spawned by a ward hit going live. */
  const wards: Ward[] = i.wards.filter((w) => i.time < w.until).map((w) => ({ ...w }));

  // Melee and root shapes, and missiles spawned this tick.
  for (const a of i.actors) {
    for (const live of a.act.live) {
      const ref: MoveRef = { ...live.ref, actor: a.id };
      const shape = live.hit.shape;
      if (shape.kind === 'missile') {
        if (live.first) projectiles.push(...spawn(a, ref, live.hit, live.part, shape, i, byId, boxes));
        continue;
      }
      if (shape.kind === 'ward') {
        if (live.first) {
          const around = brothersOf(a).find((b) => vitals.get(b.id)!.state.kind === 'up') ?? a;
          wards.push({ id: ref.instance, owner: a.id, faction: a.faction, ref, hit: live.hit, around: around.id, at: [around.body.pos[0], around.body.pos[2]], floor: around.body.pos[1], radius: shape.radius, height: shape.height, every: shape.every, until: i.time + shape.life, struck: new Map() });
        }
        continue;
      }
      for (const victim of hostiles(a)) {
        if (live.hit.execute && victim.id !== a.intent.target) continue;
        if (isStruck(a, ref, live.part, victim.id)) continue;
        const touch = shape.kind === 'blade' ? bladeTouch(a, shape, boxes.get(victim.id) ?? [], i) : rootTouch(a.body, shape, boxes.get(victim.id) ?? []);
        if (touch === null) continue;
        const eye: Vec3 = [a.body.pos[0], a.body.pos[1] + CHEST, a.body.pos[2]];
        if (!live.hit.throughWalls && i.space.ray(eye, touch.at) !== null) continue;
        const dx = victim.body.pos[0] - a.body.pos[0], dz = victim.body.pos[2] - a.body.pos[2];
        const l = Math.hypot(dx, dz);
        const dir: Vec3 = l > 1e-6 ? [dx / l, 0, dz / l] : [Math.sin(a.body.facing), 0, Math.cos(a.body.facing)];
        land(ref, live.part, a, live.hit, victim, touch.zone, touch.at, dir, [-dir[0], -dir[2]]);
      }
    }
  }

  // The rekha: a hostile inside the ring, or crossing into it, is struck and thrown out, at most once in its `every`.
  // A demon in an armour window, or running a red-flash attack, crosses it.
  for (const [k, w] of wards.entries()) {
    const owner = byId.get(w.owner);
    if (owner === undefined) continue;
    const struck = new Map(w.struck);
    for (const victim of i.actors) {
      if (!(HOSTILE[w.faction] as readonly Faction[]).includes(victim.faction) || vitals.get(victim.id)!.state.kind !== 'up') continue;
      const dx = victim.body.pos[0] - w.at[0], dz = victim.body.pos[2] - w.at[1];
      const d = Math.hypot(dx, dz);
      if (d > w.radius + CAPSULE || (struck.get(victim.id) ?? -Infinity) + w.every > i.time + 1e-9) continue;
      const run = victim.act.state.body;
      const flash = run !== null && victim.kit.moves[run.move]?.telegraph?.cue === 'redFlash';
      if (victim.act.armour < 1 || flash) continue;
      const out: Vec3 = d > 1e-6 ? [dx / d, 0, dz / d] : [Math.sin(victim.body.facing), 0, Math.cos(victim.body.facing)];
      if (land(w.ref, 0, owner, w.hit, victim, 'torso', [victim.body.pos[0], victim.body.pos[1] + CHEST, victim.body.pos[2]], out, null) !== 'missed') struck.set(victim.id, i.time);
    }
    wards[k] = { ...w, struck };
  }

  // Projectiles: gravity or guidance, then the first of a static or a hostile hurtbox along this tick's path.
  const impacts: Impact[] = [];
  const evaded: { by: MoveRef; projectile: number; to: ActorId }[] = [];
  for (const p of [...i.projectiles, ...projectiles]) {
    const owner = byId.get(p.owner);
    let guide = p.guide;
    const struckBy = [...p.struck];
    if (guide?.goal.kind === 'actor') {
      const target = byId.get(guide.goal.actor);
      const hurt = boxes.get(guide.goal.actor);
      if (target === undefined || hurt === undefined) guide = null;
      else if (target.act.invulnerable) {
        guide = { ...guide, goal: { kind: 'point', at: missPoint(p.pos, zoneMid(hurt, guide.goal.zone), p.vel, target.act.state.body?.dir ?? null) } };
        evaded.push({ by: p.ref, projectile: p.id, to: target.id });
        struckBy.push(target.id);
      }
    }
    const goal = guide === null ? null : guide.goal.kind === 'actor' ? zoneMid(boxes.get(guide.goal.actor)!, guide.goal.zone) : guide.goal.at;
    const [to, vel, arrived] = guide !== null && goal !== null ? guidedStep(p, goal, guide, i.dt) : [...projectileStep(p, i.dt), false] as const;
    const wall = i.space.sweep(p.pos, to, p.spec.radius) ?? Infinity;
    const meets: { share: number; victim: Actor; zone: HurtZone; bone: BoneRole; at: Vec3 }[] = [];
    for (const victim of i.actors) {
      if (!(HOSTILE[p.faction] as readonly Faction[]).includes(victim.faction) || struckBy.includes(victim.id)) continue;
      const m = segmentTouch(p.pos, to, p.spec.radius, boxes.get(victim.id) ?? []);
      if (m !== null && m.share < wall) meets.push({ ...m, victim });
    }
    meets.sort((x, y) => x.share - y.share);
    let pierce = p.spec.pierce;
    let stopped: Impact | null = null;
    const speed = Math.hypot(vel[0], vel[1], vel[2]) || 1;
    const dir: Vec3 = [vel[0] / speed, vel[1] / speed, vel[2] / speed];
    const stop = (at: Vec3, into: Impact['into']): Impact => ({ projectile: p.id, owner: p.owner, ref: p.ref, at, dir, into });
    // A missile meets a guard from the way it came, unless it falls in from above.
    const across = Math.hypot(vel[0], vel[2]);
    const back: Vec2 | null = across < FROM_ABOVE * speed ? null : [-vel[0] / across, -vel[2] / across];
    for (const m of meets) {
      const landing = owner === undefined ? 'missed' : land(p.ref, p.part, owner, p.hit, m.victim, m.zone, m.at, dir, back, true);
      if (landing === 'guarded') {
        stopped = stop(m.at, null);
        break;
      }
      if (landing === 'landed') {
        struckBy.push(m.victim.id);
        if (pierce-- <= 0) {
          stopped = stop(m.at, { actor: m.victim.id, bone: m.bone });
          break;
        }
      } else if (guide?.goal.kind === 'actor' && guide.goal.actor === m.victim.id && vitals.get(m.victim.id)!.state.kind !== 'up') {
        // Its target fell to another arrow first: it ends in the body it was flying at.
        stopped = stop(m.at, { actor: m.victim.id, bone: m.bone });
        break;
      }
    }
    if (stopped === null && wall <= 1) stopped = stop(lerp3(p.pos, to, wall), null);
    if (stopped === null) {
      const burnt = burns(wards, p, to);
      if (burnt !== null) stopped = stop(burnt, null);
    }
    const age = p.age + i.dt;
    if (stopped !== null) impacts.push(stopped);
    else if (age < p.spec.life) survivors.push({ ...p, pos: to, vel, age, struck: struckBy, guide: arrived ? null : guide });
  }

  // The last stand: a kill of the one who downed him by either brother, a headshot of his, or his perfect parry,
  // recovers him; time running out puts him down while his brother is up, else kills him.
  for (const a of i.actors) {
    const v = vitals.get(a.id)!;
    if (v.state.kind !== 'lastStand') continue;
    const by = v.state.by;
    const saved = hits.some((h) => (h.by.actor === a.id && h.zone === 'head') || (h.to === by && h.lethal && sameSide(a, h.by.actor))) || parries.some((p) => p.by.actor === a.id);
    if (saved) vitals.set(a.id, { ...v, health: a.kit.vitals.health * RECOVER, state: { kind: 'up' } });
    else if (i.time >= v.state.until) vitals.set(a.id, { ...v, state: fallen(a) });
  }

  // A brother down: the one who is up standing over him, still and slow, revives him over REVIVE.time; leaving drains it.
  for (const a of i.actors) {
    const v = vitals.get(a.id)!;
    if (v.state.kind !== 'down') continue;
    const near = brothersOf(a).some((b) => {
      const bv = vitals.get(b.id)!;
      return bv.state.kind === 'up' && b.act.state.body === null && Math.hypot(b.body.vel[0], b.body.vel[2]) <= REVIVE.speed && Math.hypot(b.body.pos[0] - a.body.pos[0], b.body.pos[2] - a.body.pos[2]) <= REVIVE.within;
    });
    const revive = Math.max(0, v.state.revive + (near ? i.dt / REVIVE.time : -REVIVE.drain * i.dt));
    vitals.set(a.id, revive >= 1 ? { health: a.kit.vitals.health * REVIVE.health, poise: a.kit.vitals.poise, lastHit: v.lastHit, state: { kind: 'up' } } : { ...v, state: { ...v.state, revive } });
  }

  // Poise refills once it has gone regenDelay without a hit.
  for (const a of i.actors) {
    const v = vitals.get(a.id)!;
    if (v.state.kind === 'up' && i.time - v.lastHit >= a.kit.vitals.regenDelay && v.poise < a.kit.vitals.poise) {
      vitals.set(a.id, { ...v, poise: Math.min(a.kit.vitals.poise, v.poise + a.kit.vitals.regen * i.dt) });
    }
  }

  const old = new Set(i.projectiles.map((p) => p.id));
  return { vitals, projectiles: survivors, hits, dodges, finishing: finishing(survivors.filter((p) => old.has(p.id)), i, byId, boxes, vitals), impacts, evaded, wards, parries };
}

type Actor = ResolveIn['actors'][number];
type Landing = 'landed' | 'guarded' | 'missed';

/** A body inside a rekha is one whose centre is within the ring's radius plus this, its capsule's radius. */
const CAPSULE = 0.3;

/**
 * Where a hostile missile's step crosses a standing rekha's wall from outside to inside below its height, if it does: it
 * burns there. One that comes in over the wall's top falls inside and is not burnt.
 */
function burns(wards: readonly Ward[], p: Projectile, to: Vec3): Vec3 | null {
  for (const w of wards) {
    if (!(HOSTILE[w.faction] as readonly Faction[]).includes(p.faction)) continue;
    const r0 = Math.hypot(p.pos[0] - w.at[0], p.pos[2] - w.at[1]), r1 = Math.hypot(to[0] - w.at[0], to[2] - w.at[1]);
    if (r0 <= w.radius || r1 > w.radius) continue;
    const k = (r0 - w.radius) / Math.max(1e-6, r0 - r1);
    const at = lerp3(p.pos, to, k);
    if (at[1] - w.floor <= w.height) return at;
  }
  return null;
}

/** A parry staggers the attacker with this poise and push; a block pushes the defender at this share of the hit's push. */
const PARRY = { poise: 60, push: 2.5, blockPush: 0.4 } as const;
/** A missile whose speed across the ground is under this share of its speed falls in from above: no guard meets it. */
const FROM_ABOVE = 0.2;
/** A hit whose top is at most this high is an ankle sweep: blocked, not parried. */
const LOW_TOP = 0.8;

/**
 * What a guard can do against a hit, in this order: a red flash cannot be blocked or parried; a missile, a ring, or a
 * hit whose top is at most LOW_TOP high can be blocked but not parried; every other melee hit can be either.
 */
export function guardClassOf(telegraph: Telegraph | null, hit: HitSpec): GuardClass {
  if (telegraph?.cue === 'redFlash' || hit.shape.kind === 'ward') return 'none';
  const s = hit.shape;
  if (s.kind === 'missile' || s.kind === 'ring' || ((s.kind === 'arc' || s.kind === 'line') && s.height[1] <= LOW_TOP)) return 'block';
  return 'parry';
}

/** The running move whose guard is up: the upper track's guard or block, else a body move's (the jolt). */
function guardRefOf(a: Actor): MoveRef {
  const r = [a.act.state.upper, a.act.state.body].find((x) => x !== null && a.kit.moves[x.move]?.guard !== undefined)!;
  return { actor: a.id, move: r.move, instance: r.instance };
}

/** Height above the feet a melee hit is judged from for walls, and a missile without a bone aims from. */
const CHEST = 1.35;
/** The last stand's window in world time: FOCUS's real window at the slow motion it plays under. */
const LAST_STAND: Seconds = FOCUS.lastStand.window * FOCUS.lastStand.world;
/** The share of full health a recovered last stand gives back. */
const RECOVER = 0.35;
/** The revive: within this many metres, at this ground speed or under, for this many world seconds; it drains this share a second, and gives back this share of health. */
const REVIVE = { within: 1.6, speed: 2, time: 2.5, drain: 0.5, health: 0.4 } as const;
/** Zones by how much a hit on them is worth: two overlapping hurtboxes give the better. */
const ZONE_ORDER: readonly HurtZone[] = ['head', 'weak', 'torso', 'limb'];
/** A guided arrow's arc rises this share of its flight's length over the straight line at its middle: 0.9 m over 30 m. */
export const LOFT = 0.03;
/** A guided arrow leaves from the bow, this high above the archer's feet and this far toward its goal: where the bow hand is at the loose. */
export const BOW = { height: 1.45, reach: 0.4 } as const;

/** Where a guided arrow from an archer standing at `feet` toward `goal` leaves: what Ram's sight test sweeps from too. */
export function bowPoint(feet: Vec3, goal: Vec3): Vec3 {
  const dx = goal[0] - feet[0], dz = goal[2] - feet[2];
  const l = Math.hypot(dx, dz);
  const k = l > 1e-6 ? BOW.reach / l : 0;
  return [feet[0] + dx * k, feet[1] + BOW.height, feet[2] + dz * k];
}
/**
 * A dodged arrow passes this far beside where its target was, on the side away from the dodge, and this far higher.
 * Broken close in, it aims wider, so its path from where it is still clears him by `side`, up to `widest`.
 */
const MISS = { side: 0.75, up: 0.1, widest: 1.9 } as const;

/** Damage after the zone and armour. The zone scales both damage and poise, so a headshot breaks poise 2.5 times as fast; armour scales only poise. */
export function damageOf(hit: HitSpec, zone: HurtZone, armour: number): { readonly damage: number; readonly poise: number } {
  return { damage: hit.damage * ZONE_DAMAGE[zone], poise: hit.poise * ZONE_DAMAGE[zone] * armour };
}

const ESCALATE = { flinch: 'stagger', stagger: 'knockdown', knockdown: 'knockdown', launch: 'launch', grab: 'grab' } as const satisfies Record<Reaction, Reaction>;

/** The reaction after poise: a hit that breaks poise escalates one step (flinch, stagger, knockdown), and the pool refills. */
export function reactionOf(hit: HitSpec, poiseLeft: number): Reaction {
  return poiseLeft <= 0 ? ESCALATE[hit.reaction] : hit.reaction;
}

/** One tick of a projectile under gravity: where it ends and its velocity there. The trapezoid keeps the arc exact. */
export function projectileStep(p: Pick<Projectile, 'pos' | 'vel' | 'spec'>, dt: Seconds): readonly [Vec3, Vec3] {
  const vel: Vec3 = [p.vel[0], p.vel[1] - p.spec.gravity * dt, p.vel[2]];
  return [[p.pos[0] + p.vel[0] * dt, p.pos[1] + ((p.vel[1] + vel[1]) / 2) * dt, p.pos[2] + p.vel[2] * dt], vel];
}

type Missile = Extract<HitSpec['shape'], { kind: 'missile' }>;

/**
 * A missile's projectiles, from its bone toward the aim point, the target, its lead, or a lob onto it; fanned by
 * `spread`. A guided one with a target leaves from the bow point, locks onto the zone of the target's hurtboxes nearest
 * the aim point and flies an arc that ends there; with no target it flies direct at the aim point from its bone.
 */
function spawn(a: Actor, ref: MoveRef, hit: HitSpec, part: number, shape: Missile, i: ResolveIn, byId: ReadonlyMap<ActorId, Actor>, boxes: ReadonlyMap<ActorId, readonly PlacedHurtbox[]>): Projectile[] {
  const spec = shape.projectile;
  const target = a.intent.target === null ? null : byId.get(a.intent.target) ?? null;
  const hurt = target === null ? undefined : boxes.get(target.id);
  if (shape.aim === 'guided' && target !== null && hurt !== undefined && hurt.length > 0) {
    const zone = zoneNear(hurt, a.intent.aim);
    const goal = zoneMid(hurt, zone);
    const from = bowPoint(a.body.pos, goal);
    const d = Math.hypot(goal[0] - from[0], goal[1] - from[1], goal[2] - from[2]);
    const until = Math.max(d / spec.speed, i.dt);
    const drop = (8 * LOFT * d) / (until * until);
    const vel: Vec3 = [(goal[0] - from[0]) / until, (goal[1] - from[1]) / until + (drop * until) / 2, (goal[2] - from[2]) / until];
    return [{ id: ref.instance * 8, owner: a.id, faction: a.faction, spec, hit, part, ref, pos: from, vel, age: 0, struck: [], guide: { goal: { kind: 'actor', actor: target.id, zone }, until, drop } }];
  }
  const from = i.bone(a.id, shape.bone, [0, 0, 0], 'now');
  const chestOf = (t: Actor): Vec3 => [t.body.pos[0], t.body.pos[1] + CHEST, t.body.pos[2]];
  let goal: Vec3 = a.intent.aim ?? (target !== null ? chestOf(target) : [from[0] + Math.sin(a.body.facing) * 30, from[1], from[2] + Math.cos(a.body.facing) * 30]);
  if (shape.aim === 'lead' && target !== null) {
    for (let k = 0; k < 2; k += 1) {
      const t = Math.hypot(goal[0] - from[0], goal[1] - from[1], goal[2] - from[2]) / spec.speed;
      const c = chestOf(target);
      goal = [c[0] + target.body.vel[0] * t, c[1], c[2] + target.body.vel[2] * t];
    }
  }
  const dx = goal[0] - from[0], dy = goal[1] - from[1], dz = goal[2] - from[2];
  const flat = Math.hypot(dx, dz);
  let pitch = Math.atan2(dy, flat);
  if (shape.aim === 'lob') {
    const v2 = spec.speed * spec.speed, g = spec.gravity;
    const disc = v2 * v2 - g * (g * flat * flat + 2 * dy * v2);
    pitch = disc >= 0 && flat > 1e-6 ? Math.atan((v2 + Math.sqrt(disc)) / (g * flat)) : Math.PI / 4;
  }
  const yaw = Math.atan2(dx, dz);
  const count = shape.count ?? 1;
  const spread = shape.spread ?? 0;
  const out: Projectile[] = [];
  for (let k = 0; k < count; k += 1) {
    const y = count === 1 ? yaw : yaw - spread / 2 + (spread * k) / (count - 1);
    const c = Math.cos(pitch);
    const vel: Vec3 = [Math.sin(y) * c * spec.speed, Math.sin(pitch) * spec.speed, Math.cos(y) * c * spec.speed];
    out.push({ id: ref.instance * 8 + k, owner: a.id, faction: a.faction, spec, hit, part, ref, pos: from, vel, age: 0, struck: [], guide: null });
  }
  return out;
}

/**
 * The zone a shape lands on among a victim's hurtboxes it touches: the one it meets most squarely (lowest score), so a
 * wide sweep that brushes the head as well lands on the body it was aimed at.
 */
function bestTouch(test: (b: PlacedHurtbox) => { readonly at: Vec3; readonly score: number } | null, boxes: readonly PlacedHurtbox[]): { zone: HurtZone; at: Vec3 } | null {
  let best: { zone: HurtZone; at: Vec3; score: number } | null = null;
  for (const b of boxes) {
    const t = test(b);
    if (t !== null && (best === null || t.score < best.score)) best = { zone: b.zone, at: t.at, score: t.score };
  }
  return best === null ? null : { zone: best.zone, at: best.at };
}

/** A blade swept from last tick's place to this one's, sampled at both ends and the middle. */
function bladeTouch(a: Actor, shape: Extract<HitSpec['shape'], { kind: 'blade' }>, boxes: readonly PlacedHurtbox[], i: ResolveIn): { zone: HurtZone; at: Vec3 } | null {
  const a1 = i.bone(a.id, shape.bone, shape.from, 'now'), b1 = i.bone(a.id, shape.bone, shape.to, 'now');
  const a0 = i.bone(a.id, shape.bone, shape.from, 'last'), b0 = i.bone(a.id, shape.bone, shape.to, 'last');
  return bestTouch((box) => {
    for (const k of [1, 0.5, 0]) {
      const p = lerp3(a0, a1, k), q = lerp3(b0, b1, k);
      const [d, at] = segSeg(p, q, box.a, box.b);
      if (d <= shape.radius + box.radius) return { at, score: d - box.radius };
    }
    return null;
  }, boxes);
}

/** The root shapes, laid on the attacker's feet and facing, against a hurtbox sampled at its ends and middle. */
function rootTouch(body: Body, shape: Exclude<HitShape, { kind: 'blade' } | { kind: 'missile' } | { kind: 'ward' }>, boxes: readonly PlacedHurtbox[]): { zone: HurtZone; at: Vec3 } | null {
  const fx = Math.sin(body.facing), fz = Math.cos(body.facing);
  const inside = (p: Vec3, r: number): boolean => {
    const h = p[1] - body.pos[1];
    const dx = p[0] - body.pos[0], dz = p[2] - body.pos[2];
    switch (shape.kind) {
      case 'arc': {
        if (h < shape.height[0] - r || h > shape.height[1] + r) return false;
        const d = Math.hypot(dx, dz);
        if (d < shape.inner - r || d > shape.radius + r) return false;
        const off = Math.abs(wrapAngle(Math.atan2(dx, dz) - body.facing));
        return d <= r || off <= shape.angle / 2 + Math.asin(Math.min(1, r / d));
      }
      case 'line': {
        if (h < shape.height[0] - r || h > shape.height[1] + r) return false;
        const along = dx * fx + dz * fz, side = dx * fz - dz * fx;
        return along >= -r && along <= shape.length + r && Math.abs(side) <= shape.width / 2 + r;
      }
      case 'ring': {
        if (h < -r || h > shape.height + r) return false;
        const cx = body.pos[0] + fx * shape.ahead, cz = body.pos[2] + fz * shape.ahead;
        const d = Math.hypot(p[0] - cx, p[2] - cz);
        return d >= shape.inner - r && d <= shape.outer + r;
      }
    }
  };
  const mid = body.pos[1] + (shape.kind === 'ring' ? shape.height / 2 : (shape.height[0] + shape.height[1]) / 2);
  return bestTouch((b) => {
    for (const k of [0.5, 0, 1]) {
      const p = lerp3(b.a, b.b, k);
      if (inside(p, b.radius)) return { at: p, score: Math.abs(p[1] - mid) };
    }
    return null;
  }, boxes);
}

/** Where a sphere moving along a segment first meets a victim's hurtboxes, as a share of the segment, and the zone and bone. */
function segmentTouch(from: Vec3, to: Vec3, radius: number, boxes: readonly PlacedHurtbox[]): { share: number; zone: HurtZone; bone: BoneRole; at: Vec3 } | null {
  let best: { share: number; zone: HurtZone; bone: BoneRole; at: Vec3 } | null = null;
  for (const b of boxes) {
    const [d, at, share] = segSeg(from, to, b.a, b.b);
    if (d > radius + b.radius) continue;
    if (best === null || share < best.share - 1e-3 || (Math.abs(share - best.share) <= 1e-3 && ZONE_ORDER.indexOf(b.zone) < ZONE_ORDER.indexOf(best.zone))) best = { share, zone: b.zone, bone: b.bone, at };
  }
  return best;
}

/** The zone of these hurtboxes whose largest box's middle is nearest `aim`: a head shot aims at the head. The torso without an aim. */
function zoneNear(boxes: readonly PlacedHurtbox[], aim: Vec3 | null): HurtZone {
  if (aim === null) return 'torso';
  let best: { zone: HurtZone; d: number } = { zone: 'torso', d: Infinity };
  for (const b of boxes) {
    const m = zoneMid(boxes, b.zone);
    const d = Math.hypot(m[0] - aim[0], m[1] - aim[1], m[2] - aim[2]);
    if (d < best.d) best = { zone: b.zone, d };
  }
  return best.zone;
}

/** The middle of the largest of these hurtboxes in `zone`, else of the first box. */
function zoneMid(boxes: readonly PlacedHurtbox[], zone: HurtZone): Vec3 {
  let best: PlacedHurtbox | null = null;
  for (const b of boxes) if (b.zone === zone && (best === null || b.radius > best.radius)) best = b;
  const b = best ?? boxes[0]!;
  return lerp3(b.a, b.b, 0.5);
}

/**
 * One tick of a guided projectile: the parabola under `drop` from where it is to its goal, arriving at age `until`, and
 * where that leaves it. `arrived` once this tick reaches the goal; it flies free after.
 */
function guidedStep(p: Pick<Projectile, 'pos' | 'vel' | 'spec' | 'age'>, goal: Vec3, g: Guide, dt: Seconds): readonly [Vec3, Vec3, boolean] {
  const tau = g.until - p.age;
  if (tau <= 1e-9) return [...projectileStep(p, dt), true];
  const s = Math.min(dt, tau);
  const v: Vec3 = [(goal[0] - p.pos[0]) / tau, (goal[1] - p.pos[1]) / tau + (g.drop * tau) / 2, (goal[2] - p.pos[2]) / tau];
  const to: Vec3 = [p.pos[0] + v[0] * s, p.pos[1] + v[1] * s - (g.drop * s * s) / 2, p.pos[2] + v[2] * s];
  return [to, [v[0], v[1] - g.drop * s, v[2]], tau <= dt + 1e-9];
}

/**
 * Beside `at`, across the way the arrow flies, on the side away from the dodge's ground direction (either side without
 * one): far enough aside that the straight path from `from` to it passes `at` by MISS.side.
 */
function missPoint(from: Vec3, at: Vec3, vel: Vec3, dodge: readonly [number, number] | null): Vec3 {
  const l = Math.hypot(vel[0], vel[2]) || 1;
  const fx = vel[0] / l, fz = vel[2] / l;
  let sx = fz, sz = -fx;
  if (dodge !== null && sx * dodge[0] + sz * dodge[1] > 0) [sx, sz] = [-sx, -sz];
  const ahead = (at[0] - from[0]) * fx + (at[2] - from[2]) * fz;
  const r = MISS.side;
  const side = ahead > r * 1.05 ? Math.min(MISS.widest, (r * ahead) / Math.sqrt(ahead * ahead - r * r)) : MISS.widest;
  return [at[0] + sx * side, at[1] + MISS.up, at[2] + sz * side];
}

/**
 * Each projectile that was in the air before this tick, ahead through KILLCAM_LEAD: a guided one by its lock on the last
 * demon (its target has had a tick to dodge it, and a dodge breaks the lock), a ballistic one stepped against his
 * hurtboxes as they stand now.
 */
function finishing(ps: readonly Projectile[], i: ResolveIn, byId: ReadonlyMap<ActorId, Actor>, boxes: ReadonlyMap<ActorId, readonly PlacedHurtbox[]>, vitals: ReadonlyMap<ActorId, Vitals>): ResolveOut['finishing'] {
  if (i.last === null) return null;
  const victim = byId.get(i.last);
  const v = vitals.get(i.last);
  if (victim === undefined || v === undefined || v.state.kind !== 'up') return null;
  const hurt = boxes.get(i.last) ?? [];
  let best: ResolveOut['finishing'] = null;
  const STEP = KILLCAM_LEAD / 6;
  for (const p of ps) {
    if (!(HOSTILE[p.faction] as readonly Faction[]).includes(victim.faction) || p.struck.includes(i.last)) continue;
    if (p.guide !== null) {
      const g = p.guide;
      const eta = g.until - p.age;
      if (g.goal.kind === 'actor' && g.goal.actor === i.last && eta <= KILLCAM_LEAD && damageOf(p.hit, g.goal.zone, victim.act.armour).damage >= v.health && (best === null || eta < best.eta)) best = { projectile: p.id, victim: i.last, eta };
      continue;
    }
    let q: Pick<Projectile, 'pos' | 'vel' | 'spec'> = p;
    for (let k = 0; k < 6; k += 1) {
      const [to, vel] = projectileStep(q, STEP);
      const m = segmentTouch(q.pos, to, p.spec.radius, hurt);
      const wall = i.space.sweep(q.pos, to, p.spec.radius) ?? Infinity;
      if (m !== null && m.share < wall) {
        const eta = (k + m.share) * STEP;
        if (damageOf(p.hit, m.zone, victim.act.armour).damage >= v.health && (best === null || eta < best.eta)) best = { projectile: p.id, victim: i.last, eta };
        break;
      }
      if (wall <= 1) break;
      q = { pos: to, vel, spec: p.spec };
    }
  }
  return best;
}

function lerp3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Closest approach of segments pq and ab: the distance, the point on ab, and the share along pq. */
function segSeg(p: Vec3, q: Vec3, a: Vec3, b: Vec3): readonly [number, Vec3, number] {
  const d1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], d2 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const r = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const dot = (u: number[], v: number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
  const aa = dot(d1, d1), ee = dot(d2, d2), f = dot(d2, r);
  let s = 0, t = 0;
  if (aa <= 1e-12 && ee <= 1e-12) s = t = 0;
  else if (aa <= 1e-12) t = Math.min(1, Math.max(0, f / ee));
  else {
    const c = dot(d1, r);
    if (ee <= 1e-12) s = Math.min(1, Math.max(0, -c / aa));
    else {
      const bb = dot(d1, d2), den = aa * ee - bb * bb;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (bb * f - c * ee) / den)) : 0;
      t = (bb * s + f) / ee;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / aa)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (bb - c) / aa)); }
    }
  }
  const c1: Vec3 = [p[0] + d1[0]! * s, p[1] + d1[1]! * s, p[2] + d1[2]! * s];
  const c2: Vec3 = [a[0] + d2[0]! * t, a[1] + d2[1]! * t, a[2] + d2[2]! * t];
  return [Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]), c2, s];
}

/** The kill cam starts when the finishing projectile is this far out, world time. */
export const KILLCAM_LEAD: Seconds = 0.35;
