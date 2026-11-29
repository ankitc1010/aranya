import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { poseBones } from '../../src/render/hero';
import { createPose } from '../../src/sim/pose';

/** A three-bone chain with a scaled parent, as a glTF rig loads: positions, rotations and scales off identity. */
function chain(autoUpdate: boolean): THREE.Bone[] {
  const bones = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()];
  bones[0]!.add(bones[1]!);
  bones[1]!.add(bones[2]!);
  bones[0]!.scale.setScalar(0.01);
  bones[0]!.updateMatrixWorld(true);
  for (const b of bones) b.matrixAutoUpdate = autoUpdate;
  return bones;
}

describe('poseBones', () => {
  it('leaves every bone where setting its position, quaternion and scale would', () => {
    const pose = createPose(3);
    const q = new THREE.Quaternion();
    [[0.3, -1.1, 0.4], [1.2, 0.2, -0.7], [-0.5, 0.9, 2.1]].forEach(([x, y, z], j) => {
      q.setFromEuler(new THREE.Euler(x, y, z)).toArray(pose.rot, j * 4);
      pose.pos.set([j * 0.4 - 0.2, 1 + j, -0.3 * j], j * 3);
      pose.scl.set([1, 1 + 0.1 * j, 1], j * 3);
    });

    const fields = chain(true);
    fields.forEach((b, j) => {
      b.position.fromArray(pose.pos, j * 3);
      b.quaternion.fromArray(pose.rot, j * 4);
      b.scale.fromArray(pose.scl, j * 3);
    });
    fields[0]!.updateMatrixWorld(true);

    const written = chain(false);
    poseBones(written, pose);
    written[0]!.updateMatrixWorld(true);

    written.forEach((b, j) => b.matrixWorld.elements.forEach((v, k) => expect(v).toBeCloseTo(fields[j]!.matrixWorld.elements[k]!, 12)));
  });

  it('reaches the bones from an unforced update of a parent that did not move', () => {
    const pose = createPose(3);
    pose.pos.set([0, 2, 0], 3);
    const bones = chain(false);
    const root = new THREE.Group();
    root.matrixAutoUpdate = false;
    root.add(bones[0]!);
    root.updateMatrixWorld(true);
    poseBones(bones, pose);
    root.updateMatrixWorld();
    expect(new THREE.Vector3().setFromMatrixPosition(bones[2]!.matrixWorld).y).toBe(2);
  });
});
