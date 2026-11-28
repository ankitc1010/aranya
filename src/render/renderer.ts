import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import lights from '../look/lights.json';
import type { Character } from '../sim/character';
import type { Frame } from '../sim/game';
import type { Cue, PropPose } from '../sim/mechanic';
import { createPose } from '../sim/pose';
import { seeded, type Heightfield, type Placement, type StageDef } from '../sim/stage';
import { countGpu, framebufferBytes, shadowMapBytes, type ObjectLike, type TextureLike } from './gpu';
import { groundGeometry, groundTexture } from './ground';
import { lerpPose, lerpVec3, lerpYaw, snapToTexel } from './interp';
import { buildPropArt } from './props';
import { createSky, updateSky } from './sky';
import { inkHull, parseFilmLight, patchToon, toonMaterial, toonShared, updateToonView, type FilmLight } from './toon';

/**
 * The only three.js in the game, with toon.ts. It draws what the simulation produced and decides nothing: the pose,
 * the camera and every prop's pose arrive in `Frame`s. Skinning is the one animation feature it uses, which is why
 * the engine bakeoff can replace this folder without touching src/sim.
 *
 * The hero: GLTFLoader parses the same .glb bytes the simulation read. Its skeleton's bones are the skin's joints in
 * skin order, the order `Joint` indexes; at load it checks the names match `character.rig.names` one by one and
 * refuses to start if they do not.
 */
export interface Renderer {
  /** Draws between the last two ticks; `alpha` is where the wall clock sits between them. */
  draw(frames: { readonly prev: Frame; readonly cur: Frame }, alpha: number, cues: readonly Cue[]): void;
  /** The game view's size in CSS px. The canvas renders at min(devicePixelRatio, 2). */
  resize(width: number, height: number): void;
  stats(): RenderStats;
}

export interface RenderStats {
  readonly drawCalls: number;
  readonly triangles: number;
  /** Textures (with mips) plus geometry buffers we uploaded, in bytes: the browser does not report GPU memory. */
  readonly gpuBytes: number;
}

/** Shadow map side in texels, and the half-width in metres of the box around the hero it covers. */
export const SHADOW = { size: 1024, half: 7, distance: 30 } as const;
const GROUND_TEXELS = 1024;
const FLASH_MS = 150;

interface Slot {
  readonly mesh: THREE.InstancedMesh;
  readonly index: number;
  readonly placement: Placement;
}

/** Writes the matrix for a placement, optionally posed by a mechanic: lean about x and z about its base, and a lift. */
function placementMatrix(p: Placement, tilt: readonly [number, number], lift: number, out: THREE.Matrix4): THREE.Matrix4 {
  const qy = new THREE.Quaternion().setFromAxisAngle(AXIS_Y, p.yaw);
  const q = tilt[0] === 0 && tilt[1] === 0 ? qy : new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt[0], 0, tilt[1], 'XYZ')).multiply(qy);
  return out.compose(new THREE.Vector3(p.at[0], p.at[1] + lift, p.at[2]), q, new THREE.Vector3(p.scale, p.scale, p.scale));
}

const AXIS_Y = new THREE.Vector3(0, 1, 0);

interface HeroRig {
  readonly root: THREE.Group;
  readonly bones: readonly THREE.Bone[];
}

async function loadHero(glb: ArrayBuffer, character: Character, light: FilmLight, scene: THREE.Scene, textures: Set<TextureLike>): Promise<HeroRig> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(glb.slice(0), '');
  let skinned: THREE.SkinnedMesh | undefined;
  gltf.scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && !skinned) skinned = o as THREE.SkinnedMesh;
  });
  if (!skinned) throw new Error('hero glb has no skinned mesh');
  const mesh = skinned;
  const bones = mesh.skeleton.bones;
  const names = character.rig.names;
  if (bones.length !== names.length) throw new Error(`hero skeleton has ${bones.length} bones, the character's rig ${names.length}`);
  for (let i = 0; i < names.length; i += 1) {
    if (bones[i]!.name !== names[i]) throw new Error(`hero bone ${i} is "${bones[i]!.name}" in the glb but "${names[i]}" in the rig`);
  }

  const src = mesh.material as THREE.MeshStandardMaterial;
  const base = src.map;
  const shade = src.aoMap;
  if (base) base.colorSpace = THREE.SRGBColorSpace;
  if (shade) shade.colorSpace = THREE.SRGBColorSpace;
  for (const t of [base, shade]) if (t) { t.anisotropy = 4; textures.add(t); }
  const palette = character.look.palette[src.name];
  const finite = (c: readonly number[] | undefined): c is readonly [number, number, number] => !!c && c.length === 3 && c.every(Number.isFinite);
  const flat = !base
    ? {
        base: finite(palette?.base) ? palette.base : ([src.color.r, src.color.g, src.color.b] as const),
        shade: finite(palette?.shade) ? palette.shade : ([src.color.r * 0.5, src.color.g * 0.55, src.color.b * 0.75] as const),
      }
    : {};
  const toon = toonMaterial(light, base ? { map: base, ...(shade ? { shadeMap: shade } : {}) } : flat);
  src.dispose();
  mesh.material = toon;
  mesh.geometry.morphAttributes = {};
  mesh.updateMorphTargets();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const hull = inkHull(mesh, light);
  mesh.parent!.add(hull);

  const root = new THREE.Group();
  root.add(gltf.scene);
  scene.add(root);
  return { root, bones };
}

/** One draw per prop kind: instanced, with a welded ink hull beside it where the kind is inked. */
function buildProps(world: { readonly placements: readonly Placement[] }, light: FilmLight, scene: THREE.Scene, casters: ReadonlySet<string>): { slots: Map<number, Slot>; meshes: THREE.Object3D[] } {
  const art = buildPropArt();
  const shared = toonShared(light);
  const slots = new Map<number, Slot>();
  const meshes: THREE.Object3D[] = [];
  const rng = seeded(99);
  for (const kind of Object.keys(art) as (keyof typeof art)[]) {
    const mine = world.placements.map((p, index) => ({ p, index })).filter((e) => e.p.kind === kind);
    if (mine.length === 0) continue;
    const a = art[kind];
    const isGrass = kind === 'grass';
    const mat = toonMaterial(light, { vertexColors: true, rim: !isGrass, shadeTint: isGrass ? [0.62, 0.66, 0.78] : [0.5, 0.56, 0.74] });
    if (isGrass) {
      mat.side = THREE.DoubleSide;
      patchToon(mat, light, { vertexColors: true, rim: false, shadeTint: [0.62, 0.66, 0.78] }, {
        key: 'grass',
        uniforms: { uTime: shared.time, uFar: { value: a.far } },
        vertex: (v) =>
          v
            .replace('void main() {', 'uniform float uTime, uFar;\nvoid main() {')
            .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              vec3 iw = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
              float gh = transformed.y;
              float ph = uTime * 1.6 + iw.x * 0.45 + iw.z * 0.37;
              transformed.x += (sin(ph) * 0.6 + sin(ph * 2.3 + 1.7) * 0.25) * gh * gh * 0.35;
              transformed.z += cos(ph * 0.9 + 0.5) * gh * gh * 0.2;
              transformed *= 1.0 - smoothstep(uFar * 0.7, uFar, distance(iw, cameraPosition));`,
            ),
      });
    }
    const mesh = new THREE.InstancedMesh(a.geometry, mat, mine.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    mine.forEach(({ p, index }, i) => {
      mesh.setMatrixAt(i, placementMatrix(p, [0, 0], 0, m));
      const t = a.tints[Math.floor(rng() * a.tints.length)]!;
      const v = 0.92 + rng() * 0.16;
      mesh.setColorAt(i, c.setRGB(t[0] * v, t[1] * v, t[2] * v, THREE.LinearSRGBColorSpace));
      slots.set(index, { mesh, index: i, placement: p });
    });
    mesh.frustumCulled = false;
    mesh.castShadow = casters.has(kind);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    meshes.push(mesh);
    if (a.ink) {
      const hull = inkHull(mesh, light);
      scene.add(hull);
      meshes.push(hull);
    }
  }
  return { slots, meshes };
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  stage: StageDef,
  world: { readonly ground: Heightfield; readonly placements: readonly Placement[] },
  hero: { readonly glb: ArrayBuffer; readonly character: Character },
): Promise<Renderer> {
  const light = parseFilmLight(lights, stage.light);
  const shared = toonShared(light);
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: false, powerPreference: 'high-performance' });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  gl.setPixelRatio(dpr);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFShadowMap;
  gl.setClearColor(new THREE.Color().setRGB(light.fogCol[0], light.fogCol[1], light.fogCol[2], THREE.LinearSRGBColorSpace));

  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const extraTextures = new Set<TextureLike>();

  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW.size, SHADOW.size);
  Object.assign(sun.shadow.camera, { left: -SHADOW.half, right: SHADOW.half, top: SHADOW.half, bottom: -SHADOW.half, near: 1, far: SHADOW.distance * 2 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const groundMap = groundTexture(stage, GROUND_TEXELS);
  extraTextures.add(groundMap);
  const ground = new THREE.Mesh(groundGeometry(world.ground, 2), toonMaterial(light, { map: groundMap, rim: false, shadeTint: [0.55, 0.62, 0.82] }));
  ground.receiveShadow = true;
  ground.matrixAutoUpdate = false;
  ground.frustumCulled = false;
  scene.add(ground);

  const props = buildProps(world, light, scene, new Set(['tree', 'rock', 'post']));
  const sky = createSky(light);
  scene.add(sky);

  const flash = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uCol: { value: new THREE.Vector3(...light.keyCol) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uCol; varying vec2 vUv;
        void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p); float a = atan(p.y, p.x);
          float star = smoothstep(1.0, 0.0, r * (1.0 + 0.55 * abs(sin(a * 4.0)))); gl_FragColor = vec4(uCol * 2.0 * star * star, 1.0); }`,
    }),
  );
  flash.visible = false;
  flash.renderOrder = 1001;
  flash.frustumCulled = false;
  scene.add(flash);

  const heroRig = await loadHero(hero.glb, hero.character, light, scene, extraTextures);
  const joints = heroRig.bones.length;
  const pose = createPose(joints);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 160);
  let fovY = -1;
  const shakes: { amp: number; start: number; ms: number }[] = [];
  let flashAt = -Infinity;
  const posed = new Set<number>();
  const m4 = new THREE.Matrix4();
  const eye: [number, number, number] = [0, 0, 0];
  const target: [number, number, number] = [0, 0, 0];
  const hp: [number, number, number] = [0, 0, 0];
  const noPose: PropPose = { tilt: [0, 0], lift: 0 };

  scene.updateMatrixWorld(true);

  const poseProps = (frames: { readonly prev: Frame; readonly cur: Frame }, alpha: number): void => {
    const now = new Set<number>();
    for (const [index, b] of frames.cur.props) {
      const slot = props.slots.get(index);
      if (!slot) continue;
      const a = frames.prev.props.get(index) ?? noPose;
      const tilt: [number, number] = [a.tilt[0] + (b.tilt[0] - a.tilt[0]) * alpha, a.tilt[1] + (b.tilt[1] - a.tilt[1]) * alpha];
      slot.mesh.setMatrixAt(slot.index, placementMatrix(slot.placement, tilt, a.lift + (b.lift - a.lift) * alpha, m4));
      slot.mesh.instanceMatrix.needsUpdate = true;
      now.add(index);
    }
    for (const index of posed) {
      if (now.has(index)) continue;
      const slot = props.slots.get(index)!;
      slot.mesh.setMatrixAt(slot.index, placementMatrix(slot.placement, [0, 0], 0, m4));
      slot.mesh.instanceMatrix.needsUpdate = true;
    }
    posed.clear();
    for (const i of now) posed.add(i);
  };

  const r: Renderer = {
    draw(frames, alpha, cues) {
      const now = performance.now();
      shared.time.value = now / 1000;
      for (const c of cues) {
        if (c.kind === 'shake') shakes.push({ amp: c.amp, start: now, ms: c.ms });
        else if (c.kind === 'flash') {
          flash.position.set(c.at[0], c.at[1], c.at[2]);
          flashAt = now;
        }
      }

      const { prev, cur } = frames;
      lerpPose(prev.hero.pose, cur.hero.pose, alpha, pose);
      const s0 = prev.hero.pose.scl, s1 = cur.hero.pose.scl;
      for (let j = 0; j < joints; j += 1) {
        const b = heroRig.bones[j]!;
        b.quaternion.set(pose.rot[j * 4]!, pose.rot[j * 4 + 1]!, pose.rot[j * 4 + 2]!, pose.rot[j * 4 + 3]!);
        b.position.set(pose.pos[j * 3]!, pose.pos[j * 3 + 1]!, pose.pos[j * 3 + 2]!);
        // A gear bone at scale 0 is a hidden prop: its vertices collapse onto the bone.
        const k = j * 3;
        b.scale.set(s0[k]! + (s1[k]! - s0[k]!) * alpha, s0[k + 1]! + (s1[k + 1]! - s0[k + 1]!) * alpha, s0[k + 2]! + (s1[k + 2]! - s0[k + 2]!) * alpha);
      }
      lerpVec3(prev.hero.pos, cur.hero.pos, alpha, hp);
      heroRig.root.position.set(hp[0], hp[1], hp[2]);
      heroRig.root.rotation.y = lerpYaw(prev.hero.yaw, cur.hero.yaw, alpha);
      heroRig.root.updateMatrix();
      heroRig.root.updateMatrixWorld(true);

      poseProps(frames, alpha);

      lerpVec3(prev.camera.eye, cur.camera.eye, alpha, eye);
      lerpVec3(prev.camera.target, cur.camera.target, alpha, target);
      const fov = (cur.camera.fovY * 180) / Math.PI;
      if (fov !== fovY) {
        fovY = fov;
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.position.set(eye[0], eye[1], eye[2]);
      camera.lookAt(target[0], target[1], target[2]);
      for (let i = shakes.length - 1; i >= 0; i -= 1) {
        const s = shakes[i]!;
        const k = 1 - (now - s.start) / s.ms;
        if (k <= 0) {
          shakes.splice(i, 1);
          continue;
        }
        const t = now / 1000;
        camera.position.addScaledVector(AXIS_X.set(1, 0, 0).applyQuaternion(camera.quaternion), s.amp * k * k * Math.sin(t * 83.1));
        camera.position.addScaledVector(AXIS_X.set(0, 1, 0).applyQuaternion(camera.quaternion), s.amp * k * k * Math.sin(t * 97.7 + 1.3));
      }
      camera.updateMatrixWorld();
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

      const k = (now - flashAt) / FLASH_MS;
      flash.visible = k >= 0 && k < 1;
      if (flash.visible) {
        flash.quaternion.copy(camera.quaternion);
        flash.scale.setScalar(0.9 * (1 - k));
        flash.updateMatrix();
        flash.matrixWorld.copy(flash.matrix);
      }

      const centre = snapToTexel([hp[0], hp[1] + 0.9, hp[2]], light.key, (SHADOW.half * 2) / SHADOW.size);
      sun.target.position.set(centre[0], centre[1], centre[2]);
      sun.position.set(centre[0] + light.key[0] * SHADOW.distance, centre[1] + light.key[1] * SHADOW.distance, centre[2] + light.key[2] * SHADOW.distance);
      sun.target.updateMatrixWorld();
      sun.updateMatrixWorld();

      updateToonView(light, camera);
      updateSky(sky, camera);
      gl.render(scene, camera);
    },

    resize(width, height) {
      gl.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const buf = gl.getDrawingBufferSize(new THREE.Vector2());
      shared.res.value.copy(buf);
    },

    stats() {
      const objects: ObjectLike[] = [];
      scene.traverse((o) => objects.push(o as unknown as ObjectLike));
      const count = countGpu(objects, extraTextures);
      const buf = gl.getDrawingBufferSize(new THREE.Vector2());
      const samples = gl.getContext().getContextAttributes()?.antialias ? 4 : 1;
      return {
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        gpuBytes: count.geometry + count.textures + shadowMapBytes(SHADOW.size) + framebufferBytes(buf.x, buf.y, samples),
      };
    },
  };
  return r;
}

const AXIS_X = new THREE.Vector3();
