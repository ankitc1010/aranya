import type { Radians, Seconds, Vec2, Vec3 } from '../math';
import type { Character, Clip } from '../character';
import type { Ground } from '../physics';
import type { Pose } from '../pose';
import type { FeetSample } from './feet';
import type { LeanSample } from './layers';

/**
 * The body. The game hands it what the capsule did and what the action machine is playing; it returns the pose.
 * It runs in the fixed tick, owns every piece of animation state, and is the only module outside anim/ may import
 * (the layering test enforces it).
 *
 * The pipeline, once per tick. Each layer edits the result of the ones before and writes only its own joints:
 *
 *   layer         joints it writes                                              measured here
 *   1 source      every rotation; hips translation (travel lifted out)
 *                 an act clip at the action's own clock, else locomotion
 *                 (cycle with stride matching, start, stop, turn)
 *   2 inertialize every joint: the new source plus a decaying offset            in-a-blend flag
 *   3 lean        hips rotation and translation (pivot at the feet); every      applied roll vs atan(a_lat / g)
 *                 spine joint but the last
 *   4 look        last spine joint, neck, head
 *   5 feet        hips height (pelvis drop); thigh, shin, foot of both legs     foot world positions and contacts
 *   6 measure     -                                                             largest joint change since last tick
 *
 * Each of layers 3 to 5 declares the joints whose rotation it writes, as data next to its code, and createAnimator
 * throws if two declarations share a joint, so "one writer per joint" is checked, not promised. The hips' translation
 * is the one shared channel: lean moves it about the feet, then feet adds the pelvis drop, in that order.
 *
 * The source key is the act's id, or the locomotion kind (and turn clip). A new key calls the inertializer's
 * `transition` with the last two stage-2 outputs and the new source at now and one tick earlier, with the halflife
 * for the kind entered (BLEND_HALFLIFE).
 */

export interface AnimDrive {
  /** The capsule as physics left it this tick. */
  readonly root: { readonly pos: Vec3; readonly vel: Vec3; readonly facing: Radians; readonly facingVel: number; readonly grounded: boolean };
  /** The stick in world space and the speed it asks for: what starts, stops and turns anticipate. */
  readonly intent: { readonly dir: Vec2; readonly speed: number };
  /** The action machine's one-shot, or null for locomotion. */
  readonly act: ActClip | null;
  readonly look: Vec3 | null;
  /** The hero's braking halflife, so a stop can predict where the capsule halts. */
  readonly brakeHalflife: Seconds;
}

/** A one-shot at the action machine's clock. The action owns the time, so gameplay windows and frames cannot drift. */
export interface ActClip {
  readonly clip: Clip;
  readonly t: Seconds;
  /** A fresh id per action instance, so a second shot of the same clip is still a new source. */
  readonly id: number;
}

export interface AnimSample {
  readonly blending: boolean;
  readonly jumpDeg: number;
  /** The playing clips' own largest per-tick joint change (Clip.maxStepDeg times the playback rate): what a jump is judged against. */
  readonly naturalDeg: number;
  readonly feet: FeetSample;
  readonly lean: LeanSample;
}

export interface Animator {
  step(d: AnimDrive, ground: Ground, dt: Seconds): void;
  /** This tick's final local pose. Reused in place every tick; the game copies it into the frame. */
  readonly pose: Pose;
  readonly sample: AnimSample;
}

export function createAnimator(ch: Character): Animator {
  throw new Error('not implemented');
}
