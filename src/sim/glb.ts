import { MeshoptDecoder } from 'meshoptimizer/decoder';
import type { Parsed, SeamWarning } from './character';

/**
 * The part of a .glb the simulation needs: the one skin's joints, their parents and rest pose, and every animation
 * as raw tracks. Meshes, materials and images are the renderer's; three's GLTFLoader reads the same bytes. Only
 * character.ts imports this file.
 *
 * It decodes KHR_mesh_quantization (normalized integer rotations) and EXT_meshopt_compression (gltfpack's default)
 * with meshoptimizer's decoder (MIT, no DOM, runs in Node), so the seam test reads C1's file exactly as shipped.
 * Sparse accessors, interleaved views and every component type are read; buffers outside the GLB's BIN chunk are
 * not, since a character ships as one file.
 */

export interface GlbSkin {
  readonly names: readonly string[];
  /** Parent index into the skin's joints, -1 at roots. */
  readonly parent: Int16Array;
  readonly restRot: Float32Array;
  readonly restPos: Float32Array;
  /**
   * Per joint, the skinned vertices it carries more than half of, in that joint's bind space (xyz triples). The gait
   * audit finds a foot's sole here, as C1's bake does. Empty when the file has no skinned mesh.
   */
  readonly carried: readonly Float32Array[];
}

export interface GlbTrack {
  /** Index into the skin's joints. Channels on nodes outside the skin are dropped with a warning. */
  readonly joint: number;
  /** Scale channels are dropped: silently when they hold 1, with a warning otherwise, since a Pose has no scale. */
  readonly path: 'rotation' | 'translation';
  readonly times: Float32Array;
  /** Per key: the value, or for CUBICSPLINE the in-tangent, value and out-tangent, as glTF lays them out. */
  readonly values: Float32Array;
  readonly interp: 'LINEAR' | 'STEP' | 'CUBICSPLINE';
}

export interface GlbAnimation {
  readonly name: string;
  readonly tracks: readonly GlbTrack[];
}

export interface GlbContent {
  readonly skin: GlbSkin;
  readonly animations: readonly GlbAnimation[];
  readonly materials: readonly string[];
  readonly images: readonly string[];
}

/** Fails when the file has no skin or more than one: the seam is one skinned character per file. */
export async function readGlb(bytes: ArrayBuffer): Promise<Parsed<GlbContent>> {
  try {
    const { doc, bin } = container(bytes);
    if (usesMeshopt(doc)) await MeshoptDecoder.ready;
    const acc = accessors(doc, bin);
    const skin = readSkin(doc, acc);
    const dropped = new Map<string, { node: string; why: 'scales' | 'notInSkin'; clips: string[] }>();
    const animations = (doc.animations ?? []).map((a, i) => readAnimation(a, i, skin, acc, dropped));
    const names = new Set<string>();
    for (const a of animations) {
      if (names.has(a.name)) throw new GlbFault(`two animations are named "${a.name}"`);
      names.add(a.name);
    }
    return {
      ok: true,
      value: {
        skin: skin.skin,
        animations,
        materials: (doc.materials ?? []).map((m) => m.name ?? ''),
        images: (doc.images ?? []).map((m) => m.name ?? ''),
      },
      warnings: [...dropped.values()].map((d): SeamWarning => ({ kind: 'droppedChannel', ...d })),
    };
  } catch (e) {
    if (e instanceof GlbFault) return { ok: false, errors: [{ kind: 'badGlb', why: e.message }] };
    throw e;
  }
}

class GlbFault extends Error {}

function fault(why: string): never {
  throw new GlbFault(why);
}

/* The subset of the glTF 2.0 schema this reader touches. The JSON is checked where it is read. */

interface Doc {
  readonly buffers?: readonly { readonly byteLength: number; readonly uri?: string; readonly extensions?: { readonly EXT_meshopt_compression?: { readonly fallback?: boolean } } }[];
  readonly bufferViews?: readonly View[];
  readonly accessors?: readonly Accessor[];
  readonly nodes?: readonly Node[];
  readonly skins?: readonly { readonly joints: readonly number[]; readonly inverseBindMatrices?: number }[];
  readonly meshes?: readonly { readonly primitives: readonly { readonly attributes: Readonly<Record<string, number>> }[] }[];
  readonly animations?: readonly Animation[];
  readonly materials?: readonly { readonly name?: string }[];
  readonly images?: readonly { readonly name?: string }[];
}

interface View {
  readonly buffer: number;
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride?: number;
  readonly extensions?: { readonly EXT_meshopt_compression?: Meshopt; readonly KHR_meshopt_compression?: Meshopt };
}

interface Meshopt {
  readonly buffer: number;
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride: number;
  readonly count: number;
  readonly mode: 'ATTRIBUTES' | 'TRIANGLES' | 'INDICES';
  readonly filter?: 'NONE' | 'OCTAHEDRAL' | 'QUATERNION' | 'EXPONENTIAL' | 'COLOR';
}

interface Accessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly normalized?: boolean;
  readonly count: number;
  readonly type: string;
  readonly sparse?: {
    readonly count: number;
    readonly indices: { readonly bufferView: number; readonly byteOffset?: number; readonly componentType: number };
    readonly values: { readonly bufferView: number; readonly byteOffset?: number };
  };
}

interface Node {
  readonly name?: string;
  readonly mesh?: number;
  readonly skin?: number;
  readonly children?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
  readonly matrix?: readonly number[];
}

interface Animation {
  readonly name?: string;
  readonly channels: readonly { readonly sampler: number; readonly target: { readonly node?: number; readonly path: string } }[];
  readonly samplers: readonly { readonly input: number; readonly output: number; readonly interpolation?: string }[];
}

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

function container(bytes: ArrayBuffer): { doc: Doc; bin: Uint8Array | null } {
  const dv = new DataView(bytes);
  if (bytes.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) fault('not a GLB: the magic is not "glTF"');
  if (dv.getUint32(4, true) !== 2) fault(`GLB version ${dv.getUint32(4, true)}, not 2`);
  const length = Math.min(dv.getUint32(8, true), bytes.byteLength);
  let doc: Doc | null = null;
  let bin: Uint8Array | null = null;
  for (let at = 12; at + 8 <= length; ) {
    const size = dv.getUint32(at, true);
    const type = dv.getUint32(at + 4, true);
    if (at + 8 + size > length) fault('a chunk runs past the end of the file');
    const body = new Uint8Array(bytes, at + 8, size);
    if (type === JSON_CHUNK && doc === null) doc = parseJson(body);
    else if (type === BIN_CHUNK && bin === null) bin = body;
    at += 8 + size + ((4 - (size % 4)) % 4);
  }
  if (doc === null) fault('no JSON chunk');
  return { doc, bin };
}

function parseJson(body: Uint8Array): Doc {
  let doc: unknown;
  try {
    doc = JSON.parse(utf8(body));
  } catch {
    fault('the JSON chunk does not parse');
  }
  if (typeof doc !== 'object' || doc === null) fault('the JSON chunk is not an object');
  return doc as Doc;
}

/** UTF-8 to a string without TextDecoder, which the simulation's no-DOM lib does not declare. */
function utf8(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i++]!;
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c < 0xe0) cp = ((c & 0x1f) << 6) | (b[i++]! & 0x3f);
    else if (c < 0xf0) cp = ((c & 0x0f) << 12) | ((b[i++]! & 0x3f) << 6) | (b[i++]! & 0x3f);
    else cp = ((c & 0x07) << 18) | ((b[i++]! & 0x3f) << 12) | ((b[i++]! & 0x3f) << 6) | (b[i++]! & 0x3f);
    s += String.fromCodePoint(cp);
  }
  return s;
}

function usesMeshopt(doc: Doc): boolean {
  return (doc.bufferViews ?? []).some((v) => v.extensions?.EXT_meshopt_compression ?? v.extensions?.KHR_meshopt_compression);
}

const COMPONENT: Readonly<Record<number, { readonly size: number; readonly read: (dv: DataView, at: number) => number; readonly norm: number }>> = {
  5120: { size: 1, read: (dv, at) => dv.getInt8(at), norm: 127 },
  5121: { size: 1, read: (dv, at) => dv.getUint8(at), norm: 255 },
  5122: { size: 2, read: (dv, at) => dv.getInt16(at, true), norm: 32767 },
  5123: { size: 2, read: (dv, at) => dv.getUint16(at, true), norm: 65535 },
  5125: { size: 4, read: (dv, at) => dv.getUint32(at, true), norm: 4294967295 },
  5126: { size: 4, read: (dv, at) => dv.getFloat32(at, true), norm: 1 },
};

const WIDTH: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/** Every accessor as floats, normalized integers mapped to [-1, 1] or [0, 1] per the spec, sparse values applied. */
function accessors(doc: Doc, bin: Uint8Array | null): (i: number) => { readonly data: Float32Array; readonly width: number } {
  const views = new Map<number, { readonly bytes: Uint8Array; readonly stride: number | undefined }>();
  const view = (i: number) => {
    let v = views.get(i);
    if (!v) {
      v = readView(doc, bin, i);
      views.set(i, v);
    }
    return v;
  };
  const cache = new Map<number, { data: Float32Array; width: number }>();
  return (i) => {
    const hit = cache.get(i);
    if (hit) return hit;
    const a = doc.accessors?.[i] ?? fault(`accessor ${i} does not exist`);
    const comp = COMPONENT[a.componentType] ?? fault(`accessor ${i} has component type ${a.componentType}`);
    const width = WIDTH[a.type] ?? fault(`accessor ${i} has type ${a.type}`);
    const out = new Float32Array(a.count * width);
    const scale = a.normalized ? comp.norm : 1;
    const signed = a.componentType === 5120 || a.componentType === 5122;
    const value = (dv: DataView, at: number) => {
      const x = comp.read(dv, at);
      return scale === 1 ? x : signed ? Math.max(x / scale, -1) : x / scale;
    };
    if (a.bufferView !== undefined) {
      const v = view(a.bufferView);
      const dv = new DataView(v.bytes.buffer, v.bytes.byteOffset, v.bytes.byteLength);
      const stride = v.stride ?? comp.size * width;
      const base = a.byteOffset ?? 0;
      if (a.count > 0 && base + (a.count - 1) * stride + comp.size * width > v.bytes.byteLength) fault(`accessor ${i} runs past its buffer view`);
      for (let k = 0; k < a.count; k += 1) {
        for (let c = 0; c < width; c += 1) out[k * width + c] = value(dv, base + k * stride + c * comp.size);
      }
    }
    if (a.sparse) {
      const s = a.sparse;
      const ic = COMPONENT[s.indices.componentType] ?? fault(`accessor ${i} has sparse index type ${s.indices.componentType}`);
      const iv = view(s.indices.bufferView);
      const vv = view(s.values.bufferView);
      const idv = new DataView(iv.bytes.buffer, iv.bytes.byteOffset, iv.bytes.byteLength);
      const vdv = new DataView(vv.bytes.buffer, vv.bytes.byteOffset, vv.bytes.byteLength);
      for (let k = 0; k < s.count; k += 1) {
        const at = ic.read(idv, (s.indices.byteOffset ?? 0) + k * ic.size);
        if (at >= a.count) fault(`accessor ${i} has a sparse index past its count`);
        for (let c = 0; c < width; c += 1) out[at * width + c] = value(vdv, (s.values.byteOffset ?? 0) + (k * width + c) * comp.size);
      }
    }
    const got = { data: out, width };
    cache.set(i, got);
    return got;
  };
}

function readView(doc: Doc, bin: Uint8Array | null, i: number): { bytes: Uint8Array; stride: number | undefined } {
  const v = doc.bufferViews?.[i] ?? fault(`buffer view ${i} does not exist`);
  const m = v.extensions?.EXT_meshopt_compression ?? v.extensions?.KHR_meshopt_compression;
  if (m) {
    const src = bufferBytes(doc, bin, m.buffer, m.byteOffset ?? 0, m.byteLength, i);
    const out = new Uint8Array(m.count * m.byteStride);
    try {
      MeshoptDecoder.decodeGltfBuffer(out, m.count, m.byteStride, src, m.mode, m.filter ?? 'NONE');
    } catch (e) {
      fault(`buffer view ${i} does not decode: ${e instanceof Error ? e.message : String(e)}`);
    }
    return { bytes: out, stride: m.byteStride };
  }
  return { bytes: bufferBytes(doc, bin, v.buffer, v.byteOffset ?? 0, v.byteLength, i), stride: v.byteStride };
}

function bufferBytes(doc: Doc, bin: Uint8Array | null, buffer: number, offset: number, length: number, view: number): Uint8Array {
  const b = doc.buffers?.[buffer] ?? fault(`buffer view ${view} names buffer ${buffer}, which does not exist`);
  if (buffer !== 0 || b.uri !== undefined || bin === null) fault(`buffer view ${view} reads buffer ${buffer}, which is not the GLB's BIN chunk`);
  if (offset + length > bin.byteLength) fault(`buffer view ${view} runs past the BIN chunk`);
  return bin.subarray(offset, offset + length);
}

interface SkinRead {
  readonly skin: GlbSkin;
  /** Node index to joint index. */
  readonly jointOf: ReadonlyMap<number, number>;
  readonly nodeName: (node: number) => string;
}

function readSkin(doc: Doc, acc: ReturnType<typeof accessors>): SkinRead {
  const skins = doc.skins ?? [];
  if (skins.length !== 1) fault(skins.length === 0 ? 'the file has no skin' : `the file has ${skins.length} skins, not one`);
  const nodes = doc.nodes ?? [];
  const joints = skins[0]!.joints;
  const jointOf = new Map(joints.map((n, k) => [n, k] as const));
  const parentNode = new Map<number, number>();
  nodes.forEach((n, i) => n.children?.forEach((c) => parentNode.set(c, i)));
  const nodeName = (i: number) => nodes[i]?.name ?? `node ${i}`;

  const parent = new Int16Array(joints.length);
  const restRot = new Float32Array(joints.length * 4);
  const restPos = new Float32Array(joints.length * 3);
  joints.forEach((n, k) => {
    const node = nodes[n] ?? fault(`skin joint ${k} names node ${n}, which does not exist`);
    let p = parentNode.get(n);
    while (p !== undefined && !jointOf.has(p)) {
      if (!isIdentity(nodes[p]!)) fault(`joint "${nodeName(n)}" sits under node "${nodeName(p)}", which is not a joint and moves it`);
      p = parentNode.get(p);
    }
    parent[k] = p === undefined ? -1 : jointOf.get(p)!;
    const { t, r, s } = trs(node);
    if (Math.abs(s[0] - 1) > 1e-4 || Math.abs(s[1] - 1) > 1e-4 || Math.abs(s[2] - 1) > 1e-4) fault(`joint "${nodeName(n)}" is scaled at rest`);
    restPos.set(t, k * 3);
    restRot.set(r, k * 4);
  });
  return { skin: { names: joints.map(nodeName), parent, restRot, restPos, carried: carried(doc, acc, joints.length) }, jointOf, nodeName };
}

/** A skinned mesh's vertices are in bind space (glTF ignores its node's transform), so each joint's inverse bind matrix takes them to that joint's frame. */
function carried(doc: Doc, acc: ReturnType<typeof accessors>, joints: number): Float32Array[] {
  const ibmAt = doc.skins![0]!.inverseBindMatrices;
  const ibm = ibmAt === undefined ? null : acc(ibmAt).data;
  if (ibm !== null && ibm.length !== joints * 16) fault('the skin has the wrong number of inverse bind matrices');
  const points: number[][] = Array.from({ length: joints }, () => []);
  for (const n of doc.nodes ?? []) {
    if (n.skin !== 0 || n.mesh === undefined) continue;
    for (const p of doc.meshes?.[n.mesh]?.primitives ?? fault(`node "${n.name ?? ''}" names mesh ${n.mesh}, which does not exist`)) {
      const at = p.attributes;
      if (at.POSITION === undefined || at.JOINTS_0 === undefined || at.WEIGHTS_0 === undefined) continue;
      const pos = acc(at.POSITION).data, jt = acc(at.JOINTS_0).data, wt = acc(at.WEIGHTS_0).data;
      for (let v = 0; v < pos.length / 3; v += 1) {
        let best = 0;
        for (let k = 1; k < 4; k += 1) if (wt[v * 4 + k]! > wt[v * 4 + best]!) best = k;
        const j = jt[v * 4 + best]!;
        if (wt[v * 4 + best]! <= 0.5 || j >= joints) continue;
        const x = pos[v * 3]!, y = pos[v * 3 + 1]!, z = pos[v * 3 + 2]!;
        if (ibm === null) points[j]!.push(x, y, z);
        else {
          const m = j * 16;
          points[j]!.push(ibm[m]! * x + ibm[m + 4]! * y + ibm[m + 8]! * z + ibm[m + 12]!, ibm[m + 1]! * x + ibm[m + 5]! * y + ibm[m + 9]! * z + ibm[m + 13]!, ibm[m + 2]! * x + ibm[m + 6]! * y + ibm[m + 10]! * z + ibm[m + 14]!);
        }
      }
    }
  }
  return points.map((p) => Float32Array.from(p));
}

function isIdentity(n: Node): boolean {
  const { t, r, s } = trs(n);
  const near = (a: readonly number[], b: readonly number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-6);
  return near(t, [0, 0, 0]) && (near(r, [0, 0, 0, 1]) || near(r, [0, 0, 0, -1])) && near(s, [1, 1, 1]);
}

type V3 = readonly [number, number, number];
type Q = readonly [number, number, number, number];

/** A node's TRS, decomposing `matrix` (column-major, no shear) when the node gives one. */
function trs(n: Node): { t: V3; r: Q; s: V3 } {
  if (!n.matrix) {
    const t = n.translation ?? [0, 0, 0];
    const r = n.rotation ?? [0, 0, 0, 1];
    const s = n.scale ?? [1, 1, 1];
    return { t: [t[0]!, t[1]!, t[2]!], r: [r[0]!, r[1]!, r[2]!, r[3]!], s: [s[0]!, s[1]!, s[2]!] };
  }
  const m = n.matrix;
  const sx = Math.hypot(m[0]!, m[1]!, m[2]!), sy = Math.hypot(m[4]!, m[5]!, m[6]!), sz = Math.hypot(m[8]!, m[9]!, m[10]!);
  const r00 = m[0]! / sx, r10 = m[1]! / sx, r20 = m[2]! / sx;
  const r01 = m[4]! / sy, r11 = m[5]! / sy, r21 = m[6]! / sy;
  const r02 = m[8]! / sz, r12 = m[9]! / sz, r22 = m[10]! / sz;
  const tr = r00 + r11 + r22;
  let q: [number, number, number, number];
  if (tr > 0) {
    const w = Math.sqrt(1 + tr) * 2;
    q = [(r21 - r12) / w, (r02 - r20) / w, (r10 - r01) / w, w / 4];
  } else if (r00 > r11 && r00 > r22) {
    const w = Math.sqrt(1 + r00 - r11 - r22) * 2;
    q = [w / 4, (r01 + r10) / w, (r02 + r20) / w, (r21 - r12) / w];
  } else if (r11 > r22) {
    const w = Math.sqrt(1 + r11 - r00 - r22) * 2;
    q = [(r01 + r10) / w, w / 4, (r12 + r21) / w, (r02 - r20) / w];
  } else {
    const w = Math.sqrt(1 + r22 - r00 - r11) * 2;
    q = [(r02 + r20) / w, (r12 + r21) / w, w / 4, (r10 - r01) / w];
  }
  return { t: [m[12]!, m[13]!, m[14]!], r: q, s: [sx, sy, sz] };
}

const INTERP = ['LINEAR', 'STEP', 'CUBICSPLINE'] as const;

function readAnimation(
  a: Animation,
  index: number,
  skin: SkinRead,
  acc: ReturnType<typeof accessors>,
  dropped: Map<string, { node: string; why: 'scales' | 'notInSkin'; clips: string[] }>,
): GlbAnimation {
  const name = a.name ?? `animation ${index}`;
  const drop = (node: number, why: 'scales' | 'notInSkin') => {
    const key = `${node} ${why}`;
    const d = dropped.get(key) ?? { node: skin.nodeName(node), why, clips: [] };
    if (!d.clips.includes(name)) d.clips.push(name);
    dropped.set(key, d);
  };
  const tracks: GlbTrack[] = [];
  for (const ch of a.channels) {
    const path = ch.target.path;
    if (path === 'weights' || ch.target.node === undefined) continue;
    const s = a.samplers[ch.sampler] ?? fault(`animation "${name}" names sampler ${ch.sampler}, which does not exist`);
    const interp = INTERP.find((x) => x === (s.interpolation ?? 'LINEAR')) ?? fault(`animation "${name}" has interpolation ${s.interpolation}`);
    const times = acc(s.input).data;
    const out = acc(s.output);
    const keyWidth = interp === 'CUBICSPLINE' ? 3 : 1;
    const joint = skin.jointOf.get(ch.target.node);
    if (path !== 'rotation' && path !== 'translation' && path !== 'scale') fault(`animation "${name}" animates "${path}"`);
    if (joint === undefined) {
      drop(ch.target.node, 'notInSkin');
      continue;
    }
    if (path === 'scale') {
      if (!out.data.every((x) => Math.abs(x - 1) < 1e-4)) drop(ch.target.node, 'scales');
      continue;
    }
    const width = path === 'rotation' ? 4 : 3;
    if (out.width !== width || out.data.length !== times.length * width * keyWidth) fault(`animation "${name}" has a ${path} sampler whose output does not match its input`);
    for (let k = 1; k < times.length; k += 1) if (!(times[k]! >= times[k - 1]!)) fault(`animation "${name}" has key times that go backwards`);
    tracks.push({ joint, path, times, values: out.data, interp });
  }
  return { name, tracks };
}
