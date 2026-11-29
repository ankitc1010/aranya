import { DT, springAngle, wrapAngle, type Radians, type Seconds, type Vec2, type Vec3 } from '../math';
import { hasVerb, type InputFrame } from '../input';
import { copyPose, createPose, forward, rotateVec, type Pose } from '../pose';
import type { Cue, HeroView, MechanicSpec, PropPose, Strike } from '../mechanic';
import { HOSTILE, NO_ORDERS, type ActorId, type ActorSpec, type Body, type BrainCtx, type Faction, type FoeView, type HurtboxDef, type HurtZone, type Intent, type Orders, type Percept, type Vitals, type VitalState } from './actor';
import { checkKit, initAct, stepAct, windowSpan, type ActEvent, type ActOut, type ActState, type Guarded, type Incoming, type MoveRef } from './moves';
import type { CombatButton, ControlSettings } from './controls';
import type { ArenaDef } from './arena';
import { shapeReach, type TelegraphCue } from './foe';
import { initEncounter, type EncounterDef, type EncounterState, type Spawn } from './encounter';
import { stepFoes } from './foe-systems';
import { guardClassOf, projectileStep, resolve, type Hit, type Impact, type PlacedHurtbox, type Projectile, type ResolveOut, type Ward } from './resolve';
import { initFocus, stepFocus, type FocusEvent, type FocusState } from './time';
import { LENS, initLens as initLensState, lensView, stepLens, type LensState } from './lens';
import { heroLook, type HeroLook, type PlayerBrain } from './hero-brain';
import { OWNER_CALLS } from './hero-calls';
import { initSquad, type Role, type SquadState } from './squad';
import { BROTHERS } from './brothers';
import type { CameraView } from '../camera';
import type { Character, Joint, SeamWarning } from '../character';
import { heightAt, seeded, type Heightfield, type Placement } from '../stage';
import { createProbe, type Probe, type SlideGroup, type TickRecord } from '../probe';
import { createPhysics, type Physics } from '../physics';
import { clipSource, createAnimator, type PoseAnimator } from '../anim/animator';
import type { PoseDrive } from '../anim/motion';
import { coastDistance, MOVE } from '../move';
import { aimTargets, offsetTo, type AimTarget, type AimView } from './aim';

export interface Clock {
  /** Real ticks since the stage began. */
  readonly tick: number;
  readonly realDt: Seconds;
  /** World time, the sum of scaled dts. */
  readonly time: Seconds;
  readonly worldDt: Seconds;
  /** Each actor's dt per track: the hero's from FocusState.scales, everyone else's the world's. */
  dtOf(actor: ActorId, track: 'body' | 'upper'): Seconds;
}

/** Maps keep insertion order, which is spawn order: iteration is deterministic. */
export interface WorldState {
  readonly roster: ReadonlyMap<ActorId, ActorSpec>;
  readonly hero: ActorId;
  readonly bodies: ReadonlyMap<ActorId, Body>;
  readonly vitals: ReadonlyMap<ActorId, Vitals>;
  readonly acts: ReadonlyMap<ActorId, ActState<string>>;
  readonly percepts: ReadonlyMap<ActorId, Percept>;
  readonly orders: ReadonlyMap<ActorId, Orders>;
  readonly intents: ReadonlyMap<ActorId, Intent<string>>;
  readonly incoming: ReadonlyMap<ActorId, readonly Incoming[]>;
  /** Guarded hits resolve logged last tick, by defender: the act step starts the block's jolt, the deflect or the break. */
  readonly guarded: ReadonlyMap<ActorId, readonly Guarded[]>;
  readonly projectiles: readonly Projectile[];
  readonly wards: readonly Ward[];
  readonly squad: SquadState;
  readonly focus: FocusState;
  readonly lens: LensState;
  readonly encounter: EncounterState | null;
  readonly events: readonly WorldEvent[];
  /**
   * The last swap: the real time, where the brother left stood (the camera pivot glides from there), the brother it
   * handed the player, shielded until `shield` world time, and whether the camera cuts behind a fade instead.
   */
  readonly swap: { readonly at: Seconds; readonly from: Vec3; readonly by: ActorId; readonly shield: Seconds; readonly cut: boolean } | null;
}

/** Facts one system leaves for another's next tick, and for cues and the probe. */
export type WorldEvent =
  | { readonly kind: 'hit'; readonly hit: Hit }
  /** `finisher`: the killing blow was a finisher's cut. */
  | { readonly kind: 'kill'; readonly victim: ActorId; readonly by: ActorId; readonly last: boolean; readonly finisher: boolean }
  | { readonly kind: 'perfectDodge'; readonly actor: ActorId }
  | { readonly kind: 'telegraph'; readonly actor: ActorId; readonly move: string; readonly cue: TelegraphCue }
  | { readonly kind: 'heroDown'; readonly by: ActorId }
  | { readonly kind: 'checkpoint'; readonly name: string }
  | { readonly kind: 'attack'; readonly actor: ActorId; readonly move: string; readonly instance: number }
  /** A move instance with hits ended without landing one. */
  | { readonly kind: 'miss'; readonly ref: MoveRef }
  /** A projectile stopped: in a body, by bone, or in the ground, a wall or a tree. */
  | { readonly kind: 'impact'; readonly impact: Impact }
  /** `actor` dodged the guided projectile `projectile` of `by`: its lock broke and it flies past. */
  | { readonly kind: 'dodge'; readonly actor: ActorId; readonly by: MoveRef; readonly projectile: number }
  | { readonly kind: 'role'; readonly actor: ActorId; readonly role: Role }
  /** The player now plays `to`. */
  | { readonly kind: 'swap'; readonly from: ActorId; readonly to: ActorId }
  | { readonly kind: 'swapRefused' }
  /** A perfect parry: `by` is the guard's move, `to` the attacker it staggered. */
  | { readonly kind: 'parry'; readonly by: MoveRef; readonly to: ActorId }
  | { readonly kind: 'flank'; readonly actor: ActorId; readonly at: Vec2 }
  | { readonly kind: 'wave'; readonly name: string };

/** Its pose buffer is written in place. */
export interface ActorFrame {
  readonly id: ActorId;
  readonly faction: Faction;
  readonly file: string;
  readonly pos: Vec3;
  readonly yaw: Radians;
  readonly pose: Pose;
  readonly face: string;
  /** The body move playing, or `loco`. */
  readonly move: string;
  /** The upper-track move playing over it; null or absent when none. */
  readonly upper?: string | null;
  readonly health: number;
  /** Whom its intent is after: a demon's brother, a brother's demon. */
  readonly target?: ActorId | null;
  /** A demon's running attack's next hit, as the brothers' brains saw it this tick: what a parry cue reads. */
  readonly attack?: FoeView['attack'];
}

export interface WorldFrame {
  readonly tick: number;
  readonly hero: ActorId;
  readonly actors: readonly ActorFrame[];
  readonly projectiles: readonly { readonly id: number; readonly owner: ActorId; readonly faction: Faction; readonly kind: Projectile['spec']['kind']; readonly pos: Vec3; readonly vel: Vec3 }[];
  /** The rekhas standing: where, how big, and world seconds since it rose and until it falls. */
  readonly wards: readonly { readonly id: number; readonly at: Vec3; readonly radius: number; readonly height: number; readonly age: Seconds; readonly left: Seconds }[];
  readonly camera: CameraView;
  readonly focus: { readonly scale: number; readonly meter: number; readonly mode: FocusState['mode']['kind'] };
  readonly cues: readonly (Cue | CombatCue)[];
  /** Mechanics' prop poses, by placement index. */
  readonly props: ReadonlyMap<number, PropPose>;
  /** This tick's world events. */
  readonly events: readonly WorldEvent[];
  readonly hud: Hud;
}

export interface Hud {
  readonly health: number;
  readonly maxHealth: number;
  /** Divya Drishti's meter, 0..1. */
  readonly meter: number;
  /** Real seconds left in a last stand, or null. */
  readonly lastStand: Seconds | null;
  /** Per button, the share of its cooldown done: 1 is ready. A button absent here is always ready. */
  readonly ready: { readonly [K in CombatButton]?: number };
  /** What each contextual button does now, by the brother the player plays. */
  readonly label: HudLabel;
  readonly reticle: { readonly aiming: boolean; readonly target: ActorId | null; readonly zone: HurtZone | null };
  /** The swap's white-gold fade over the view, 0 to 1, when the camera cuts instead of gliding. */
  readonly fade: number;
  /** A swap was refused this tick: the button shakes. */
  readonly refused: boolean;
  /** The brother the player is not playing, or null on a stage with one hero. */
  readonly brother: { readonly hero: HeroName; readonly health: number; readonly maxHealth: number; readonly state: 'up' | 'down'; readonly revive: number } | null;
}

export type HeroName = HudLabel['hero'];

/** Laxman's `parry` is the gold glint on Aim while the guard's parry is ready. */
export type HudLabel =
  | { readonly hero: 'ram'; readonly fire: 'fire' | 'quickDraw' | 'staff'; readonly dodge: 'roll' | 'dive' | 'slide'; readonly jump: 'jump' | 'leap' }
  | { readonly hero: 'laxman'; readonly fire: 'strike' | 'counter' | 'finish'; readonly dodge: 'evade' | 'slide'; readonly jump: 'jump' | 'leap'; readonly parry: boolean };

export type CombatCue =
  | { readonly kind: 'telegraph'; readonly actor: ActorId; readonly cue: TelegraphCue; readonly at: Vec3 }
  | { readonly kind: 'hitmark'; readonly zone: 'head' | 'body'; readonly at: Vec3 }
  | { readonly kind: 'focus'; readonly on: boolean }
  | { readonly kind: 'killcam'; readonly on: boolean };

export interface World {
  tick(input: InputFrame): void;
  configure(settings: ControlSettings): void;
  /**
   * The story's door (S2): at the start of the next tick these brothers stand here, as at a respawn, keeping their
   * health, with the camera behind the one the player plays. A cutscene ends with it, so play resumes where it left them.
   */
  place(at: readonly { readonly id: ActorId; readonly at: Vec2; readonly yaw: Radians }[]): void;
  readonly frames: { readonly prev: WorldFrame; readonly cur: WorldFrame };
  /** The hero's animation and input measurements, tick by tick. */
  readonly probe: Probe;
  /** Load-time warnings: a missing optional clip, an unmet motion need. */
  readonly warnings: readonly SeamWarning[];
  /** Last tick's work: animator steps and precise capsule moves, what a second hero adds. */
  readonly work: { readonly animators: number; readonly precise: number };
}

export interface WorldSetup {
  /** The brothers on the stage, the first controlled at the start. */
  readonly heroes: readonly [ActorSpec, ...ActorSpec[]];
  readonly spawn: { readonly at: Vec3; readonly yaw: Radians };
  readonly arena: ArenaDef | null;
  readonly encounter: EncounterDef | null;
  readonly settings: ControlSettings;
  /** The stage's terrain, its placed props and the mechanics that own some of them; `seed` seeds each mechanic. */
  readonly scene: { readonly ground: Heightfield; readonly placements: readonly Placement[]; readonly mechanics: readonly MechanicSpec[]; readonly seed: number };
  /** Every character the roster can name, by file, parsed at the boundary: the hero's and each category's model. */
  readonly characters: ReadonlyMap<string, Character>;
}

/**
 * Builds the world: Rapier with the stage's props and the arena's blocks, and the hero; then ticks every
 * system in SYSTEMS order. Each system returns only its own table, and nothing reads a table before the system that
 * writes it has run this tick, except as last tick's value.
 *
 * Where the slice's game ran its pieces, the systems now run them:
 *   decide    the hero brain reads the input against last tick's camera; demons' brains read percepts and orders
 *   act       stepAct per actor on its own dt (Clock.dtOf), so slow motion slows the world and Ram's upper track less
 *   move      physics moves each capsule by want · body dt; the facing springs toward its goal on the same dt
 *   pose      the animator on M1's motion source (createAnimator(ch, clipSource(ch, needs))); hurtboxes from the pose
 *   resolve   hits, projectiles and vitals; then the stage's mechanics, whose strikes reach the hero next tick
 *   lens      the camera on real dt
 * A gym (an arena and no encounter) runs no demon code: encounter, perceive and direct run only with an encounter.
 */
export async function createWorld(setup: WorldSetup): Promise<World> {
  const { ground, placements, mechanics, seed } = setup.scene;
  const physics = await createPhysics(ground, placements);
  const onGround = (x: number, z: number) => heightAt(ground, x, z);
  const arena = setup.arena;
  for (const b of arena?.blocks ?? []) physics.addStatic({ ...b, at: [b.at[0], onGround(b.at[0], b.at[2]) + b.at[1], b.at[2]] });

  const warnings: SeamWarning[] = [];
  const live = new Map<ActorId, Live>();
  const join = (spec: ActorSpec, at: Vec3, yaw: Radians) => {
    const ch = setup.characters.get(spec.file);
    if (ch === undefined) throw new Error(`${spec.file}: the world has no character file for actor ${spec.id}; pass it in WorldSetup.characters`);
    const errors = checkKit(spec.kit, spec.file);
    if (errors.length > 0) throw new Error(`${spec.file}: kit errors ${JSON.stringify(errors)}`);
    const radius = ch.height * RADIUS_PER_HEIGHT;
    physics.addActor(spec.id, at, radius, ch.height);
    const joints = ch.rig.names.length;
    const role = (bone: string, what: string): Joint => {
      const joint = ch.rig.roles[bone];
      if (joint === undefined) throw new Error(`${spec.file}.json: ${what} names bone role "${bone}", which skeleton.roles lacks`);
      return joint;
    };
    const boxes = spec.kit.hurtboxes.map((h) => ({ ...h, joint: role(h.bone, 'a hurtbox') }));
    for (const [move, d] of Object.entries(spec.kit.moves)) {
      for (const h of d.hits ?? []) if (h.shape.kind === 'blade' || h.shape.kind === 'missile') role(h.shape.bone, `move ${move}'s hit`);
    }
    const model = createPose(joints), lastModel = createPose(joints);
    forward(ch.rig, ch.rig.rest, model);
    forward(ch.rig, ch.rig.rest, lastModel);
    const needs = Object.values(spec.kit.moves).map((m) => m.motion);
    const a: Live = { spec, ch, anim: createAnimator(ch, clipSource(ch, needs)), radius, boxes, model, lastModel, root: { pos: at, yaw }, lastRoot: { pos: at, yaw }, held: false };
    live.set(spec.id, a);
    return a;
  };

  const heroes = setup.heroes;
  const brothers: ReadonlySet<ActorId> = new Set(heroes.map((h) => h.id));
  /** The brother the player plays: every hero hook reads him. A swap hands the player the other. */
  let hero = heroes[0];
  const heroLive = () => live.get(hero.id)!;
  const brotherOf = (id: ActorId) => heroes.find((h) => h.id !== id) ?? null;
  const spawnAt: Vec3 = [setup.spawn.at[0], onGround(setup.spawn.at[0], setup.spawn.at[2]), setup.spawn.at[2]];
  /** The first brother stands on the spawn or checkpoint, the other 1.4 m to his left and 0.8 m behind him. */
  const standAt = (at: Vec3, yaw: Radians, first: boolean): Vec3 => {
    if (first) return at;
    const x = at[0] + Math.cos(yaw) * BROTHER_AT.left - Math.sin(yaw) * BROTHER_AT.behind, z = at[2] - Math.sin(yaw) * BROTHER_AT.left - Math.cos(yaw) * BROTHER_AT.behind;
    return [x, onGround(x, z), z];
  };
  const heroBodies = heroes.map((spec, i): [ActorSpec, Body] => {
    const at = standAt(spawnAt, setup.spawn.yaw, i === 0);
    join(spec, at, setup.spawn.yaw);
    return [spec, { pos: at, vel: [0, 0, 0], facing: setup.spawn.yaw, facingVel: 0, grounded: true }];
  });
  const heroBody = heroBodies[0]![1];

  // Mechanics' actors join after the brothers, in stage order, with ids after the highest of theirs.
  const placed: [ActorSpec, Live][] = [];
  let nextId = Math.max(1, ...heroes.map((h) => h.id)) + 1;
  for (const m of mechanics) {
    for (const x of m.actors ?? []) {
      const spec: ActorSpec = { id: nextId++ as ActorId, faction: x.faction, file: x.file, kit: x.kit, brain: x.brain };
      placed.push([spec, join(spec, [x.at[0], onGround(x.at[0], x.at[1]), x.at[1]], x.yaw ?? 0)]);
    }
  }
  const bodyAt = (a: Live): Body => ({ pos: a.root.pos, vel: [0, 0, 0], facing: a.root.yaw, facingVel: 0, grounded: true });

  let settings = setup.settings;
  const probe = createProbe();
  const runs = mechanics.map((m, i) => ({ run: m.start(), rng: seeded(seed * 7919 + i + 1), first: placements.findIndex((p) => p.owner === i) }));
  const propPoses = new Map<number, PropPose>();
  let strikes: Strike[] = [];
  let look: Vec3 | null = null;
  let lookOffers: readonly { at: Vec3; radius: number }[] = [];
  let started: MoveRef[] = [];
  /** Instances that landed a hit, and instances whose missiles are still in the air, for the `miss` event. */
  const struckBy = new Set<number>();
  const flying = new Map<number, MoveRef>();
  let telegraphCues: CombatCue[] = [];
  let lastDemon: ActorId | null = null;
  let finishing: ResolveOut['finishing'] = null;
  /** Each brother's last stand spent since the last checkpoint. */
  const lastStandUsed = new Set<ActorId>();
  /** The attacker of each brother's last perfect parry, and the tick it was logged, while his deflect runs. */
  const parried = new Map<ActorId, { readonly to: ActorId; readonly tick: number }>();

  /**
   * The focus step's own inputs this tick: the Divya Drishti button (a tap toggles, or a hold runs it, by
   * OWNER_CALLS.focus); last tick's shoot-dodge (a hero body move that lunges into the air with the bow free); the
   * kill cam's prediction; the arrow it rides gone; the hero up again from a last stand.
   */
  const heroFocus = (input: InputFrame, s: WorldState): FocusEvent[] => {
    const out: FocusEvent[] = [];
    const press = hasVerb(input.pressed, 'focus'), lift = hasVerb(input.released, 'focus');
    if (press || (OWNER_CALLS.focus === 'hold' && lift)) out.push({ kind: 'toggle' });
    const last = lastActs.get(hero.id);
    for (const e of last?.events ?? []) {
      if (e.kind !== 'started') continue;
      const d = hero.kit.moves[e.ref.move];
      if (d?.track === 'body' && d.upper === 'free' && d.drive?.kind === 'lunge' && d.drive.air !== undefined) out.push({ kind: 'dive' });
    }
    if (finishing !== null && s.focus.mode.kind !== 'killcam') out.push({ kind: 'finishing', by: { projectile: finishing.projectile }, victim: finishing.victim });
    // The finisher's kill cam: a finisher started on the last demon; its killing cut holds it; its moves ending lets it go.
    const executes = (move: string | undefined) => move !== undefined && (hero.kit.moves[move]?.hits ?? []).some((h) => h.execute);
    const aimed = s.intents.get(hero.id)?.target ?? null;
    for (const e of last?.events ?? []) {
      if (e.kind === 'started' && executes(e.ref.move) && hero.kit.moves[e.ref.move]!.then !== undefined && aimed !== null && aimed === lastDemon && s.focus.mode.kind !== 'killcam') {
        out.push({ kind: 'finishing', by: { instance: e.ref.instance }, victim: aimed });
      }
    }
    const m = s.focus.mode;
    if (m.kind === 'killcam' && 'projectile' in m.by) {
      const followed = m.by.projectile;
      if (!s.projectiles.some((q) => q.id === followed)) out.push({ kind: 'landed', by: m.by });
    }
    if (m.kind === 'killcam' && 'instance' in m.by) {
      if (s.events.some((e) => e.kind === 'hit' && e.hit.by.actor === hero.id && e.hit.to === m.victim && e.hit.lethal)) out.push({ kind: 'cut' });
      if (!executes(s.acts.get(hero.id)!.body?.move)) out.push({ kind: 'landed', by: m.by });
    }
    // A blow of his own lands with a hit-stop, longer for a heavier reaction; a finisher's cut on a lesser demon the longest.
    let stop = 0;
    for (const e of s.events) {
      if (e.kind !== 'hit' || e.hit.by.actor !== hero.id || e.hit.guarded !== undefined) continue;
      const spec = hero.kit.moves[e.hit.by.move]?.hits?.[e.hit.part];
      if (spec === undefined || spec.shape.kind === 'missile') continue;
      stop = Math.max(stop, spec.execute ? (e.hit.lethal && e.hit.to !== lastDemon ? HITSTOP.finisher : 0) : HITSTOP[e.hit.reaction]);
    }
    if (stop > 0) out.push({ kind: 'hitstop', length: stop });
    const before = lastVitals.get(hero.id) ?? 'up', now = s.vitals.get(hero.id)!.state.kind;
    if (before === 'lastStand' && now === 'up') out.push({ kind: 'recovered' });
    for (const h of heroes) lastVitals.set(h.id, s.vitals.get(h.id)!.state.kind);
    return out;
  };
  const lastVitals = new Map<ActorId, VitalState['kind']>();

  /** A brother's kit as resolve sees it: the last stand is the controlled brother's, when the owner's call allows one now. */
  const heroKit = (id: ActorId, meter: number) => {
    const kit = (heroes.find((h) => h.id === id) ?? hero).kit;
    const call = OWNER_CALLS.lastStand;
    if (id === hero.id && meter >= call.minMeter && (call.every || !lastStandUsed.has(id))) return kit;
    const { lastStand: _, ...without } = kit;
    return without;
  };

  /** Both brothers back at the encounter's checkpoint, or the spawn, at full health with the meter as it was. */
  const respawn = (s: WorldState): WorldState => {
    const cp = s.encounter?.checkpoint ?? null;
    const at: Vec3 = cp === null ? spawnAt : [cp.at[0], onGround(cp.at[0], cp.at[1]), cp.at[1]];
    const yaw = cp === null ? setup.spawn.yaw : cp.yaw;
    const bodies = new Map(s.bodies), vitals = new Map(s.vitals), acts = new Map(s.acts);
    for (const spec of [hero, ...heroes.filter((h) => h.id !== hero.id)]) {
      physics.removeActor(spec.id);
      live.delete(spec.id);
      const p = standAt(at, yaw, spec === hero);
      join(spec, p, yaw);
      bodies.set(spec.id, { pos: p, vel: [0, 0, 0], facing: yaw, facingVel: 0, grounded: true });
      vitals.set(spec.id, fullVitals(spec.kit));
      acts.set(spec.id, { ...initAct<string>(), nextInstance: s.acts.get(spec.id)!.nextInstance });
    }
    parried.clear();
    return {
      ...s, bodies, vitals, acts,
      incoming: new Map([...s.incoming].filter(([id]) => !brothers.has(id))),
      guarded: new Map([...s.guarded].filter(([id]) => !brothers.has(id))),
      lens: initLens(bodies.get(hero.id)!, heroLive().ch.height),
    };
  };

  let placing: Parameters<World['place']>[0] | null = null;
  /** The story's `place`, applied as `respawn` applies a checkpoint. */
  const stand = (s: WorldState, at: Parameters<World['place']>[0]): WorldState => {
    const bodies = new Map(s.bodies), acts = new Map(s.acts);
    for (const p of at) {
      const spec = heroes.find((h) => h.id === p.id);
      if (spec === undefined) continue;
      physics.removeActor(spec.id);
      live.delete(spec.id);
      const pos: Vec3 = [p.at[0], onGround(p.at[0], p.at[1]), p.at[1]];
      join(spec, pos, p.yaw);
      bodies.set(spec.id, { pos, vel: [0, 0, 0], facing: p.yaw, facingVel: 0, grounded: true });
      acts.set(spec.id, { ...initAct<string>(), nextInstance: s.acts.get(spec.id)!.nextInstance });
    }
    return { ...s, bodies, acts, lens: initLens(bodies.get(hero.id)!, heroLive().ch.height) };
  };

  /** Spawned actors join every table on this tick; despawned ones leave physics and every table. */
  const admit = (s: WorldState, spawn: readonly Spawn[], despawn: readonly ActorId[]): WorldState => {
    if (spawn.length === 0 && despawn.length === 0) return s;
    const gone = new Set(despawn);
    for (const id of gone) {
      physics.removeActor(id);
      live.delete(id);
    }
    const keep = <V>(m: ReadonlyMap<ActorId, V>) => new Map([...m].filter(([id]) => !gone.has(id)));
    const roster = keep(s.roster), bodies = keep(s.bodies), vitals = keep(s.vitals), acts = keep(s.acts), percepts = keep(s.percepts), orders = keep(s.orders), intents = keep(s.intents), incoming = keep(s.incoming);
    for (const sp of spawn) {
      const at: Vec3 = [sp.at[0], onGround(sp.at[0], sp.at[1]), sp.at[1]];
      const a = join(sp.spec, at, sp.yaw);
      roster.set(sp.spec.id, sp.spec);
      bodies.set(sp.spec.id, bodyAt(a));
      vitals.set(sp.spec.id, fullVitals(sp.spec.kit));
      acts.set(sp.spec.id, { ...initAct<string>(), nextInstance: instanceBase(sp.spec.id) });
      percepts.set(sp.spec.id, NO_PERCEPT);
      orders.set(sp.spec.id, sp.role === null ? NO_ORDERS : { ...NO_ORDERS, role: sp.role });
    }
    return { ...s, roster, bodies, vitals, acts, percepts, orders, intents, incoming, projectiles: s.projectiles.filter((p) => !gone.has(p.owner)) };
  };

  /**
   * A move instance with hits that stopped running this tick, done or cut, without landing one: one `miss`. One that
   * loosed missiles waits for its last projectile to go, since an arrow may land after its release has ended.
   */
  const misses = (s: WorldState, acts: ReadonlyMap<ActorId, ActOut<string>>, airborne: readonly Projectile[]): WorldEvent[] => {
    const out: WorldEvent[] = [];
    const settle = (ref: MoveRef) => {
      if (!struckBy.has(ref.instance)) out.push({ kind: 'miss', ref });
      struckBy.delete(ref.instance);
    };
    for (const [id, a] of acts) {
      const kit = s.roster.get(id)!.kit;
      for (const track of ['body', 'upper'] as const) {
        const was = s.acts.get(id)?.[track] ?? null;
        const now = a.state[track];
        if (was === null || now?.instance === was.instance) continue;
        const hits = kit.moves[was.move]?.hits ?? [];
        if (hits.length === 0) continue;
        const ref: MoveRef = { actor: id, move: was.move, instance: was.instance };
        if (hits.some((h) => h.shape.kind === 'missile') && airborne.some((p) => p.ref.instance === was.instance)) flying.set(was.instance, ref);
        else settle(ref);
      }
    }
    for (const [instance, ref] of flying) {
      if (airborne.some((p) => p.ref.instance === instance)) continue;
      flying.delete(instance);
      settle(ref);
    }
    return out;
  };

  /** Without an encounter, the kill cam watches the last hostile standing, as a gym's last training target. */
  const lastStanding = (s: WorldState): ActorId | null => {
    const up = [...s.roster.values()].filter((spec) => spec.faction !== hero.faction && s.vitals.get(spec.id)?.state.kind !== 'dead');
    return up.length === 1 ? up[0]!.id : null;
  };
  let landed: Hit[] = [];

  const everyone: [ActorSpec, Body][] = [...heroBodies, ...placed.map(([spec, a]): [ActorSpec, Body] => [spec, bodyAt(a)])];
  let state: WorldState = {
    roster: new Map(everyone.map(([spec]) => [spec.id, spec])),
    hero: hero.id,
    bodies: new Map(everyone.map(([spec, b]) => [spec.id, b])),
    vitals: new Map(everyone.map(([spec]) => [spec.id, fullVitals(spec.kit)])),
    acts: new Map(everyone.map(([spec]) => [spec.id, { ...initAct<string>(), nextInstance: instanceBase(spec.id) }])),
    percepts: new Map(everyone.map(([spec]) => [spec.id, NO_PERCEPT])),
    orders: new Map(everyone.map(([spec]) => [spec.id, NO_ORDERS])),
    intents: new Map(),
    incoming: new Map(),
    guarded: new Map(),
    projectiles: [],
    wards: [],
    squad: initSquad(),
    focus: initFocus(),
    lens: initLens(heroBody, heroLive().ch.height),
    encounter: setup.encounter === null ? null : initEncounter(setup.encounter),
    events: [],
    swap: null,
  };
  let lastActs: TickActs = new Map();
  let n = 0;
  // World time in ticks of scaled time, so full speed keeps time exactly tick · DT.
  let units = 0;
  let time = 0;

  const frame = (): FrameBuffer => ({
    tick: -1, hero: hero.id, wards: [], actors: heroBodies.map(([spec, b]) => actorFrame(live.get(spec.id)!, b, state.vitals.get(spec.id)!, null)), projectiles: [], camera: lensView(state.lens),
    focus: { scale: 1, meter: state.focus.meter, mode: 'real' }, cues: [], props: new Map(), events: [], hud: hudOf(state, hero, brotherOf(hero.id), null, null, 0, 1),
  });
  const frames = { prev: frame(), cur: frame() };

  const work = { animators: 0, precise: 0 };
  const world: World = {
    frames,
    probe,
    warnings,
    work,
    configure(s) {
      settings = s;
    },
    place(at) {
      placing = at;
    },
    tick(input) {
      if (placing !== null) {
        state = stand(state, placing);
        placing = null;
      }
      const tick = n++;
      const realDt = DT;
      let animators = 0, precise = 0;
      const events: WorldEvent[] = [];
      // 0-2 encounter, perceive, direct: demon code, only with an encounter (F1's stepFoes). Before them, a hero dead
      // for RESPAWN comes back at the checkpoint, or the spawn, and the encounter rewinds to it.
      const heroV = state.vitals.get(hero.id)!;
      const heroDied = heroV.state.kind === 'dead' && time - heroV.state.at >= RESPAWN;
      let prior = heroDied ? respawn(state) : state;
      if (heroDied) lastStandUsed.clear();
      if (setup.encounter !== null && prior.encounter !== null) {
        const fo = stepFoes({
          time, tick, hero: hero.id,
          actors: [...prior.roster.values()].map((spec) => {
            const stance = prior.intents.get(spec.id)?.move.stance ?? 'stand';
            return { id: spec.id, faction: spec.faction, body: prior.bodies.get(spec.id)!, vitals: prior.vitals.get(spec.id)!, act: prior.acts.get(spec.id)!, kit: spec.kit, height: live.get(spec.id)!.ch.height, stance, target: prior.intents.get(spec.id)?.target ?? null };
          }),
          projectiles: prior.projectiles, started, space: physics, percepts: prior.percepts, squad: prior.squad,
          encounter: { def: setup.encounter, state: prior.encounter }, heroDied, wards: prior.wards,
          struck: prior.events.flatMap((e) => (e.kind === 'hit' && brothers.has(e.hit.by.actor) ? [{ by: e.hit.by.actor, to: e.hit.to }] : e.kind === 'parry' ? [{ by: e.by.actor, to: e.to }] : [])),
        });
        events.push(...fo.events);
        if (fo.events.some((e) => e.kind === 'checkpoint')) lastStandUsed.clear();
        // A wave cleared gets every downed brother up at REVIVE_AT_WAVE.
        const cleared = prior.encounter.alive.length > 0 && fo.encounter !== null && fo.encounter.state.alive.length === 0;
        const vitals = !cleared ? prior.vitals : new Map([...prior.vitals].map(([id, v]) => [id, brothers.has(id) && v.state.kind === 'down' ? { ...v, health: prior.roster.get(id)!.kit.vitals.health * REVIVE_AT_WAVE, state: { kind: 'up' } as const } : v]));
        prior = { ...prior, vitals, percepts: fo.percepts, orders: new Map([...prior.orders, ...fo.orders]), squad: fo.squad, encounter: fo.encounter?.state ?? prior.encounter };
        if (fo.encounter !== null) {
          lastDemon = fo.encounter.last;
          prior = admit(prior, fo.encounter.spawn, fo.encounter.despawn);
        }
      } else lastDemon = lastStanding(prior);
      const percepts = prior.percepts;
      const orders = prior.orders;

      // 3 decide. A swap press is read first, so this tick's other presses go to the brother it hands the player.
      const real = prior.focus.real;
      if (hasVerb(input.pressed, 'swap')) {
        const other = brotherOf(hero.id);
        const refused = other === null || prior.vitals.get(other.id)!.state.kind !== 'up' || prior.vitals.get(hero.id)!.state.kind !== 'up'
          || prior.focus.mode.kind === 'killcam' || (prior.swap !== null && real - prior.swap.at < SWAP.cooldown);
        if (other === null || refused) events.push({ kind: 'swapRefused' });
        else {
          const a = prior.bodies.get(hero.id)!.pos, b = prior.bodies.get(other.id)!.pos;
          const chest = (p: Vec3): Vec3 => [p[0], p[1] + CHEST, p[2]];
          const cut = Math.hypot(b[0] - a[0], b[2] - a[2]) > SWAP.glideWithin || physics.ray(chest(a), chest(b)) !== null;
          events.push({ kind: 'swap', from: hero.id, to: other.id });
          hero = other;
          (hero.brain as PlayerBrain).reset();
          prior = { ...prior, hero: hero.id, swap: { at: real, from: a, by: hero.id, shield: time + SWAP.shield, cut } };
        }
      }
      const foes = foeViews(prior, lastDemon);
      const view = lensView(prior.lens);
      const yawNow = prior.lens.rig.yaw;
      const eye = view.eye;
      const pitch = prior.lens.rig.pitch;
      const hostileBoxes = placeBoxes([...live.values()].filter((a) => a.spec.faction !== hero.faction && prior.vitals.get(a.spec.id)?.state.kind !== 'dead'));
      const aimView = { yaw: yawNow, pitch, eye, fovY: view.fovY };
      const heroAt = prior.bodies.get(hero.id)!.pos;
      const targets = [...aimTargets(aimView, heroAt, hostileBoxes, physics), ...propTargets(aimView, heroAt, lookOffers, physics)];
      const intents = new Map<ActorId, Intent<string>>();
      for (const [id, spec] of prior.roster) {
        const base: BrainCtx = {
          self: id, body: prior.bodies.get(id)!, vitals: prior.vitals.get(id)!, act: prior.acts.get(id)!, last: prior.intents.get(id) ?? null,
          percept: percepts.get(id) ?? NO_PERCEPT, orders: orders.get(id) ?? NO_ORDERS, time,
        };
        const brain = spec.brain;
        const parry = parried.get(id)?.to ?? null;
        if (brothers.has(id) && id !== hero.id) {
          const bro = hero.id;
          intents.set(id, spec.ally === undefined ? STILL : spec.ally.decide({
            ...base, brother: { id: bro, body: prior.bodies.get(bro)!, vitals: prior.vitals.get(bro)!, act: prior.acts.get(bro)! },
            foes, wards: prior.wards, parried: parry, space: physics, seed, since: real - (prior.swap?.at ?? 0),
          }));
        } else if (brain.kind === 'hero') intents.set(id, brain.decide({ ...base, input, settings, view: { yaw: yawNow, pitch, eye }, targets, space: physics, foes, parried: parry }));
        else if (brain.kind === 'foe') intents.set(id, brain.decide(base));
        else throw new Error(`actor ${id}: an ally brain plays only a brother`);
      }

      // 4 focus, on real time, from last tick's facts and this tick's input.
      const focusEvents: FocusEvent[] = [...focusFrom(prior.events, hero.id), ...heroFocus(input, prior), ...(events.some((e) => e.kind === 'swap') ? [{ kind: 'swap' } as const] : [])];
      const focus = stepFocus(prior.focus, focusEvents, realDt);
      const worldDt = realDt * focus.scales.world;
      // Only the controlled brother gets a hero scale; his kit's fast track runs at heroUpper (Ram's bow, Laxman's body).
      const fast = hero.kit.fast ?? 'upper';
      const dtOf = (id: ActorId, track: 'body' | 'upper'): Seconds => (id !== hero.id ? worldDt : realDt * (track === 'upper' || fast === 'body' ? focus.scales.heroUpper : focus.scales.heroBody));

      // 5 act. Mechanics' strikes from last tick join the hits as the hero's incoming.
      const incomingOf = (id: ActorId): readonly Incoming[] => {
        const from = prior.incoming.get(id) ?? [];
        if (!brothers.has(id) || strikes.length === 0) return from;
        const b = prior.bodies.get(id)!, a = live.get(id)!;
        const struck = strikes.filter((s) => reaches(s, b.pos, a.radius, a.ch.height)).map((s): Incoming => {
          const dx = b.pos[0] - s.at[0], dz = b.pos[2] - s.at[2];
          const l = Math.hypot(dx, dz);
          return { reaction: 'flinch', dir: l > 1e-6 ? [dx / l, 0, dz / l] : [-Math.sin(b.facing), 0, -Math.cos(b.facing)], push: KNOCKBACK * s.power };
        });
        return [...from, ...struck];
      };
      const acts = new Map<ActorId, ActOut<string>>();
      for (const [id, spec] of prior.roster) {
        const intent = intents.get(id)!;
        const targetBody = intent.target === null ? null : prior.bodies.get(intent.target) ?? null;
        const out = stepAct(prior.acts.get(id)!, {
          kit: spec.kit, intent, incoming: incomingOf(id), guarded: prior.guarded.get(id) ?? [], vitals: prior.vitals.get(id)!, body: prior.bodies.get(id)!,
          dt: { body: dtOf(id, 'body'), upper: dtOf(id, 'upper') }, time, tick, target: targetBody === null ? null : { pos: targetBody.pos, vel: targetBody.vel },
          landed: landed.filter((h) => h.by.actor === id),
        });
        acts.set(id, stamp(out, id));
        const p = parried.get(id);
        if (p !== undefined && tick > p.tick + 1 && out.state.body?.move !== spec.kit.guarded?.parry) parried.delete(id);
      }

      // 6 move.
      const bodies = new Map<ActorId, Body>();
      for (const [id] of prior.roster) {
        const b = prior.bodies.get(id)!, out = acts.get(id)!, dt = dtOf(id, 'body');
        const c = physics.moveActor(id, [out.want[0] * dt, out.want[1] * dt, out.want[2] * dt], brothers.has(id));
        if (brothers.has(id)) precise += 1;
        const vel: Vec3 = [(c.pos[0] - b.pos[0]) / dt, (c.pos[1] - b.pos[1]) / dt, (c.pos[2] - b.pos[2]) / dt];
        const [facing, facingVel] = out.facing.goal === null ? spinDown(b.facing, b.facingVel, out.facing.halflife, dt) : springAngle(b.facing, b.facingVel, out.facing.goal, out.facing.halflife, dt);
        bodies.set(id, { pos: c.pos, vel, facing, facingVel, grounded: c.grounded });
      }
      physics.settle();

      const heroBodyAt = bodies.get(hero.id)!.pos;
      // 7 pose. A demon far from him or out of view poses every second tick, by its id's parity, covering both ticks'
      // time when it does; its body, hurtboxes and frame still follow its capsule every tick. The hero poses every tick.
      for (const [id] of prior.roster) {
        const a = live.get(id)!, b = bodies.get(id)!, out = acts.get(id)!, intent = intents.get(id)!;
        const coarse = !brothers.has(id) && (Math.hypot(b.pos[0] - heroBodyAt[0], b.pos[2] - heroBodyAt[2]) > POSE.near || !inView(view, b.pos));
        if (coarse && !a.held && (tick + id) % 2 === 1) {
          a.lastRoot = a.root;
          a.root = { pos: b.pos, yaw: b.facing };
          a.held = true;
          continue;
        }
        const dt = dtOf(id, 'body') * (a.held ? 2 : 1);
        a.held = false;
        const drive: PoseDrive = {
          motion: { ...out.motion, root: { pos: b.pos, vel: b.vel, facing: b.facing, facingVel: b.facingVel, grounded: b.grounded }, dt },
          look: id === hero.id ? look : null,
          aim: out.state.upper !== null ? intent.aim : null,
        };
        a.anim.step(drive, physics, dt);
        animators += 1;
        const t = a.lastModel;
        a.lastModel = a.model;
        a.model = t;
        forward(a.ch.rig, a.anim.pose, a.model);
        a.lastRoot = a.root;
        a.root = { pos: b.pos, yaw: b.facing };
      }

      // 8 resolve, then the mechanics.
      const vitalsNow = prior.vitals;
      const actors = [...prior.roster.values()].map((spec) => ({ id: spec.id, faction: spec.faction, body: bodies.get(spec.id)!, vitals: vitalsNow.get(spec.id)!, act: acts.get(spec.id)!, kit: brothers.has(spec.id) ? heroKit(spec.id, focus.meter) : spec.kit, intent: intents.get(spec.id)!, shielded: spec.id === prior.swap?.by && time < prior.swap.shield, ...(brothers.has(spec.id) && spec.id !== hero.id ? { ai: aiScale(spec.file) } : {}) }));
      const r = resolve({
        time, dt: worldDt, actors, hurtboxes: placeBoxes([...live.values()]), projectiles: prior.projectiles, space: physics, last: lastDemon, controlled: hero.id, wards: prior.wards,
        bone: (id, role, local, when) => {
          const a = live.get(id)!;
          return place(a, a.ch.rig.roles[role]!, local, when === 'now' ? a.model : a.lastModel, when === 'now' ? a.root : a.lastRoot);
        },
      });
      landed = [...r.hits];
      const incoming = new Map<ActorId, Incoming[]>();
      const guarded = new Map<ActorId, Guarded[]>();
      const add = <V>(m: Map<ActorId, V[]>, id: ActorId, v: V) => m.set(id, [...(m.get(id) ?? []), v]);
      for (const p of r.parries) {
        parried.set(p.by.actor, { to: p.to, tick });
        events.push({ kind: 'parry', by: p.by, to: p.to });
        const b = bodies.get(p.by.actor)!, a = bodies.get(p.to)!;
        const l = Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]) || 1;
        add(guarded, p.by.actor, { kind: 'parry', dir: [(b.pos[0] - a.pos[0]) / l, 0, (b.pos[2] - a.pos[2]) / l], push: 0 });
      }
      for (const h of r.hits) {
        if (h.guarded !== undefined) add(guarded, h.to, { kind: h.guarded, dir: h.dir, push: h.push });
        else add(incoming, h.to, { reaction: h.reaction, dir: h.dir, push: h.push, ...(h.sure ? { sure: true as const } : {}) });
        events.push({ kind: 'hit', hit: h });
        const v = r.vitals.get(h.to)!;
        if (v.state.kind === 'dead' && prior.vitals.get(h.to)!.state.kind !== 'dead') events.push({ kind: 'kill', victim: h.to, by: h.by.actor, last: h.to === lastDemon, finisher: prior.roster.get(h.by.actor)?.kit.moves[h.by.move]?.hits?.[h.part]?.execute === true });
        if (v.state.kind === 'lastStand' && prior.vitals.get(h.to)!.state.kind === 'up') {
          events.push({ kind: 'heroDown', by: h.by.actor });
          lastStandUsed.add(h.to);
        }
      }
      for (const d of r.dodges) events.push({ kind: 'perfectDodge', actor: d.to });
      for (const d of r.evaded) events.push({ kind: 'dodge', actor: d.to, by: d.by, projectile: d.projectile });
      for (const impact of r.impacts) events.push({ kind: 'impact', impact });
      for (const h of r.hits) struckBy.add(h.by.instance);
      events.push(...misses(prior, acts, r.projectiles));
      started = [];
      for (const [id, out] of acts) {
        const kit = prior.roster.get(id)!.kit;
        for (const e of out.events) {
          if (e.kind !== 'started' || (kit.moves[e.ref.move]?.hits?.length ?? 0) === 0) continue;
          events.push({ kind: 'attack', actor: id, move: e.ref.move, instance: e.ref.instance });
          started.push(e.ref);
        }
        for (const t of telegraphs(kit, prior.acts.get(id)!, out.state)) {
          events.push({ kind: 'telegraph', actor: id, move: t.move, cue: t.cue });
          const b = bodies.get(id)!;
          telegraphCues.push({ kind: 'telegraph', actor: id, cue: t.cue, at: [b.pos[0], b.pos[1] + live.get(id)!.ch.height, b.pos[2]] });
        }
      }

      const heroBodyNow = bodies.get(hero.id)!, heroOut = acts.get(hero.id)!;
      const struckProps: { placement: number; at: Vec3 }[] = [];
      for (const p of prior.projectiles) {
        if (!brothers.has(p.owner)) continue;
        const [to] = projectileStep(p, worldDt);
        const h = physics.propHit(p.pos, to, p.spec.radius);
        if (h !== null) struckProps.push(h);
      }
      for (const id of brothers) {
        const b = bodies.get(id)!;
        for (const l of acts.get(id)!.live) {
          if (!l.first || l.hit.shape.kind !== 'arc') continue;
          struckProps.push(...physics.propsInArc([b.pos[0], b.pos[1] + 1, b.pos[2]], b.facing, l.hit.shape.radius, l.hit.shape.angle));
        }
      }
      const cues: (Cue | CombatCue)[] = [...telegraphCues];
      telegraphCues = [];
      for (const e of heroOut.events) cues.push(...heroCues(e, hero.kit));
      if (incoming.has(hero.id) || (incomingOf(hero.id).length > 0 && heroOut.state.body?.move !== prior.acts.get(hero.id)!.body?.move && !heroOut.invulnerable)) cues.push(...HURT);
      const aimed: Strike[] = [];
      const offers: { at: Vec3; radius: number }[] = [];
      const heroView: HeroView = { pos: heroBodyNow.pos, vel: heroBodyNow.vel, facing: heroBodyNow.facing, action: heroOut.state.body?.move ?? 'loco', invulnerable: heroOut.invulnerable };
      runs.forEach((m, i) => {
        const struck = struckProps.filter((h) => placements[h.placement]!.owner === i).map((h) => ({ prop: h.placement - m.first, at: h.at }));
        m.run.tick({
          time, dt: worldDt, hero: heroView, rng: m.rng, struck,
          strike: (s) => aimed.push(s),
          offerLook: (at, radius) => offers.push({ at, radius }),
          pose: (prop, p) => propPoses.set(m.first + prop, p),
          cue: (c) => cues.push(c),
        });
      });
      strikes = aimed;
      lookOffers = offers;
      look = nearestOffer(offers, heroBodyNow);

      // 9 lens, on real time. After a swap the pivot glides from the brother he left, or cuts behind a fade.
      const steer = heroLook(hero.brain);
      const since = prior.swap === null ? Infinity : focus.real - prior.swap.at;
      const pivot = since >= SWAP.glide ? 1 : prior.swap!.cut ? (since < SWAP.fade[0] ? 0 : 1) : smoothstep(since / SWAP.glide);
      const followed = focus.mode.kind === 'killcam' ? focus.mode : null;
      const arrow = followed === null || !('projectile' in followed.by) ? null : r.projectiles.find((q) => 'projectile' in followed.by && q.id === followed.by.projectile) ?? null;
      const victim = followed === null ? null : bodies.get(followed.victim) ?? null;
      const lens = stepLens(prior.lens, {
        hero: { pos: pivot >= 1 ? heroBodyNow.pos : lerp3(prior.swap!.from, heroBodyNow.pos, pivot), vel: heroBodyNow.vel, facing: heroBodyNow.facing, height: heroLive().ch.height },
        aim: steer?.view ?? null, aiming: steer?.aiming ?? false, focus: focus.mode,
        projectile: arrow?.pos ?? null, projectileVel: arrow?.vel ?? null, victim: victim === null ? null : [victim.pos[0], victim.pos[1] + 0.9, victim.pos[2]],
        pair: followed === null || !('instance' in followed.by) || victim === null ? null : { hero: heroBodyNow.pos, victim: victim.pos, hold: followed.hold !== null && focus.real < followed.hold },
      }, physics, LENS, realDt);
      finishing = r.finishing;
      // The player's brother down while the other stands: the player plays the one standing.
      let swapNow = prior.swap;
      const other = brotherOf(hero.id);
      if (r.vitals.get(hero.id)!.state.kind === 'down' && other !== null && r.vitals.get(other.id)!.state.kind === 'up') {
        const a = bodies.get(hero.id)!.pos, b = bodies.get(other.id)!.pos;
        const cut = Math.hypot(b[0] - a[0], b[2] - a[2]) > SWAP.glideWithin || physics.ray([a[0], a[1] + CHEST, a[2]], [b[0], b[1] + CHEST, b[2]]) !== null;
        events.push({ kind: 'swap', from: hero.id, to: other.id });
        hero = other;
        (hero.brain as PlayerBrain).reset();
        swapNow = { at: focus.real, from: a, by: other.id, shield: time + SWAP.shield, cut };
      }

      units += focus.scales.world;
      time = units * DT;
      lastActs = acts;
      state = {
        ...prior, hero: hero.id, swap: swapNow, bodies, vitals: r.vitals, acts: new Map([...acts].map(([id, o]) => [id, o.state])), intents, incoming, guarded, projectiles: r.projectiles, wards: r.wards, focus, lens, events, percepts, orders,
      };

      // 10 frame.
      const out = frames.prev;
      frames.prev = frames.cur;
      frames.cur = out;
      out.tick = tick;
      out.hero = hero.id;
      const attackOf = new Map(foes.map((v) => [v.id, v.attack] as const));
      out.actors = [...state.roster.keys()].map((id) => ({ ...actorFrame(live.get(id)!, bodies.get(id)!, r.vitals.get(id)!, acts.get(id)!, out.actors.find((f) => f.id === id)), target: intents.get(id)?.target ?? null, attack: attackOf.get(id) ?? null }));
      work.animators = animators;
      work.precise = precise;
      out.projectiles = r.projectiles.map((p) => ({ id: p.id, owner: p.owner, faction: p.faction, kind: p.spec.kind, pos: p.pos, vel: p.vel }));
      out.wards = r.wards.map((w) => {
        const life = w.hit.shape.kind === 'ward' ? w.hit.shape.life : 0;
        return { id: w.id, at: [w.at[0], w.floor, w.at[1]], radius: w.radius, height: w.height, age: time - (w.until - life), left: w.until - time };
      });
      out.camera = lensView(lens);
      out.focus = { scale: focus.scales.world, meter: focus.meter, mode: focus.mode.kind };
      out.cues = cues;
      out.props.clear();
      for (const [k, p] of propPoses) out.props.set(k, p);
      out.events = events;
      const fade = prior.swap?.cut && since < SWAP.fade[0] + SWAP.fade[1] ? (since < SWAP.fade[0] ? since / SWAP.fade[0] : 1 - (since - SWAP.fade[0]) / SWAP.fade[1]) : 0;
      out.hud = { ...hudOf(state, hero, brotherOf(hero.id), acts.get(hero.id)!, steer, time, prior.swap === null ? 1 : Math.min(1, (focus.real - prior.swap.at) / SWAP.cooldown)), fade, refused: events.some((e) => e.kind === 'swapRefused') };

      const a = heroLive().anim.sample;
      const lastVel = prior.bodies.get(hero.id)!.vel;
      probe.record({ input, wish: intents.get(hero.id)!.move.dir, ...probeFacts(heroOut, prior.acts.get(hero.id)!, hero.kit, intents.get(hero.id)!), vel: heroBodyNow.vel, lastVel, anim: a, bow: bowError(heroLive(), intents.get(hero.id)!, heroOut) });
    },
  };
  return world;
}

/** Demons farther than `near` metres from the hero, or out of view, pose every second tick (DESIGN_COMBAT's budget lever). */
const POSE = { near: 15, viewCos: Math.cos((58 * Math.PI) / 180) } as const;

/** Whether a point is inside the view's cone, wide enough for the corners of the full-screen follow view up to 21:9. */
function inView(v: CameraView, p: Vec3): boolean {
  const fx = v.target[0] - v.eye[0], fy = v.target[1] - v.eye[1], fz = v.target[2] - v.eye[2];
  const dx = p[0] - v.eye[0], dy = p[1] + 1 - v.eye[1], dz = p[2] - v.eye[2];
  const n = Math.hypot(fx, fy, fz) * Math.hypot(dx, dy, dz);
  return n === 0 || (fx * dx + fy * dy + fz * dz) / n > POSE.viewCos;
}

/** World seconds a dead hero lies before he comes back at the checkpoint. */
const RESPAWN: Seconds = 2.5;

/**
 * The swap (DESIGN_LAXMAN section 3): real seconds between swaps; world seconds the incoming brother is shielded; real
 * seconds the camera pivot glides; brothers farther apart than `glideWithin` metres, or with a static between their
 * chests, cut instead, behind a fade out and in over `fade` real seconds.
 */
const SWAP = { cooldown: 2, shield: 0.3, glide: 0.35, glideWithin: 20, fade: [0.08, 0.12] } as const;
/** Real seconds of hit-stop when the controlled brother's blow lands, by the reaction it lands with. */
const HITSTOP = { flinch: 0.04, stagger: 0.06, knockdown: 0.09, launch: 0.09, grab: 0.06, finisher: 0.12 } as const;

/** A cleared wave gets each downed brother up with this share of his health. */
const REVIVE_AT_WAVE = 0.4;
/** Where the second brother stands at a spawn: this far to the first's left and behind him. */
const BROTHER_AT = { left: 1.4, behind: 0.8 } as const;
const CHEST = 1.2;
const STILL: Intent<string> = { move: { dir: [0, 0], speed: 0, stance: 'stand' }, aim: null, want: null, holding: false, target: null };

/** The weaker-AI scales for the brother the player is not playing, by his file; full for a file the table lacks. */
const aiScale = (file: string) => (BROTHERS as Readonly<Record<string, { readonly deals: number; readonly takes: number }>>)[file] ?? { deals: 1, takes: 1 };

const smoothstep = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** A finisher can take a demon that is staggered, held, or at a quarter of its health, while it is on its feet. */
const BROKEN_HEALTH = 0.25;

/**
 * What the brothers' brains see of each living hostile, from last tick's tables: where it is, what it can do, how hurt,
 * whom it is after, and its running attack's next hit in world seconds (its own actor time).
 */
function foeViews(s: WorldState, last: ActorId | null): FoeView[] {
  const out: FoeView[] = [];
  for (const spec of s.roster.values()) {
    if (!(HOSTILE.ayodhya as readonly Faction[]).includes(spec.faction)) continue;
    const v = s.vitals.get(spec.id)!, act = s.acts.get(spec.id)!, b = s.bodies.get(spec.id)!, kit = spec.kit;
    if (v.state.kind === 'dead') continue;
    const tokens = Object.values(kit.moves).map((m) => m.token);
    const move = act.body?.move;
    const felled = move === kit.reactions.knockdown || move === kit.reactions.launch || move === 'getUp';
    const broken = !felled && (move === kit.reactions.stagger || move === kit.reactions.grab || v.health <= BROKEN_HEALTH * kit.vitals.health);
    const intent = s.intents.get(spec.id) ?? null;
    let attack: FoeView['attack'] = null;
    for (const r of [act.body, act.upper]) {
      const d = r === null ? undefined : kit.moves[r.move];
      if (r === null || d === undefined || (d.hits ?? []).length === 0) continue;
      const spans = d.hits!.map((h) => windowSpan(d.phases, h.live));
      const doneIn = Math.max(...spans.map((w) => w[1])) - r.t;
      const ahead = spans.map((w, i) => ({ start: w[0], end: w[1], i })).filter((w) => w.end >= r.t - 1e-6).sort((x, y) => x.start - y.start)[0];
      const h = d.hits![ahead?.i ?? 0]!;
      const lunge = d.drive?.kind === 'lunge' ? d.drive.distance : 0;
      attack = { move: r.move, instance: r.instance, target: intent?.target ?? null, liveIn: ahead === undefined ? doneIn : Math.max(0, ahead.start - r.t), doneIn, guard: guardClassOf(d.telegraph ?? null, h), reach: lunge + shapeReach(h.shape) };
      break;
    }
    out.push({
      id: spec.id, file: spec.file, pos: b.pos, vel: b.vel, facing: b.facing, melee: tokens.includes('melee'), ranged: tokens.includes('ranged'),
      health: v.health / kit.vitals.health, broken, last: spec.id === last, target: s.orders.get(spec.id)?.target ?? intent?.target ?? null, attack,
    });
  }
  return out;
}

/**
 * The telegraphs whose moment this tick crossed: each fires `lead` seconds before its move's first hit goes live, so
 * the cue shows as the windup reads, on the tick that moment falls in at any time scale.
 */
function telegraphs(kit: ActorSpec['kit'], before: ActState<string>, after: ActState<string>): { move: string; cue: TelegraphCue }[] {
  const out: { move: string; cue: TelegraphCue }[] = [];
  for (const track of ['body', 'upper'] as const) {
    const r = after[track];
    if (r === null) continue;
    const d = kit.moves[r.move];
    if (d?.telegraph === undefined) continue;
    const first = Math.min(...(d.hits ?? []).map((h) => windowSpan(d.phases, h.live)[0]));
    const at = Math.max(0, (Number.isFinite(first) ? first : 0) - d.telegraph.lead);
    const was = before[track];
    const t0 = was !== null && was.instance === r.instance ? was.t : -Infinity;
    if (at > t0 + 1e-9 && at <= r.t + 1e-9) out.push({ move: r.move, cue: d.telegraph.cue });
  }
  return out;
}

/** The capsule's radius as a share of the character's height: 0.30 m for Ram's 1.82 m. */
const RADIUS_PER_HEIGHT = 0.165;
/** Knockback speed per unit of a mechanic strike's power, m/s. */
const KNOCKBACK = 5;
/** His head turns to a look offer only inside this angle of his facing. */
const LOOK_CONE: Radians = (100 * Math.PI) / 180;
const NO_PERCEPT: Percept = { hostiles: [], threats: [] };
const HURT: readonly Cue[] = [{ kind: 'vibrate', ms: 40 }, { kind: 'shake', amp: 0.12, ms: 220 }];

/** Each actor's move instances start from its own block, so a MoveRef's instance is unique across the world. */
const instanceBase = (id: ActorId) => id * 1_000_000 + 1;

interface Live {
  readonly spec: ActorSpec;
  readonly ch: Character;
  readonly anim: PoseAnimator;
  readonly radius: number;
  readonly boxes: readonly (HurtboxDef & { readonly joint: Joint })[];
  model: Pose;
  lastModel: Pose;
  root: { readonly pos: Vec3; readonly yaw: Radians };
  lastRoot: { readonly pos: Vec3; readonly yaw: Radians };
  /** Its pose was held last tick, so its next step covers two ticks of time. */
  held: boolean;
}

type FrameBuffer = { -readonly [K in keyof WorldFrame]: WorldFrame[K] } & { props: Map<number, PropPose> };

/** A point in a joint's model space, carried into the world by the actor's root: pos + yaw · (joint pos + joint rot · local). */
function place(a: Live, joint: Joint, local: Vec3, model: Pose, root: { readonly pos: Vec3; readonly yaw: Radians }): Vec3 {
  rotateVec(model.rot, joint * 4, local[0], local[1], local[2], SCRATCH, 0);
  const x = model.pos[joint * 3]! + SCRATCH[0]!, y = model.pos[joint * 3 + 1]! + SCRATCH[1]!, z = model.pos[joint * 3 + 2]! + SCRATCH[2]!;
  const c = Math.cos(root.yaw), s = Math.sin(root.yaw);
  return [root.pos[0] + x * c + z * s, root.pos[1] + y, root.pos[2] - x * s + z * c];
}
const SCRATCH = new Float32Array(3);

function placeBoxes(actors: readonly Live[]): PlacedHurtbox[] {
  const out: PlacedHurtbox[] = [];
  for (const a of actors) for (const h of a.boxes) out.push({ actor: a.spec.id, zone: h.zone, bone: h.bone, a: place(a, h.joint, h.from, a.model, a.root), b: place(a, h.joint, h.to, a.model, a.root), radius: h.radius });
  return out;
}

function fullVitals(kit: ActorSpec['kit']): Vitals {
  return { health: kit.vitals.health, poise: kit.vitals.poise, lastHit: -Infinity, state: { kind: 'up' } };
}

/** The move system's facing with nothing to face: it coasts to where its spin carries it rather than stopping dead. */
function spinDown(a: Radians, v: number, halflife: Seconds, dt: Seconds): readonly [Radians, number] {
  return springAngle(a, v, a + (v * halflife) / (2 * Math.LN2), halflife, dt);
}

/** Not an actor: a mechanic's look point the crosshair may take, as a training post is. */
export const PROP_TARGET = 0 as ActorId;

/** Mechanics' look points within their radius and in clear sight, as prop targets: the crosshair takes them when no hostile is in sight. */
function propTargets(view: AimView, feet: Vec3, offers: readonly { at: Vec3; radius: number }[], space: Physics): AimTarget[] {
  const out: AimTarget[] = [];
  for (const o of offers) {
    const dist = Math.hypot(o.at[0] - view.eye[0], o.at[1] - view.eye[1], o.at[2] - view.eye[2]);
    const off = offsetTo(view, o.at);
    // The look point sits inside its prop, so the ray may meet the prop itself just short of it.
    const blocked = space.ray(view.eye, o.at);
    if (dist > o.radius + 6 || Math.abs(off[0]) > Math.PI / 2 || (blocked !== null && blocked * dist < dist - 0.5)) continue;
    out.push({ id: PROP_TARGET, kind: 'prop', chest: o.at, head: o.at, dist: Math.hypot(o.at[0] - feet[0], o.at[2] - feet[2]), off });
  }
  return out;
}

/** Whether a mechanic's strike sphere reaches a capsule standing at `pos`. */
function reaches(s: Strike, pos: Vec3, radius: number, height: number): boolean {
  const lo = pos[1] + radius, hi = pos[1] + height - radius;
  const y = Math.max(lo, Math.min(hi, s.at[1]));
  return Math.hypot(s.at[0] - pos[0], s.at[1] - y, s.at[2] - pos[2]) <= s.radius + radius;
}

function nearestOffer(offers: readonly { at: Vec3; radius: number }[], b: Body): Vec3 | null {
  let look: Vec3 | null = null, nearest = Infinity;
  for (const o of offers) {
    const dx = o.at[0] - b.pos[0], dz = o.at[2] - b.pos[2];
    const d = Math.hypot(dx, dz);
    if (d <= o.radius && d < nearest && Math.abs(wrapAngle(Math.atan2(dx, dz) - b.facing)) <= LOOK_CONE) [nearest, look] = [d, o.at];
  }
  return look;
}

/** The act step does not know its own id: its refs come back with the actor stamped on. */
function stamp(out: ActOut<string>, id: ActorId): ActOut<string> {
  const fix = (r: MoveRef): MoveRef => ({ ...r, actor: id });
  return {
    ...out,
    live: out.live.map((l) => ({ ...l, ref: fix(l.ref) })),
    events: out.events.map((e) => (e.kind === 'buffered' ? e : { ...e, ref: fix(e.ref) })),
  };
}

/** What the focus step hears from last tick's events: the hero's hits and kills, his perfect dodges, his going down. */
function focusFrom(events: readonly WorldEvent[], hero: ActorId): FocusEvent[] {
  const out: FocusEvent[] = [];
  for (const e of events) {
    if (e.kind === 'hit' && e.hit.by.actor === hero) out.push({ kind: 'hit', headshot: e.hit.zone === 'head' });
    else if (e.kind === 'kill' && e.by === hero) out.push({ kind: 'kill', finisher: e.finisher });
    else if (e.kind === 'perfectDodge' && e.actor === hero) out.push({ kind: 'perfectDodge' });
    else if (e.kind === 'heroDown') out.push({ kind: 'heroDown', by: e.by });
    else if (e.kind === 'parry' && e.by.actor === hero) out.push({ kind: 'parry' });
  }
  return out;
}

/** The buzz each of the hero's act events makes: a lunge as it starts, a dodge. */
function heroCues(e: ActEvent, kit: ActorSpec['kit']): readonly Cue[] {
  if (e.kind === 'started' && kit.moves[e.ref.move]?.drive?.kind === 'lunge') return [{ kind: 'vibrate', ms: 12 }];
  if (e.kind === 'dodged') return [{ kind: 'vibrate', ms: 8 }];
  return [];
}

function actorFrame(a: Live, b: Body, v: Vitals, out: ActOut<string> | null, reuse?: ActorFrame): ActorFrame {
  const pose = reuse?.pose ?? createPose(a.ch.rig.names.length);
  copyPose(out === null ? a.ch.rig.rest : a.anim.pose, pose);
  return {
    id: a.spec.id, faction: a.spec.faction, file: a.spec.file, pos: b.pos, yaw: b.facing, pose, face: out === null ? a.ch.clips.idle.face : a.anim.sample.face,
    move: out?.state.body?.move ?? 'loco', upper: out?.state.upper?.move ?? null, health: v.health,
  };
}

function initLens(b: Body, height: number): LensState {
  return initLensState({ pos: b.pos, vel: b.vel, facing: b.facing, height });
}

/**
 * The HUD from the hero's tables and his brain's look: health, the meter, the last stand's real seconds left, each
 * button's share of its cooldown (a button absent is always ready), and what the contextual buttons do now.
 */
function hudOf(s: WorldState, hero: ActorSpec, brother: ActorSpec | null, out: ActOut<string> | null, look: HeroLook | null, time: Seconds, swapReady: number): Hud {
  const v = s.vitals.get(hero.id)!;
  const ls = s.focus.mode.kind === 'lastStand' ? Math.max(0, s.focus.mode.until - s.focus.real) : null;
  const label: HudLabel = look?.label ?? { hero: 'ram', fire: 'quickDraw', dodge: 'roll', jump: 'jump' };
  const share = (move: string) => {
    const cd = hero.kit.moves[move]?.cooldown ?? 0;
    const at = out?.state.ready[move];
    return cd <= 0 || at === undefined ? 1 : Math.max(0, Math.min(1, 1 - (at - time) / cd));
  };
  const bv = brother === null ? null : s.vitals.get(brother.id)!;
  const name = brother === null ? null : heroLook(brother.brain)?.label.hero ?? 'ram';
  const specials = label.hero === 'laxman' ? { special1: share('lunge'), special2: share('rekha') } : {};
  return {
    health: v.health, maxHealth: hero.kit.vitals.health, meter: s.focus.meter, lastStand: ls,
    ready: { dodge: share(label.dodge), focus: s.focus.meter > 0 || s.focus.mode.kind === 'focus' ? 1 : 0, ...specials, ...(brother === null ? {} : { swap: swapReady }) },
    label,
    reticle: look?.reticle ?? { aiming: false, target: null, zone: null },
    fade: 0,
    refused: false,
    brother: brother === null || bv === null || name === null ? null : {
      hero: name, health: bv.health, maxHealth: brother.kit.vitals.health, state: bv.state.kind === 'down' || bv.state.kind === 'dead' ? 'down' : 'up', revive: bv.state.kind === 'down' ? bv.state.revive : 0,
    },
  };
}

/**
 * While Aim holds the bow up: the angle between the bow's axis (string hand to bow hand, from the final pose) and the
 * ray from the bow hand to the aim point, and the aim's direction. Null otherwise, and on a rig without hands.
 */
function bowError(a: Live, intent: Intent<string>, out: ActOut<string>): { readonly errDeg: number; readonly aim: Vec3 } | null {
  const bow = a.ch.rig.roles.hand_L, str = a.ch.rig.roles.hand_R;
  if (!intent.holding || out.state.upper === null || intent.aim === null || bow === undefined || str === undefined) return null;
  const b = place(a, bow, [0, 0, 0], a.model, a.root), h = place(a, str, [0, 0, 0], a.model, a.root);
  const axis: Vec3 = [b[0] - h[0], b[1] - h[1], b[2] - h[2]];
  const aim: Vec3 = [intent.aim[0] - b[0], intent.aim[1] - b[1], intent.aim[2] - b[2]];
  const cos = (axis[0] * aim[0] + axis[1] * aim[1] + axis[2] * aim[2]) / (Math.hypot(...axis) * Math.hypot(...aim));
  return { errDeg: (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI, aim };
}

/** The probe's view of the hero's tick: what he is doing, for input-to-motion and the foot-slide groups. */
function probeFacts(out: ActOut<string>, before: ActState<string>, kit: ActorSpec['kit'], intent: Intent<string>): Pick<TickRecord, 'action' | 'doing' | 'asked' | 'buffered' | 'free'> {
  const body = out.state.body, upper = out.state.upper;
  const reactions = new Set<string>(Object.values(kit.reactions));
  const doing: SlideGroup = body !== null ? (reactions.has(body.move) || body.move === kit.death ? 'hurt' : 'dash') : upper !== null ? 'attack' : 'loco';
  const key = (r: ActState<string>['body']) => (r === null ? '' : `${r.move}:${r.instance}`);
  return {
    action: `${key(body)}|${key(upper)}`,
    doing,
    asked: intent.want !== null ? 1 : 0,
    buffered: out.events.some((e) => e.kind === 'buffered') && key(body) === key(before.body) && key(upper) === key(before.upper),
    free: body === null,
  };
}

/** The order createWorld runs its systems in, once a tick. */
export const SYSTEMS = ['encounter', 'perceive', 'direct', 'decide', 'focus', 'act', 'move', 'pose', 'resolve', 'lens', 'frame'] as const;
export type System = (typeof SYSTEMS)[number];

export type TickActs = ReadonlyMap<ActorId, ActOut<string>>;
