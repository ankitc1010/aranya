import laxmanKit from '../../src/heroes/laxman-combat';
import { kitOf, type CategoryDef } from '../../src/sim/combat/foe';
import type { ActorId, Body, Intent, Vitals } from '../../src/sim/combat/actor';
import { initAct, stepAct, type ActOut, type ActState, type Guarded, type Incoming, type Kit } from '../../src/sim/combat/moves';
import { resolve, type Hit, type PlacedHurtbox, type Projectile } from '../../src/sim/combat/resolve';
import type { CombatSpace } from '../../src/sim/combat/space';
import type { Vec3 } from '../../src/sim/math';

/**
 * Laxman and one demon on open ground, stepped as the world steps them (act, then a flat move with no collision, then
 * resolve), with standing hurtboxes at each body. The demon starts `attack` on the first tick, aimed at Laxman; Laxman
 * raises his guard on `press` (a tick) and holds Aim from then on.
 */
export const LAX = 1 as ActorId, FOE = 100 as ActorId;
export const DT = 1 / 60;
const kit = laxmanKit as unknown as Kit<string>;
const OPEN: CombatSpace = { addActor() {}, removeActor() {}, moveActor: () => ({ pos: [0, 0, 0], grounded: true, normal: [0, 1, 0] }), addStatic() {}, ray: () => null, sweep: () => null };

export function standing(actor: ActorId, at: Vec3): PlacedHurtbox[] {
  const p = (dy: number): Vec3 => [at[0], at[1] + dy, at[2]];
  return [
    { actor, zone: 'limb', bone: 'thigh_L', a: p(0.9), b: p(0.45), radius: 0.09 },
    { actor, zone: 'torso', bone: 'chest', a: p(1.05), b: p(1.5), radius: 0.19 },
    { actor, zone: 'head', bone: 'head', a: p(1.63), b: p(1.81), radius: 0.11 },
  ];
}

export interface DuelTick {
  readonly tick: number;
  readonly lax: ActOut<string>;
  readonly foe: ActOut<string>;
  readonly hits: readonly Hit[];
  readonly parries: readonly { readonly to: ActorId }[];
  readonly laxVitals: Vitals;
}

export interface DuelSetup {
  readonly category: CategoryDef<string>;
  readonly attack: string;
  /** Metres between them, the demon at the origin facing +z. */
  readonly d: number;
  readonly press: number | null;
  /** Laxman faces away from the demon. */
  readonly behind?: boolean;
  readonly ticks?: number;
  readonly laxVitals?: Vitals;
}

export function duel(x: DuelSetup): DuelTick[] {
  const foeKit = kitOf(x.category);
  let lax = { pos: [0, 0, x.d] as Vec3, facing: x.behind ? 0 : Math.PI, act: { ...initAct<string>(), nextInstance: 1_000_001 } as ActState<string>, vitals: x.laxVitals ?? { health: 130, poise: 100, lastHit: -10, state: { kind: 'up' } } as Vitals };
  let foe = { pos: [0, 0, 0] as Vec3, facing: 0, act: { ...initAct<string>(), nextInstance: 100_000_001 } as ActState<string>, vitals: { health: x.category.vitals.health, poise: x.category.vitals.poise, lastHit: -10, state: { kind: 'up' } } as Vitals };
  let incoming = new Map<ActorId, Incoming[]>(), guarded = new Map<ActorId, Guarded[]>(), landed: Hit[] = [];
  let projectiles: readonly Projectile[] = [];
  const out: DuelTick[] = [];
  const chest = (p: Vec3): Vec3 => [p[0], p[1] + 1.2, p[2]];
  for (let tick = 0; tick < (x.ticks ?? 150); tick += 1) {
    const time = tick * DT;
    const body = (b: { pos: Vec3; facing: number }): Body => ({ pos: b.pos, vel: [0, 0, 0], facing: b.facing, facingVel: 0, grounded: true });
    const holding = x.press !== null && tick >= x.press;
    const laxIntent: Intent<string> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: chest(foe.pos), want: x.press === tick ? 'guard' : holding && lax.act.upper === null && lax.act.body === null ? 'block' : null, holding, target: FOE };
    const foeIntent: Intent<string> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: chest(lax.pos), want: tick === 0 ? x.attack : null, holding: true, target: LAX };
    const ctx = (k: Kit<string>, id: ActorId, a: typeof lax, i: Intent<string>, other: typeof lax) => ({
      kit: k, intent: i, incoming: incoming.get(id) ?? [], guarded: guarded.get(id) ?? [], vitals: a.vitals, body: body(a), dt: { body: DT, upper: DT }, time, tick,
      target: { pos: other.pos, vel: [0, 0, 0] as Vec3 }, landed: landed.filter((h) => h.by.actor === id),
    });
    const lo = stamp(stepAct(lax.act, ctx(kit, LAX, lax, laxIntent, foe)), LAX), fo = stamp(stepAct(foe.act, ctx(foeKit, FOE, foe, foeIntent, lax)), FOE);
    const move = (p: Vec3, w: Vec3): Vec3 => [p[0] + w[0] * DT, 0, p[2] + w[2] * DT];
    lax = { ...lax, pos: move(lax.pos, lo.want), act: lo.state };
    foe = { ...foe, pos: apart(move(foe.pos, fo.want), lax.pos), act: fo.state };
    const r = resolve({
      time, dt: DT, projectiles, space: OPEN, last: null, controlled: LAX, wards: [],
      actors: [
        { id: LAX, faction: 'ayodhya', body: body(lax), vitals: lax.vitals, act: lo, kit, intent: laxIntent, shielded: false },
        { id: FOE, faction: 'rakshasa', body: body(foe), vitals: foe.vitals, act: fo, kit: foeKit, intent: foeIntent, shielded: false },
      ],
      hurtboxes: [...standing(LAX, lax.pos), ...standing(FOE, foe.pos)],
      bone: (id, _role, local) => { const p = id === LAX ? lax.pos : foe.pos; return [p[0] + local[0], p[1] + 1.45 + local[1], p[2] + local[2]]; },
    });
    lax = { ...lax, vitals: r.vitals.get(LAX)! };
    foe = { ...foe, vitals: r.vitals.get(FOE)! };
    projectiles = r.projectiles;
    landed = [...r.hits];
    incoming = new Map();
    guarded = new Map();
    const add = <V>(m: Map<ActorId, V[]>, id: ActorId, v: V) => m.set(id, [...(m.get(id) ?? []), v]);
    for (const p of r.parries) add(guarded, p.by.actor, { kind: 'parry', dir: [0, 0, 1], push: 0 });
    for (const h of r.hits) {
      if (h.guarded !== undefined) add(guarded, h.to, { kind: h.guarded, dir: h.dir, push: h.push });
      else add(incoming, h.to, { reaction: h.reaction, dir: h.dir, push: h.push, ...(h.sure ? { sure: true as const } : {}) });
    }
    out.push({ tick, lax: lo, foe: fo, hits: r.hits, parries: r.parries, laxVitals: lax.vitals });
  }
  return out;
}

/** Capsules collide in the world: a demon lunging into him stops this far from his centre, on the side it came from. */
const GAP = 0.65;
function apart(p: Vec3, from: Vec3): Vec3 {
  const dx = p[0] - from[0], dz = p[2] - from[2];
  const l = Math.hypot(dx, dz);
  if (l >= GAP) return p;
  const [ux, uz] = l > 1e-6 ? [dx / l, dz / l] : [0, -1];
  return [from[0] + ux * GAP, 0, from[2] + uz * GAP];
}

function stamp(o: ActOut<string>, id: ActorId): ActOut<string> {
  return { ...o, live: o.live.map((l) => ({ ...l, ref: { ...l.ref, actor: id } })) };
}

/** The first tick the demon's attack lands on Laxman, and the hit. */
export function firstLanding(run: readonly DuelTick[]): { tick: number; hit: Hit } | null {
  for (const t of run) {
    const h = t.hits.find((x) => x.to === LAX);
    if (h) return { tick: t.tick, hit: h };
  }
  for (const t of run) if (t.parries.length > 0) return { tick: t.tick, hit: null as never };
  return null;
}
