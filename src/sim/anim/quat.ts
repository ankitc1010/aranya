import type { Joint, Rig } from '../character';
import type { ModelPose, Pose } from '../pose';
import { mulQuat, rotateVec } from '../pose';

/* Quaternion math on Float32Array slots, and the three model-space edits the layers make to a local pose. None allocate. */

const tmp = new Float32Array(12);

/** out = the rotation vector of q, taken the short way round (q and -q give the same answer). */
export function logQuat(q: Float32Array, qi: number, out: Float32Array, oi: number): void {
  let x = q[qi]!, y = q[qi + 1]!, z = q[qi + 2]!, w = q[qi + 3]!;
  if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const s = Math.hypot(x, y, z);
  const k = s < 1e-8 ? 2 : (2 * Math.atan2(s, w)) / s;
  out[oi] = x * k; out[oi + 1] = y * k; out[oi + 2] = z * k;
}

/** out = the unit quaternion of rotation vector (x, y, z). */
export function expQuat(x: number, y: number, z: number, out: Float32Array, oi: number): void {
  const a = Math.hypot(x, y, z);
  const k = a < 1e-8 ? 0.5 : Math.sin(a / 2) / a;
  out[oi] = x * k; out[oi + 1] = y * k; out[oi + 2] = z * k; out[oi + 3] = Math.cos(a / 2);
}

/** out = conj(a) * b: b expressed relative to a. */
export function relQuat(a: Float32Array, ai: number, b: Float32Array, bi: number, out: Float32Array, oi: number): void {
  tmp[0] = -a[ai]!; tmp[1] = -a[ai + 1]!; tmp[2] = -a[ai + 2]!; tmp[3] = a[ai + 3]!;
  mulQuat(tmp, 0, b, bi, out, oi);
}

/** out = b * conj(a): the rotation that carries a onto b, in the frame both are expressed in. */
export function diffQuat(b: Float32Array, bi: number, a: Float32Array, ai: number, out: Float32Array, oi: number): void {
  tmp[0] = -a[ai]!; tmp[1] = -a[ai + 1]!; tmp[2] = -a[ai + 2]!; tmp[3] = a[ai + 3]!;
  mulQuat(b, bi, tmp, 0, out, oi);
}

/** out = the shortest rotation taking direction a onto direction b. Neither needs to be unit length. */
export function fromTo(ax: number, ay: number, az: number, bx: number, by: number, bz: number, out: Float32Array, oi: number): void {
  const la = Math.hypot(ax, ay, az) || 1, lb = Math.hypot(bx, by, bz) || 1;
  ax /= la; ay /= la; az /= la; bx /= lb; by /= lb; bz /= lb;
  const d = ax * bx + ay * by + az * bz;
  if (d < -0.999999) {
    // Opposite: any axis perpendicular to a will do.
    let px = 0, py = -az, pz = ay;
    if (Math.abs(ax) > 0.9) { px = -ay; py = ax; pz = 0; }
    const lp = Math.hypot(px, py, pz);
    out[oi] = px / lp; out[oi + 1] = py / lp; out[oi + 2] = pz / lp; out[oi + 3] = 0;
    return;
  }
  const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
  const w = 1 + d;
  const l = Math.hypot(cx, cy, cz, w);
  out[oi] = cx / l; out[oi + 1] = cy / l; out[oi + 2] = cz / l; out[oi + 3] = w / l;
}

/** out = rotation by `angle` about the unit axis (x, y, z). */
export function axisAngle(x: number, y: number, z: number, angle: number, out: Float32Array, oi: number): void {
  const s = Math.sin(angle / 2);
  out[oi] = x * s; out[oi + 1] = y * s; out[oi + 2] = z * s; out[oi + 3] = Math.cos(angle / 2);
}

function normalizeAt(q: Float32Array, i: number): void {
  const l = Math.hypot(q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!) || 1;
  q[i]! /= l; q[i + 1]! /= l; q[i + 2]! /= l; q[i + 3]! /= l;
}

/**
 * Turns joint j about its own origin by r, given in model space: local = P⁻¹ r P local, with P the parent's model
 * rotation. Updates j's model rotation; descendants are stale until `refresh`.
 */
export function turnJoint(rig: Rig, j: Joint, r: Float32Array, ri: number, pose: Pose, model: ModelPose): void {
  const p = rig.parent[j]!;
  if (p < 0) {
    mulQuat(r, ri, pose.rot, j * 4, pose.rot, j * 4);
  } else {
    mulQuat(r, ri, model.rot, p * 4, tmp, 4);
    relQuat(model.rot, p * 4, tmp, 4, tmp, 8);
    mulQuat(tmp, 8, pose.rot, j * 4, pose.rot, j * 4);
  }
  normalizeAt(pose.rot, j * 4);
  mulQuat(r, ri, model.rot, j * 4, model.rot, j * 4);
  normalizeAt(model.rot, j * 4);
}

/** Sets j's local rotation so that its model rotation becomes `rot`. The parent's model transform must be current. */
export function orientJoint(rig: Rig, j: Joint, rot: Float32Array, ri: number, pose: Pose, model: ModelPose): void {
  const p = rig.parent[j]!;
  if (p < 0) pose.rot.set(rot.subarray(ri, ri + 4), j * 4);
  else relQuat(model.rot, p * 4, rot, ri, pose.rot, j * 4);
  normalizeAt(pose.rot, j * 4);
  model.rot.set(pose.rot.subarray(j * 4, j * 4 + 4), j * 4);
  if (p >= 0) mulQuat(model.rot, p * 4, pose.rot, j * 4, model.rot, j * 4);
}

/** Sets j's local translation so that its model position becomes (x, y, z). The parent's model transform must be current. */
export function placeJoint(rig: Rig, j: Joint, x: number, y: number, z: number, pose: Pose, model: ModelPose): void {
  const p = rig.parent[j]!;
  if (p < 0) {
    pose.pos[j * 3] = x; pose.pos[j * 3 + 1] = y; pose.pos[j * 3 + 2] = z;
  } else {
    tmp[0] = -model.rot[p * 4]!; tmp[1] = -model.rot[p * 4 + 1]!; tmp[2] = -model.rot[p * 4 + 2]!; tmp[3] = model.rot[p * 4 + 3]!;
    rotateVec(tmp, 0, x - model.pos[p * 3]!, y - model.pos[p * 3 + 1]!, z - model.pos[p * 3 + 2]!, pose.pos, j * 3);
  }
  model.pos[j * 3] = x; model.pos[j * 3 + 1] = y; model.pos[j * 3 + 2] = z;
}

/** Recomputes the model transforms of `joints`, in the order given, so each parent must come before its children. */
export function refresh(rig: Rig, joints: ArrayLike<number>, pose: Pose, model: ModelPose): void {
  for (let k = 0; k < joints.length; k += 1) {
    const j = joints[k]!;
    const p = rig.parent[j]!;
    if (p < 0) {
      model.rot.set(pose.rot.subarray(j * 4, j * 4 + 4), j * 4);
      model.pos.set(pose.pos.subarray(j * 3, j * 3 + 3), j * 3);
      continue;
    }
    mulQuat(model.rot, p * 4, pose.rot, j * 4, model.rot, j * 4);
    rotateVec(model.rot, p * 4, pose.pos[j * 3]!, pose.pos[j * 3 + 1]!, pose.pos[j * 3 + 2]!, model.pos, j * 3);
    model.pos[j * 3]! += model.pos[p * 3]!;
    model.pos[j * 3 + 1]! += model.pos[p * 3 + 1]!;
    model.pos[j * 3 + 2]! += model.pos[p * 3 + 2]!;
  }
}

/** Every joint below `top` (top included), parents first, in the rig's forward order. Computed once at load. */
export function subtree(rig: Rig, top: Joint): Uint16Array {
  const inside = new Uint8Array(rig.parent.length);
  const out: number[] = [];
  for (let k = 0; k < rig.order.length; k += 1) {
    const j = rig.order[k]!;
    const p = rig.parent[j]!;
    if (j === top || (p >= 0 && inside[p])) { inside[j] = 1; out.push(j); }
  }
  return Uint16Array.from(out);
}
