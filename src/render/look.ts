import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Character } from '../sim/character';
import type { Frame } from '../sim/game';
import { createPose, type Pose } from '../sim/pose';
import { placeProps, sampleGround } from '../sim/stage';
import stage from '../stages/01-clearing';
import { createRenderer, type Renderer } from './renderer';

/**
 * Dev-only harness: the clearing and the hero without the game. The hero stands at the spawn in his rest pose and
 * turns slowly, with a camera close behind and a little above him. `?still=<radians>` freezes the turn for
 * screenshots, `?game` sizes the canvas to the game's centre 60%, `?manual` leaves the drawing to the caller. Reads public/chars/rama.glb, which belongs to the seam worker and is never committed here.
 */
async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const glb = await (await fetch('chars/rama.glb')).arrayBuffer();

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(glb.slice(0), '');
  let skinned: THREE.SkinnedMesh | undefined;
  gltf.scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh;
  });
  const bones = skinned!.skeleton.bones;
  const rest = createPose(bones.length);
  bones.forEach((b, j) => {
    rest.rot.set([b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], j * 4);
    rest.pos.set([b.position.x, b.position.y, b.position.z], j * 3);
  });
  const names = bones.map((b) => b.name);
  if (params.has('badnames')) names[3] = 'not_a_bone';
  const character = { rig: { names }, look: { palette: {} } } as unknown as Character;
  if (params.has('game')) Object.assign(canvas.style, { width: '60vw', margin: '0 auto' });

  const ground = sampleGround(stage);
  const placements = placeProps(stage, ground);
  const renderer: Renderer = await createRenderer(canvas, stage, { ground, placements }, { glb, character });

  const resize = () => renderer.resize(canvas.clientWidth, canvas.clientHeight);
  window.addEventListener('resize', resize);
  resize();

  const [sx, sz] = stage.spawn.at;
  const at: [number, number, number] = [sx, ground.heights[Math.floor(ground.res / 2) * ground.res + Math.floor(ground.res / 2)]!, sz];
  const pose: Pose = rest;
  const frame = (yaw: number): Frame => {
    const height = 1.82;
    const pivot = [at[0], at[1] + 0.82 * height, at[2]] as const;
    const pitch = -0.17, arm = 3.1;
    const dir = [0, Math.sin(pitch), Math.cos(pitch)] as const;
    return {
      tick: 0,
      hero: { pos: at, yaw, pose, invulnerable: false, action: 'move', vel: [0, 0, 0], face: 'neutral' },
      camera: {
        eye: [pivot[0] - dir[0] * arm, pivot[1] - dir[1] * arm, pivot[2] - dir[2] * arm],
        target: [pivot[0], pivot[1] + 0.35, pivot[2]],
        fovY: 0.96,
      },
      props: new Map(),
      cues: [],
    };
  };

  const still = params.get('still');
  const spin = () => (still === null ? performance.now() / 4000 : Number(still));
  const draw = (): void => {
    const f = frame(spin());
    renderer.draw({ prev: f, cur: f }, 1, []);
  };
  const w = window as unknown as Record<string, unknown>;
  w.__look = { draw, stats: () => renderer.stats(), frame, renderer, placements };
  w.__ready = true;
  if (params.has('manual')) return;
  const loop = (): void => {
    draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

main().catch((e: unknown) => {
  document.body.append(String(e instanceof Error ? e.stack : e));
  throw e;
});
