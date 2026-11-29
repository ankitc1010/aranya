import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded, type PropKind } from '../sim/stage';
import { storyArt } from './chase-art';
import { panchavatiArt, type ArtKit } from '../world/panchavati/art';

export type RGB = readonly [number, number, number];

const lin = new THREE.Color();
/** A colour given as an sRGB hex, as the vertex attribute wants it: linear. */
export function linear(hex: number): RGB {
  lin.setHex(hex, THREE.SRGBColorSpace);
  return [lin.r, lin.g, lin.b];
}

export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Writes a colour attribute from a function of the vertex, then returns the geometry. */
export function paint(g: THREE.BufferGeometry, colour: (x: number, y: number, z: number) => RGB): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const c = colour(pos.getX(i), pos.getY(i), pos.getZ(i));
    out[i * 3] = c[0];
    out[i * 3 + 1] = c[1];
    out[i * 3 + 2] = c[2];
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

/** A welded, smooth-shaded lumpy sphere: `jag` is how far, as a fraction of the radius, each vertex strays. */
export function blob(r: number, detail: number, squash: RGB, jag: number, seed: number, at: RGB, colour: (x: number, y: number, z: number) => RGB): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(r, detail);
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  const g = mergeVertices(raw, 1e-4);
  const rng = seeded(seed);
  const pos = g.getAttribute('position');
  const jitter = new Map<string, number>();
  for (let i = 0; i < pos.count; i += 1) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let j = jitter.get(key);
    if (j === undefined) {
      j = 1 + (rng() * 2 - 1) * jag;
      jitter.set(key, j);
    }
    pos.setXYZ(i, pos.getX(i) * j * squash[0] + at[0], pos.getY(i) * j * squash[1] + at[1], pos.getZ(i) * j * squash[2] + at[2]);
  }
  g.computeVertexNormals();
  return paint(g, colour);
}

function cylinder(rTop: number, rBottom: number, h: number, seg: number, at: RGB, colour: (x: number, y: number, z: number) => RGB): THREE.BufferGeometry {
  const raw = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1);
  raw.deleteAttribute('normal');
  raw.deleteAttribute('uv');
  raw.translate(at[0], at[1] + h / 2, at[2]);
  const g = mergeVertices(raw, 1e-4);
  g.computeVertexNormals();
  return paint(g, colour);
}

const BARK = linear(0x6b4a2e);
const BARK_LIGHT = linear(0x8b6540);
const LEAF = linear(0x5f9a2e);
const LEAF_TOP = linear(0x9cc83c);
const ROCK = linear(0x8d877c);
const ROCK_TOP = linear(0xb4ac98);
const BUSH = linear(0x4d8a2c);
const BUSH_TOP = linear(0x86b53a);
const WOOD = linear(0x9a6a3a);
const WOOD_LIGHT = linear(0xc08a50);
const CLOTH = linear(0xb3322a);

const canopy = (y0: number, y1: number) => (_x: number, y: number): RGB => mix(LEAF, LEAF_TOP, Math.min(1, Math.max(0, (y - y0) / (y1 - y0))));

function tree(): THREE.BufferGeometry {
  return mergeGeometries([
    cylinder(0.1, 0.2, 2.7, 6, [0, 0, 0], (_x, y) => mix(BARK, BARK_LIGHT, y / 2.7)),
    blob(1.4, 1, [1, 0.9, 1], 0.1, 11, [0, 3.5, 0], canopy(2.2, 4.8)),
    blob(1.0, 1, [1, 0.9, 1], 0.1, 12, [0.8, 2.85, 0.35], canopy(2.2, 4.8)),
    blob(1.05, 1, [1, 0.9, 1], 0.1, 13, [-0.7, 3.0, -0.45], canopy(2.2, 4.8)),
    blob(0.85, 1, [1, 0.9, 1], 0.1, 14, [0.1, 4.35, -0.1], canopy(2.2, 5.2)),
  ])!;
}

function rock(): THREE.BufferGeometry {
  return mergeGeometries([blob(0.9, 1, [1, 0.62, 0.9], 0.18, 21, [0, 0.4, 0], (_x, y) => mix(ROCK, ROCK_TOP, Math.min(1, Math.max(0, (y + 0.1) / 1.0))))])!;
}

function bush(): THREE.BufferGeometry {
  const c = (_x: number, y: number): RGB => mix(BUSH, BUSH_TOP, Math.min(1, Math.max(0, y / 1.0)));
  return mergeGeometries([
    blob(0.55, 1, [1, 0.8, 1], 0.14, 31, [0, 0.4, 0], c),
    blob(0.4, 1, [1, 0.8, 1], 0.14, 32, [0.45, 0.3, 0.15], c),
    blob(0.4, 1, [1, 0.8, 1], 0.14, 33, [-0.4, 0.3, -0.2], c),
  ])!;
}

function post(): THREE.BufferGeometry {
  return mergeGeometries([
    cylinder(0.15, 0.17, 1.75, 8, [0, 0, 0], (_x, y) => mix(WOOD, WOOD_LIGHT, y / 1.75)),
    blob(0.17, 1, [1, 0.8, 1], 0.04, 41, [0, 1.78, 0], () => WOOD_LIGHT),
    cylinder(0.195, 0.195, 0.22, 8, [0, 1.05, 0], () => CLOTH),
  ])!;
}

/**
 * A tuft: `blades` tapered triangles fanned from the root, each bent outward. Vertex colour runs dark at the root to
 * light at the tip; the wind in the vertex shader bends by height, so the root stays put.
 */
function grassTuft(blades: number): THREE.BufferGeometry {
  const rng = seeded(5);
  const pos: number[] = [];
  const col: number[] = [];
  const root = linear(0x3a6a22);
  const tip = linear(0xc2c94a);
  for (let b = 0; b < blades; b += 1) {
    const a = (b / blades) * Math.PI * 2 + rng() * 0.6;
    const spread = 0.05 + rng() * 0.16;
    const h = 0.45 + rng() * 0.45;
    const w = 0.035 + rng() * 0.02;
    const bx = Math.sin(a) * spread, bz = Math.cos(a) * spread;
    const tx = bx + Math.sin(a) * 0.18 * h, tz = bz + Math.cos(a) * 0.18 * h;
    const px = Math.cos(a) * w, pz = -Math.sin(a) * w;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz);
    col.push(...root, ...root, ...tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export interface PropArt {
  readonly geometry: THREE.BufferGeometry;
  readonly ink: boolean;
  /** Instances beyond this many metres from the camera are not drawn (grass shrinks to nothing). */
  readonly far: number;
  /** Instance tints cycled through at random: a multiple of the vertex colour. */
  readonly tints: readonly RGB[];
}

function box(size: RGB, at: RGB, colour: (x: number, y: number, z: number) => RGB): THREE.BufferGeometry {
  const raw = new THREE.BoxGeometry(size[0], size[1], size[2]);
  raw.deleteAttribute('uv');
  raw.translate(at[0], at[1], at[2]);
  return paint(raw.toNonIndexed(), colour);
}

/** The geometry kit a stage's own art recipes build with (src/world/<place>/art.ts). */
const KIT: ArtKit<THREE.BufferGeometry> = {
  blob,
  cylinder,
  box,
  place: (g, turn, to) => g.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(to[0], to[1], to[2]),
  merge: (parts) => mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)).map((p) => {
    if (!p.getAttribute('normal')) p.computeVertexNormals();
    return p;
  }))!,
  linear,
};

/** Every prop kind's art, built in code. A new PropKind fails the build here until it has some. */
export function buildPropArt(): Record<PropKind, PropArt> {
  const greens: RGB[] = [[1, 1, 1], [1.15, 1.05, 0.75], [1.55, 1.02, 0.4], [1.9, 0.85, 0.35], [0.85, 1.0, 0.9]];
  return {
    tree: { geometry: tree(), ink: true, far: 90, tints: greens },
    rock: { geometry: rock(), ink: true, far: 90, tints: [[1, 1, 1], [0.9, 0.9, 0.95], [1.1, 1.05, 0.95]] },
    bush: { geometry: bush(), ink: true, far: 45, tints: greens },
    grass: { geometry: grassTuft(7), ink: false, far: 28, tints: [[1, 1, 1], [1.1, 1.0, 0.7], [0.9, 1.05, 0.9]] },
    post: { geometry: post(), ink: true, far: 90, tints: [[1, 1, 1]] },
    ...panchavatiArt(KIT),
    ...storyArt(),
  } satisfies Record<PropKind, PropArt>;
}
