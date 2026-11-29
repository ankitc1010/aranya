import * as THREE from 'three';
import lights from '../look/lights.json';
import type { Character } from '../sim/character';
import type { CombatCue, WorldFrame } from '../sim/combat/world';
import type { Cue, PropPose } from '../sim/mechanic';
import { createPose, type Pose } from '../sim/pose';
import { heightAt, seeded, type Heightfield, type Placement, type StageDef } from '../sim/stage';
import { filmLook } from './film';
import { countGpu, framebufferBytes, morphTextureBytes, shadowMapBytes, type GeometryLike, type ObjectLike, type TextureLike } from './gpu';
import { groundGeometry, groundTexture } from './ground';
import { loadHero, type HeroView } from './hero';
import { createArrowView } from './arrows';
import { createBladeView } from './blade';
import { createTrueSight } from './panchavati';
import { createEncounterView } from './encounter';
import { lerpPose, lerpVec3, lerpYaw, snapToTexel } from './interp';
import { buildPropArt } from './props';
import { STORY_CASTERS } from './chase-art';
import { createScaleControl } from './resolution';
import { createSky, updateSky } from './sky';
import { inkHull, parseFilmLight, patchToon, toonMaterial, toonShared, updateToonView, type FilmLight } from './toon';

/**
 * The only three.js in the game, with toon.ts. It draws what the simulation produced and decides nothing: the pose,
 * the camera and every prop's pose arrive in `Frame`s. Skinning is the one animation feature it uses, which is why
 * the engine bakeoff can replace this folder without touching src/sim.
 *
 * The hero (hero.ts): GLTFLoader parses the same .glb bytes the simulation read. Its skeleton's bones are the skin's
 * joints in skin order, the order `Joint` indexes; at load it checks the names match `character.rig.names` one by one
 * and refuses to start if they do not. It is shaded as the film shades it (toon.ts `filmMaterials`), and shows the
 * expression `Frame.hero.face` names.
 */
export interface Renderer {
  /** Draws between the last two ticks; `alpha` is where the wall clock sits between them. */
  draw(frames: { readonly prev: WorldFrame; readonly cur: WorldFrame }, alpha: number, cues: readonly (Cue | CombatCue)[], shadowAt?: readonly [number, number, number]): void;
  /** The game view's size in CSS px. The canvas renders at min(devicePixelRatio, MAX_DPR), times the dynamic scale. */
  resize(width: number, height: number): void;
  /** Off (the default) draws every frame at the full pixel ratio; on lets late frames lower it (resolution.ts). */
  setDynamicResolution(on: boolean): void;
  stats(): RenderStats;
  /** The story's actors and effects join this scene (S2's src/render/story-cast.ts). */
  readonly scene: THREE.Scene;
}

export interface RenderStats {
  readonly drawCalls: number;
  readonly triangles: number;
  /** Textures (with mips) plus geometry buffers we uploaded, in bytes: the browser does not report GPU memory. */
  readonly gpuBytes: number;
  /** The hero's own share of `gpuBytes`: his textures, geometry, morph and bone textures and bow string. */
  readonly heroBytes: number;
  /** The dynamic resolution's scale on the pixel ratio: 1 is full sharpness. */
  readonly scale: number;
}

/**
 * Shadow map side in texels, and the half-width in metres of the box around the hero it covers. The box re-centres on
 * him once he is `recentre` metres from its centre, so the world's shadows are redrawn a few times a second while he
 * runs instead of every frame.
 */
export const SHADOW = { size: 2048, half: 7, distance: 30, recentre: 1 } as const;
/** The sharpest pixel ratio drawn: a high-end phone's full 3x. Dynamic resolution steps down from it while frames run late. */
const MAX_DPR = 3;
const GROUND_TEXELS = 1024;
const FLASH_MS = 150;
const CHEST = 1.3;
/** The eye this close to Ram's chest would frame through him: the kill cam's rides pass him at the bow, any mode's never should. */
const KILLCAM_INSIDE = 1.5;
const EYE_INSIDE = 0.6;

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
  demons: ReadonlyMap<string, { readonly glb: ArrayBuffer; readonly character: Character }> = new Map(),
  /** The stage's other heroes, by file: each brother is drawn as a hero, as the first is. */
  brothers: ReadonlyMap<string, { readonly glb: ArrayBuffer; readonly character: Character }> = new Map(),
): Promise<Renderer> {
  const light = parseFilmLight(lights, stage.light);
  const shared = toonShared(light);
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: false, powerPreference: 'high-performance' });
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  gl.setPixelRatio(dpr);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFShadowMap;
  gl.setClearColor(new THREE.Color().setRGB(light.fogCol[0], light.fogCol[1], light.fogCol[2], THREE.LinearSRGBColorSpace));

  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const extraTextures = new Set<TextureLike>();

  const sun = createSun();
  scene.add(sun, sun.target);

  const groundMap = groundTexture(stage, GROUND_TEXELS);
  extraTextures.add(groundMap);
  const ground = new THREE.Mesh(groundGeometry(world.ground, 2), toonMaterial(light, { map: groundMap, rim: false, shadeTint: [0.55, 0.62, 0.82] }));
  ground.receiveShadow = true;
  ground.matrixAutoUpdate = false;
  ground.frustumCulled = false;
  scene.add(ground);

  const props = buildProps(world, light, scene, new Set(['tree', 'rock', 'post', ...STORY_CASTERS]));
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

  const heroView = await loadHero(hero.glb, hero.character, filmLook(hero.character.look), light);
  /** Every brother's view by his file, each with its own pose buffer. */
  const heroViews = new Map<string, { view: HeroView; pose: Pose }>([[stage.heroes[0].file, { view: heroView, pose: createPose(hero.character.rig.names.length) }]]);
  for (const [file, b] of brothers) heroViews.set(file, { view: await loadHero(b.glb, b.character, filmLook(b.character.look), light), pose: createPose(b.character.rig.names.length) });
  // Every other actor, their projectiles and the arena's blocks, under the hero's film light: F1's view, on any stage
  // with an encounter, an arena or a mechanic's actors (a gym's targets).
  const others = stage.encounter !== undefined || stage.arena !== undefined || stage.mechanics.some((m) => (m.actors?.length ?? 0) > 0);
  const encounter = others ? await createEncounterView(scene, demons, stage.arena ?? null, light, (x, z) => heightAt(world.ground, x, z)) : null;
  for (const { view } of heroViews.values()) {
    scene.add(view.root);
    for (const t of view.textures) extraTextures.add(t);
  }
  const arrows = createArrowView(scene, (actor, role) => encounter?.bone(actor, role) ?? null);
  const blade = createBladeView(scene);
  const trueSight = createTrueSight(scene);
  let sightAt = performance.now();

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

  /** Poses the props a mechanic moves this frame, and puts back those it let go; true when any matrix changed. */
  const poseProps = (frames: { readonly prev: WorldFrame; readonly cur: WorldFrame }, alpha: number): boolean => {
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
    const changed = now.size > 0 || posed.size > 0;
    posed.clear();
    for (const i of now) posed.add(i);
    return changed;
  };
  const shadows = createShadowLayers(gl, sun, scene);
  const box: [number, number, number] = [Infinity, 0, 0];

  const control = createScaleControl();
  let dynamic = false;
  let scale = 1;
  let lastDraw = -1;
  const size = { w: 1, h: 1 };
  const applySize = () => {
    gl.setDrawingBufferSize(size.w, size.h, dpr * scale);
    shared.res.value.copy(gl.getDrawingBufferSize(new THREE.Vector2()));
  };

  const r: Renderer = {
    scene,
    draw(frames, alpha, cues, shadowAt) {
      const now = performance.now();
      if (dynamic && lastDraw >= 0) {
        const next = control.frame(now - lastDraw);
        if (next !== scale) {
          scale = next;
          applySize();
        }
      }
      lastDraw = now;
      shared.time.value = now / 1000;
      for (const c of cues) {
        if (c.kind === 'shake') shakes.push({ amp: c.amp, start: now, ms: c.ms });
        else if (c.kind === 'flash') {
          flash.position.set(c.at[0], c.at[1], c.at[2]);
          flashAt = now;
        }
      }

      const { prev, cur } = frames;
      let led: HeroView | null = null;
      for (const [file, h] of heroViews) {
        const b = cur.actors.find((x) => x.file === file && x.faction === 'ayodhya');
        h.view.root.visible = b !== undefined;
        if (b === undefined) continue;
        const a = prev.actors.find((x) => x.id === b.id) ?? b;
        lerpPose(a.pose, b.pose, alpha, h.pose);
        h.view.setPose(h.pose);
        h.view.setFace(b.face);
        lerpVec3(a.pos, b.pos, alpha, VIEW_AT);
        h.view.root.position.set(VIEW_AT[0], VIEW_AT[1], VIEW_AT[2]);
        h.view.root.rotation.y = lerpYaw(a.yaw, b.yaw, alpha);
        h.view.root.updateMatrix();
        h.view.root.updateMatrixWorld(true);
        if (b.id === cur.hero) {
          led = h.view;
          hp[0] = VIEW_AT[0];
          hp[1] = VIEW_AT[1];
          hp[2] = VIEW_AT[2];
        }
      }

      const propsMoved = poseProps(frames, alpha);
      encounter?.draw(prev, cur, alpha);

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
      const chest = Math.hypot(camera.position.x - hp[0], camera.position.y - (hp[1] + CHEST), camera.position.z - hp[2]);
      if (led !== null) led.root.visible = !(chest < EYE_INSIDE || (cur.focus.mode === 'killcam' && chest < KILLCAM_INSIDE));
      for (const { view } of heroViews.values()) if (view.root.visible) view.update(camera, shared.res.value.y);
      arrows.draw(prev, cur, alpha, camera, size.h);
      blade.draw(prev, cur, alpha, camera);
      trueSight.draw(prev, cur, alpha, Math.min(0.1, (now - sightAt) / 1000));
      sightAt = now;

      const k = (now - flashAt) / FLASH_MS;
      flash.visible = k >= 0 && k < 1;
      if (flash.visible) {
        flash.quaternion.copy(camera.quaternion);
        flash.scale.setScalar(0.9 * (1 - k));
        flash.updateMatrix();
        flash.matrixWorld.copy(flash.matrix);
      }

      // A cutscene centres the sun's shadow box on what its camera looks at, where the hero may not be (S2's story).
      if (shadowAt) [hp[0], hp[1], hp[2]] = shadowAt;
      const boxMoved = Math.hypot(hp[0] - box[0], hp[1] + 0.9 - box[1], hp[2] - box[2]) > SHADOW.recentre;
      if (boxMoved) {
        box[0] = hp[0];
        box[1] = hp[1] + 0.9;
        box[2] = hp[2];
        aimSun(sun, light, box);
      }

      updateToonView(light, camera);
      updateSky(sky, camera);
      if (boxMoved || propsMoved) shadows.worldMoved();
      gl.render(scene, camera);
    },

    resize(width, height) {
      size.w = width;
      size.h = height;
      applySize();
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },

    setDynamicResolution(on) {
      dynamic = on;
      lastDraw = -1;
      if (!on && scale !== 1) {
        scale = 1;
        applySize();
      }
    },

    stats() {
      const objects: ObjectLike[] = [];
      scene.traverse((o) => objects.push(o as unknown as ObjectLike));
      const count = countGpu(objects, extraTextures);
      const buf = gl.getDrawingBufferSize(new THREE.Vector2());
      const samples = gl.getContext().getContextAttributes()?.antialias ? 4 : 1;
      const maxTex = gl.capabilities.maxTextureSize;
      const geometries = new Set(objects.flatMap((o) => (o.geometry ? [o.geometry as GeometryLike] : [])));
      const morphs = [...geometries].reduce((n, g) => n + morphTextureBytes(g, maxTex), 0);
      return {
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        gpuBytes: count.geometry + count.textures + morphs + shadowMapBytes(SHADOW.size) + framebufferBytes(buf.x, buf.y, samples),
        heroBytes: [...heroViews.values()].reduce((n, h) => n + h.view.bytes(maxTex), 0),
        scale,
      };
    },
  };
  return r;
}

const AXIS_X = new THREE.Vector3();
const VIEW_AT: [number, number, number] = [0, 0, 0];

/** The key light: white at intensity 1, so a toon material reads only its shadow factor from it. */
export function createSun(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW.size, SHADOW.size);
  Object.assign(sun.shadow.camera, { left: -SHADOW.half, right: SHADOW.half, top: SHADOW.half, bottom: -SHADOW.half, near: 1, far: SHADOW.distance * 2 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  return sun;
}

/**
 * The sun's shadow map in two layers, both drawn by three's own shadow pass, which this wraps (it only runs inside
 * `render`). The world's casters are drawn into a copy only when the world has moved; every frame the map starts from
 * that copy and only the characters are drawn into it. The world's casters are the instanced ones (props and the
 * arena's blocks, which nothing but a prop mechanic moves); everything else that casts is drawn every frame.
 */
function createShadowLayers(gl: THREE.WebGLRenderer, sun: THREE.DirectionalLight, scene: THREE.Scene): { worldMoved(): void } {
  const WORLD_LAYER = 1;
  sun.shadow.autoUpdate = false;
  const copy = new THREE.WebGLRenderTarget(SHADOW.size, SHADOW.size, { depthTexture: new THREE.DepthTexture(SHADOW.size, SHADOW.size, THREE.UnsignedIntType) });
  copy.depthTexture!.format = THREE.DepthFormat;
  gl.initRenderTarget(copy);
  let world: THREE.Object3D[] | null = null;
  let moved = true;
  const shadowPass = gl.shadowMap.render.bind(gl.shadowMap);
  const clear = gl.clear;
  const drawOver = () => gl;
  const pass = (lights: THREE.Light[], camera: THREE.Camera, layer: 'world' | 'characters') => {
    sun.shadow.camera.layers.set(layer === 'world' ? WORLD_LAYER : 0);
    for (const o of world!) o.castShadow = layer === 'world';
    if (layer === 'characters') gl.clear = drawOver;
    sun.shadow.needsUpdate = true;
    shadowPass(lights, scene, camera);
    gl.clear = clear;
    for (const o of world!) o.castShadow = true;
    sun.shadow.camera.layers.set(0);
  };
  gl.shadowMap.render = (lights, _scene, camera) => {
    if (!lights.includes(sun)) return;
    if (world === null) {
      world = [];
      scene.traverse((o) => {
        if (!(o as THREE.InstancedMesh).isInstancedMesh || !o.castShadow) return;
        o.layers.enable(WORLD_LAYER);
        world!.push(o);
      });
    }
    if (moved) {
      pass(lights, camera, 'world');
      gl.copyTextureToTexture(sun.shadow.map!.depthTexture!, copy.depthTexture!);
      moved = false;
    } else gl.copyTextureToTexture(copy.depthTexture!, sun.shadow.map!.depthTexture!);
    pass(lights, camera, 'characters');
  };
  return {
    worldMoved() {
      moved = true;
    },
  };
}

/** Centres the shadow box on `at`, snapped to whole texels, with the sun up the key direction from it. */
export function aimSun(sun: THREE.DirectionalLight, light: FilmLight, at: readonly [number, number, number]): void {
  const centre = snapToTexel(at, light.key, (SHADOW.half * 2) / SHADOW.size);
  sun.target.position.set(centre[0], centre[1], centre[2]);
  sun.position.set(centre[0] + light.key[0] * SHADOW.distance, centre[1] + light.key[1] * SHADOW.distance, centre[2] + light.key[2] * SHADOW.distance);
  sun.target.updateMatrixWorld();
  sun.updateMatrixWorld();
}
