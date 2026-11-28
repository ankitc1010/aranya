import { nlerpAt, type Pose } from '../sim/pose';
import { wrapAngle, type Radians, type Vec3 } from '../sim/math';

/** out = a toward b by `w`, per joint (nlerp, shortest arc) for rotations and linear for translations and scales. */
export function lerpPose(a: Pose, b: Pose, w: number, out: Pose): void {
  const joints = a.rot.length / 4;
  for (let j = 0; j < joints; j += 1) nlerpAt(a.rot, j * 4, b.rot, j * 4, w, out.rot, j * 4);
  for (let k = 0; k < a.pos.length; k += 1) {
    out.pos[k] = a.pos[k]! + (b.pos[k]! - a.pos[k]!) * w;
    out.scl[k] = a.scl[k]! + (b.scl[k]! - a.scl[k]!) * w;
  }
}

/** The shortest-arc lerp of two yaws. */
export function lerpYaw(a: Radians, b: Radians, w: number): Radians {
  return a + wrapAngle(b - a) * w;
}

export function lerpVec3(a: Vec3, b: Vec3, w: number, out: [number, number, number]): void {
  out[0] = a[0] + (b[0] - a[0]) * w;
  out[1] = a[1] + (b[1] - a[1]) * w;
  out[2] = a[2] + (b[2] - a[2]) * w;
}

/**
 * Moves a shadow camera's centre to the nearest texel in the light's own right and up axes, so the map does not
 * shimmer as the hero walks. `keyDir` points toward the light; `texel` is metres per shadow-map texel.
 */
export function snapToTexel(centre: Vec3, keyDir: Vec3, texel: number): Vec3 {
  const len = Math.hypot(keyDir[0], keyDir[1], keyDir[2]);
  const f: Vec3 = [keyDir[0] / len, keyDir[1] / len, keyDir[2] / len];
  // right = normalize(up x f), up' = f x right
  let rx = f[2], rz = -f[0];
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = f[1] * rz, uy = f[2] * rx - f[0] * rz, uz = -f[1] * rx;
  const ul = Math.hypot(ux, uy, uz) || 1;
  const up: Vec3 = [ux / ul, uy / ul, uz / ul];
  const right: Vec3 = [rx, 0, rz];
  const sr = Math.round((centre[0] * right[0] + centre[2] * right[2]) / texel) * texel;
  const su = Math.round((centre[0] * up[0] + centre[1] * up[1] + centre[2] * up[2]) / texel) * texel;
  const dr = sr - (centre[0] * right[0] + centre[2] * right[2]);
  const du = su - (centre[0] * up[0] + centre[1] * up[1] + centre[2] * up[2]);
  return [centre[0] + right[0] * dr + up[0] * du, centre[1] + up[1] * du, centre[2] + right[2] * dr + up[2] * du];
}
