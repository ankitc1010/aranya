import { beforeAll, describe, expect, it } from 'vitest';
import { readGlb, type GlbContent } from '../src/sim/glb';
import { encoderReady, GlbWriter, MeshoptEncoder } from './glb.fixture';

const s = Math.SQRT1_2;
const close = (a: ArrayLike<number>, b: readonly number[], eps: number) => {
  expect(a.length).toBe(b.length);
  b.forEach((x, i) => expect(Math.abs(a[i]! - x), `component ${i}: ${a[i]} against ${x}`).toBeLessThan(eps));
};

/**
 * Three joints (base, mid, tip) whose skin order differs from their node order, under an identity armature node, plus
 * a prop node outside the skin and a skinned mesh: two vertices mostly on `tip`, one split evenly.
 */
async function character(): Promise<GlbContent> {
  await encoderReady;
  const w = new GlbWriter();
  w.doc.nodes.push(
    { name: 'armature', children: [3] },
    { name: 'tip', translation: [0, 0.5, 0] },
    { name: 'mid', translation: [0, 1, 0], rotation: [0, s, 0, s], children: [1] },
    { name: 'base', matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1], children: [2, 5] },
    { name: 'body', mesh: 0, skin: 0, translation: [9, 9, 9], scale: [0.5, 0.5, 0.5] },
    { name: 'prop' },
  );
  const ibm = [...identity(), ...identity(), ...translate(0, -4.5, 0)];
  w.doc.skins.push({ joints: [3, 2, 1], inverseBindMatrices: w.floats(ibm, 'MAT4') });

  const interleaved = new Float32Array([0, 4.5, 0, 99, 1, 5, 0, 99, 2, 2, 2, 99]);
  const view = w.view(new Uint8Array(interleaved.buffer), 16);
  const position = w.accessor({ bufferView: view, componentType: 5126, count: 3, type: 'VEC3' });
  const joints = w.accessor({ bufferView: w.view(Uint8Array.from([2, 0, 0, 0, 2, 1, 0, 0, 2, 1, 0, 0])), componentType: 5121, count: 3, type: 'VEC4' });
  const weights = w.accessor({ bufferView: w.view(Uint8Array.from([255, 0, 0, 0, 153, 102, 0, 0, 127, 127, 1, 0])), componentType: 5121, normalized: true, count: 3, type: 'VEC4' });
  w.doc.meshes.push({ primitives: [{ attributes: { POSITION: position, JOINTS_0: joints, WEIGHTS_0: weights } }] });

  const quats = new Float32Array([0, 0, 0, 1, 0, s, 0, s, 0, 1, 0, 0]);
  const filtered = MeshoptEncoder.encodeFilterQuat(quats, 3, 8, 16);
  const rotation = w.accessor({ bufferView: w.meshoptView(filtered, 3, 8, 'QUATERNION'), componentType: 5122, normalized: true, count: 3, type: 'VEC4' });
  const moves = new Float32Array([0, 1, 0, 0.25, 1, -2, 1.5, 0.125, 3]);
  const translation = w.accessor({ bufferView: w.meshoptView(MeshoptEncoder.encodeFilterExp(moves, 3, 12, 20), 3, 12, 'EXPONENTIAL'), componentType: 5126, count: 3, type: 'VEC3' });
  w.animation('packed', [
    { node: 2, path: 'rotation', times: [0, 0.5, 1], output: rotation },
    { node: 3, path: 'translation', times: [0, 0.5, 1], output: translation },
    { node: 1, path: 'scale', times: [0, 1], output: w.floats([1, 1, 1, 1, 1, 1], 'VEC3') },
    { node: 5, path: 'translation', times: [0, 1], output: w.floats([0, 0, 0, 1, 0, 0], 'VEC3') },
  ]);

  const sparse = w.accessor({
    componentType: 5126, count: 3, type: 'VEC3',
    sparse: { count: 1, indices: { bufferView: w.view(new Uint8Array(Uint16Array.from([1]).buffer)), componentType: 5123 }, values: { bufferView: w.view(new Uint8Array(Float32Array.from([7, 8, 9]).buffer)) } },
  });
  w.animation('kinds', [
    { node: 1, path: 'translation', times: [0, 0.5, 1], output: sparse, interpolation: 'STEP' },
    { node: 2, path: 'rotation', times: [0, 1], output: w.shortQuats([0, 0, 0, 1, 0, 0, s, s]) },
    { node: 3, path: 'translation', times: [0, 1], output: w.floats([0, 0, 0, 1, 2, 3, 4, 5, 6, 0, 0, 0, 7, 8, 9, 0, 0, 0], 'VEC3'), interpolation: 'CUBICSPLINE' },
    { node: 2, path: 'scale', times: [0, 1], output: w.floats([1, 1, 1, 0, 0, 0], 'VEC3') },
    { node: 1, path: 'scale', times: [0, 1], output: w.floats([1, 1, 1, 1, 2, 1], 'VEC3') },
  ]);
  const read = await readGlb(w.glb());
  if (!read.ok) throw new Error(JSON.stringify(read.errors));
  glbWarnings = read.warnings;
  return read.value;
}

let glbWarnings: readonly unknown[] = [];
let g: GlbContent;
beforeAll(async () => {
  g = await character();
});

/** q and -q are one rotation, and the quaternion filter may hand back either. */
function sameHemisphere(q: ArrayLike<number>, like: readonly number[]): number[] {
  const out = Array.from(q);
  for (let k = 0; k < out.length; k += 4) {
    const d = out[k]! * like[k]! + out[k + 1]! * like[k + 1]! + out[k + 2]! * like[k + 2]! + out[k + 3]! * like[k + 3]!;
    if (d < 0) for (let c = 0; c < 4; c += 1) out[k + c] = -out[k + c]!;
  }
  return out;
}

function identity(): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
function translate(x: number, y: number, z: number): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

describe('glb', () => {
  it('reads the skin in skin order, parents through it, and rest TRS from TRS or a matrix', () => {
    expect(g.skin.names).toEqual(['base', 'mid', 'tip']);
    expect(Array.from(g.skin.parent)).toEqual([-1, 0, 1]);
    close(g.skin.restPos, [2, 3, 4, 0, 1, 0, 0, 0.5, 0], 1e-6);
    close(g.skin.restRot, [0, 0, 0, 1, 0, s, 0, s, 0, 0, 0, 1], 1e-6);
  });

  it('decodes meshopt quaternion and exponential filters back to the encoded values', () => {
    const packed = g.animations.find((a) => a.name === 'packed')!;
    const rot = packed.tracks.find((t) => t.path === 'rotation')!;
    expect(rot.joint).toBe(1);
    close(sameHemisphere(rot.values, [0, 0, 0, 1, 0, s, 0, s, 0, 1, 0, 0]), [0, 0, 0, 1, 0, s, 0, s, 0, 1, 0, 0], 1e-3);
    const move = packed.tracks.find((t) => t.path === 'translation')!;
    expect(move.joint).toBe(0);
    close(move.values, [0, 1, 0, 0.25, 1, -2, 1.5, 0.125, 3], 1e-4);
  });

  it('applies sparse values over zeros and keeps CUBICSPLINE tangents in glTF order', () => {
    const kinds = g.animations.find((a) => a.name === 'kinds')!;
    const step = kinds.tracks.find((t) => t.interp === 'STEP')!;
    close(step.values, [0, 0, 0, 7, 8, 9, 0, 0, 0], 1e-6);
    const cubic = kinds.tracks.find((t) => t.interp === 'CUBICSPLINE')!;
    expect(cubic.values.length).toBe(2 * 3 * 3);
    close(cubic.values.subarray(3, 6), [1, 2, 3], 1e-6);
  });

  it('maps normalized int16 rotations onto [-1, 1]', () => {
    const kinds = g.animations.find((a) => a.name === 'kinds')!;
    close(kinds.tracks.find((t) => t.path === 'rotation')!.values, [0, 0, 0, 1, 0, 0, s, s], 1e-4);
  });

  it('reads scale channels, leaves out one that holds 1, and drops an off-skin node with a warning', () => {
    expect(g.animations.find((a) => a.name === 'packed')!.tracks.map((t) => t.path)).toEqual(['rotation', 'translation']);
    const scale = g.animations.find((a) => a.name === 'kinds')!.tracks.filter((t) => t.path === 'scale');
    expect(scale.map((t) => [t.joint, Array.from(t.values)])).toEqual([[1, [1, 1, 1, 0, 0, 0]], [2, [1, 1, 1, 1, 2, 1]]]);
    expect(glbWarnings).toEqual([{ kind: 'droppedChannel', node: 'prop', why: 'notInSkin', clips: ['packed'] }]);
  });

  it('gives each joint the vertices it carries over half of, in its bind space, read through a strided view', () => {
    // vertex 2 is split 127/127/1, so no joint carries it
    close(g.skin.carried[2]!, [0, 0, 0, 1, 0.5, 0], 1e-6);
    expect(g.skin.carried[0]!.length).toBe(0);
    expect(g.skin.carried[1]!.length).toBe(0);
  });

  it('refuses a file that is not one skinned character', async () => {
    const none = new GlbWriter();
    none.doc.nodes.push({ name: 'a' });
    const two = new GlbWriter();
    two.doc.nodes.push({ name: 'a' }, { name: 'b' });
    two.doc.skins.push({ joints: [0] }, { joints: [1] });
    const garbage = new Uint8Array(32).buffer;
    for (const [bytes, why] of [[none.glb(), 'no skin'], [two.glb(), '2 skins'], [garbage, 'magic']] as const) {
      const r = await readGlb(bytes);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors).toEqual([{ kind: 'badGlb', why: expect.stringContaining(why) }]);
    }
  });
});
