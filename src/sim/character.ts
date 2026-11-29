import type { Radians, Seconds, Vec3 } from './math';
import { readGlb, type GlbAnimation, type GlbContent, type GlbTrack } from './glb';
import { createPose, forward, maxJointAngle, mulQuat, rotateVec, type Pose } from './pose';

/* ----------------------------------------------------------------------------------------------------------------
 * The seam with C1 as it sits on disk: public/chars/<id>.glb beside public/chars/<id>.json. The sidecar's shape is the
 * one C1's bake writes (aranya-chars bake/make.py `build`, contacts from bake/anim.py `contacts`); the placeholder bake
 * (tools/placeholder/bake.py) writes the same shape. `parseCharacter` is the only reader of either file, and past it
 * everything is a domain type.
 *
 * C1's conventions the parser relies on:
 *   - Every clip is in place: the hips sway but do not travel, and `rootSpeed` (m/s) or the per-frame
 *     `rootSpeedCurve` says how fast the ground runs back under the planted feet. `travel` integrates it.
 *   - A turn rides on the `root` joint, and `rootYawDeg` gives it per frame. The parser lifts it out of the root into
 *     `turn`, so the capsule's facing does the turning and the clip only shows the frame.
 *   - Frames sit on a 60 Hz grid, and a loop's last frame repeats its first. Contact intervals are [down, up] in
 *     seconds, inclusive of the last planted frame, with a contact across a loop's seam split in two.
 *   - Props are bones: the sidecar's `gear.bones` (quiver, bow, drawn bow, arrow) ride on the skin, and a clip hides
 *     one by scaling it to 0. Only gear joints and their descendants scale.
 * -------------------------------------------------------------------------------------------------------------- */

type RGB = readonly [r: number, g: number, b: number];
/** [down, up] in seconds of clip time, `up` being the last planted frame. On a loop it may wrap past the end (down > up). */
export type Interval = readonly [down: Seconds, up: Seconds];

/* ---------------------------------------------------------------------------------------------------------------
 * What happens when a clip is missing. This table is the list of core clips: `CoreClip` derives from it and the
 * seam test reads it. A hero file declares its own clips (Ram's bow) in the same form.
 *   required  the character does not load; the seam test and the boot card name the file and the clip
 *   fallback  another clip stands in at a speed-matched rate, with a warning
 *   optional  the layer that wanted it does without, with a warning (see each row)
 * -------------------------------------------------------------------------------------------------------------- */

/** A fallback points only at a required clip, so a stand-in is never itself missing. */
export type ClipNeed = { readonly need: 'required' } | { readonly need: 'optional' } | { readonly need: 'fallback'; readonly use: 'idle' | 'run' };

export const CORE_CLIPS = {
  idle: { need: 'required' },
  run: { need: 'required' },
  walk: { need: 'fallback', use: 'run' },
  /** Run plays faster in its place when a character has none. */
  sprint: { need: 'fallback', use: 'run' },
  /** Without it the cycle starts at once and the inertializer carries the first step. */
  run_start: { need: 'optional' },
  /** Without it the cycle slows into idle by speed alone. */
  run_stop: { need: 'optional' },
  /** Without them the capsule turns, the lean and look layers sell it, and the plant locks release by slack. */
  turn_l: { need: 'optional' },
  turn_r: { need: 'optional' },
  dash: { need: 'fallback', use: 'run' },
  /** Without it a hit is a procedural flinch: a spring kick through the spine. */
  hurt: { need: 'optional' },
} as const satisfies Record<string, ClipNeed>;

export type CoreClip = keyof typeof CORE_CLIPS;
type Needs = Readonly<Record<string, ClipNeed>>;
/** Required and fallback clips are always there; optional ones may be null. The table decides, so the types follow it. */
type Resolved<N extends Needs> = { readonly [K in keyof N]: N[K] extends { readonly need: 'optional' } ? Clip | null : Clip };

/* -------------------------------------------------------------------------------------------------------------- */

/** Index into the glb skin's `joints` array: the one joint order the simulation and the renderer share. */
export type Joint = number & { readonly __joint: unique symbol };

export interface Rig {
  readonly names: readonly string[];
  /** -1 at roots. */
  readonly parent: Int16Array;
  /** Parent-before-child order for forward kinematics, since glTF does not promise one. */
  readonly order: Uint16Array;
  readonly rest: Pose;
  /**
   * The sidecar's gear bones and their descendants, ascending: props the clips show and hide by scale. Measurements
   * skip them, since a hidden prop's rotation is not something a player sees. Empty for a character without gear.
   */
  readonly gear: Uint16Array;
  /** Every other joint, ascending: the body that pose jumps and a clip's natural motion are measured over. */
  readonly body: Uint16Array;
  readonly hips: Joint;
  readonly spine: readonly Joint[];
  readonly neck: Joint;
  readonly head: Joint;
  readonly legs: { readonly l: Leg; readonly r: Leg };
  /** Every role the sidecar's `skeleton.roles` names, resolved to joints. */
  readonly roles: Readonly<Record<string, Joint>>;
}

/** A leg's joints and its rest geometry, measured once so IK never re-derives lengths. */
export interface Leg {
  readonly thigh: Joint;
  readonly shin: Joint;
  readonly foot: Joint;
  readonly toe: Joint | null;
  readonly upper: number;
  readonly lower: number;
  /** The ankle's height above the sole in the rest pose: how far above the ground a planted foot joint sits. */
  readonly ankle: number;
  /**
   * The sole: the foot's own skinned vertices within 3 cm of the floor at rest, in the foot joint's bind space, xyz
   * triples. It touches the ground at one of these as it rolls from heel to toe. Absent on a rig built without a mesh.
   */
  readonly sole?: Float32Array;
}

export interface Clip {
  readonly name: string;
  /** Resampled to 60 Hz at load whatever the file holds, so sampling is an index and one nlerp. */
  readonly frames: number;
  readonly duration: Seconds;
  readonly loop: boolean;
  /** frames × joints × 4 local rotations. Joints the clip leaves alone hold their rest rotation. */
  readonly rot: Float32Array;
  /** frames × joints × 3 local scales: 1 except where the clip scales a gear joint (0 hides it). */
  readonly scl: Float32Array;
  /**
   * frames × joints × 3 local translations. C1's clips translate more than the hips (chest, head, upper arms: the
   * sidecar's `translatedBones`); joints a clip leaves alone hold their rest offsets. The clips are in place, so the
   * hips carry sway and bob but no travel; the root's turn is lifted out into `turn`.
   */
  readonly pos: Float32Array;
  /** Cumulative root distance along the clip's forward per frame, metres. Distance matching reads it. */
  readonly travel: Float32Array;
  /** Cumulative root yaw per frame, radians, positive from +Z toward +X. Angle matching reads it. */
  readonly turn: Float32Array;
  readonly speed: number;
  readonly stride: number | null;
  /**
   * The largest per-tick rotation change of any body joint (`Rig.body`) while the clip plays at rate 1, in degrees,
   * measured at load. The pose-jump gate compares a blend's worst tick against this: a transition may move no faster
   * than the clips do.
   */
  readonly maxStepDeg: number;
  /** Where the left foot first lands, as a fraction of the cycle. Gait clips are phase-aligned by it. */
  readonly phase0: number;
  readonly contacts: { readonly l: readonly Interval[]; readonly r: readonly Interval[] };
  /**
   * Whether the body may pin this clip's planted feet to the world (the sidecar's `planted`, true when absent). C1
   * sets it false where the feet move in place on their own (idle's weight shifts, turns that step, the bow): those
   * feet follow the clip, still on the ground.
   */
  readonly locksFeet: boolean;
  /** The expression the clip plays with, a key of `Look.face.cells`. */
  readonly face: string;
  readonly events: Readonly<Record<string, Seconds>>;
  /**
   * The way the root travels, radians from the character's forward toward his left (the sidecar's `rootDirDeg`; a
   * strafe left is π/2). Absent means forward. `travel` and `speed` are measured along it.
   */
  readonly dir?: Radians;
  /** Metres the hips would rise per frame (the sidecar's `rootRiseCurve`): the capsule carries it, so the clip stays level. */
  readonly rise?: Float32Array;
  /** A pose sweep (the sidecar's `aimPitchDeg`): its first frame aims at `lo` and its last at `hi`, radians. */
  readonly aimPitch?: readonly [lo: Radians, hi: Radians];
}

/** The renderer's part of the sidecar. Colours are 0..1 as the sidecar's hex writes them (sRGB-encoded). */
export interface Look {
  /**
   * The painted face: an atlas of expressions on a grid of cells, laid on the head through TEXCOORD_1 where COLOR_0.g
   * masks it. `clips` names the cell each clip plays with.
   */
  readonly face: {
    /** The glb image that holds the atlas. */
    readonly texture: string;
    readonly grid: readonly [cols: number, rows: number];
    readonly cellPx: number;
    readonly cells: Readonly<Record<string, number>>;
    readonly clips: Readonly<Record<string, number>>;
    /** Each expression's jaw-morph weight, 0 to 1 (the sidecar's `face.mouth`). An expression it leaves out is 0. */
    readonly mouth: Readonly<Record<string, number>>;
    /** The glb morph target the jaw weight drives (the sidecar's `face.jawMorph`), or null when the head has none. */
    readonly jawMorph: string | null;
    readonly shadowTint: RGB;
    /** Where the decal's alpha times the mask passes this, the face reads as flat paint (film class 6). */
    readonly flatAbove: number;
    /** The decal's alpha goes through smoothstep(lo, hi) first (the sidecar's `face.alphaRamp`), or null. */
    readonly alphaRamp: readonly [lo: number, hi: number] | null;
  };
  /** The film palette by class index: lit and shadow colours and the film's material class. */
  readonly palette: Readonly<Record<string, { readonly base: RGB; readonly shade: RGB; readonly cls: number }>>;
  /** Which of the film's shading rules this character uses (the sidecar's `material`). A rule it does not name is off. */
  readonly material: { readonly emissiveScale: number; readonly cutout: boolean; readonly burn: boolean; readonly gild: boolean };
  /** The bow string (the sidecar's `gear.string`), or null for a character without one. */
  readonly string: GearString | null;
  /** This character's film unit in metres (the sidecar's `metresPerFilmUnit`), or null when it names none. */
  readonly metresPerFilmUnit: number | null;
}

/** Two lines, upper tip to nock to lower tip, through points given in each bone's own space. */
export interface GearString {
  readonly bones: readonly [upper: string, nock: string, lower: string];
  readonly points: readonly [Vec3, Vec3, Vec3];
  readonly radiusM: number;
  /** sRGB, 0..1. */
  readonly colour: RGB;
}

export interface Character<N extends Needs = {}> {
  readonly name: string;
  readonly height: number;
  readonly rig: Rig;
  /** The need table's clips by need, and every other clip in the file by its own name. */
  readonly clips: Resolved<typeof CORE_CLIPS & N> & { readonly [name: string]: Clip | null | undefined };
  readonly look: Look;
}

/** Why a character does not load. Each names the part at fault, so tests assert on a kind, not on prose. */
export type SeamError =
  | { readonly kind: 'badGlb'; readonly why: string }
  | { readonly kind: 'badSidecar'; readonly key: string; readonly why: string }
  | { readonly kind: 'missingClip'; readonly clip: string }
  | { readonly kind: 'unknownJoint'; readonly role: string; readonly name: string }
  | { readonly kind: 'intervalOutsideClip'; readonly clip: string; readonly foot: 'l' | 'r'; readonly interval: Interval }
  | { readonly kind: 'gaitWithoutStride'; readonly clip: string }
  /** An event the clip cannot place: its time is not inside the clip, so no gameplay window can point at it. */
  | { readonly kind: 'unknownEvent'; readonly clip: string; readonly event: string }
  | { readonly kind: 'heroRedeclaresCoreClip'; readonly clip: string };

/** What loads, but worse than it should. The probe report carries these, so a degraded run is never silent. */
export type SeamWarning =
  | { readonly kind: 'fallback'; readonly clip: string; readonly use: string }
  | { readonly kind: 'optionalMissing'; readonly clip: string }
  | { readonly kind: 'extraClip'; readonly clip: string }
  /**
   * A channel a Pose cannot carry: a node outside the skin, or a scale on a body joint (only gear scales, so the
   * simulation's model space never needs one).
   */
  | { readonly kind: 'droppedChannel'; readonly node: string; readonly why: 'notInSkin' | 'bodyScale'; readonly clips: readonly string[] }
  | { readonly kind: 'gaitDisagrees'; readonly disagreement: GaitDisagreement };

export type Parsed<T> =
  | { readonly ok: true; readonly value: T; readonly warnings: readonly SeamWarning[] }
  | { readonly ok: false; readonly errors: readonly SeamError[] };

const FPS = 60;
/** Half a frame: how far a sidecar time may sit off the 60 Hz grid or past its clip's end. */
const SLACK = 0.5 / FPS;

/**
 * The seam's one door. Reads the glb's skin, its animations and the feet's sole vertices (no other mesh data), checks the sidecar against them
 * (every role is a skin joint, every interval and event sits inside its clip, gait clips have a stride), resolves
 * each clip by its need, lifts the root's turn out, resamples to 60 Hz and returns domain types. It returns every
 * error it finds at once, and nothing downstream checks again. The warnings include `auditGait`'s disagreements.
 *
 * A hero's own clips may not reuse a core clip's name (`dash`, `run`), since the need table would then say two things.
 */
export async function parseCharacter<N extends Needs>(glb: ArrayBuffer, sidecar: unknown, heroClips: N): Promise<Parsed<Character<N>>> {
  const errors: SeamError[] = [];
  for (const name of Object.keys(heroClips)) if (Object.hasOwn(CORE_CLIPS, name)) errors.push({ kind: 'heroRedeclaresCoreClip', clip: name });
  const read = await readGlb(glb);
  if (!read.ok) errors.push(...read.errors);
  const wire = readWire(sidecar, errors);
  if (!read.ok || wire === null) return { ok: false, errors };

  const g = read.value;
  const skeleton = readRig(g, wire, errors);
  const anims = checkClips(g, wire, errors);
  const needs: Needs = { ...heroClips, ...CORE_CLIPS };
  const warnings: SeamWarning[] = [...read.warnings];
  if (skeleton) warnings.push(...bodyScales(g, skeleton.rig));
  for (const [name, need] of Object.entries(needs)) {
    if (Object.hasOwn(wire.clips, name)) continue;
    if (need.need === 'required') errors.push({ kind: 'missingClip', clip: name });
    else if (need.need === 'fallback') warnings.push({ kind: 'fallback', clip: name, use: need.use });
    else warnings.push({ kind: 'optionalMissing', clip: name });
  }
  for (const name of Object.keys(wire.clips)) if (!Object.hasOwn(needs, name)) warnings.push({ kind: 'extraClip', clip: name });
  if (errors.length > 0 || skeleton === null) return { ok: false, errors };

  const built = new Map<string, Clip>();
  const clip = (name: string): Clip => {
    let c = built.get(name);
    if (!c) {
      c = buildClip(name, anims.get(name)!, wire.clips[name]!, skeleton);
      built.set(name, c);
    }
    return c;
  };
  const clips: Record<string, Clip | null> = {};
  for (const [name, need] of Object.entries(needs)) {
    clips[name] = Object.hasOwn(wire.clips, name) ? clip(name) : need.need === 'fallback' ? clip(need.use) : null;
  }
  for (const name of Object.keys(wire.clips)) clips[name] ??= clip(name);
  const character: Character<N> = {
    name: wire.id,
    height: wire.heightM,
    rig: skeleton.rig,
    clips: clips as Resolved<typeof CORE_CLIPS & N>,
    look: {
      face: { ...wire.face, mouth: wire.face.mouth ?? {}, clips: Object.fromEntries(Object.entries(wire.clips).map(([n, c]) => [n, wire.face.cells[c.face]!])) },
      palette: wire.palette,
      material: wire.material ?? { emissiveScale: 1, cutout: false, burn: false, gild: false },
      string: wire.gear?.string ?? null,
      metresPerFilmUnit: wire.metresPerFilmUnit,
    },
  };
  for (const d of auditGait(character)) warnings.push({ kind: 'gaitDisagrees', disagreement: d });
  return { ok: true, value: character, warnings };
}

/* ---------------------------------------------------------------------------------------------------------------
 * The sidecar on the wire. Private: past parseCharacter nothing reads these keys.
 * -------------------------------------------------------------------------------------------------------------- */

interface WireClip {
  readonly seconds: number;
  readonly loop: boolean;
  readonly planted: boolean | null;
  readonly face: string;
  readonly events: Readonly<Record<string, number>>;
  readonly feet: { readonly L: readonly Interval[]; readonly R: readonly Interval[] };
  readonly rootSpeed: number | null;
  readonly rootSpeedCurve: readonly number[] | null;
  readonly stride: number | null;
  readonly rootYawDeg: readonly number[] | null;
  readonly rootDirDeg: number | null;
  readonly rootRiseCurve: readonly number[] | null;
  readonly aimPitchDeg: readonly [lo: number, hi: number] | null;
}

interface Wire {
  readonly id: string;
  readonly heightM: number;
  readonly floorM: number;
  readonly skeleton: { readonly bones: readonly string[]; readonly parents: readonly number[]; readonly roles: Readonly<Record<string, string>> };
  readonly clips: Readonly<Record<string, WireClip>>;
  readonly face: Omit<Look['face'], 'clips' | 'mouth'> & { readonly mouth: Look['face']['mouth'] | null };
  readonly palette: Look['palette'];
  readonly gear: { readonly bones: readonly string[]; readonly string: GearString | null } | null;
  readonly material: Look['material'] | null;
  readonly metresPerFilmUnit: number | null;
}

type Read<T> = (v: unknown, key: string) => T | undefined;

/** Reads every key it can, pushing a `badSidecar` for each one it cannot, and returns null if any failed. */
function readWire(raw: unknown, errors: SeamError[]): Wire | null {
  const before = errors.length;
  const bad = (key: string, why: string): undefined => {
    errors.push({ kind: 'badSidecar', key, why });
    return undefined;
  };
  const record = (v: unknown, key: string) => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : bad(key, 'is not an object'));
  const num: Read<number> = (v, key) => (typeof v === 'number' && Number.isFinite(v) ? v : bad(key, 'is not a number'));
  const str: Read<string> = (v, key) => (typeof v === 'string' ? v : bad(key, 'is not a string'));
  const bool: Read<boolean> = (v, key) => (typeof v === 'boolean' ? v : bad(key, 'is not true or false'));
  const list = <T>(item: Read<T>): Read<T[]> => (v, key) => {
    if (!Array.isArray(v)) return bad(key, 'is not a list');
    const out = v.map((x, i) => item(x, `${key}[${i}]`));
    return out.every((x) => x !== undefined) ? (out as T[]) : undefined;
  };
  const map = <T>(item: Read<T>): Read<Record<string, T>> => (v, key) => {
    const o = record(v, key);
    if (!o) return undefined;
    const out: Record<string, T> = {};
    let ok = true;
    for (const [k, x] of Object.entries(o)) {
      const y = item(x, `${key}.${k}`);
      if (y === undefined) ok = false;
      else out[k] = y;
    }
    return ok ? out : undefined;
  };
  const orNull = <T>(item: Read<T>): Read<T | null> => (v, key) => (v === null || v === undefined ? null : item(v, key));
  const pair: Read<Interval> = (v, key) => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? [v[0], v[1]] : bad(key, 'is not a [down, up] pair'));
  const rgb: Read<RGB> = (v, key) => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? [v[0], v[1], v[2]] : bad(key, 'is not an [r, g, b] triple'));
  const hex: Read<RGB> = (v, key) => {
    if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) return bad(key, 'is not a #rrggbb colour');
    return [parseInt(v.slice(1, 3), 16) / 255, parseInt(v.slice(3, 5), 16) / 255, parseInt(v.slice(5, 7), 16) / 255];
  };
  const shape = <T extends object>(fields: { readonly [K in keyof T]: Read<T[K]> }): Read<T> => (v, key) => {
    const o = record(v, key);
    if (!o) return undefined;
    const out: Partial<T> = {};
    let ok = true;
    for (const k of Object.keys(fields) as (keyof T & string)[]) {
      const y = fields[k](o[k], key ? `${key}.${k}` : k);
      if (y === undefined) ok = false;
      else out[k] = y;
    }
    return ok ? (out as T) : undefined;
  };

  const swatch: Read<Look['palette'][string]> = (v, key) => {
    const s = shape<{ base: RGB; shadow: RGB; cls: number }>({ base: hex, shadow: hex, cls: num })(v, key);
    return s && { base: s.base, shade: s.shadow, cls: s.cls };
  };
  const feet = shape<WireClip['feet']>({ L: (v, key) => shape({ intervals: list(pair) })(v, key)?.intervals, R: (v, key) => shape({ intervals: list(pair) })(v, key)?.intervals });
  const clip = shape<WireClip>({
    seconds: num,
    loop: bool,
    planted: orNull(bool),
    face: str,
    events: map(num),
    feet,
    rootSpeed: orNull(num),
    rootSpeedCurve: orNull(list(num)),
    stride: orNull(num),
    rootYawDeg: orNull(list(num)),
    rootDirDeg: orNull(num),
    rootRiseCurve: orNull(list(num)),
    aimPitchDeg: orNull(pair),
  });
  const face = shape<Wire['face']>({
    texture: str,
    grid: (v, key) => (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x > 0) ? [v[0], v[1]] : bad(key, 'is not a [cols, rows] grid')),
    cellPx: num,
    cells: map(num),
    mouth: orNull(map(num)),
    jawMorph: orNull(str),
    shadowTint: rgb,
    flatAbove: num,
    alphaRamp: orNull((v, key) => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? [v[0], v[1]] as const : bad(key, 'is not a [lo, hi] pair'))),
  });
  const vec3: Read<Vec3> = (v, key) => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? [v[0], v[1], v[2]] : bad(key, 'is not an [x, y, z] triple'));
  const gearString: Read<GearString> = (v, key) => {
    const s = shape<{ bones: string[]; points: Vec3[]; radiusM: number; colour: RGB }>({ bones: list(str), points: list(vec3), radiusM: num, colour: hex })(v, key);
    if (!s) return undefined;
    if (s.bones.length !== 3 || s.points.length !== 3) return bad(key, 'does not name three bones and three points');
    return { bones: [s.bones[0]!, s.bones[1]!, s.bones[2]!], points: [s.points[0]!, s.points[1]!, s.points[2]!], radiusM: s.radiusM, colour: s.colour };
  };
  // C1's `material` holds prose about the textures; a rule is on when the sidecar names its key.
  const material: Read<Look['material']> = (v, key) => {
    const o = record(v, key);
    if (!o) return undefined;
    const emissiveScale = o.emissiveScale === undefined ? 1 : num(o.emissiveScale, `${key}.emissiveScale`);
    return emissiveScale === undefined ? undefined : { emissiveScale, cutout: o.cutout !== undefined, burn: o.burn !== undefined, gild: o.gild !== undefined };
  };
  const wire = shape<Wire>({
    id: str,
    heightM: num,
    floorM: num,
    skeleton: shape({ bones: list(str), parents: list(num), roles: map(str) }),
    clips: map(clip),
    face,
    palette: map(swatch),
    gear: orNull(shape({ bones: list(str), string: orNull(gearString) })),
    material: orNull(material),
    metresPerFilmUnit: orNull(num),
  })(raw, '');
  return errors.length === before && wire !== undefined ? wire : null;
}

/* ---------------------------------------------------------------------------------------------------------------
 * The rig: the glb's skin, named by the sidecar's roles.
 * -------------------------------------------------------------------------------------------------------------- */

const ROLES = ['hips', 'spine', 'chest', 'neck', 'head', 'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R'] as const;
/** Each role's parent role: the chains the lean, look and leg IK layers walk. */
const CHAIN: Readonly<Partial<Record<(typeof ROLES)[number], (typeof ROLES)[number]>>> = {
  spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', thigh_L: 'hips', shin_L: 'thigh_L', foot_L: 'shin_L', thigh_R: 'hips', shin_R: 'thigh_R', foot_R: 'shin_R',
};

interface RigRead {
  readonly rig: Rig;
  /** The joint that carries an authored turn, lifted out into `Clip.turn`. */
  readonly root: Joint | null;
}

function readRig(g: GlbContent, w: Wire, errors: SeamError[]): RigRead | null {
  const before = errors.length;
  const { names, parent } = g.skin;
  const bones = w.skeleton.bones;
  const at = bones.findIndex((b, i) => b !== names[i]);
  if (bones.length !== names.length || at >= 0) {
    errors.push({ kind: 'badSidecar', key: 'skeleton.bones', why: `differs from the glb skin's joints${at >= 0 ? ` at ${at}: "${bones[at]}" against "${names[at]}"` : ''}` });
  } else if (w.skeleton.parents.some((p, i) => p !== parent[i])) {
    errors.push({ kind: 'badSidecar', key: 'skeleton.parents', why: "differs from the glb skin's hierarchy" });
  }
  const index = new Map(names.map((n, i) => [n, i as Joint] as const));
  const joint = (role: string, optional = false): Joint | null => {
    const name = w.skeleton.roles[role];
    if (name === undefined) {
      if (!optional) errors.push({ kind: 'badSidecar', key: `skeleton.roles.${role}`, why: 'is missing' });
      return null;
    }
    const j = index.get(name);
    if (j === undefined) errors.push({ kind: 'unknownJoint', role, name });
    return j ?? null;
  };
  const roles = Object.fromEntries(ROLES.map((r) => [r, joint(r)])) as Record<(typeof ROLES)[number], Joint | null>;
  const extra = Object.keys(w.skeleton.roles).filter((k) => !(ROLES as readonly string[]).includes(k)).map((k) => [k, joint(k)] as const);
  const props = (w.gear?.bones ?? []).map((name) => {
    const j = index.get(name);
    if (j === undefined) errors.push({ kind: 'unknownJoint', role: 'gear', name });
    return j;
  });
  const root = joint('root', true);
  const toe = { L: joint('toe_L', true), R: joint('toe_R', true) };
  for (const [role, up] of Object.entries(CHAIN) as [(typeof ROLES)[number], (typeof ROLES)[number]][]) {
    const j = roles[role], p = roles[up];
    if (j !== null && p !== null && parent[j] !== p) errors.push({ kind: 'badSidecar', key: `skeleton.roles.${role}`, why: `"${names[j]}" is not a child of "${names[p]}"` });
  }
  if (errors.length > before) return null;

  const r = roles as Record<(typeof ROLES)[number], Joint>;
  const order = topological(parent);
  const isGear = new Uint8Array(names.length);
  for (const j of props) isGear[j!] = 1;
  for (const j of order) if (parent[j]! >= 0 && isGear[parent[j]!]) isGear[j] = 1;
  for (const role of ROLES) if (isGear[r[role]]) errors.push({ kind: 'badSidecar', key: 'gear.bones', why: `carries the ${role} "${names[r[role]]}", which the body needs` });
  if (errors.length > before) return null;
  const pick = (want: number) => Uint16Array.from(names.flatMap((_, j) => (isGear[j] === want ? [j] : [])));
  const rest = createPose(names.length);
  rest.rot.set(g.skin.restRot);
  rest.pos.set(g.skin.restPos);
  const model = createPose(names.length);
  // forward reads only the hierarchy, which is all the rig has before its legs are measured.
  forward({ parent, order } as Rig, rest, model);
  const dist = (a: Joint, b: Joint) => Math.hypot(model.pos[a * 3]! - model.pos[b * 3]!, model.pos[a * 3 + 1]! - model.pos[b * 3 + 1]!, model.pos[a * 3 + 2]! - model.pos[b * 3 + 2]!);
  const leg = (s: 'L' | 'R'): Leg => {
    const thigh = r[`thigh_${s}`], shin = r[`shin_${s}`], foot = r[`foot_${s}`];
    const sole = soleOf(g.skin.carried[foot]!, model, foot, w.floorM);
    const geometry = { thigh, shin, foot, toe: toe[s], upper: dist(thigh, shin), lower: dist(shin, foot), ankle: model.pos[foot * 3 + 1]! - w.floorM };
    return sole.length > 0 ? { ...geometry, sole } : geometry;
  };
  return {
    rig: { names, parent, order, rest, gear: pick(1), body: pick(0), hips: r.hips, spine: [r.spine, r.chest], neck: r.neck, head: r.head, legs: { l: leg('L'), r: leg('R') }, roles: { ...r, ...Object.fromEntries(extra) as Record<string, Joint> } },
    root,
  };
}

/** How high above the floor at rest a foot's vertex may sit and still be part of the sole it rolls on. */
const SOLE_BAND = 0.03;

/** The foot joint's carried vertices that sit on the floor at rest: heel to toe, where it can touch as it rolls. */
function soleOf(carried: Float32Array, rest: Pose, foot: Joint, floor: number): Float32Array {
  const keep: number[] = [];
  const at = new Float32Array(3);
  for (let i = 0; i < carried.length; i += 3) {
    rotateVec(rest.rot, foot * 4, carried[i]!, carried[i + 1]!, carried[i + 2]!, at, 0);
    if (at[1]! + rest.pos[foot * 3 + 1]! - floor < SOLE_BAND) keep.push(carried[i]!, carried[i + 1]!, carried[i + 2]!);
  }
  return Float32Array.from(keep);
}

function topological(parent: Int16Array): Uint16Array {
  const order: number[] = [];
  const done = new Uint8Array(parent.length);
  const visit = (j: number) => {
    if (done[j]) return;
    const p = parent[j]!;
    if (p >= 0) visit(p);
    done[j] = 1;
    order.push(j);
  };
  for (let j = 0; j < parent.length; j += 1) visit(j);
  return Uint16Array.from(order);
}

/* ---------------------------------------------------------------------------------------------------------------
 * Clips: checked against the glb, then resampled to the 60 Hz grid.
 * -------------------------------------------------------------------------------------------------------------- */

/** A scale on a body joint, which the Pose cannot carry: buildClip leaves it out, and the warning names the joint. */
function bodyScales(g: GlbContent, rig: Rig): SeamWarning[] {
  const gear = new Set(rig.gear);
  const byJoint = new Map<number, string[]>();
  for (const a of g.animations) {
    for (const t of a.tracks) {
      if (t.path !== 'scale' || gear.has(t.joint)) continue;
      const clips = byJoint.get(t.joint) ?? [];
      if (!clips.includes(a.name)) clips.push(a.name);
      byJoint.set(t.joint, clips);
    }
  }
  return [...byJoint].map(([j, clips]) => ({ kind: 'droppedChannel', node: rig.names[j]!, why: 'bodyScale', clips }));
}

function checkClips(g: GlbContent, w: Wire, errors: SeamError[]): ReadonlyMap<string, GlbAnimation> {
  const anims = new Map(g.animations.map((a) => [a.name, a]));
  for (const a of g.animations) {
    if (!Object.hasOwn(w.clips, a.name)) errors.push({ kind: 'badSidecar', key: `clips.${a.name}`, why: 'is an animation in the glb the sidecar does not describe' });
  }
  if (!g.images.includes(w.face.texture)) errors.push({ kind: 'badSidecar', key: 'face.texture', why: `names no glb image (${g.images.join(', ')})` });
  for (const [name, c] of Object.entries(w.clips)) {
    const key = `clips.${name}`;
    const a = anims.get(name);
    if (!a) {
      errors.push({ kind: 'badSidecar', key, why: 'has no animation of that name in the glb' });
      continue;
    }
    const steps = Math.round(c.seconds * FPS);
    if (steps < 1) errors.push({ kind: 'badSidecar', key: `${key}.seconds`, why: 'is shorter than one frame' });
    const last = Math.max(0, ...a.tracks.map((t) => t.times[t.times.length - 1] ?? 0));
    if (last > c.seconds + SLACK) errors.push({ kind: 'badSidecar', key: `${key}.seconds`, why: `is ${c.seconds} s but the glb animation runs to ${last.toFixed(4)} s` });
    for (const [s, foot] of [['L', 'l'], ['R', 'r']] as const) {
      for (const iv of c.feet[s]) {
        const [down, up] = iv;
        const inside = down >= -SLACK && up <= c.seconds + SLACK && down <= c.seconds + SLACK && up >= -SLACK && (c.loop || down <= up);
        if (!inside) errors.push({ kind: 'intervalOutsideClip', clip: name, foot, interval: iv });
      }
    }
    for (const [event, t] of Object.entries(c.events)) {
      if (t < -SLACK || t > c.seconds + SLACK) errors.push({ kind: 'unknownEvent', clip: name, event });
    }
    if (c.rootSpeed === null && c.rootSpeedCurve === null) errors.push({ kind: 'badSidecar', key: `${key}.rootSpeed`, why: 'is null and there is no rootSpeedCurve' });
    for (const k of ['rootSpeedCurve', 'rootYawDeg', 'rootRiseCurve'] as const) {
      const v = c[k];
      if (v !== null && v.length !== steps + 1) errors.push({ kind: 'badSidecar', key: `${key}.${k}`, why: `has ${v.length} values for ${steps + 1} frames` });
    }
    if (c.loop && meanSpeed(c) > 0 && !(c.stride !== null && c.stride > 0)) errors.push({ kind: 'gaitWithoutStride', clip: name });
    if (!Object.hasOwn(w.face.cells, c.face)) errors.push({ kind: 'badSidecar', key: `${key}.face`, why: `"${c.face}" is not a cell of face.cells` });
  }
  return anims;
}

function meanSpeed(c: WireClip): number {
  if (c.rootSpeed !== null) return c.rootSpeed;
  const v = c.rootSpeedCurve ?? [];
  return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
}

function buildClip(name: string, anim: GlbAnimation, w: WireClip, rr: RigRead): Clip {
  const { rig, root } = rr;
  const joints = rig.names.length;
  const steps = Math.round(w.seconds * FPS);
  const frames = w.loop ? steps : steps + 1;
  const duration = steps / FPS;
  const rot = new Float32Array(frames * joints * 4);
  const pos = new Float32Array(frames * joints * 3);
  const scl = new Float32Array(frames * joints * 3).fill(1);
  for (let f = 0; f < frames; f += 1) {
    rot.set(rig.rest.rot, f * joints * 4);
    pos.set(rig.rest.pos, f * joints * 3);
  }
  const gear = new Set(rig.gear);
  const into = { rotation: rot, translation: pos, scale: scl } as const;
  for (const tr of anim.tracks) {
    if (tr.path === 'scale' && !gear.has(tr.joint)) continue;
    const width = WIDTH[tr.path];
    for (let f = 0; f < frames; f += 1) sampleTrack(tr, f / FPS, into[tr.path], (f * joints + tr.joint) * width);
  }

  const turn = new Float32Array(frames);
  if (w.rootYawDeg !== null) {
    const lift = new Float32Array(4);
    for (let f = 0; f < frames; f += 1) {
      const yaw = (w.rootYawDeg[f]! * Math.PI) / 180;
      turn[f] = yaw;
      if (root === null) continue;
      lift.set([0, Math.sin(-yaw / 2), 0, Math.cos(-yaw / 2)]);
      const o = (f * joints + root) * 4;
      mulQuat(lift, 0, rot, o, rot, o);
    }
  }

  const travel = new Float32Array(frames);
  if (w.rootSpeedCurve !== null) {
    // C1's bake moves a planted foot back by curve[f] / 60 between frames f and f + 1, so travel sums the curve the same way.
    const v = w.rootSpeedCurve;
    for (let f = 1; f < frames; f += 1) travel[f] = travel[f - 1]! + v[f - 1]! / FPS;
  } else {
    for (let f = 0; f < frames; f += 1) travel[f] = (w.rootSpeed! * f) / FPS;
  }
  const speed = w.rootSpeed ?? meanSpeed(w);
  const gait = w.loop && speed > 0;

  const contacts = { l: runsOf(framesOf(w.feet.L, frames, w.loop), w.loop), r: runsOf(framesOf(w.feet.R, frames, w.loop), w.loop) };
  const lands = contacts.l.filter((iv) => !(iv[0] === 0 && iv[1] >= duration)).map((iv) => iv[0]);
  const phase0 = lands.length > 0 ? Math.min(...lands) / duration : 0;

  let maxStepDeg = 0;
  const frame = (f: number) => ({ rot: rot.subarray(f * joints * 4, (f + 1) * joints * 4) });
  for (let f = 0; f < (w.loop ? frames : frames - 1); f += 1) maxStepDeg = Math.max(maxStepDeg, maxJointAngle(frame(f), frame((f + 1) % frames), rig.body));

  return {
    name, frames, duration, loop: w.loop, rot, pos, scl, travel, turn, speed,
    stride: gait ? w.stride : null,
    maxStepDeg, phase0, contacts, locksFeet: w.planted ?? true, face: w.face, events: { ...w.events },
    ...(w.rootDirDeg === null ? {} : { dir: (w.rootDirDeg * Math.PI) / 180 }),
    ...(w.rootRiseCurve === null ? {} : { rise: Float32Array.from(w.rootRiseCurve.slice(0, frames)) }),
    ...(w.aimPitchDeg === null ? {} : { aimPitch: [(w.aimPitchDeg[0] * Math.PI) / 180, (w.aimPitchDeg[1] * Math.PI) / 180] as const }),
  };
}

/** The 60 Hz frames the intervals cover. A loop's last frame is its first, so `frames` there excludes the repeat. */
function framesOf(ivs: readonly Interval[], frames: number, loop: boolean): Uint8Array {
  const on = new Uint8Array(frames);
  for (const [down, up] of ivs) {
    const a = Math.max(0, Math.round(down * FPS));
    const b = Math.round(up * FPS) + (loop && up < down ? frames : 0);
    for (let f = a; f <= b; f += 1) on[loop ? f % frames : Math.min(f, frames - 1)] = 1;
  }
  return on;
}

/** Runs of planted frames as intervals. On a loop a run may cross the seam, so a contact the sidecar split there comes back whole. */
function runsOf(on: Uint8Array, loop: boolean): Interval[] {
  const n = on.length;
  if (on.every((x) => x === 1)) return [[0, (loop ? n : n - 1) / FPS]];
  const out: Interval[] = [];
  for (let f = 0; f < n; f += 1) {
    const before = loop ? on[(f - 1 + n) % n] : f > 0 ? on[f - 1] : 0;
    if (!on[f] || before) continue;
    let e = f;
    while ((loop || e + 1 < n) && on[(e + 1) % n]) e = (e + 1) % n;
    out.push([f / FPS, e / FPS]);
  }
  return out;
}

const WIDTH = { rotation: 4, translation: 3, scale: 3 } as const satisfies Record<GlbTrack['path'], number>;

/** One track's value at `t`, written at `out[o..]`: glTF's LINEAR (slerp for rotations), STEP and CUBICSPLINE. */
function sampleTrack(tr: GlbTrack, t: number, out: Float32Array, o: number): void {
  const { times, values } = tr;
  const rotation = tr.path === 'rotation';
  const w = WIDTH[tr.path];
  const cubic = tr.interp === 'CUBICSPLINE';
  const stride = cubic ? 3 * w : w;
  const mid = cubic ? w : 0;
  const n = times.length;
  const put = (k: number) => {
    for (let c = 0; c < w; c += 1) out[o + c] = values[k * stride + mid + c]!;
  };
  if (n === 1 || t <= times[0]!) put(0);
  else if (t >= times[n - 1]!) put(n - 1);
  else {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (times[m]! <= t) lo = m;
      else hi = m;
    }
    const dt = times[hi]! - times[lo]!;
    const s = dt > 0 ? (t - times[lo]!) / dt : 0;
    if (tr.interp === 'STEP') put(lo);
    else if (cubic) {
      const s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
      for (let c = 0; c < w; c += 1) {
        const p0 = values[lo * stride + w + c]!, m0 = values[lo * stride + 2 * w + c]! * dt;
        const p1 = values[hi * stride + w + c]!, m1 = values[hi * stride + c]! * dt;
        out[o + c] = h00 * p0 + h10 * m0 + h01 * p1 + h11 * m1;
      }
    } else if (rotation) slerp(values, lo * 4, hi * 4, s, out, o);
    else for (let c = 0; c < w; c += 1) out[o + c] = values[lo * w + c]! + (values[hi * w + c]! - values[lo * w + c]!) * s;
  }
  if (rotation) {
    const len = Math.hypot(out[o]!, out[o + 1]!, out[o + 2]!, out[o + 3]!) || 1;
    for (let c = 0; c < 4; c += 1) out[o + c]! /= len;
  }
}

function slerp(q: Float32Array, a: number, b: number, s: number, out: Float32Array, o: number): void {
  let bx = q[b]!, by = q[b + 1]!, bz = q[b + 2]!, bw = q[b + 3]!;
  let d = q[a]! * bx + q[a + 1]! * by + q[a + 2]! * bz + q[a + 3]! * bw;
  if (d < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; d = -d; }
  let ka = 1 - s, kb = s;
  if (d < 0.9995) {
    const th = Math.acos(Math.min(1, d)), sn = Math.sin(th);
    ka = Math.sin((1 - s) * th) / sn;
    kb = Math.sin(s * th) / sn;
  }
  out[o] = q[a]! * ka + bx * kb;
  out[o + 1] = q[a + 1]! * ka + by * kb;
  out[o + 2] = q[a + 2]! * ka + bz * kb;
  out[o + 3] = q[a + 3]! * ka + bw * kb;
}

/* ---------------------------------------------------------------------------------------------------------------
 * The gait audit: one measuring rule for C1's sidecar and the placeholder's.
 * -------------------------------------------------------------------------------------------------------------- */

export interface GaitDisagreement {
  readonly clip: string;
  readonly field: 'rootSpeed' | 'stride' | 'contacts' | 'hipsTravel';
  readonly declared: string;
  readonly measured: string;
}

/** What the clip's own motion says, by `auditGait`'s rule. */
export interface GaitMeasure {
  readonly clip: string;
  /**
   * The median speed the touching sole points run back under the root, m/s, beside the declared speed's median over
   * the same frame pairs, and the median of the per-pair differences, which is what the audit judges: on a clip that
   * slows, two medians of a falling curve can sit a sample apart while every pair agrees.
   */
  readonly speed: { readonly declared: number; readonly measured: number; readonly offset: number };
  /** Gait loops only: measured speed times the cycle, beside the sidecar's stride. */
  readonly stride: { readonly declared: number; readonly measured: number } | null;
  readonly contacts: { readonly l: readonly Interval[]; readonly r: readonly Interval[] };
  /** Per foot, planted frames the rule finds that the sidecar calls airborne, and the reverse. */
  readonly contactFrames: { readonly extra: number; readonly missed: number; readonly declared: number };
  /** One-shots: how far the hips end from where they start on the ground plane, metres. In-place clips sway, not travel. */
  readonly hipsTravel: number;
  /** How much higher the hips end than they start, metres: a crouch, a fall or a rise moves the pelvis over the feet. */
  readonly hipsRise: number;
}

/**
 * The rule, C1's own (bake/anim.py `contacts`): a foot touches while its lowest sole point is within 1 cm of the
 * floor, and its touching points (within 5 mm of the floor on two frames running) give the speed the ground runs
 * back under it. A rig without a sole measures the foot joint itself against its rest height, within 3 cm.
 */
const SOLE = { low: 0.01, patch: 0.005 };
const JOINT = { low: 0.03, patch: 0.03 };
/** A touching foot is planted while its touching points move slower than this over the ground, m/s. */
const STILL = 0.25;
const SPEED_TOL = { abs: 0.05, rel: 0.05 };
/** A measured contact may start or end two frames off the sidecar's; more than that per contact is a disagreement. */
const CONTACT_TOL_FRAMES = 2;
const HIPS_TRAVEL_TOL = 0.1;
/** A one-shot whose hips end this much higher or lower than they start changes stance, so its pelvis travels over its feet. */
const STANCE_CHANGE = 0.1;

/**
 * Measures speed, stride and contacts from the clips themselves and lists where the sidecar disagrees beyond the
 * tolerances above. The clips are in place, so ground velocities add the root's own travel and turn back. The rule
 * reads still contact, so it judges only clips whose feet the body pins: an unpinned clip's intervals say where a
 * foot touches as it rolls, slides or falls. Hips travel is judged on pinned one-shots that keep their stance.
 * parseCharacter puts the disagreements in its warnings, and the seam test prints the full table for each character.
 */
export function auditGait(c: Character): readonly GaitDisagreement[] {
  const out: GaitDisagreement[] = [];
  const seen = new Set<Clip>();
  for (const clip of Object.values(c.clips) as (Clip | null)[]) {
    if (clip === null || seen.has(clip)) continue;
    seen.add(clip);
    const m = measureGait(c.rig, clip);
    if (!clip.locksFeet) continue;
    const off = (d: number, x: number) => Math.abs(x - d) > Math.max(SPEED_TOL.abs, SPEED_TOL.rel * Math.abs(d));
    if (off(m.speed.declared, m.speed.declared + m.speed.offset)) {
      out.push({ clip: clip.name, field: 'rootSpeed', declared: m.speed.declared.toFixed(3), measured: `${m.speed.measured.toFixed(3)} (pairs off by ${m.speed.offset.toFixed(3)})` });
    }
    if (m.stride && off(m.stride.declared, m.stride.measured)) out.push({ clip: clip.name, field: 'stride', declared: m.stride.declared.toFixed(3), measured: m.stride.measured.toFixed(3) });
    const f = m.contactFrames;
    if (f.extra + f.missed > CONTACT_TOL_FRAMES * Math.max(1, clip.contacts.l.length + clip.contacts.r.length)) {
      out.push({ clip: clip.name, field: 'contacts', declared: showContacts(clip.contacts), measured: `${showContacts(m.contacts)} (${f.extra} extra, ${f.missed} missed of ${f.declared} frames)` });
    }
    if (!clip.loop && Math.abs(m.hipsRise) < STANCE_CHANGE && m.hipsTravel > HIPS_TRAVEL_TOL) out.push({ clip: clip.name, field: 'hipsTravel', declared: '0 (in place)', measured: `${m.hipsTravel.toFixed(3)} m` });
  }
  return out;
}

export function measureGait(rig: Rig, clip: Clip): GaitMeasure {
  const joints = rig.names.length;
  const n = clip.frames;
  const pose = createPose(joints), model = createPose(joints), rest = createPose(joints);
  forward(rig, rig.rest, rest);
  const legs = [rig.legs.l, rig.legs.r] as const;
  const soles = legs.map((l) => l.sole ?? new Float32Array(3));
  const rule = legs.map((l) => (l.sole ? SOLE : JOINT));
  const floor = legs.map((l) => rest.pos[l.foot * 3 + 1]! - (l.sole ? l.ankle : 0));
  const local = soles.map((s) => new Float32Array(n * s.length));
  const world = soles.map((s) => new Float32Array(n * s.length));
  const hips = new Float32Array(n * 2);
  let rise0 = 0, rise = 0;
  // The clip travels along its own direction (a strafe's is sideways), so the ground runs back under a planted foot along it.
  const along = clip.dir ?? 0, ax = Math.sin(along), az = Math.cos(along);
  let rx = 0, rz = 0;
  for (let f = 0; f < n; f += 1) {
    if (f > 0) {
      const d = clip.travel[f]! - clip.travel[f - 1]!;
      rx += d * Math.sin(clip.turn[f]! + along);
      rz += d * Math.cos(clip.turn[f]! + along);
    }
    pose.rot.set(clip.rot.subarray(f * joints * 4, (f + 1) * joints * 4));
    pose.pos.set(clip.pos.subarray(f * joints * 3, (f + 1) * joints * 3));
    forward(rig, pose, model);
    const cy = Math.cos(clip.turn[f]!), sy = Math.sin(clip.turn[f]!);
    const ground = (x: number, z: number) => [rx + cy * x + sy * z, rz - sy * x + cy * z] as const;
    legs.forEach((leg, k) => {
      const s = soles[k]!, l = local[k]!, w = world[k]!;
      for (let i = 0; i < s.length; i += 3) {
        const o = f * s.length + i;
        rotateVec(model.rot, leg.foot * 4, s[i]!, s[i + 1]!, s[i + 2]!, l, o);
        l[o]! += model.pos[leg.foot * 3]!;
        l[o + 1]! += model.pos[leg.foot * 3 + 1]! - floor[k]!;
        l[o + 2]! += model.pos[leg.foot * 3 + 2]!;
        const [x, z] = ground(l[o]!, l[o + 2]!);
        w.set([x, l[o + 1]!, z], o);
      }
    });
    hips.set(ground(model.pos[rig.hips * 3]!, model.pos[rig.hips * 3 + 2]!), f * 2);
    if (f === 0) rise0 = model.pos[rig.hips * 3 + 1]!;
    rise = model.pos[rig.hips * 3 + 1]! - rise0;
  }

  /** One cycle's ground travel: a loop's frame n is its frame 0 again, this much further on. */
  const cycle = clip.loop ? clip.travel[n - 1]! + (clip.travel[n - 1]! - (clip.travel[n - 2] ?? 0)) : 0;
  const pairs = clip.loop ? n : n - 1;
  const speedSamples: number[] = [];
  const declaredSamples: number[] = [];
  const offsets: number[] = [];
  const measured: Interval[][] = [];
  let extra = 0, missed = 0, declaredFrames = 0;
  legs.forEach((_, k) => {
    const l = local[k]!, w = world[k]!, P = soles[k]!.length / 3, { low, patch } = rule[k]!;
    const lowest = (f: number) => {
      let best = 0;
      for (let i = 1; i < P; i += 1) if (l[(f * P + i) * 3 + 1]! < l[(f * P + best) * 3 + 1]!) best = i;
      return best;
    };
    /** Ground speed over the frame pair (f, f + 1) of the points touching on both, or of the lowest when none is. */
    const pair = (f: number) => {
      const g = (f + 1) % n, wrap = clip.loop && g < f ? cycle : 0;
      let vx = 0, vz = 0, back = 0, count = 0;
      const add = (i: number) => {
        const a = (f * P + i) * 3, b = (g * P + i) * 3;
        vx += w[b]! - w[a]!;
        vz += w[b + 2]! + wrap - w[a + 2]!;
        back -= (l[b]! - l[a]!) * ax + (l[b + 2]! - l[a + 2]!) * az;
        count += 1;
      };
      for (let i = 0; i < P; i += 1) if (l[(f * P + i) * 3 + 1]! < patch && l[(g * P + i) * 3 + 1]! < patch) add(i);
      const touching = count > 0;
      if (!touching) add(lowest(f));
      return { touching, ground: (Math.hypot(vx, vz) * FPS) / count, back: (back * FPS) / count, declared: (clip.travel[g]! + wrap - clip.travel[f]!) * FPS };
    };
    const moves = Array.from({ length: pairs }, (_, f) => pair(f));
    for (const p of moves) {
      if (!p.touching) continue;
      speedSamples.push(p.back);
      declaredSamples.push(p.declared);
      offsets.push(p.back - p.declared);
    }
    // A frame is still when the foot is still on either side of it, so the landing and lift-off frames count.
    const on = new Uint8Array(n);
    for (let f = 0; f < n; f += 1) {
      const before = clip.loop ? moves[(f - 1 + n) % n] : moves[f - 1];
      const ground = Math.min(moves[f]?.ground ?? Infinity, before?.ground ?? Infinity);
      if (l[(f * P + lowest(f)) * 3 + 1]! < low && ground < STILL) on[f] = 1;
    }
    const foot = k === 0 ? 'l' : 'r';
    for (let f = 0; f < n; f += 1) {
      const d = planted(clip, foot, f / FPS);
      if (d) declaredFrames += 1;
      if (on[f] && !d) extra += 1;
      if (!on[f] && d) missed += 1;
    }
    measured.push(runsOf(on, clip.loop));
  });

  const median = (v: number[]) => {
    if (v.length === 0) return 0;
    const s = [...v].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
  };
  const speed = { declared: median(declaredSamples), measured: median(speedSamples), offset: median(offsets) };
  const hipsTravel = Math.hypot(hips[(n - 1) * 2]! - hips[0]! - rx, hips[(n - 1) * 2 + 1]! - hips[1]! - rz);
  return {
    clip: clip.name,
    speed,
    stride: clip.stride === null ? null : { declared: clip.stride, measured: speed.measured * clip.duration },
    contacts: { l: measured[0]!, r: measured[1]! },
    contactFrames: { extra, missed, declared: declaredFrames },
    hipsTravel,
    hipsRise: rise,
  };
}

function showContacts(c: { readonly l: readonly Interval[]; readonly r: readonly Interval[] }): string {
  const one = (v: readonly Interval[]) => v.map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`).join(' ') || 'none';
  return `L ${one(c.l)} | R ${one(c.r)}`;
}

/** Whether `foot` is planted at clip time `t`, by the sidecar's intervals (wrapping on loops, clamping one-shots). */
export function planted(clip: Clip, foot: 'l' | 'r', t: Seconds): boolean {
  const d = clip.duration;
  const u = clip.loop ? (((t % d) + d) % d) : Math.max(0, Math.min(d, t));
  const eps = 1e-6;
  return clip.contacts[foot].some(([down, up]) => (down <= up ? u >= down - eps && u <= up + eps : u >= down - eps || u <= up + eps));
}
