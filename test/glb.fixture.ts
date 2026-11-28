import { MeshoptEncoder } from 'meshoptimizer/encoder';

/**
 * Writes small GLBs for the seam tests, so each reader feature (meshopt, quantization, sparse, interleaving, every
 * interpolation) is checked against bytes built from known numbers. Buffer 0 is the BIN chunk; meshopt views point at
 * a fallback buffer 1, as gltfpack writes them.
 */
export class GlbWriter {
  readonly doc: {
    asset: { version: string };
    buffers: Record<string, unknown>[];
    bufferViews: Record<string, unknown>[];
    accessors: Record<string, unknown>[];
    nodes: Record<string, unknown>[];
    skins: Record<string, unknown>[];
    meshes: Record<string, unknown>[];
    animations: { name: string; channels: unknown[]; samplers: unknown[] }[];
    images: Record<string, unknown>[];
    materials: Record<string, unknown>[];
    extensionsUsed?: string[];
  } = { asset: { version: '2.0' }, buffers: [], bufferViews: [], accessors: [], nodes: [], skins: [], meshes: [], animations: [], images: [], materials: [] };
  private bin: number[] = [];
  private fallback = 0;

  private put(bytes: Uint8Array): number {
    while (this.bin.length % 4) this.bin.push(0);
    const at = this.bin.length;
    for (const b of bytes) this.bin.push(b);
    return at;
  }

  view(bytes: Uint8Array, byteStride?: number): number {
    const v: Record<string, unknown> = { buffer: 0, byteOffset: this.put(bytes), byteLength: bytes.length };
    if (byteStride !== undefined) v.byteStride = byteStride;
    this.doc.bufferViews.push(v);
    return this.doc.bufferViews.length - 1;
  }

  /** A view whose bytes are meshopt-encoded: `raw` is what the decoder must give back (already filtered if `filter`). */
  meshoptView(raw: Uint8Array, count: number, stride: number, filter?: 'QUATERNION' | 'EXPONENTIAL'): number {
    const packed = MeshoptEncoder.encodeGltfBuffer(raw, count, stride, 'ATTRIBUTES');
    const ext: Record<string, unknown> = { buffer: 0, byteOffset: this.put(packed), byteLength: packed.length, byteStride: stride, count, mode: 'ATTRIBUTES' };
    if (filter) ext.filter = filter;
    this.doc.bufferViews.push({ buffer: 1, byteOffset: this.fallback, byteLength: count * stride, byteStride: stride, extensions: { EXT_meshopt_compression: ext } });
    this.fallback += count * stride;
    this.doc.extensionsUsed = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
    return this.doc.bufferViews.length - 1;
  }

  accessor(a: Record<string, unknown>): number {
    this.doc.accessors.push(a);
    return this.doc.accessors.length - 1;
  }

  floats(values: readonly number[], type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4'): number {
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    return this.accessor({ bufferView: this.view(new Uint8Array(Float32Array.from(values).buffer)), componentType: 5126, count: values.length / width, type });
  }

  /** Rotations as normalized int16, the way KHR_mesh_quantization stores them. */
  shortQuats(values: readonly number[]): number {
    const q = Int16Array.from(values, (x) => Math.round(x * 32767));
    return this.accessor({ bufferView: this.view(new Uint8Array(q.buffer)), componentType: 5122, normalized: true, count: values.length / 4, type: 'VEC4' });
  }

  animation(name: string, tracks: readonly { node: number; path: string; times: readonly number[]; output: number; interpolation?: string }[]): void {
    const samplers = tracks.map((t) => ({ input: this.floats(t.times, 'SCALAR'), output: t.output, interpolation: t.interpolation ?? 'LINEAR' }));
    this.doc.animations.push({ name, samplers, channels: tracks.map((t, i) => ({ sampler: i, target: { node: t.node, path: t.path } })) });
  }

  glb(): ArrayBuffer {
    while (this.bin.length % 4) this.bin.push(0);
    this.doc.buffers = [{ byteLength: this.bin.length }];
    if (this.fallback > 0) this.doc.buffers.push({ byteLength: this.fallback, extensions: { EXT_meshopt_compression: { fallback: true } } });
    let json = new TextEncoder().encode(JSON.stringify(this.doc));
    const pad = (4 - (json.length % 4)) % 4;
    json = Uint8Array.from([...json, ...Array<number>(pad).fill(0x20)]);
    const total = 12 + 8 + json.length + 8 + this.bin.length;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, total, true);
    dv.setUint32(12, json.length, true);
    dv.setUint32(16, 0x4e4f534a, true);
    out.set(json, 20);
    dv.setUint32(20 + json.length, this.bin.length, true);
    dv.setUint32(24 + json.length, 0x004e4942, true);
    out.set(this.bin, 28 + json.length);
    return out.buffer;
  }
}

export const encoderReady = MeshoptEncoder.ready;
export { MeshoptEncoder };
