import * as THREE from 'three';
import { nearestOnPath, type Heightfield, type StageDef } from '../sim/stage';
import { linear } from './props';

/**
 * The ground as one indexed mesh. `stride` takes every n-th heightfield sample: the hills are smooth, so a stride of 2
 * stays within a centimetre of what physics collides with at a quarter of the triangles. It must divide `res - 1`.
 */
export function groundGeometry(f: Heightfield, stride = 1): THREE.BufferGeometry {
  const full = f.res;
  if ((full - 1) % stride !== 0) throw new Error(`ground stride ${stride} does not divide ${full - 1}`);
  const res = (full - 1) / stride + 1;
  const { size } = f;
  const step = size / (res - 1);
  const pos = new Float32Array(res * res * 3);
  const nor = new Float32Array(res * res * 3);
  const uv = new Float32Array(res * res * 2);
  const clamp = (n: number) => Math.max(0, Math.min(res - 1, n));
  const h = (i: number, k: number) => f.heights[clamp(k) * stride * full + clamp(i) * stride]!;
  for (let k = 0; k < res; k += 1) {
    for (let i = 0; i < res; i += 1) {
      const v = k * res + i;
      pos[v * 3] = -size / 2 + i * step;
      pos[v * 3 + 1] = h(i, k);
      pos[v * 3 + 2] = -size / 2 + k * step;
      const nx = h(i - 1, k) - h(i + 1, k), nz = h(i, k - 1) - h(i, k + 1), ny = 2 * step;
      const l = Math.hypot(nx, ny, nz);
      nor[v * 3] = nx / l;
      nor[v * 3 + 1] = ny / l;
      nor[v * 3 + 2] = nz / l;
      uv[v * 2] = i / (res - 1);
      uv[v * 2 + 1] = k / (res - 1);
    }
  }
  const idx = new Uint32Array((res - 1) * (res - 1) * 6);
  let n = 0;
  for (let k = 0; k < res - 1; k += 1) {
    for (let i = 0; i < res - 1; i += 1) {
      const a = k * res + i, b = a + 1, c = a + res, d = c + 1;
      idx[n++] = a; idx[n++] = c; idx[n++] = b;
      idx[n++] = b; idx[n++] = c; idx[n++] = d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function noise2(seed: number): (x: number, z: number) => number {
  const lat = (ix: number, iz: number): number => {
    let h = (ix * 374761393 + iz * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  return (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = smooth(0, 1, x - ix), fz = smooth(0, 1, z - iz);
    const a = lat(ix, iz), b = lat(ix + 1, iz), c = lat(ix, iz + 1), d = lat(ix + 1, iz + 1);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
}

/**
 * The ground's colour as one texture over the whole square: grass with broad patches of gold and deep green, a fine
 * speckle, and the packed-earth path along `stage.path` with a ragged edge. sRGB, with mips.
 */
export function groundTexture(stage: StageDef, px: number): THREE.DataTexture {
  const { size } = stage.ground;
  const data = new Uint8Array(px * px * 4);
  const broad = noise2(stage.seed + 1), mid = noise2(stage.seed + 2), fine = noise2(stage.seed + 3), edge = noise2(stage.seed + 4);
  const grassA = linear(0x4e8f2b), grassB = linear(0x9fb53a), grassC = linear(0x2f6a28);
  const earth = linear(0xb88a52), earthDark = linear(0x8a6238), dry = linear(0xc9b04a);
  const half = stage.ground.pathWidth * 0.75;
  const toByte = (c: number) => {
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(s * 255)));
  };
  for (let j = 0; j < px; j += 1) {
    for (let i = 0; i < px; i += 1) {
      const x = ((i + 0.5) / px - 0.5) * size, z = ((j + 0.5) / px - 0.5) * size;
      const b = broad(x / 18, z / 18), m = mid(x / 5, z / 5), f = fine(x * 3.1, z * 3.1);
      const gold = smooth(0.45, 0.8, b), deep = smooth(0.55, 0.2, b) * 0.6;
      const col = [0, 0, 0];
      for (let k = 0; k < 3; k += 1) {
        let v = grassA[k]! + (grassB[k]! - grassA[k]!) * gold * (0.7 + 0.5 * m);
        v += (grassC[k]! - v) * deep;
        v *= 0.9 + 0.2 * f;
        col[k] = v;
      }
      const near = nearestOnPath(stage.path, x, z);
      const rag = (edge(x * 1.7, z * 1.7) - 0.5) * 0.7 + (f - 0.5) * 0.25;
      const d = near.dist + rag;
      const onPath = 1 - smooth(half, half + 0.45, d);
      const dusty = 1 - smooth(half, half + 1.8, d);
      for (let k = 0; k < 3; k += 1) {
        col[k] = col[k]! + (dry[k]! - col[k]!) * dusty * 0.5;
        const e = earth[k]! + (earthDark[k]! - earth[k]!) * (0.3 + 0.5 * f + 0.4 * (m - 0.5));
        col[k] = col[k]! + (e - col[k]!) * onPath;
      }
      const o = (j * px + i) * 4;
      data[o] = toByte(col[0]!);
      data[o + 1] = toByte(col[1]!);
      data[o + 2] = toByte(col[2]!);
      data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, px, px, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
