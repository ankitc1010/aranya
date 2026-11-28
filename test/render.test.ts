import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import lights from '../src/look/lights.json';
import { atlasCell, filmClass, filmLook, jawWeight } from '../src/render/film';
import { characterBytes, countGpu, framebufferBytes, morphTextureBytes, shadowMapBytes, textureBytes } from '../src/render/gpu';
import { withSidecarRules } from '../src/render/standin';
import { parseCharacter } from '../src/sim/character';
import { lerpPose, lerpYaw, snapToTexel } from '../src/render/interp';
import { ambientDark, fogAmount, parseFilmLight } from '../src/render/toon';
import { createPose } from '../src/sim/pose';

describe('film light', () => {
  const morning = parseFilmLight(lights, 'morning');

  it('reads the morning entry with the film thresholds', () => {
    expect(morning.edge).toBe(0.47);
    expect(morning.soft).toBe(0.03);
    expect(morning.ink).toBe(3.2);
    expect(morning.fog).toEqual([0.0026, 70, 0.004, 0]);
  });

  it('turns the film world half a revolution so the key stays on the viewer side', () => {
    expect(morning.key).toEqual([0.45, 0.72, -0.38]);
    expect(morning.rim[2]).toBeGreaterThan(0);
  });

  it('names the key and the field when the file is wrong', () => {
    expect(() => parseFilmLight({}, 'morning')).toThrow(/morning/);
    expect(() => parseFilmLight({ morning: { light: { ...lights.morning.light, edge: 'x' } } }, 'morning')).toThrow(/morning\.light\.edge/);
  });

  it('fogs nothing up close and most of the far trees', () => {
    expect(fogAmount(morning, 2)).toBe(0);
    expect(fogAmount(morning, 10)).toBeLessThan(fogAmount(morning, 30));
    expect(fogAmount(morning, 30)).toBeGreaterThan(0.3);
    expect(fogAmount(morning, 60)).toBeLessThan(1);
  });

  it('keeps a shadow side the key can be told apart from, not black', () => {
    const d = ambientDark(morning);
    expect(Math.max(...d)).toBeGreaterThan(0.3);
    expect(Math.max(...d)).toBeLessThanOrEqual(1);
  });
});

describe('gpu bytes', () => {
  it('counts a full mip chain', () => {
    expect(textureBytes(1024, 1024, 4, false)).toBe(4 * 1024 * 1024);
    expect(textureBytes(4, 4, 4, true)).toBe((16 + 4 + 1) * 4);
    expect(textureBytes(8, 2, 1, true)).toBe(16 + 4 + 2 + 1);
  });

  it('counts a shared buffer once and an interleaved one through its data', () => {
    const shared = { array: new Float32Array(30) };
    const geo = { index: { array: new Uint32Array(6) }, attributes: { position: shared, normal: shared }, morphAttributes: {} };
    const inter = { index: null, attributes: { a: { data: { array: new Float32Array(10) } } }, morphAttributes: { position: [{ array: new Float32Array(2) }] } };
    const mesh = { geometry: geo, instanceMatrix: { array: new Float32Array(32) } };
    const twin = { geometry: geo };
    expect(countGpu([mesh, twin, { geometry: inter }])).toEqual({ geometry: 120 + 24 + 128 + 40, textures: 0 });
  });

  it('counts each texture once, from materials, bones and extras', () => {
    const tex = { isTexture: true, image: { width: 4, height: 4, data: new Uint8Array(64) }, generateMipmaps: true };
    const bone = { image: { width: 4, height: 4, data: new Float32Array(64) }, generateMipmaps: false };
    const extra = { image: { width: 2, height: 2 }, generateMipmaps: false };
    const a = { material: { map: tex } };
    const b = { material: [{ map: tex }, { aoMap: tex }], skeleton: { boneTexture: bone } };
    expect(countGpu([a, b], [extra]).textures).toBe((16 + 4 + 1) * 4 + 256 + 16);
  });

  it('sizes the shadow map and a multisampled framebuffer', () => {
    expect(shadowMapBytes(1024)).toBe(4 * 1024 * 1024);
    expect(framebufferBytes(1000, 1000, 1)).toBe(8_000_000);
    expect(framebufferBytes(1000, 1000, 4)).toBe(36_000_000);
  });
});

describe('interpolation', () => {
  const turn = (deg: number): [number, number, number, number] => [0, Math.sin((deg * Math.PI) / 360), 0, Math.cos((deg * Math.PI) / 360)];

  it('blends every joint by the shortest arc, unit length', () => {
    const a = createPose(2), b = createPose(2), out = createPose(2);
    a.rot.set(turn(10), 0);
    b.rot.set(turn(50).map((v) => -v), 0);
    a.pos.set([0, 1, 0, 0, 0, 0]);
    b.pos.set([0, 3, 0, 0, 0, 0]);
    lerpPose(a, b, 0.5, out);
    const q = [...out.rot.subarray(0, 4)];
    expect(Math.hypot(...q)).toBeCloseTo(1, 5);
    expect(2 * Math.atan2(Math.abs(q[1]!), Math.abs(q[3]!)) * (180 / Math.PI)).toBeCloseTo(30, 0);
    expect(out.pos[1]).toBeCloseTo(2, 6);
    expect([...out.rot.subarray(4, 8)]).toEqual([0, 0, 0, 1]);
  });

  it('turns a yaw the short way round the seam at pi', () => {
    expect(lerpYaw(3.0, -3.0, 0.5)).toBeCloseTo(3.0 + (2 * Math.PI - 6) / 2, 6);
    expect(lerpYaw(1, 2, 0)).toBe(1);
    expect(lerpYaw(1, 2, 1)).toBe(2);
  });

  it('snaps the shadow box to whole texels along the light axes and moves it less than a texel', () => {
    const key = [0.45, 0.72, -0.38] as const;
    const texel = 14 / 1024;
    const c = [3.337, 1.21, -8.73] as const;
    const s = snapToTexel(c, key, texel);
    expect(Math.hypot(s[0] - c[0], s[1] - c[1], s[2] - c[2])).toBeLessThan(texel * 1.5);
    const again = snapToTexel(s, key, texel);
    for (let i = 0; i < 3; i += 1) expect(again[i]).toBeCloseTo(s[i]!, 9);
    const nudged = snapToTexel([c[0] + texel * 0.01, c[1], c[2]], key, texel);
    const d = [nudged[0] - s[0], nudged[1] - s[1], nudged[2] - s[2]] as const;
    const cross = [d[1] * key[2] - d[2] * key[1], d[2] * key[0] - d[0] * key[2], d[0] * key[1] - d[1] * key[0]];
    expect(Math.hypot(...cross)).toBeLessThan(1e-9);
  });
});

describe('film look', () => {
  const root = join(import.meta.dirname, '..');
  const sidecar = JSON.parse(readFileSync(join(root, 'public', 'chars', 'rama.json'), 'utf8'));
  const load = async () => {
    const b = readFileSync(join(root, 'public', 'chars', 'rama.glb'));
    const parsed = await parseCharacter(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), sidecar, {});
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    return parsed.value.look;
  };

  it('decodes every class byte C1 writes back to its own class', () => {
    const bytes = Array.from({ length: 9 }, (_, k) => Math.round((k / 8) * 255));
    expect(bytes.map((b) => filmClass(b / 255))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('gives each of the twelve expressions its own cell of the 4x4 atlas, rows running down', () => {
    const cells: Record<string, number> = sidecar.face.cells;
    const rects = Object.values(cells).map((c) => atlasCell(c, [4, 4]));
    expect(rects).toHaveLength(12);
    expect(new Set(rects.map((r) => r.join())).size).toBe(12);
    expect(atlasCell(cells.shout!, [4, 4])).toEqual([0.75, 0.25, 0.25, 0.25]);
    expect(atlasCell(cells.bowed!, [4, 4])).toEqual([0.75, 0.5, 0.25, 0.25]);
    for (const [u, v, du, dv] of rects) expect(u + du <= 1 && v + dv <= 1).toBe(true);
  });

  it('opens the jaw by the sidecar mouth weight once the seam carries it, and keeps it shut until then', async () => {
    const look = await load();
    const today = filmLook(look);
    expect(today.face.jaw).toBeNull();
    expect(jawWeight(today.face, 'shout')).toBe(0);
    const face = filmLook(withSidecarRules(look, sidecar)).face;
    expect(face.jaw?.morph).toBe('jaw');
    expect(jawWeight(face, 'shout')).toBe(0.6);
    expect(jawWeight(face, 'surprise')).toBe(0.25);
    expect(jawWeight(face, 'neutral')).toBe(0);
    expect(jawWeight(face, 'not-an-expression')).toBe(0);
  });

  it('reads Ram as plain film material: no cut-out, burn or gild, unit emissive, and a string through the bow bones', async () => {
    const f = filmLook(withSidecarRules(await load(), sidecar));
    expect([f.cutout, f.burn, f.gild, f.emissiveScale]).toEqual([false, false, false, 1]);
    expect(f.string?.bones).toEqual(['bow_tip_upper', 'bow_nock', 'bow_tip_lower']);
    expect(f.string?.radiusM).toBeCloseTo(0.00316, 5);
    expect(f.face.flatAbove).toBe(0.93);
    expect(f.metresPerFilmUnit).toBeCloseTo(0.1129, 4);
  });
});

describe('hero gpu bytes', () => {
  it('sizes the morph texture as three packs it, wrapping at the largest texture side', () => {
    const g = (morph: Record<string, { array: Float32Array }[]>) => ({ index: null, attributes: { position: { array: new Float32Array(3), count: 12392 } }, morphAttributes: morph });
    const jaw = [{ array: new Float32Array(1) }];
    expect(morphTextureBytes(g({}), 16384)).toBe(0);
    expect(morphTextureBytes(g({ position: jaw }), 16384)).toBe(12392 * 16);
    expect(morphTextureBytes(g({ position: jaw }), 4096)).toBe(4096 * 4 * 16);
    expect(morphTextureBytes(g({ position: [...jaw, ...jaw], normal: [...jaw, ...jaw] }), 16384)).toBe(16384 * 2 * 16 * 2);
  });

  it('counts a hero whose ink hull shares his geometry and bones once: textures with mips, buffers, bones and morphs', () => {
    const tex = (side: number) => ({ isTexture: true, image: { width: side, height: side }, generateMipmaps: true });
    const textures = [tex(1024), tex(1024), tex(1024)];
    const bones = { image: { width: 16, height: 16, data: new Float32Array(16 * 16 * 4) }, generateMipmaps: false };
    const geometry = { index: { array: new Uint16Array(300) }, attributes: { position: { array: new Uint16Array(3 * 100), count: 100 } }, morphAttributes: { position: [{ array: new Float32Array(300) }] } };
    const body = { geometry, skeleton: { boneTexture: bones } };
    const ink = { geometry, skeleton: { boneTexture: bones } };
    const string = { geometry: { index: { array: new Uint16Array(24) }, attributes: { position: { array: new Float32Array(48), count: 16 } }, morphAttributes: {} } };
    const mip1024 = textureBytes(1024, 1024, 4, true);
    expect(characterBytes([body, ink, string], textures, geometry, 16384)).toBe(3 * mip1024 + 16 * 16 * 16 + 600 + 600 + 48 + 192 + 100 * 16);
  });
});
