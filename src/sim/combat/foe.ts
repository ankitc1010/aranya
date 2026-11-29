import type { Seconds } from '../math';
import type { MoveTuning } from '../move';
import type { MotionNeed } from '../anim/motion';
import type { ClipNeed } from '../character';
import type { HurtboxDef, Senses, VitalsDef } from './actor';
import type { Drive, HitShape, HitSpec, Kit, MoveDef, Phase, Reaction, Window } from './moves';
import type { Role, TokenKind } from './squad';

export { decideFoe } from './foe-brain';

/**
 * A demon category is one file in src/foes/ that default-exports `defineCategory({...})`.
 *
 * An attack's timing is the attack convention's three phases, `windup`, `active`, `recover`, in seconds of actor
 * time. The telegraph fires `lead` seconds before `active` begins.
 */

/**
 * The counter that beats an attack.
 *   dodgeThrough  roll through it: the roll's iframes cover its live window
 *   dodgeOut      leave its area: it lingers past any iframes (a ring, a sweep)
 *   interrupt     hit the user during the windup: it takes extra poise damage there, so a hit staggers it
 *   breakSight    break line of sight by stepping behind a tree, rock or wall, which a ranged attack cannot pass
 *   headshot      the windup is long and still, and only a headshot breaks its poise in time
 *   sidestep      strafe off its line: fast and straight, it cannot turn once live
 *   jump          a low sweep he can jump or leap over
 *   close         get inside its reach: a long weapon's dead zone
 */
export type Counter = 'dodgeThrough' | 'dodgeOut' | 'interrupt' | 'breakSight' | 'headshot' | 'sidestep' | 'jump' | 'close';

export type TelegraphCue = 'glint' | 'roar' | 'groundRing' | 'windBack' | 'redFlash' | 'chant' | 'stamp' | 'crouch';

export const ATTACK_PHASES = ['windup', 'active', 'recover'] as const;
export type AttackPhase = (typeof ATTACK_PHASES)[number];

/** Absent `live`: the whole `active` phase. */
export type AttackHit = Omit<HitSpec, 'live'> & { readonly live?: Window };

/**
 * One pose M1 authors an attack from: where it falls in the attack's phases, and the pose in the film rig's own terms. The
 * words name the film's Pose controls in film units (0.113 m; the floor is y .75, standing hips y 7.75; x is the figure's
 * left, z its front): `pel` and `pelr` the pelvis place and yaw/pitch/roll, `cher` and `hedr` the chest and head turns,
 * `lh`/`rh` the wrists, `lf`/`rf` the ankles, and the film's own poses (K_GUARD, K_STAB, K_RUN, K_FALL, K_DOWN, R_SWORD,
 * lau.poses.archer) as starting points.
 */
export interface KeyPose {
  readonly at: readonly [phase: AttackPhase, u: number];
  readonly pose: string;
}

/** An attack's motion need, with its key poses: at least one in each phase. */
export interface FoeMotion extends MotionNeed {
  readonly keys: readonly [KeyPose, ...KeyPose[]];
}

export interface AttackDef {
  readonly id: string;
  /** Distance band, metres, from which the brain may start it. */
  readonly range: readonly [min: number, max: number];
  readonly telegraph: { readonly cue: TelegraphCue; readonly lead: Seconds };
  readonly windup: Seconds;
  readonly active: Seconds;
  readonly recover: Seconds;
  readonly hits: readonly [AttackHit, ...AttackHit[]];
  readonly counter: Counter;
  readonly cooldown: Seconds;
  /** The director token it needs. Absent: none (a stamp that only staggers, an archer's kick to make room). */
  readonly token?: TokenKind;
  readonly drive?: Drive;
  /** Default body. An upper-track attack runs over locomotion, as an archer that shoots while it strafes. */
  readonly track?: 'body' | 'upper';
  /** Turn rate toward the target through the windup, rad/s. Zero once active. */
  readonly tracking: number;
  /** Poise damage taken is scaled by `scale` inside `window`: below 1 is armour (a charge), above 1 invites the interrupt. */
  readonly poise?: { readonly window: Window; readonly scale: number };
  /** Utility: the base desire, and the roles that raise it. */
  readonly weight: number;
  readonly favours?: readonly Role[];
  readonly motion: FoeMotion;
}

export const FOE_CLIPS = { attack: { need: 'required' }, fall: { need: 'required' } } as const satisfies Readonly<Record<string, ClipNeed>>;

type Five<T> = readonly [T, T, T, T, T, ...T[]];

/**
 * How a category dodges an incoming hero attack, now and then. It answers only from locomotion (never out of its own
 * body attack), only off `cooldown` (dated from the dodge's end), and only when a roll seeded by its id and the
 * attack's instance falls below `chance`. It shows `tell` seconds of flinch, rooted, then moves `distance` m in `go` s,
 * across the attack's path or back from it, facing the attacker, with iframes over the flinch and the move. `air`
 * lifts the body off its feet over that long from the start: a hop. A dodged arrow loses its lock and flies past.
 */
export interface DodgeDef {
  readonly chance: number;
  readonly cooldown: Seconds;
  readonly tell: Seconds;
  readonly distance: number;
  readonly go: Seconds;
  readonly recover: Seconds;
  readonly way: 'across' | 'back';
  readonly air?: Seconds;
  readonly motion: MotionNeed;
}

export interface CategoryDef<Id extends string> {
  readonly id: Id;
  /** The film's model: public/chars/<model>.glb and <model>.json. */
  readonly model: string;
  readonly vitals: VitalsDef;
  readonly hurtboxes: readonly HurtboxDef[];
  readonly senses: Senses;
  readonly locomotion: Partial<MoveTuning>;
  /** Roles the director may give it. A category without a ranged attack never gets `hold`. */
  readonly roles: readonly Role[];
  /** How close it likes to stand when not attacking, metres. */
  readonly spacing: readonly [min: number, max: number];
  readonly attacks: Five<AttackDef>;
  readonly dodge: DodgeDef;
  readonly reactions: { readonly [R in Reaction]: { readonly phases: readonly [Phase, ...Phase[]]; readonly motion: MotionNeed } };
  readonly death: { readonly phases: readonly [Phase, ...Phase[]]; readonly motion: MotionNeed };
}

export function defineCategory<Id extends string>(def: CategoryDef<Id>): CategoryDef<Id> {
  return def;
}

/** Load-time check: five or more attacks, pairwise distinct in telegraph, in shape and reach, and in counter. */
export type CategoryError =
  | { readonly kind: 'sharedTelegraph'; readonly category: string; readonly attacks: readonly [string, string] }
  | { readonly kind: 'sharedShape'; readonly category: string; readonly attacks: readonly [string, string] }
  | { readonly kind: 'sharedCounter'; readonly category: string; readonly attacks: readonly [string, string] }
  /** Two attacks with one id, or an attack named like a reaction or death move. */
  | { readonly kind: 'duplicateId'; readonly category: string; readonly attack: string }
  | { readonly kind: 'unknownBone'; readonly category: string; readonly bone: string }
  | { readonly kind: 'leadPastWindup'; readonly category: string; readonly attack: string }
  | { readonly kind: 'outOfReach'; readonly category: string; readonly attack: string; readonly range: number; readonly reach: number }
  | { readonly kind: 'unkeyedPhase'; readonly category: string; readonly attack: string; readonly phase: AttackPhase }
  | { readonly kind: 'roleNeedsRanged'; readonly category: string; readonly role: Role }
  /** A chance outside 0..1, a tell or move that takes no time, or a cooldown shorter than the dodge itself. */
  | { readonly kind: 'badDodge'; readonly category: string; readonly field: 'chance' | 'tell' | 'go' | 'cooldown' };

export const REACTION_MOVE = { flinch: 'flinch', stagger: 'stagger', knockdown: 'knockdown', launch: 'launch', grab: 'grabbed' } as const satisfies Record<Reaction, string>;
export const DEATH_MOVE = 'death';
export const DODGE_MOVE = 'dodge';
const RESERVED: ReadonlySet<string> = new Set([...Object.values(REACTION_MOVE), DEATH_MOVE, DODGE_MOVE]);

const SAME_REACH = 0.25;
const WINDUP_CLOSING_SLACK = 0.3;
const BLADE_ARM_REACH = 0.9;

/**
 * "Shape" is a hit's kind and what a player reads from it (a hollow centre, ankle height, centred on the user, carried by a
 * lunge, a missile's aim and spread, whether it passes walls); "reach" is how far it threatens, drive included. Pass the
 * model's bone roles to check every bone the category names against its rig.
 */
export function checkCategory(def: CategoryDef<string>, roles?: ReadonlySet<string>): readonly CategoryError[] {
  const out: CategoryError[] = [];
  const category = def.id;
  const seen = new Set<string>();
  for (const a of def.attacks) {
    if (seen.has(a.id) || RESERVED.has(a.id)) out.push({ kind: 'duplicateId', category, attack: a.id });
    seen.add(a.id);
    if (a.telegraph.lead > a.windup) out.push({ kind: 'leadPastWindup', category, attack: a.id });
    const reach = reachOf(a);
    if (a.range[1] > reach + WINDUP_CLOSING_SLACK) out.push({ kind: 'outOfReach', category, attack: a.id, range: a.range[1], reach });
    for (const phase of ATTACK_PHASES) {
      if (!a.motion.keys.some((k) => k.at[0] === phase)) out.push({ kind: 'unkeyedPhase', category, attack: a.id, phase });
    }
  }
  def.attacks.forEach((a, i) => {
    for (const b of def.attacks.slice(i + 1)) {
      const pair = [a.id, b.id] as const;
      if (a.telegraph.cue === b.telegraph.cue) out.push({ kind: 'sharedTelegraph', category, attacks: pair });
      if (a.counter === b.counter) out.push({ kind: 'sharedCounter', category, attacks: pair });
      if (sameShape(a, b)) out.push({ kind: 'sharedShape', category, attacks: pair });
    }
  });
  if (!capabilities(def).ranged) {
    for (const role of def.roles) if (role === 'hold') out.push({ kind: 'roleNeedsRanged', category, role });
  }
  const d = def.dodge;
  if (!(d.chance >= 0 && d.chance <= 1)) out.push({ kind: 'badDodge', category, field: 'chance' });
  if (!(d.tell > 0)) out.push({ kind: 'badDodge', category, field: 'tell' });
  if (!(d.go > 0)) out.push({ kind: 'badDodge', category, field: 'go' });
  if (!(d.cooldown >= d.tell + d.go + d.recover)) out.push({ kind: 'badDodge', category, field: 'cooldown' });
  if (roles) {
    const bones = new Set<string>(def.hurtboxes.map((h) => h.bone));
    for (const a of def.attacks) for (const h of a.hits) if (h.shape.kind === 'blade' || h.shape.kind === 'missile') bones.add(h.shape.bone);
    for (const bone of bones) if (!roles.has(bone)) out.push({ kind: 'unknownBone', category, bone });
  }
  return out;
}

export function capabilities(def: CategoryDef<string>): { readonly melee: boolean; readonly ranged: boolean } {
  return { melee: def.attacks.some((a) => a.token === 'melee'), ranged: def.attacks.some((a) => a.token === 'ranged') };
}

/** How far an attack threatens from where it starts, metres. */
export function reachOf(a: AttackDef): number {
  const lunge = a.drive?.kind === 'lunge' ? a.drive.distance : 0;
  return Math.max(...a.hits.map((h) => lunge + shapeReach(h.shape)));
}

/** How far one hit shape threatens from its user, metres, before any lunge carries it. */
export function shapeReach(s: HitShape): number {
  switch (s.kind) {
    case 'line': return s.length;
    case 'arc': return s.radius;
    case 'ring': return s.ahead + s.outer;
    case 'blade': return BLADE_ARM_REACH + Math.hypot(...s.to) + s.radius;
    case 'missile': return s.projectile.speed * s.projectile.life;
    case 'ward': return s.radius;
  }
}

function shapeKey(a: AttackDef, h: AttackHit): string {
  const s = h.shape;
  const driven = a.drive?.kind === 'lunge' ? 'driven' : 'static';
  switch (s.kind) {
    case 'line': return `line ${driven}`;
    case 'arc': return `arc ${s.angle < 1.6 ? 'narrow' : s.angle < 3.5 ? 'wide' : 'round'} ${s.height[1] <= 0.8 ? 'low' : 'high'} ${s.inner > 0 ? 'hollow' : 'solid'}`;
    case 'ring': return `ring ${s.ahead < 0.5 ? 'centred' : 'ahead'} ${s.inner > 0 ? 'hollow' : 'solid'} ${driven}`;
    case 'blade': return `blade ${s.bone} ${driven}`;
    case 'missile': return `missile ${s.aim} ${(s.count ?? 1) > 1 ? 'spread' : 'single'} ${h.throughWalls ? 'piercing' : 'blocked'}`;
    case 'ward': return `ward ${s.around}`;
  }
}

function sameShape(a: AttackDef, b: AttackDef): boolean {
  if (shapeKey(a, a.hits[0]) !== shapeKey(b, b.hits[0])) return false;
  const ra = reachOf(a), rb = reachOf(b);
  return Math.abs(ra - rb) < SAME_REACH * Math.max(ra, rb);
}

const WINDUP: Window = [['windup', 0], ['windup', 1]];
const ACTIVE: Window = [['active', 0], ['active', 1]];
const FREE_FROM = 0.6;

const BODY_REACTIONS = ['stagger', 'knockdown', 'launch', 'grab'] as const satisfies readonly Reaction[];

function attackMove(a: AttackDef): MoveDef<string> {
  const track = a.track ?? 'body';
  const cuts = track === 'upper' ? [REACTION_MOVE.flinch, ...BODY_REACTIONS.map((r) => REACTION_MOVE[r])] : BODY_REACTIONS.map((r) => REACTION_MOVE[r]);
  return {
    track,
    phases: [{ name: 'windup', dur: a.windup }, { name: 'active', dur: a.active }, { name: 'recover', dur: a.recover }],
    ...(track === 'body' ? { upper: 'claimed' as const, drive: a.drive ?? { kind: 'rooted' as const } } : {}),
    cancels: Object.fromEntries([...cuts, DEATH_MOVE].map((m) => [m, 'any' as const])),
    free: ['recover', FREE_FROM],
    hits: a.hits.map((h) => ({ ...h, live: h.live ?? ACTIVE })),
    telegraph: a.telegraph,
    ...(a.tracking > 0 ? { tracking: { window: WINDUP, rate: a.tracking } } : {}),
    ...(a.poise ? { armour: a.poise } : {}),
    cooldown: a.cooldown,
    ...(a.token ? { token: a.token } : {}),
    motion: a.motion,
  };
}

function reactionMove(r: Reaction, def: CategoryDef<string>['reactions'][Reaction]): MoveDef<string> {
  const body = r !== 'flinch';
  return {
    track: body ? 'body' : 'upper',
    phases: def.phases,
    ...(body ? { upper: 'claimed' as const, drive: { kind: 'rooted' as const } } : {}),
    cancels: { [DEATH_MOVE]: 'any', ...(body ? {} : Object.fromEntries(BODY_REACTIONS.map((b) => [REACTION_MOVE[b], 'any' as const]))) },
    motion: def.motion,
  };
}

/** Rad/s a dodging demon turns to keep facing the attack it dodges. */
const DODGE_TRACK = 8;

function dodgeMove(d: DodgeDef): MoveDef<string> {
  return {
    track: 'body',
    upper: 'claimed',
    phases: [{ name: 'tell', dur: d.tell }, { name: 'go', dur: d.go }, { name: 'recover', dur: d.recover }],
    drive: { kind: 'lunge', distance: d.distance, dir: 'stick', from: 'go', ...(d.air !== undefined ? { air: d.air } : {}) },
    iframes: [['tell', 0], ['go', 1]],
    tracking: { window: 'any', rate: DODGE_TRACK },
    free: ['recover', FREE_FROM],
    cooldown: d.cooldown,
    cancels: {},
    motion: d.motion,
  };
}

function deathMove(def: CategoryDef<string>['death']): MoveDef<string> {
  const last = def.phases[def.phases.length - 1]!;
  return { track: 'body', phases: def.phases, upper: 'claimed', cancels: {}, holds: last.name, drive: { kind: 'rooted' }, motion: def.motion };
}

const KITS = new WeakMap<CategoryDef<string>, Kit<string>>();

export function kitOf<Id extends string>(def: CategoryDef<Id>): Kit<string> {
  const cached = KITS.get(def);
  if (cached) return cached;
  const moves: Record<string, MoveDef<string>> = {};
  for (const a of def.attacks) moves[a.id] = attackMove(a);
  for (const r of Object.keys(REACTION_MOVE) as Reaction[]) moves[REACTION_MOVE[r]] = reactionMove(r, def.reactions[r]);
  moves[DEATH_MOVE] = deathMove(def.death);
  moves[DODGE_MOVE] = dodgeMove(def.dodge);
  const kit: Kit<string> = {
    moves,
    vitals: def.vitals,
    hurtboxes: def.hurtboxes,
    senses: def.senses,
    locomotion: def.locomotion,
    fromLocomotion: Object.fromEntries([...def.attacks.map((a) => a.id), DODGE_MOVE].map((m) => [m, 'any' as const])),
    reactions: REACTION_MOVE,
    death: DEATH_MOVE,
  };
  KITS.set(def, kit);
  return kit;
}
