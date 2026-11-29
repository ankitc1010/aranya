import { DT, wrapAngle, type Vec2, type Vec3 } from '../../src/sim/math';
import type { ActorId, Body, Intent, Percept } from '../../src/sim/combat/actor';
import { capabilities, kitOf, reachOf, type AttackDef, type CategoryDef } from '../../src/sim/combat/foe';
import { decideFoe } from '../../src/sim/combat/foe';
import { initAct, type ActState, type MoveRef } from '../../src/sim/combat/moves';
import { perceive } from '../../src/sim/combat/perceive';
import { direct, initSquad, ordersOf, squadEvents, type SquadEvent, type TokenKind } from '../../src/sim/combat/squad';
import type { CombatSpace } from '../../src/sim/combat/space';

/**
 * A rehearsal world for F1's systems before P1's engine: the real perceive, director and brain over a stand-in act, move and
 * resolve. The stand-in plays an attack's phases for their seconds, tracks during the windup, carries a lunge over the active
 * phase, and lands a hit when the hero stands inside the shape on any tick of its live window (a missile on the tick it
 * leaves, when no static blocks it, unless it pierces). It is not the engine; the gates on the real world replace it.
 */

export interface Hero { readonly at: Vec2 }
export type Log =
  | { readonly kind: 'attack'; readonly actor: ActorId; readonly move: string; readonly instance: number; readonly t: number }
  | { readonly kind: 'hit' | 'miss'; readonly actor: ActorId; readonly move: string; readonly instance: number; readonly t: number }
  | (SquadEvent & { readonly t: number });

interface Demon {
  readonly id: ActorId;
  readonly def: CategoryDef<string>;
  body: Body;
  act: ActState<string>;
  last: Intent<string> | null;
  percept: Percept;
  landed: boolean;
}

const HERO = 1 as ActorId;
const ground = (p: Vec3): Vec2 => [p[0], p[2]];

/** Whether ground point `p` lies inside an attack's first hit, from a user at `at` facing `yaw`. */
function inside(a: AttackDef, at: Vec2, yaw: number, p: Vec2, space: CombatSpace): boolean {
  const s = a.hits[0].shape;
  const f: Vec2 = [Math.sin(yaw), Math.cos(yaw)], r: Vec2 = [Math.cos(yaw), -Math.sin(yaw)];
  const d: Vec2 = [p[0] - at[0], p[1] - at[1]];
  const ahead = d[0] * f[0] + d[1] * f[1], side = d[0] * r[0] + d[1] * r[1];
  switch (s.kind) {
    case 'line': return ahead >= 0 && ahead <= s.length && Math.abs(side) <= s.width / 2 + 0.3;
    case 'arc': {
      const dist = Math.hypot(ahead, side);
      return dist <= s.radius + 0.3 && dist >= s.inner && Math.abs(Math.atan2(side, ahead)) <= s.angle / 2;
    }
    case 'ring': {
      const dist = Math.hypot(ahead - s.ahead, side);
      return dist <= s.outer + 0.3 && dist >= s.inner;
    }
    case 'blade': return Math.hypot(ahead, side) <= reachOf(a);
    case 'missile': {
      const blocked = space.ray([at[0], 1.5, at[1]], [p[0], 1.2, p[1]]) !== null;
      return Math.hypot(ahead, side) <= reachOf(a) && (!blocked || a.hits[0].throughWalls === true);
    }
    case 'ward': return Math.hypot(ahead, side) <= s.radius;
  }
}

/** Actor time from the attack's start to where its first hit's live window opens and closes. */
function liveWindow(a: AttackDef): readonly [number, number] {
  const starts = { windup: 0, active: a.windup, recover: a.windup + a.active };
  const durs = { windup: a.windup, active: a.active, recover: a.recover };
  const at = (m: readonly [string, number]) => starts[m[0] as keyof typeof starts] + durs[m[0] as keyof typeof durs] * m[1];
  const live = a.hits[0].live;
  if (live === undefined) return [a.windup, a.windup + a.active];
  if (live === 'any') return [0, a.windup + a.active + a.recover];
  return [at(live[0]), live[1] === 'end' ? a.windup + a.active + a.recover : at(live[1])];
}

export function rehearse(o: {
  readonly squad: readonly { readonly def: CategoryDef<string>; readonly at: Vec2 }[];
  /** The scripted hero, asked once a tick with where the demons stand. */
  readonly hero: (t: number, demons: readonly Vec2[]) => Hero;
  readonly seconds: number;
  readonly space: CombatSpace;
}): { readonly log: readonly Log[]; readonly path: (who: ActorId) => readonly Vec2[] } {
  const demons: Demon[] = o.squad.map((s, k) => {
    const id = (100 + k) as ActorId;
    const h: Vec2 = [0, 0];
    return { id, def: s.def, body: { pos: [s.at[0], 0, s.at[1]], vel: [0, 0, 0], facing: Math.atan2(h[0] - s.at[0], h[1] - s.at[1]), facingVel: 0, grounded: true }, act: initAct(), last: null, percept: { hostiles: [], threats: [] }, landed: false };
  });
  const paths = new Map<ActorId, Vec2[]>(demons.map((d) => [d.id, []]));
  let squad = initSquad();
  let heroAt: Vec2 | null = null;
  const log: Log[] = [];
  let started: MoveRef[] = [];
  let ended = new Map<ActorId, number[]>();
  for (let tick = 0; tick * DT < o.seconds; tick += 1) {
    const time = tick * DT;
    const hero = o.hero(time, demons.map((d) => ground(d.body.pos)));
    const vel: Vec3 = heroAt === null ? [0, 0, 0] : [(hero.at[0] - heroAt[0]) / DT, 0, (hero.at[1] - heroAt[1]) / DT];
    heroAt = hero.at;
    const heroBody: Body = { pos: [hero.at[0], 0, hero.at[1]], vel, facing: Math.PI, facingVel: 0, grounded: true };
    const percepts = perceive({
      time,
      actors: [{ id: HERO, faction: 'ayodhya', body: heroBody, senses: { sight: 0, fov: 0, hearing: 0, memory: 0 }, height: 1.8, stance: 'stand' as const }, ...demons.map((d) => ({ id: d.id, faction: 'rakshasa' as const, body: d.body, senses: d.def.senses, height: 1.85, stance: 'stand' as const }))],
      last: new Map(demons.map((d) => [d.id, d.percept])),
      projectiles: [],
      started,
      blows: [],
      space: o.space,
      tick,
    });
    const done = new Map<ActorId, number[]>(demons.map((d) => [d.id, []]));
    started = [];
    squad = direct(squad, {
      time,
      heroes: [{ id: HERO, pos: hero.at, facing: heroBody.facing, speed: Math.hypot(vel[0], vel[2]), controlled: true, up: true, ward: null }],
      struck: [],
      squad: demons.map((d) => {
        const run = d.act.body ?? d.act.upper;
        const token = run ? d.def.attacks.find((a) => a.id === run.move)?.token : undefined;
        return { id: d.id, pos: ground(d.body.pos), percept: percepts.get(d.id)!, ...capabilities(d.def), asking: run && token ? { kind: token as TokenKind, instance: run.instance } : null, done: ended.get(d.id) ?? [] };
      }),
    });
    for (const e of squadEvents(squad)) log.push({ ...e, t: time });
    for (const d of demons) {
      d.percept = percepts.get(d.id)!;
      const intent = decideFoe(d.def, { self: d.id, body: d.body, vitals: { health: d.def.vitals.health, poise: d.def.vitals.poise, lastHit: -10, state: { kind: 'up' } }, act: d.act, last: d.last, percept: d.percept, orders: ordersOf(squad).get(d.id)!, time });
      d.last = intent;
      const kit = kitOf(d.def);
      if (intent.want && kit.moves[intent.want]) {
        const a = d.def.attacks.find((x) => x.id === intent.want)!;
        const track = a.track ?? 'body';
        if (d.act.body === null && d.act.upper === null && (d.act.ready[a.id] ?? -1) <= time) {
          const run = { move: a.id, t: 0, instance: d.act.nextInstance, dir: [0, 1] as Vec2, struck: [] };
          d.act = { ...d.act, [track]: run, nextInstance: d.act.nextInstance + 1 };
          d.landed = false;
          log.push({ kind: 'attack', actor: d.id, move: a.id, instance: run.instance, t: time });
          started.push({ actor: d.id, move: a.id, instance: run.instance });
        }
      }
      for (const track of ['body', 'upper'] as const) {
        const run = d.act[track];
        if (!run) continue;
        const a = d.def.attacks.find((x) => x.id === run.move)!;
        const t = run.t + DT;
        const [opens, closes] = liveWindow(a);
        if (t < a.windup) {
          const want = Math.atan2(hero.at[0] - d.body.pos[0], hero.at[1] - d.body.pos[2]);
          const turn = wrapAngle(want - d.body.facing);
          d.body = { ...d.body, facing: d.body.facing + Math.sign(turn) * Math.min(Math.abs(turn), a.tracking * DT) };
        }
        if (track === 'body' && a.drive?.kind === 'lunge' && t >= a.windup && t < a.windup + a.active) {
          const step = (a.drive.distance / a.active) * DT;
          d.body = { ...d.body, pos: [d.body.pos[0] + Math.sin(d.body.facing) * step, 0, d.body.pos[2] + Math.cos(d.body.facing) * step] };
        }
        const missile = a.hits[0].shape.kind === 'missile';
        const live = missile ? run.t < opens && t >= opens : t >= opens && run.t <= closes;
        if (live && !d.landed && inside(a, ground(d.body.pos), d.body.facing, hero.at, o.space)) d.landed = true;
        if (t >= a.windup + a.active + a.recover) {
          log.push({ kind: d.landed ? 'hit' : 'miss', actor: d.id, move: a.id, instance: run.instance, t: time });
          done.get(d.id)!.push(run.instance);
          d.act = { ...d.act, [track]: null, ready: { ...d.act.ready, [a.id]: time + a.cooldown } };
        } else d.act = { ...d.act, [track]: { ...run, t } };
      }
      if (d.act.body === null) {
        const v = intent.move;
        d.body = { ...d.body, pos: [d.body.pos[0] + v.dir[0] * v.speed * DT, 0, d.body.pos[2] + v.dir[1] * v.speed * DT] };
        if (intent.aim) d.body = { ...d.body, facing: Math.atan2(intent.aim[0] - d.body.pos[0], intent.aim[2] - d.body.pos[2]) };
        else if (v.speed > 0) d.body = { ...d.body, facing: Math.atan2(v.dir[0], v.dir[1]) };
      }
      paths.get(d.id)!.push(ground(d.body.pos));
    }
    ended = done;
  }
  return { log, path: (who) => paths.get(who) ?? [] };
}
