import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { Character, Joint, Rig } from '../character';
import type { Pose } from '../pose';

/**
 * The motion seam: what feeds pose layers 1 and 2 for every actor, Ram and demons alike. It names what the body
 * should be doing in gameplay terms (a move, its phase, how far through it, where the capsule is going) and never a
 * clip, a frame or a database row, so clips baked offline, motion matching over a pose database, or a network run in
 * the browser can each sit behind it. Unit M1 implements it; nothing outside anim/ knows which one it chose.
 *
 * The pose stack, once per actor per tick. Layers 1 and 2 are sources and write every joint they cover; layers 4 to
 * 6 are procedural and each declares the joints whose rotation it writes, and createAnimator throws JointOverlap if
 * two share one (the slice's rule, kept):
 *
 *   layer          owner  joints it writes                                     reads
 *   1 source       M1     every joint: the body track's motion                 MotionRequest.body, root, future
 *   2 upper        M1     the source's upper mask (clavicles, arms, hands,     MotionRequest.upper (aim pitch, draw)
 *                         gear, and a weighted share of the spine)
 *   3 inertialize  core   every joint: new source plus a decaying offset       the source key (body ⊕ upper)
 *   4 lean         core   hips rotation and translation, spine but the last    root push and velocity
 *   5 aim          P1     last spine joint, neck, head                         aim point, else look offer
 *   6 feet         core   hips height; thigh, shin, foot of both legs          contacts, ground
 *   7 measure      core   none                                                 the final pose
 *
 * Aim replaces the slice's look layer on the same three joints, so the ownership check is unchanged. It turns the
 * chest toward the aim point and then corrects the residual between the bow's measured axis and the aim ray, so the
 * arrow leaves along the crosshair whatever the upper source got wrong. Large yaw is not its job: while aiming the
 * capsule faces the aim (the act system's facing goal) and the source plays strafes, so the chest only takes the
 * residual and pitch, as PUBG's do.
 *
 * Gameplay owns time. A move's phases have lengths in the kit; the source fits its motion to the phase and progress
 * it is given (a clip source warps its clip so its phase events land on the phase boundaries). The source never
 * moves the capsule, so control never waits on motion.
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

/** What the later layers and the probe need from the source this tick. */
export interface MotionFacts {
  /** Changes whenever the source would pop: the inertializer starts a transition on a new key. */
  readonly key: string;
  readonly contacts: { readonly l: number; readonly r: number; readonly locks: number };
  /** The motion's own largest body-joint step this tick, degrees: the pose-jump gate's yardstick. */
  readonly naturalDeg: number;
  /** The expression the face plays. */
  readonly face: string;
  /** Joints the upper layer wrote this tick, with weight; lean and aim read it to stay off a bow arm. */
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

/** M1's door: one source per actor, built at load from its character and every need its kit names. */
export type MotionSourceFactory = (ch: Character, needs: readonly MotionNeed[]) => MotionSource;

/** The stack's order, as data. The animator runs these in this order; a new layer is a row here and a file. */
export const POSE_STACK = ['source', 'upper', 'inertialize', 'lean', 'aim', 'feet', 'measure'] as const;
export type PoseLayer = (typeof POSE_STACK)[number];

/** The procedural layers whose joints the ownership check compares. */
export const OWNED_LAYERS = ['lean', 'aim', 'feet'] as const satisfies readonly PoseLayer[];

/**
 * The first source: today's clips and locomotion (stride, distance and angle matching) behind the seam, so P1 and F1
 * build on the interface before M1's choice lands. M1 puts the slice's clips and locomotion behind `MotionSource`
 * first, in a new `anim/source-clips.ts`.
 */
export const clipSource: MotionSourceFactory = (ch, needs) => {
  void ch;
  void needs;
  throw new Error('not implemented: M1');
};
