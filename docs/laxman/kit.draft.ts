/**
 * Laxman's combat kit as data, on D1's seam plus the extensions DESIGN_LAXMAN.md section 2 proposes. X2 moves the
 * extensions into `moves.ts` (a Contract commit) and this file to `src/heroes/laxman-combat.ts`; then `defineLxKit`
 * becomes `defineKit` and the `Lx*` names become the seam's own.
 *
 * `npx tsx docs/laxman/check.ts` checks this file and prints the tables the design quotes.
 */
import type { Radians, Seconds } from '../../src/sim/math';
import type { MoveTuning } from '../../src/sim/move';
import type { MotionNeed } from '../../src/sim/anim/motion';
import type { HurtboxDef, Senses, VitalsDef } from '../../src/sim/combat/actor';
import type { Drive, HitShape, HitSpec, Mark, MoveDef, Reaction, Window } from '../../src/sim/combat/moves';

// ---------------------------------------------------------------------------------------------------------------
// Proposed seam extensions (section 2 of the design).

/** A guard: hits from inside the front arc are blocked, or parried inside `parry`. */
export interface Guard {
  readonly window: Window;
  /** Full width of the guarded arc, centred on the facing. */
  readonly arc: Radians;
  /** Share of a blocked hit's damage that still lands. */
  readonly chip: number;
  /** Share of a blocked hit's poise damage that still lands; poise at zero breaks the guard. */
  readonly poise: number;
  /** A guardable melee hit meeting the guard inside this window is parried. */
  readonly parry?: Window;
}

/** `steer`: the stick if pushed, else toward `intent.target`, else the facing. */
export type LxDrive = Exclude<Drive, { kind: 'lunge' }> | (Omit<Extract<Drive, { kind: 'lunge' }>, 'dir'> & { readonly dir: Extract<Drive, { kind: 'lunge' }>['dir'] | 'steer' });

/** A ward: a standing ring of light on the ground that repels hostiles crossing it and burns hostile missiles crossing its wall. */
export interface WardShape {
  readonly kind: 'ward';
  /** Centred on the caster's brother where he stands at spawn; on the caster with no brother. */
  readonly around: 'brother';
  readonly radius: number;
  readonly height: number;
  readonly life: Seconds;
  /** One hostile is struck at most once in this long. */
  readonly every: Seconds;
}

export type LxHitSpec = Omit<HitSpec, 'shape'> & {
  readonly shape: HitShape | WardShape;
  /** Strikes only `intent.target`, through its iframes: the finisher's paired hits. */
  readonly execute?: true;
};

export type Variant = 'f' | 'b' | 'l' | 'r';

/** A key pose at (phase, u), as F1's `KeyPose`, on any phase name. */
export interface LxKey {
  readonly at: Mark;
  readonly pose: string;
}

export interface LxMotion extends MotionNeed {
  /** Directional clips `<move>_<d>`, picked by the move's direction against his facing. */
  readonly variants?: readonly Variant[];
  /** At least one per phase, unless `fallback` is `procedural`. */
  readonly keys: readonly LxKey[];
}

export type LxMoveDef<M extends string> = Omit<MoveDef<M>, 'hits' | 'drive' | 'motion'> & {
  readonly hits?: readonly LxHitSpec[];
  readonly drive?: LxDrive;
  readonly guard?: Guard;
  readonly motion: LxMotion;
};

export interface LxKit<M extends string> {
  readonly moves: { readonly [K in M]: LxMoveDef<M> };
  readonly vitals: VitalsDef;
  readonly hurtboxes: readonly HurtboxDef[];
  readonly senses: Senses;
  readonly locomotion: Partial<MoveTuning>;
  readonly fromLocomotion: { readonly [K in NoInfer<M>]?: 'any' | 'sprinting' };
  readonly reactions: { readonly [R in Reaction]: NoInfer<M> };
  readonly death: NoInfer<M>;
  readonly lastStand: NoInfer<M>;
  /** The moves a guarded hit starts: a block's jolt, a parry's deflect, a broken guard. */
  readonly guarded: { readonly block: NoInfer<M>; readonly parry: NoInfer<M>; readonly broken: NoInfer<M> };
  /** The move vitals force while he is down and waiting for his brother. */
  readonly down: NoInfer<M>;
}

export function defineLxKit<M extends string>(kit: LxKit<M>): LxKit<M> {
  return kit;
}

// ---------------------------------------------------------------------------------------------------------------
// Laxman.

const any: Window = 'any';
const from = (phase: string, u: number, to: Mark | 'end' = 'end'): Window => [[phase, u], to];
const deg = (d: number): Radians => (d * Math.PI) / 180;
const key = (phase: string, u: number, pose: string): LxKey => ({ at: [phase, u], pose });
const need = (move: string, describe: string, fallback: string, keys: readonly LxKey[], variants?: readonly Variant[]): LxMotion =>
  ({ tag: `laxman.${move}`, describe, fallback, keys, ...(variants ? { variants } : {}) });

/** The guard every guarding move shares. */
const GUARD = { arc: deg(140), chip: 0.2, poise: 0.6 } as const;

/** Film-rig shorthand used in the keys: DESIGN_LAXMAN.md section 5 defines LX_STANCE and the coordinates. */
export default defineLxKit({
  vitals: { health: 130, poise: 100, regenDelay: 1.0, regen: 50 },
  hurtboxes: [
    { bone: 'head', zone: 'head', from: [0, 0.02, 0], to: [0, 0.2, 0], radius: 0.11 },
    { bone: 'chest', zone: 'torso', from: [0, -0.1, 0], to: [0, 0.25, 0], radius: 0.19 },
    { bone: 'hips', zone: 'torso', from: [0, -0.05, 0], to: [0, 0.2, 0], radius: 0.17 },
    { bone: 'thigh_L', zone: 'limb', from: [0, 0, 0], to: [0, -0.42, 0], radius: 0.09 },
    { bone: 'thigh_R', zone: 'limb', from: [0, 0, 0], to: [0, -0.42, 0], radius: 0.09 },
  ],
  senses: { sight: 60, fov: 2.6, hearing: 30, memory: 2 },
  locomotion: { walk: 1.8, run: 5.9, sprint: 8.2, accelHalflife: 0.05, brakeHalflife: 0.06, turnHalflife: { still: 0.04, run: 0.06 }, steerHalflife: 0.04 },
  reactions: { flinch: 'flinch', stagger: 'stagger', knockdown: 'knockdown', launch: 'knockdown', grab: 'grabbed' },
  death: 'death',
  lastStand: 'lastStand',
  guarded: { block: 'guardHit', parry: 'deflect', broken: 'guardBreak' },
  down: 'downed',
  fromLocomotion: { strike1: 'any', evade: 'any', slide: 'sprinting', jump: 'any', guard: 'any', block: 'any', lunge: 'any', rekha: 'any', finisher: 'any' },
  moves: {
    // The light combo. Each strike steps him along the stick (or at his target with the stick centred) while it turns
    // him onto the target, so the stick picks step in, circle or retreat.
    strike1: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.10 }, { name: 'active', dur: 0.10 }, { name: 'recover', dur: 0.24 }],
      drive: { kind: 'lunge', distance: 1.0, dir: 'steer' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 12 },
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 2.1, angle: deg(120), height: [0.4, 1.9] }, live: from('active', 0, ['active', 1]), damage: 18, poise: 24, reaction: 'flinch', push: 1.5 }],
      free: ['recover', 0.6],
      cancels: { strike2: from('recover', 0.25), charge: from('recover', 0), evade: from('recover', 0), guard: from('recover', 0.3), block: from('recover', 0.3), lunge: from('recover', 0), rekha: from('recover', 0.3), finisher: from('recover', 0), jump: from('recover', 0.5) },
      motion: need('strike1', 'stepping forehand cut, right shoulder to left hip, the body travelling with the blade', 'slash', [
        key('windup', 0, 'LX_STANCE; the sword hand rises to the right shoulder, rh (-3.0, 13.0, 1.0), blade back over the shoulder as R_SWORD at 0'),
        key('windup', 1, 'R_SWORD at 0.3; chest yawed 35 degrees to his right, cher (-35, 14, 0); weight on the back (right) foot'),
        key('active', 0.5, 'R_SWORD at 0.45, the blow: blade level at the waist straight ahead, rh (0.5, 9.5, 5.5); the lead foot lands 0.9 m along the step, chest square'),
        key('recover', 1, 'R_SWORD at 1, follow-through low at his left hip, rh (3.0, 7.5, 2.5); back into LX_STANCE with the feet re-staggered'),
      ], ['f', 'l', 'r', 'b']),
    },
    strike2: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.10 }, { name: 'active', dur: 0.10 }, { name: 'recover', dur: 0.26 }],
      drive: { kind: 'lunge', distance: 1.4, dir: 'steer' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 12 },
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 2.2, angle: deg(140), height: [0.4, 1.9] }, live: from('active', 0, ['active', 1]), damage: 20, poise: 26, reaction: 'flinch', push: 2 }],
      free: ['recover', 0.6],
      cancels: { strike3: from('recover', 0.25), charge: from('recover', 0), evade: from('recover', 0), guard: from('recover', 0.3), block: from('recover', 0.3), lunge: from('recover', 0), rekha: from('recover', 0.3), finisher: from('recover', 0), jump: from('recover', 0.5) },
      motion: need('strike2', 'lunging backhand, left hip to right shoulder, a long front-foot lunge', 'backslash', [
        key('windup', 0, 'from strike1 recover: blade low at his left hip, rh (3.0, 7.5, 2.5), wrist turned over'),
        key('windup', 1, 'the push-off: back foot drives, pelvis drops 0.6 units, pelr (0, 18, 0); the left hand reaches forward open, lh (2.0, 10.5, 4.5)'),
        key('active', 0.5, 'R_SWORD at 0.45 played backward: blade rising across the chest at shoulder height, rh (-2.5, 12.0, 6.0); front knee over the toes, 1.2 m lunge'),
        key('recover', 1, 'blade high at his right, rh (-4.0, 13.5, 2.0); rear foot drawn up into LX_STANCE'),
      ], ['f', 'l', 'r', 'b']),
    },
    strike3: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.12 }, { name: 'active', dur: 0.22 }, { name: 'recover', dur: 0.26 }],
      drive: { kind: 'lunge', distance: 1.2, dir: 'steer' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 10 },
      armour: { window: from('active', 0, ['active', 1]), scale: 0.5 },
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 2.4, angle: deg(360), height: [0.4, 1.7] }, live: from('active', 0.2, ['active', 1]), damage: 16, poise: 34, reaction: 'stagger', push: 3.5 }],
      free: ['recover', 0.6],
      cancels: { strike4: from('recover', 0.25), charge: from('recover', 0), evade: from('recover', 0), guard: from('recover', 0.3), block: from('recover', 0.3), lunge: from('recover', 0), rekha: from('recover', 0.3), finisher: from('recover', 0) },
      motion: need('strike3', 'travelling spin cut: one full clockwise turn on the lead foot, the blade flat at the waist, clearing everyone round him', 'spin', [
        key('windup', 1, 'coiled: chest yawed 60 degrees to his left against the pelvis, cher (60, 10, 0); blade held flat behind at his left, rh (2.5, 9.5, -2.0)'),
        key('active', 0.25, 'quarter turn: the spin cut as the archive spin (R_SWORD at 0.45 held), arm straight out at waist height, rh (-5.5, 9.5, 0); root yaw -90'),
        key('active', 0.75, 'three-quarter turn, root yaw -270; the back foot swings round and lands 1 m ahead'),
        key('recover', 1, 'root yaw -360, square to the target in LX_STANCE, blade low forward'),
      ], ['f', 'l', 'r', 'b']),
    },
    strike4: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.16 }, { name: 'active', dur: 0.10 }, { name: 'recover', dur: 0.38 }],
      drive: { kind: 'lunge', distance: 1.0, dir: 'steer' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 10 },
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 2.3, angle: deg(100), height: [0.2, 2.3] }, live: from('active', 0, ['active', 1]), damage: 30, poise: 60, reaction: 'knockdown', push: 5 }],
      free: ['recover', 0.7],
      cancels: { strike1: from('recover', 0.5), evade: from('recover', 0.2), guard: from('recover', 0.4), block: from('recover', 0.4), lunge: from('recover', 0.2), rekha: from('recover', 0.4), finisher: from('recover', 0) },
      motion: need('strike4', 'the combo ender: a two-handed rising diagonal cut from the right knee to above the left shoulder, rising onto the toes', 'slash', [
        key('windup', 0.5, 'both hands on the hilt low at the right knee, rh (-2.0, 5.0, 2.0), lh (-1.5, 5.5, 2.0); pelvis down to 7.4, pelr (0, 28, 0)'),
        key('active', 0.5, 'the blade passing his face, rh (0.5, 13.0, 4.0); legs extending, heels up'),
        key('recover', 0.3, 'blade high above the left shoulder, rh (2.5, 16.0, 1.5); on the toes, chest arched back, cher (10, -12, 0), hedr (0, -10, 0)'),
        key('recover', 1, 'heels down into LX_STANCE, blade lowered forward'),
      ], ['f', 'l', 'r', 'b']),
    },

    // The heavy: hold Fire through a strike's recovery to charge; let go to strike.
    charge: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'gather', dur: 0.30 }, { name: 'build', dur: 0.50 }, { name: 'full', dur: 0 }],
      holds: 'full',
      drive: { kind: 'stick', maxSpeed: 1.0 },
      armour: { window: from('build', 0), scale: 0.5 },
      cancels: { heavy: from('gather', 0, ['build', 1]), heavyFull: from('full', 0), evade: any, guard: any, block: any },
      motion: need('charge', 'two-handed charge: the sword drawn back and up behind the head, the body coiling lower as it builds, holding at full', 'procedural', [
        key('gather', 1, 'both hands on the hilt above the right shoulder, rh (-2.0, 14.5, -1.0), blade pointing back; pelvis 8.0'),
        key('build', 1, 'coiled deep: pelvis 7.0, pelr (0, 24, 0), chest yawed 40 degrees right, cher (-40, 18, 0); blade behind the head, its tip down his back'),
        key('full', 0, 'held at the build pose with a tremble of 1 degree in the chest; the blade glows (art, not motion)'),
      ]),
    },
    heavy: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.12 }, { name: 'active', dur: 0.10 }, { name: 'recover', dur: 0.40 }],
      drive: { kind: 'lunge', distance: 0.6, dir: 'steer' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 8 },
      hits: [{ shape: { kind: 'line', length: 3.2, width: 1.0, height: [0, 2.2] }, live: from('active', 0, ['active', 1]), damage: 38, poise: 70, reaction: 'stagger', push: 4 }],
      free: ['recover', 0.7],
      cancels: { evade: from('recover', 0.3), guard: from('recover', 0.5), block: from('recover', 0.5), strike1: from('recover', 0.6), lunge: from('recover', 0.3), finisher: from('recover', 0) },
      motion: need('heavy', 'two-handed overhead cleave straight down the centre line, one step in', 'strike4', [
        key('windup', 0, 'from the charge pose: blade behind the head'),
        key('active', 0.5, 'the blade vertical in front of the face coming down, rh (0, 12.0, 5.0); lead foot planted 0.6 m ahead'),
        key('recover', 0.3, 'blade tip at the ground 1.5 m ahead, rh (0, 6.0, 5.5); pelvis 7.4, chest pitched 30'),
        key('recover', 1, 'drawn back up into LX_STANCE'),
      ]),
    },
    heavyFull: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.10 }, { name: 'active', dur: 0.12 }, { name: 'recover', dur: 0.46 }],
      drive: { kind: 'lunge', distance: 0.6, dir: 'steer' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 8 },
      armour: { window: from('windup', 0, ['active', 1]), scale: 0.3 },
      hits: [{ shape: { kind: 'line', length: 4.4, width: 1.2, height: [0, 2.2] }, live: from('active', 0, ['active', 1]), damage: 70, poise: 150, reaction: 'knockdown', push: 6 }],
      free: ['recover', 0.75],
      cancels: { evade: from('recover', 0.3), guard: from('recover', 0.5), block: from('recover', 0.5), strike1: from('recover', 0.6), lunge: from('recover', 0.3), finisher: from('recover', 0) },
      motion: need('heavyFull', 'the full charge: a leaping overhead cleave that drives the blade into the ground and splits it 4 m ahead', 'heavy', [
        key('windup', 0.5, 'a small hop forward off both feet, pelvis rising to 9.6, blade behind the head'),
        key('active', 0.5, 'landing on both feet as the blade comes down two-handed, rh (0, 10.0, 5.0)'),
        key('recover', 0.2, 'blade buried at the ground 1.6 m ahead, rh (0, 3.0, 6.0); kneeling on the right knee, pelvis 5.0, hedr (0, -20, 0) looking along the crack'),
        key('recover', 1, 'pulls the blade out and rises into LX_STANCE'),
      ]),
    },

    // Block and parry, on Aim. The guard is an upper move, so he strafes on any legs behind it.
    guard: {
      track: 'upper',
      phases: [{ name: 'parry', dur: 0.20 }, { name: 'hold', dur: 0 }, { name: 'lower', dur: 0.10 }],
      holds: 'hold',
      guard: { window: from('parry', 0, ['hold', 0]), ...GUARD, parry: from('parry', 0, ['parry', 0.9]) },
      cooldown: 0.35,
      cancels: {},
      motion: need('guard', 'raise the sword across the body to meet a blow, held as a guard over any legs', 'procedural', [
        key('parry', 0, 'from any arms: the sword hand snaps up across the chest'),
        key('parry', 0.5, 'the meeting pose: blade diagonal across the front, hilt at the right hip and tip above the left shoulder, rh (-1.5, 10.5, 3.5), the left palm flat behind the blade at (1.0, 12.5, 3.8)'),
        key('hold', 0, 'the guard: blade held diagonally at chest height, both elbows in, a 3 degree breath'),
        key('lower', 1, 'back to the LX_STANCE arms'),
      ]),
    },
    block: {
      track: 'upper',
      phases: [{ name: 'raise', dur: 0.08 }, { name: 'hold', dur: 0 }, { name: 'lower', dur: 0.10 }],
      holds: 'hold',
      guard: { window: from('raise', 0.5, ['hold', 0]), ...GUARD },
      cancels: {},
      motion: need('block', 'the guard raised without the parry snap', 'guard', [
        key('raise', 1, "the guard's hold pose"),
        key('hold', 0, "the guard's hold pose"),
        key('lower', 1, 'back to the LX_STANCE arms'),
      ]),
    },
    guardHit: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'jolt', dur: 0.24 }],
      drive: { kind: 'rooted' },
      guard: { window: any, ...GUARD },
      free: ['jolt', 0.8],
      cancels: { block: from('jolt', 0.6), evade: from('jolt', 0.4), strike1: from('jolt', 0.7) },
      motion: need('guardHit', 'a blow taken on the guard: arms driven back, feet slide back, guard held', 'procedural', [
        key('jolt', 0.3, 'guard pose driven 0.5 units toward the chest, cher (0, -8, 0), the rear foot sliding back 1 unit'),
        key('jolt', 1, "the guard's hold pose"),
      ]),
    },
    guardBreak: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'reel', dur: 0.30 }, { name: 'recover', dur: 0.45 }],
      drive: { kind: 'rooted' },
      free: ['recover', 0.8],
      cancels: { evade: from('recover', 0.4) },
      motion: need('guardBreak', 'the guard smashed open: sword arm flung out to the right, two staggering steps back', 'stagger', [
        key('reel', 0.4, 'arms flung wide, rh (-6.0, 12.0, -1.0), lh (5.0, 11.0, 0); chest arched back, cher (0, -20, 0); one step back'),
        key('recover', 1, 'second step back, gathering into LX_STANCE'),
      ]),
    },
    deflect: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'deflect', dur: 0.12 }, { name: 'open', dur: 0.22 }],
      drive: { kind: 'rooted' },
      iframes: any,
      free: ['open', 0.6],
      cancels: { riposte: any, evade: any, lunge: any, finisher: any, strike1: from('open', 0.3) },
      motion: need('deflect', 'the perfect parry: the blow beaten aside to his left with a turn of the wrist, the body already turning in to counter', 'guard', [
        key('deflect', 0.5, 'blade swept from the guard out to his left, rh (2.5, 12.0, 4.0), the attacker\'s weapon carried away; sparks (art)'),
        key('open', 1, 'sword hand drawn back to the right hip, point forward, rh (-2.0, 9.5, 1.0), ready to thrust; chest yawed 20 degrees right'),
      ]),
    },
    riposte: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.06 }, { name: 'active', dur: 0.08 }, { name: 'recover', dur: 0.24 }],
      drive: { kind: 'lunge', distance: 0.6, dir: 'target' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 20 },
      iframes: from('windup', 0, ['active', 1]),
      hits: [{ shape: { kind: 'line', length: 2.0, width: 0.8, height: [0.6, 1.9] }, live: from('active', 0, ['active', 1]), damage: 55, poise: 90, reaction: 'knockdown', push: 4 }],
      free: ['recover', 0.5],
      cancels: { strike2: from('recover', 0.25), evade: from('recover', 0), guard: from('recover', 0.3), block: from('recover', 0.3), lunge: from('recover', 0), finisher: from('recover', 0) },
      motion: need('riposte', 'the counter: a straight thrust to the chest on a short lunge, the instant the parry opens', 'strike2', [
        key('windup', 1, "deflect's open pose with the front foot lifting"),
        key('active', 0.5, 'arm extended, point at chest height 1.9 m ahead, rh (-0.5, 11.0, 8.0); lunge on the front foot, rear leg straight'),
        key('recover', 1, 'withdraws the blade into LX_STANCE'),
      ]),
    },

    // The dodge and the dodge attack.
    evade: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'go', dur: 0.05 }, { name: 'dash', dur: 0.22 }, { name: 'settle', dur: 0.15 }],
      drive: { kind: 'lunge', distance: 3.4, dir: 'stick' },
      iframes: from('go', 0, ['dash', 1]),
      cooldown: 0.2,
      free: ['settle', 0.5],
      cancels: { evadeStrike: from('dash', 0.4), lunge: from('dash', 0.5), strike1: from('settle', 0), guard: from('settle', 0), block: from('settle', 0), evade: from('settle', 0.5), jump: from('settle', 0) },
      motion: need('evade', 'a low bursting dash in any of four directions, body near the ground, sword trailing; never a roll', 'dash', [
        key('go', 1, 'cast.evade at 0: pelvis drops to 6.6, lead foot pushing; chest pitched 30 toward the travel'),
        key('dash', 0.5, 'cast.evade at 0.5: one long low stride 1.6 m, the sword hand low behind, rh (-3.0, 6.5, -2.5)'),
        key('settle', 1, 'feet land staggered, pelvis back to LX_STANCE height, facing kept on the target'),
      ], ['f', 'b', 'l', 'r']),
    },
    evadeStrike: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.06 }, { name: 'active', dur: 0.12 }, { name: 'recover', dur: 0.26 }],
      drive: { kind: 'lunge', distance: 2.6, dir: 'steer' },
      tracking: { window: from('windup', 0, ['windup', 1]), rate: 14 },
      iframes: from('windup', 0, ['active', 0.5]),
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 2.4, angle: deg(200), height: [0.3, 1.9] }, live: from('active', 0, ['active', 1]), damage: 24, poise: 36, reaction: 'stagger', push: 3 }],
      free: ['recover', 0.6],
      cancels: { strike2: from('recover', 0.25), evade: from('recover', 0.3), guard: from('recover', 0.4), block: from('recover', 0.4), lunge: from('recover', 0), finisher: from('recover', 0) },
      motion: need('evadeStrike', "out of the dash, a wide turning cut that carries the dash's momentum round the target's flank", 'strike2', [
        key('windup', 1, 'still low from the dash, pelvis 6.8; the sword hand swings out behind, rh (-4.0, 8.0, -3.0)'),
        key('active', 0.5, 'the blade sweeping 200 degrees at the waist from his right round to his left, rh (0, 9.0, 6.0); the body pivots 90 degrees on the lead foot'),
        key('recover', 1, 'rising into LX_STANCE facing the target'),
      ]),
    },
    slide: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'drop', dur: 0.10 }, { name: 'slide', dur: 0.70 }, { name: 'rise', dur: 0.20 }],
      drive: { kind: 'slide', friction: 6, minEntry: 4.5 },
      free: ['rise', 0],
      cancels: { slideSweep: from('slide', 0), evade: any, jump: any },
      motion: need('slide', "sprint slide on the left hip, right leg tucked, sword held out low to the right ready to sweep", 'procedural', [
        key('drop', 1, "Ram's SLIDE mirrored for the sword: pel (0, 2.6, 0), the sword hand low to the right, rh (-4.0, 2.5, 1.0)"),
        key('slide', 0.5, 'held, chest pitched forward 20 more than Ram\'s slide (cher (0, 46, 0)): leaning into it, not back'),
        key('rise', 1, 'up into the sprint'),
      ]),
    },
    slideSweep: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'windup', dur: 0.06 }, { name: 'active', dur: 0.16 }, { name: 'recover', dur: 0.30 }],
      drive: { kind: 'slide', friction: 10, minEntry: 0 },
      hits: [{ shape: { kind: 'arc', inner: 0, radius: 2.0, angle: deg(300), height: [0, 0.6] }, live: from('active', 0, ['active', 1]), damage: 14, poise: 40, reaction: 'knockdown', push: 2 }],
      free: ['recover', 0.6],
      cancels: { evade: from('recover', 0.3), strike1: from('recover', 0.5) },
      motion: need('slideSweep', 'out of the slide, the sword swept flat round at ankle height through 300 degrees, spinning on the hip, rising to one knee', 'procedural', [
        key('windup', 1, 'slide pose, sword arm cocked behind, rh (-3.0, 2.0, -3.0)'),
        key('active', 0.5, 'spinning on the left hip, blade flat at 0.3 m, rh (0, 2.5, 6.0); root yaw -150'),
        key('recover', 1, 'on one knee (KNEEL) facing forward, then up into LX_STANCE'),
      ]),
    },
    jump: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'up', dur: 0.35 }, { name: 'fall', dur: 0.40 }, { name: 'land', dur: 0.10 }],
      drive: { kind: 'jump', up: 4.5 },
      free: ['land', 0],
      cancels: { evade: from('land', 0), slide: from('land', 0), strike1: from('land', 0) },
      motion: need('jump', "Ram's JUMP_AIR with the sword held out low to the right, knees driven up harder", 'procedural', [
        key('up', 1, 'JUMP_AIR, lf and rf 1 unit higher than Ram\'s, rh (-3.5, 11.0, 1.5)'),
        key('fall', 1, 'reaching down for the ground'),
        key('land', 1, "LAND, leaning forward 8 more than Ram's"),
      ]),
    },

    // The two powers.
    lunge: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'go', dur: 0.08 }, { name: 'dash', dur: 0.30 }, { name: 'cut', dur: 0.08 }, { name: 'recover', dur: 0.40 }],
      drive: { kind: 'lunge', distance: 9, dir: 'target' },
      tracking: { window: from('go', 0, ['go', 1]), rate: 10 },
      iframes: from('dash', 0, ['dash', 1]),
      armour: { window: any, scale: 0.3 },
      cooldown: 7,
      hits: [{ shape: { kind: 'line', length: 1.6, width: 1.2, height: [0.3, 1.9] }, live: from('dash', 0, ['cut', 1]), damage: 34, poise: 70, reaction: 'stagger', push: 5 }],
      free: ['recover', 0.6],
      cancels: { strike2: from('recover', 0.2), evade: from('recover', 0.2), guard: from('recover', 0.4), block: from('recover', 0.4), finisher: from('recover', 0) },
      motion: need('lunge', 'a 9 m blur: the body nearly horizontal, sword point leading, through the target and out the other side', 'evade', [
        key('go', 1, 'crouched spring, pelvis 6.4, pelr (0, 40, 0); sword point forward at the hip, rh (-1.5, 7.5, 3.0)'),
        key('dash', 0.5, 'flat out: chest pitched 55, the sword arm straight ahead at chest height, rh (0, 9.5, 9.0), the trailing leg straight behind'),
        key('cut', 1, 'the blade drawn through to his left as he passes, rh (4.0, 9.0, 3.0)'),
        key('recover', 1, 'skids to a stop on both feet, turning 180 to face back, into LX_STANCE'),
      ]),
    },
    rekha: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'draw', dur: 0.45 }, { name: 'seal', dur: 0.15 }, { name: 'recover', dur: 0.25 }],
      drive: { kind: 'rooted' },
      armour: { window: any, scale: 0.3 },
      cooldown: 18,
      hits: [{ shape: { kind: 'ward', around: 'brother', radius: 3.5, height: 3.0, life: 8, every: 0.8 }, live: from('seal', 0, ['seal', 0]), damage: 10, poise: 60, reaction: 'stagger', push: 7 }],
      free: ['recover', 0.6],
      cancels: { evade: from('recover', 0.3), guard: from('recover', 0.3), block: from('recover', 0.3) },
      motion: need('rekha', 'the Lakshman Rekha: kneeling, he draws a line on the ground with the sword tip, then raises the sword and the line flares', 'procedural', [
        key('draw', 0, 'drops to the right knee (KNEEL), sword point to the ground at his left, rh (2.5, 1.0, 4.0)'),
        key('draw', 1, 'the point drawn in an arc across the front to his right, rh (-3.0, 1.0, 4.0); head follows the line'),
        key('seal', 1, 'rises to stand, the sword held upright before the face in both hands, rh (0, 12.5, 2.5), lh (0, 11.5, 2.5); eyes closed (face set)'),
        key('recover', 1, 'lowers the sword into LX_STANCE'),
      ]),
    },

    // The finisher: a disarming cut that holds the demon, then the killing cut. Two moves, so each hit is its own instance.
    finisher: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'close', dur: 0.15 }, { name: 'disarm', dur: 0.30 }],
      drive: { kind: 'lunge', distance: 0.8, dir: 'target' },
      tracking: { window: from('close', 0, ['disarm', 1]), rate: 20 },
      iframes: any,
      then: 'finisherCut',
      hits: [{ shape: { kind: 'line', length: 2.2, width: 0.8, height: [0.5, 1.9] }, live: from('disarm', 0, ['disarm', 0]), damage: 0, poise: 0, reaction: 'grab', push: 0, execute: true }],
      cancels: {},
      motion: need('finisher', "the disarm: a step in and an upward cut across the demon's weapon arm that flings it wide, then a turn away", 'riposte', [
        key('close', 1, 'one long step to 1.2 m from the demon, sword low at the right hip'),
        key('disarm', 0.3, "upward cut across the demon's weapon wrist, rh (1.5, 12.0, 4.5)"),
        key('disarm', 1, 'turned away from the demon, back three-quarters to it, blade reversed along the forearm, rh (2.0, 11.0, 1.0)'),
      ]),
    },
    finisherCut: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'cut', dur: 0.10 }, { name: 'recover', dur: 0.50 }],
      drive: { kind: 'rooted' },
      iframes: from('cut', 0, ['recover', 0.5]),
      hits: [{ shape: { kind: 'line', length: 2.2, width: 0.8, height: [0.5, 1.9] }, live: from('cut', 0.5, ['cut', 0.5]), damage: 9999, poise: 999, reaction: 'knockdown', push: 3, execute: true }],
      free: ['recover', 0.7],
      cancels: { evade: from('recover', 0.4), guard: from('recover', 0.6), block: from('recover', 0.6), strike1: from('recover', 0.6) },
      motion: need('finisherCut', "the killing cut: spinning back, a flat reverse cut at the demon's neck, held past it, then the blade flicked clean", 'strike3', [
        key('cut', 0.5, 'spun back to face the demon, arm straight out at neck height on his left, rh (4.5, 13.5, 3.0), blade level'),
        key('recover', 0.4, 'held past the cut, the blade still, the body still: the kill cam\'s hold pose'),
        key('recover', 1, 'the blade flicked down to the right and returned to LX_STANCE'),
      ]),
    },

    // Reactions.
    flinch: {
      track: 'upper',
      phases: [{ name: 'jolt', dur: 0.10 }, { name: 'settle', dur: 0.14 }],
      cancels: { guard: from('settle', 0), block: from('settle', 0) },
      motion: need('flinch', 'a blow that does not stop him: the core layers shake the torso from its side over whatever he is doing', 'procedural', []),
    },
    stagger: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'hit', dur: 0.18 }, { name: 'recover', dur: 0.36 }],
      drive: { kind: 'rooted' },
      free: ['recover', 0.7],
      cancels: { evade: from('recover', 0.3), guard: from('recover', 0.5), block: from('recover', 0.5) },
      motion: need('stagger', 'a heavy blow from front or back: snap to STRUCK, one catching step, sword kept', 'hurt', [
        key('hit', 0.6, 'STRUCK turned toward the blow'),
        key('recover', 1, 'one catching step, back into LX_STANCE'),
      ], ['f', 'b']),
    },
    knockdown: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'fall', dur: 0.45 }, { name: 'ground', dur: 0.45 }],
      drive: { kind: 'rooted' },
      then: 'getUp',
      cancels: { evade: from('ground', 0.5) },
      motion: need('knockdown', 'knocked flat on his back, the sword still in hand', 'fall', [
        key('fall', 1, 'K_FALL'),
        key('ground', 1, 'K_DOWN with the sword along his right side'),
      ]),
    },
    getUp: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'rise', dur: 0.45 }],
      free: ['rise', 0.8],
      cancels: { evade: from('rise', 0.4), guard: from('rise', 0.6), block: from('rise', 0.6) },
      motion: need('getUp', 'a kip up: from the back, a roll onto the shoulders and a spring to the feet', 'fall', [
        key('rise', 0.3, 'rolled back onto the shoulders, knees to the chest, pelvis 3.0'),
        key('rise', 1, 'landed on both feet in LX_STANCE'),
      ]),
    },
    grabbed: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'held', dur: 1.2 }, { name: 'thrown', dur: 0.4 }],
      then: 'knockdown',
      cancels: {},
      motion: need('grabbed', 'lifted by the throat and thrown by a brute', 'knockdown', [
        key('held', 0.5, 'feet 0.4 m off the ground, both hands at the brute\'s wrist, the sword dangling from the right hand'),
        key('thrown', 1, 'K_FALL turned to the throw'),
      ]),
    },
    lastStand: {
      track: 'body', upper: 'free',
      phases: [{ name: 'down', dur: 0.30 }, { name: 'hold', dur: 0 }],
      holds: 'hold',
      drive: { kind: 'rooted' },
      then: 'getUp',
      cancels: { guard: any, block: any },
      motion: need('lastStand', 'dropped to one knee, the sword planted, his free hand on the ground: the guard rises from here', 'kneel', [
        key('down', 1, 'KNEEL on the right knee, the sword point planted at his right, rh (-2.5, 4.0, 2.0), left hand flat on the ground'),
        key('hold', 0, 'held, breathing hard (chest 4 degrees at 1 Hz), head up at the demon'),
      ]),
    },
    downed: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'fall', dur: 0.60 }, { name: 'hold', dur: 0 }],
      holds: 'hold',
      drive: { kind: 'rooted' },
      then: 'getUp',
      cancels: {},
      motion: need('downed', 'down and waiting for his brother: on his side, one hand pressed to the wound, the sword beside him', 'fall', [
        key('fall', 1, 'K_FALL turned onto the left side'),
        key('hold', 0, 'K_DOWN rolled onto the left side, right hand at the chest, a slow breath'),
      ]),
    },
    death: {
      track: 'body', upper: 'claimed',
      phases: [{ name: 'fall', dur: 1.2 }, { name: 'dead', dur: 0 }],
      holds: 'dead',
      drive: { kind: 'rooted' },
      cancels: {},
      motion: need('death', 'falls, the sword dropped beside him', 'fall', [
        key('fall', 1, 'K_FALL into K_DOWN'),
        key('dead', 0, 'K_DOWN'),
      ]),
    },
  },
});

// ---------------------------------------------------------------------------------------------------------------
// What each attacking entry is for and what answers it: closed unions, so check.ts can hold them apart the way
// `checkCategory` holds a category's attacks apart.

export type Purpose = 'pressure' | 'break' | 'punish' | 'flank' | 'trip' | 'close' | 'protect' | 'finish';
export type Answer = 'trade' | 'interruptCharge' | 'secondAttacker' | 'areaAttack' | 'airborne' | 'sidestep' | 'lob' | 'none';

export const ENTRIES = {
  combo: { moves: ['strike1', 'strike2', 'strike3', 'strike4'], signature: 'strike1', input: 'Fire, tapped', purpose: 'pressure', answer: 'trade' },
  heavy: { moves: ['charge', 'heavy', 'heavyFull'], signature: 'heavyFull', input: 'Fire, held through a strike', purpose: 'break', answer: 'interruptCharge' },
  counter: { moves: ['deflect', 'riposte'], signature: 'riposte', input: 'Fire, after a perfect parry', purpose: 'punish', answer: 'secondAttacker' },
  dodgeAttack: { moves: ['evade', 'evadeStrike'], signature: 'evadeStrike', input: 'Fire, during the evade', purpose: 'flank', answer: 'areaAttack' },
  slideSweep: { moves: ['slide', 'slideSweep'], signature: 'slideSweep', input: 'Fire, during the slide', purpose: 'trip', answer: 'airborne' },
  lunge: { moves: ['lunge'], signature: 'lunge', input: 'Special 1', purpose: 'close', answer: 'sidestep' },
  rekha: { moves: ['rekha'], signature: 'rekha', input: 'Special 2', purpose: 'protect', answer: 'lob' },
  finisher: { moves: ['finisher', 'finisherCut'], signature: 'finisherCut', input: 'Fire, by a broken demon', purpose: 'finish', answer: 'none' },
} as const satisfies Record<string, { moves: readonly string[]; signature: string; input: string; purpose: Purpose; answer: Answer }>;
