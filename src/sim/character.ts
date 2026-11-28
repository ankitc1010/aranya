import type { Seconds } from './math';
import type { Pose } from './pose';

/* ----------------------------------------------------------------------------------------------------------------
 * The seam with C1 as it sits on disk: public/chars/<name>.glb beside public/chars/<name>.json.
 * `SidecarV1` is the wire shape. Only `parseCharacter` reads it; past this file everything is a domain type.
 * It is exported for the placeholder bake and the seam test, which write and check sidecars; the runtime never
 * imports it (the layering test enforces that).
 * -------------------------------------------------------------------------------------------------------------- */

type RGB = readonly [r: number, g: number, b: number];
/** [down, up] in seconds of clip time. On a looping clip an interval may wrap past the end (down > up). */
export type Interval = readonly [down: Seconds, up: Seconds];

/** <name>.json. Keys are snake_case because a Python bake writes them. Clip times are seconds at 60 fps. */
export interface SidecarV1 {
  readonly format: 'aranya-character/1';
  readonly name: string;
  /** Standing height, sole to crown, in the glb's metres. Sizes the capsule, the camera pivot and IK reach. */
  readonly height_m: number;
  /** Which skin joints play which part. Names are the bake's; the runtime never guesses them. */
  readonly rig: {
    readonly hips: string;
    /** From the hips' child up to the chest, 1 to 4 joints. */
    readonly spine: readonly string[];
    readonly neck: string;
    readonly head: string;
    readonly leg_l: SidecarLeg;
    readonly leg_r: SidecarLeg;
  };
  readonly clips: Readonly<Record<string, SidecarClip>>;
  /** Where the painted face lives: the glb material it is on, the glb image, and the rect of that image it uses. */
  readonly face: { readonly material: string; readonly image: string; readonly uv_rect: readonly [number, number, number, number] };
  /** The film's colours per glb material: lit, shadow and ink. The toon shader uses these rather than darkening. */
  readonly palette: Readonly<Record<string, { readonly base: RGB; readonly shade: RGB; readonly ink: RGB }>>;
}

export interface SidecarLeg {
  readonly thigh: string;
  readonly shin: string;
  readonly foot: string;
  readonly toe?: string;
}

export interface SidecarClip {
  readonly loop: boolean;
  /** Mean horizontal root speed over the clip, m/s. 0 for idle and for turns on the spot. */
  readonly root_speed_mps: number;
  /** Looping gaits: metres travelled in one full cycle, left landing to the next left landing. Null otherwise. */
  readonly stride_m: number | null;
  readonly contacts: { readonly l: readonly Interval[]; readonly r: readonly Interval[] };
  /** `baked`: the hips carry the travel and turn, and the runtime lifts them into root curves. `in_place`: they do not. */
  readonly root_motion: 'baked' | 'in_place';
  /** Named moments, such as `release` on a bow shot. Gameplay windows point at these, never at raw seconds. */
  readonly events?: Readonly<Record<string, Seconds>>;
  /** True when C1 authored the clip from the rig because the film has no such motion. */
  readonly authored?: boolean;
}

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
  /** Not in C1's minimum list. Run plays faster in its place until C1 adds one. */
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
  readonly hips: Joint;
  readonly spine: readonly Joint[];
  readonly neck: Joint;
  readonly head: Joint;
  readonly legs: { readonly l: Leg; readonly r: Leg };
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
}

export interface Clip {
  readonly name: string;
  /** Resampled to 60 Hz at load whatever the file holds, so sampling is an index and one nlerp. */
  readonly frames: number;
  readonly duration: Seconds;
  readonly loop: boolean;
  /** frames × joints × 4 local rotations. Joints the clip leaves alone hold their rest rotation. */
  readonly rot: Float32Array;
  /**
   * frames × joints × 3 local translations. C1's clips translate more than the hips (chest, head, upper arms: the
   * sidecar's `translatedBones`); joints a clip leaves alone hold their rest offsets. The hips' travel and turn are
   * lifted out into `travel` and `turn`.
   */
  readonly pos: Float32Array;
  /** Cumulative root distance along the clip's forward per frame, metres. Distance matching reads it. */
  readonly travel: Float32Array;
  /** Cumulative root yaw per frame, radians. Angle matching reads it. */
  readonly turn: Float32Array;
  readonly speed: number;
  readonly stride: number | null;
  /**
   * The largest per-tick rotation change of any joint while the clip plays at rate 1, in degrees, measured at load.
   * The pose-jump gate compares a blend's worst tick against this: a transition may move no faster than the clips do.
   */
  readonly maxStepDeg: number;
  /** Where the left foot first lands, as a fraction of the cycle. Gait clips are phase-aligned by it. */
  readonly phase0: number;
  readonly contacts: { readonly l: readonly Interval[]; readonly r: readonly Interval[] };
  readonly events: Readonly<Record<string, Seconds>>;
}

/** The renderer's part of the sidecar, carried through untouched. */
export interface Look {
  readonly face: { readonly material: string; readonly image: string; readonly uvRect: readonly [number, number, number, number] };
  readonly palette: Readonly<Record<string, { readonly base: RGB; readonly shade: RGB; readonly ink: RGB }>>;
}

export interface Character<N extends Needs = {}> {
  readonly name: string;
  readonly height: number;
  readonly rig: Rig;
  readonly clips: Resolved<typeof CORE_CLIPS & N>;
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
  | { readonly kind: 'unknownEvent'; readonly clip: string; readonly event: string }
  | { readonly kind: 'heroRedeclaresCoreClip'; readonly clip: string };

/** What loads, but worse than it should. The probe report carries these, so a degraded run is never silent. */
export type SeamWarning =
  | { readonly kind: 'fallback'; readonly clip: string; readonly use: string }
  | { readonly kind: 'optionalMissing'; readonly clip: string }
  | { readonly kind: 'extraClip'; readonly clip: string }
  | { readonly kind: 'gaitDisagrees'; readonly disagreement: GaitDisagreement };

export type Parsed<T> =
  | { readonly ok: true; readonly value: T; readonly warnings: readonly SeamWarning[] }
  | { readonly ok: false; readonly errors: readonly SeamError[] };

/**
 * The seam's one door. Reads the glb's skin and animations (not its meshes), checks the sidecar against them
 * (every rig name is a skin joint, every interval sits inside its clip, gait clips have a stride), resolves each
 * clip by its need, lifts root motion out of the hips, resamples to 60 Hz and returns domain types. Every error
 * names the file and the key. Nothing downstream checks again.
 */
/**
 * A hero's own clips may not reuse a core clip's name (`dash`, `run`), since the need table would then say two things.
 * parseCharacter refuses that with `heroRedeclaresCoreClip`.
 */
export async function parseCharacter<N extends Needs>(glb: ArrayBuffer, sidecar: unknown, heroClips: N): Promise<Parsed<Character<N>>> {
  // TODO root extraction for `baked` clips: low-pass the hips' XZ path (0.25 s window); the smooth part becomes
  // travel (projected on the clip's mean heading) and turn (its heading), the residue stays in `pos` so the sway
  // survives. `in_place` clips get travel = root_speed_mps * t and turn = 0.
  throw new Error('not implemented');
}

export interface GaitDisagreement {
  readonly clip: string;
  readonly field: 'root_speed_mps' | 'stride_m' | 'contacts';
  readonly declared: string;
  readonly measured: string;
}

/**
 * Measures speed, stride and contacts from the clips themselves (a foot is planted while its joint is within 3 cm of
 * its lowest height and moves under 0.25 m/s against the root) and lists where the sidecar disagrees beyond tolerance.
 * The seam test runs it on every file in public/chars, and the placeholder's sidecar is written by it, so C1's
 * numbers and ours answer to one rule.
 */
export function auditGait(c: Character): readonly GaitDisagreement[] {
  throw new Error('not implemented');
}

/** Whether `foot` is planted at clip time `t`, by the sidecar's intervals (wrapping on loops). */
export function planted(clip: Clip, foot: 'l' | 'r', t: Seconds): boolean {
  throw new Error('not implemented');
}
