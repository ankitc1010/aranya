import type { Seconds } from '../math';
import type { Clip, Rig } from '../character';

/**
 * Local transforms for every joint in skin order: rotations as xyzw quaternions, translations as xyz. Only the hips'
 * translation moves; the rest hold rest-pose offsets. Buffers are allocated once per animator and written in place.
 */
export interface Pose {
  readonly rot: Float32Array;
  readonly pos: Float32Array;
}

/** Model-space transforms, from `forward`. IK and the probe read joints here. */
export interface ModelPose {
  readonly rot: Float32Array;
  readonly pos: Float32Array;
}

export function createPose(joints: number): Pose {
  throw new Error('not implemented');
}

export function copyPose(from: Pose, to: Pose): void {
  throw new Error('not implemented');
}

/** Samples `clip` at `t` into `out`: two 60 Hz frames and one nlerp per joint; wraps on loops, clamps otherwise. */
export function sampleClip(clip: Clip, t: Seconds, out: Pose): void {
  throw new Error('not implemented');
}

/** out = a toward b by w, per joint, shortest arc. `out` may alias `a`. */
export function blendInto(a: Pose, b: Pose, w: number, out: Pose): void {
  throw new Error('not implemented');
}

/** Local to model space, walking `rig.order`. */
export function forward(rig: Rig, pose: Pose, out: ModelPose): void {
  throw new Error('not implemented');
}

/** The largest per-joint rotation between two poses, in degrees. The pose-jump measure. */
export function maxJointAngle(a: Pose, b: Pose): number {
  throw new Error('not implemented');
}
