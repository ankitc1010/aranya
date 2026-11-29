import { describe, expect, it } from 'vitest';
import type { Placement } from '../../src/sim/stage';
import { adjust, clear, NO_ADJUST, occludersOf, segmentHits, standClear, unblock } from '../../src/story/occlusion';
import type { View } from '../../src/story/director';

const flat = () => 0;
const tree = (x: number, z: number): Placement => ({ kind: 'tree', at: [x, 0, z], yaw: 0, scale: 1, owner: null });

describe('occlusion', () => {
  // A speaker at the origin, his head at 1.6 m; the camera 5 m south of him, a tree halfway between.
  const head = [0, 1.6, 0] as const;
  const shot: View = { eye: [0, 1.65, -5], at: head, fov: 34 };

  it('a trunk between the camera and the speaker blocks the shot, and a swing round him clears it', () => {
    const occ = occludersOf([tree(0, -2.5)], [], flat);
    expect(clear(occ, shot.eye, [head])).toBe(false);
    const a = unblock(occ, shot, [head]);
    expect(a).not.toBe(NO_ADJUST);
    const moved = adjust(shot, a);
    expect(clear(occ, moved.eye, [head])).toBe(true);
    expect(Math.hypot(moved.eye[0] - head[0], moved.eye[2] - head[2])).toBeGreaterThan(1);
  });

  it('a clear shot is taken as written', () => {
    const occ = occludersOf([tree(4, -2.5)], [], flat);
    expect(unblock(occ, shot, [head])).toBe(NO_ADJUST);
  });

  it('a crown blocks a shot from above that clears the trunk, and a camera inside a hut is blocked', () => {
    const occ = occludersOf([tree(0.9, -2.5)], [], flat);
    const high: View = { eye: [0, 6.5, -6], at: head, fov: 40 };
    expect(clear(occ, [0, 1.65, -5], [head])).toBe(true);
    expect(clear(occ, high.eye, [head])).toBe(false);
    const hut = occludersOf([{ kind: 'hut', at: [0, 0, -5], yaw: 0, scale: 1, owner: null }], [], flat);
    expect(clear(hut, [0, 1.65, -5], [[3, 1.6, -12]])).toBe(false);
  });

  it('an arena block on raised ground stands where its collider does', () => {
    const occ = occludersOf([], [{ at: [0, 1, -2.5], size: [3, 2, 0.6], yaw: 0.3 }], () => 0.5);
    expect(clear(occ, shot.eye, [head])).toBe(false);
    expect(clear(occ, [0, 4.5, -5], [[0, 4.4, 0]])).toBe(true);
  });

  it('in a forest with no clear line, the eye never ends inside a crown or under the ground', () => {
    const forest = occludersOf(Array.from({ length: 80 }, (_, i) => tree(((i * 37) % 17) - 8, ((i * 53) % 19) - 12)), [], flat);
    const high: View = { eye: [2, 3.2, -3.6], at: head, fov: 40 };
    const eye = adjust(high, unblock(forest, high, [head, [1, 1.6, 0.5]], flat)).eye;
    expect(forest.some((o) => o.kind === 'sphere' && Math.hypot(eye[0] - o.c[0], eye[1] - o.c[1], eye[2] - o.c[2]) < o.r)).toBe(false);
    expect(eye[1]).toBeGreaterThanOrEqual(0.6);
  });

  it('a prop the subject stands in does not count against a shot of him', () => {
    const occ = occludersOf([{ kind: 'charred', at: [0.1, 0, 0.1], yaw: 0, scale: 0.4, owner: null }], [], flat);
    expect(clear(occ, shot.eye, [head])).toBe(true);
  });

  it('a figure sent into a trunk stands beside it instead', () => {
    const occ = occludersOf([tree(0, 0)], [], flat);
    const [x, z] = standClear(occ, 0.1, 0.05);
    expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(0.32 + 0.35 - 1e-9);
    expect(standClear(occ, 3, 3)).toEqual([3, 3]);
  });

  it('segments: a sphere, a short cylinder and a rotated box', () => {
    expect(segmentHits({ kind: 'sphere', c: [0, 0, 0], r: 1 }, [-2, 0, 0], [2, 0, 0])).toBe(true);
    expect(segmentHits({ kind: 'sphere', c: [0, 0, 0], r: 1 }, [-2, 1.5, 0], [2, 1.5, 0])).toBe(false);
    expect(segmentHits({ kind: 'cylinder', x: 0, z: 0, y0: 0, y1: 1, r: 0.5 }, [-2, 1.5, 0], [2, 1.5, 0])).toBe(false);
    expect(segmentHits({ kind: 'cylinder', x: 0, z: 0, y0: 0, y1: 1, r: 0.5 }, [-2, 2, 0], [2, 0, 0])).toBe(true);
    expect(segmentHits({ kind: 'box', c: [0, 0, 0], half: [2, 1, 0.1], yaw: Math.PI / 2 }, [-1, 0, 0], [1, 0, 0])).toBe(true);
    expect(segmentHits({ kind: 'box', c: [0, 0, 0], half: [2, 1, 0.1], yaw: Math.PI / 2 }, [-1, 0, 3], [1, 0, 3])).toBe(false);
  });
});
