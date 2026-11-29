import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { Character, Joint, Rig } from '../character';
import type { Pose } from '../pose';

/**
 * A move's phases have lengths in the kit; the source fits its motion to the phase and progress it is given (a clip
 * source warps its clip so its phase events land on the phase boundaries).
 */

/** A kit's motion need: a tag the source looks up, and what to do without it. */
export interface MotionNeed {
  /** `<who>.<move>`, as `ram.roll` or `brute.slam`. A clip source maps it to a clip; a matcher to a database tag. */
  readonly tag: string;
  /** One line for M1's pipeline: what the motion is ("overhead club slam, long windup, both hands"). */
  readonly describe: string;
  /** `procedural`: the core layers fake it (a lean and a spring kick); a tag: play that one instead, with a warning. */
  readonly fallback: 'procedural' | string;
}

export type Stance = 'stand' | 'crouch' | 'sprint' | 'cover';

export type BodyMotion =
  /** Locomotion: the source matches the capsule's speed, heading against facing (strafes), and stops and turns. */
  | { readonly kind: 'loco'; readonly stance: Stance; readonly intent: { readonly dir: Vec2; readonly speed: number }; readonly stopDistance: number }
  /** A move: the tag, the instance (a new one is a new source key), the phase and the share of it, 0..1. */
  | { readonly kind: 'move'; readonly tag: string; readonly instance: number; readonly phase: string; readonly u: number; readonly t: Seconds; readonly dir: Vec2; readonly flight: Seconds | null };

export interface UpperMotion {
  readonly tag: string;
  readonly instance: number;
  readonly phase: string;
  readonly u: number;
  /** Aim pitch against the chest's forward, radians: the source picks or blends its aim poses by it. */
  readonly pitch: Radians;
  /** How far the bow is drawn, 0..1, for a held draw. */
  readonly draw: number;
}

export interface MotionRequest {
  readonly body: BodyMotion;
  readonly upper: UpperMotion | null;
  /** The capsule now, after physics. The source follows it and never steers it. */
  readonly root: { readonly pos: Vec3; readonly vel: Vec3; readonly facing: Radians; readonly facingVel: number; readonly grounded: boolean };
  /**
   * Where the capsule is going: three predicted ground points and facings at 0.2, 0.4 and 0.6 s, from the
   * locomotion law. A motion matcher searches on it; a clip source may ignore it.
   */
  readonly future: readonly { readonly at: Vec2; readonly facing: Radians }[];
  /** This actor's body dt, time scale applied. */
  readonly dt: Seconds;
}

export interface MotionFacts {
  /** Changes whenever the source would pop: the inertializer starts a transition on a new key. */
  readonly key: string;
  readonly contacts: { readonly l: number; readonly r: number; readonly locks: number };
  /** The motion's own largest body-joint step this tick, degrees: the pose-jump gate's yardstick. */
  readonly naturalDeg: number;
  readonly face: string;
  readonly upperWeight: number;
}

export interface MotionSource {
  /** Load-time: whether this source can play a need, and how. The world collects `fallback` and `no` as SeamWarnings. */
  supports(need: MotionNeed): 'yes' | 'fallback' | 'no';
  /** Layers 1 and 2: writes the source pose into `out` (every joint) and returns this tick's facts. */
  sample(req: MotionRequest, out: Pose): MotionFacts;
  /** The upper layer's joints on this rig, for the stack's ownership check. */
  upperMask(rig: Rig): readonly Joint[];
}

/** One source per actor, built at load from its character and every need its kit names. */
export type MotionSourceFactory = (ch: Character, needs: readonly MotionNeed[]) => MotionSource;

export const POSE_STACK = ['source', 'upper', 'inertialize', 'lean', 'aim', 'feet', 'measure'] as const;
export type PoseLayer = (typeof POSE_STACK)[number];

export const OWNED_LAYERS = ['lean', 'aim', 'feet'] as const satisfies readonly PoseLayer[];

export const clipSource: MotionSourceFactory = (ch, needs) => {
  throw new Error('not implemented: M1');
};
