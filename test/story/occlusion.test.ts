import { describe, expect, it } from 'vitest';
import type { Placement } from '../../src/sim/stage';
import { adjust, clear, NO_ADJUST, occludersOf, segmentHits, unblock } from '../../src/story/occlusion';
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
    expect(a).not.toBeNull();
    expect(a).not.toBe(NO_ADJUST);
    const moved = adjust(shot, a!);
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

  it('segments: a sphere, a short cylinder and a rotated box', () => {
    expect(segmentHits({ kind: 'sphere', c: [0, 0, 0], r: 1 }, [-2, 0, 0], [2, 0, 0])).toBe(true);
    expect(segmentHits({ kind: 'sphere', c: [0, 0, 0], r: 1 }, [-2, 1.5, 0], [2, 1.5, 0])).toBe(false);
    expect(segmentHits({ kind: 'cylinder', x: 0, z: 0, y0: 0, y1: 1, r: 0.5 }, [-2, 1.5, 0], [2, 1.5, 0])).toBe(false);
    expect(segmentHits({ kind: 'cylinder', x: 0, z: 0, y0: 0, y1: 1, r: 0.5 }, [-2, 2, 0], [2, 0, 0])).toBe(true);
    expect(segmentHits({ kind: 'box', c: [0, 0, 0], half: [2, 1, 0.1], yaw: Math.PI / 2 }, [-1, 0, 0], [1, 0, 0])).toBe(true);
    expect(segmentHits({ kind: 'box', c: [0, 0, 0], half: [2, 1, 0.1], yaw: Math.PI / 2 }, [-1, 0, 3], [1, 0, 3])).toBe(false);
  });
});
