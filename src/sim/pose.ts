import type { Seconds } from './math';
import type { Clip, Rig } from './character';

/**
 * Local transforms for every joint in skin order: rotations as xyzw quaternions, translations and scales as xyz.
 * Clips translate a few joints besides the hips (the sidecar's `translatedBones`); the rest hold rest-pose offsets.
 * Scale is 1 except on gear joints (`Rig.gear`): C1 hides a prop by scaling it to 0, and stretches the arrow along
 * its length as the string comes back. Model space (`forward`) ignores scale, which is exact because no body joint
 * scales and no layer reads a gear joint. Buffers are allocated once per animator and written in place.
 *
 * Clip frames are 60 Hz. A loop's frames cover [0, duration) and frame `frames` is frame 0 again, so
 * duration = frames / 60. A one-shot's frames cover [0, duration] inclusive, so duration = (frames - 1) / 60.
 */
export interface Pose {
  readonly rot: Float32Array;
  readonly pos: Float32Array;
  readonly scl: Float32Array;
}

/** Model-space transforms, from `forward`. IK and the probe read joints here. */
export interface ModelPose {
  readonly rot: Float32Array;
  readonly pos: Float32Array;
}

const FPS = 60;

/** Identity rotations, zero offsets and unit scales; copy `rig.rest` in before use. */
export function createPose(joints: number): Pose {
  const rot = new Float32Array(joints * 4);
  for (let j = 0; j < joints; j += 1) rot[j * 4 + 3] = 1;
  return { rot, pos: new Float32Array(joints * 3), scl: new Float32Array(joints * 3).fill(1) };
}

export function copyPose(from: Pose, to: Pose): void {
  to.rot.set(from.rot);
  to.pos.set(from.pos);
  to.scl.set(from.scl);
}

/**
 * Samples `clip` at `t` into `out`: two 60 Hz frames, an nlerp for rotations and lerps for translations and scales,
 * wrapping on loops and clamping otherwise. Writes every joint's rotation, translation and scale.
 */
export function sampleClip(clip: Clip, t: Seconds, out: Pose): void {
  const n = clip.frames;
  let f: number;
  if (clip.loop) {
    const d = clip.duration;
    f = ((((t % d) + d) % d) * FPS) % n;
  } else {
    f = Math.max(0, Math.min(n - 1, t * FPS));
  }
  const i0 = Math.floor(f);
  const i1 = clip.loop ? (i0 + 1) % n : Math.min(n - 1, i0 + 1);
  const w = f - i0;
  const joints = out.rot.length / 4;
  const r = clip.rot;
  const o0 = i0 * joints * 4, o1 = i1 * joints * 4;
  for (let j = 0; j < joints; j += 1) {
    nlerpAt(r, o0 + j * 4, r, o1 + j * 4, w, out.rot, j * 4);
  }
  const p = clip.pos;
  const p0 = i0 * joints * 3, p1 = i1 * joints * 3;
  const s = clip.scl;
  for (let k = 0; k < joints * 3; k += 1) {
    out.pos[k] = p[p0 + k]! + (p[p1 + k]! - p[p0 + k]!) * w;
    out.scl[k] = s[p0 + k]! + (s[p1 + k]! - s[p0 + k]!) * w;
  }
}

/** out = a toward b by w, per joint, shortest arc. `out` may alias `a` or `b`. */
export function blendInto(a: Pose, b: Pose, w: number, out: Pose): void {
  const joints = a.rot.length / 4;
  for (let j = 0; j < joints; j += 1) nlerpAt(a.rot, j * 4, b.rot, j * 4, w, out.rot, j * 4);
  for (let k = 0; k < a.pos.length; k += 1) {
    out.pos[k] = a.pos[k]! + (b.pos[k]! - a.pos[k]!) * w;
    out.scl[k] = a.scl[k]! + (b.scl[k]! - a.scl[k]!) * w;
  }
}

/** Local to model space, walking `rig.order` so every parent is done before its children. */
export function forward(rig: Rig, pose: Pose, out: ModelPose): void {
  const { rot, pos } = pose;
  for (let k = 0; k < rig.order.length; k += 1) {
    const j = rig.order[k]!;
    const p = rig.parent[j]!;
    if (p < 0) {
      out.rot.set(rot.subarray(j * 4, j * 4 + 4), j * 4);
      out.pos.set(pos.subarray(j * 3, j * 3 + 3), j * 3);
      continue;
    }
    mulQuat(out.rot, p * 4, rot, j * 4, out.rot, j * 4);
    rotateVec(out.rot, p * 4, pos[j * 3]!, pos[j * 3 + 1]!, pos[j * 3 + 2]!, out.pos, j * 3);
    out.pos[j * 3]! += out.pos[p * 3]!;
    out.pos[j * 3 + 1]! += out.pos[p * 3 + 1]!;
    out.pos[j * 3 + 2]! += out.pos[p * 3 + 2]!;
  }
}

/**
 * The largest rotation between two poses over `joints` (every joint when absent), in degrees: the pose-jump measure.
 * `at.joint`, when given, receives the joint it was found at.
 */
export function maxJointAngle(a: { readonly rot: Float32Array }, b: { readonly rot: Float32Array }, joints?: ArrayLike<number>, at?: { joint: number }): number {
  let worst = 0, where = -1;
  const n = joints ? joints.length : a.rot.length / 4;
  for (let k = 0; k < n; k += 1) {
    const i = (joints ? joints[k]! : k) * 4;
    const d = Math.abs(a.rot[i]! * b.rot[i]! + a.rot[i + 1]! * b.rot[i + 1]! + a.rot[i + 2]! * b.rot[i + 2]! + a.rot[i + 3]! * b.rot[i + 3]!);
    const angle = 2 * Math.acos(Math.min(1, d));
    if (angle > worst) { worst = angle; where = i / 4; }
  }
  if (at) at.joint = where;
  return (worst * 180) / Math.PI;
}

/** out[oi..] = normalize(lerp(a[ai..], ±b[bi..], w)), flipping b onto a's hemisphere. Safe when out aliases a or b. */
export function nlerpAt(a: Float32Array, ai: number, b: Float32Array, bi: number, w: number, out: Float32Array, oi: number): void {
  const ax = a[ai]!, ay = a[ai + 1]!, az = a[ai + 2]!, aw = a[ai + 3]!;
  let bx = b[bi]!, by = b[bi + 1]!, bz = b[bi + 2]!, bw = b[bi + 3]!;
  if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
  const x = ax + (bx - ax) * w, y = ay + (by - ay) * w, z = az + (bz - az) * w, q = aw + (bw - aw) * w;
  const len = Math.hypot(x, y, z, q) || 1;
  out[oi] = x / len; out[oi + 1] = y / len; out[oi + 2] = z / len; out[oi + 3] = q / len;
}

/** out[oi..] = a[ai..] * b[bi..] (apply b, then a). Safe when out aliases a or b. */
export function mulQuat(a: Float32Array, ai: number, b: Float32Array, bi: number, out: Float32Array, oi: number): void {
  const ax = a[ai]!, ay = a[ai + 1]!, az = a[ai + 2]!, aw = a[ai + 3]!;
  const bx = b[bi]!, by = b[bi + 1]!, bz = b[bi + 2]!, bw = b[bi + 3]!;
  out[oi] = aw * bx + ax * bw + ay * bz - az * by;
  out[oi + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[oi + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** out[oi..] = rotate (x, y, z) by the unit quaternion q[qi..]. */
export function rotateVec(q: Float32Array, qi: number, x: number, y: number, z: number, out: Float32Array, oi: number): void {
  const qx = q[qi]!, qy = q[qi + 1]!, qz = q[qi + 2]!, qw = q[qi + 3]!;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  out[oi] = x + qw * tx + (qy * tz - qz * ty);
  out[oi + 1] = y + qw * ty + (qz * tx - qx * tz);
  out[oi + 2] = z + qw * tz + (qx * ty - qy * tx);
}
