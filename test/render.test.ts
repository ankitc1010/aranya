import { describe, expect, it } from 'vitest';
import lights from '../src/look/lights.json';
import { countGpu, framebufferBytes, shadowMapBytes, textureBytes } from '../src/render/gpu';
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
    expect(countGpu([mesh, twin, { geometry: inter }])).toEqual({ geometry: 120 + 24 + 128 + 40 + 8, textures: 0 });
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
