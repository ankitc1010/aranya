import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import lights from '../../src/look/lights.json';
import { createEncounterView } from '../../src/render/encounter';
import { parseFilmLight } from '../../src/render/toon';
import { defineArena } from '../../src/sim/combat/arena';

describe('arena blocks', () => {
  it('stand on the ground, at[1] above it, where world.ts puts their colliders', async () => {
    const scene = new THREE.Scene();
    const arena = defineArena({ blocks: [{ at: [5, 0.3, -4], size: [2, 1, 1], yaw: 0, art: 'wall' }] });
    await createEncounterView(scene, new Map(), arena, parseFilmLight(lights, 'morning'), (x, z) => 2 + 0.1 * x + 0.01 * z);
    const mesh = scene.children.find((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh)!;
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(0, m);
    const at = new THREE.Vector3().setFromMatrixPosition(m);
    expect([at.x, at.y, at.z]).toEqual([5, expect.closeTo(2 + 0.5 - 0.04 + 0.3, 6), -4]);
  });
});
