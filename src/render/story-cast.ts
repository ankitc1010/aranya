import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import lights from '../look/lights.json';
import type { LightKey } from '../sim/stage';
import { METRES_PER_FILM_UNIT, type FilmLook } from './film';
import { filmMaterials, parseFilmLight, type FilmLight } from './toon';

/**
 * The story's actors and effects, drawn into the game's scene in the film's toon look. A story actor is a film model
 * moved only by direction (src/story/actors.ts): it never fights, so it skips the combat seam's character parse and
 * plays its baked glTF clips through three's mixer, with a head turn on top. The brothers in a cutscene are drawn
 * here too, from their combat files, while the world's own views of them are hidden.
 */

type Vec3 = readonly [number, number, number];

/** What the story says about one actor this frame. */
export interface CastPose {
  readonly name: string;
  /** Files base: `assets/cast/sita` or `chars/rama` (+ .glb / .json). */
  readonly base: string;
  readonly visible: boolean;
  /** The feet, metres. */
  readonly pos: Vec3;
  readonly yaw: number;
  readonly scale: number;
  readonly clip: string;
  readonly time: number;
  /** The clip being blended out, and its weight (1 at the blend's start). */
  readonly from: { readonly clip: string; readonly time: number; readonly weight: number } | null;
  /** World point the head turns toward, or null. */
  readonly look: Vec3 | null;
  readonly face: string;
  /** Speaking now: the head moves with the words. */
  readonly talking: boolean;
}

export interface CastModelFiles {
  readonly glb: ArrayBuffer;
  readonly sidecar: unknown;
}

export interface FxBurst {
  readonly kind: 'dust' | 'sparks' | 'gold' | 'smoke' | 'flash' | 'embers' | 'feathers' | 'rekha';
  readonly at: Vec3;
  readonly size: number;
  readonly seconds: number;
}

export interface StoryCastView {
  /**
   * Poses every actor named; an actor no longer named is hidden. The gold marker floats at `marker`, or is hidden.
   * `eye`, in a cutscene, is the camera: the actors' key light swings toward it so faces read against a low sun.
   */
  draw(poses: readonly CastPose[], now: number, marker: Vec3 | null, eye?: Vec3 | null): void;
  fx(b: FxBurst, now: number): void;
  /** Head bone's world position of a drawn actor, or null. */
  head(name: string): Vec3 | null;
  dispose(): void;
}

interface Sidecar {
  readonly heightM?: number;
  readonly floorM?: number;
  readonly metresPerFilmUnit?: number;
  readonly skeleton?: { readonly roles?: Record<string, string> };
  readonly material?: Record<string, unknown>;
  readonly face?: {
    readonly grid: readonly [number, number];
    readonly cells: Record<string, number>;
    readonly shadowTint: readonly [number, number, number];
    readonly flatAbove: number;
    readonly alphaRamp?: readonly [number, number] | null;
    readonly jawMorph?: string | null;
    readonly mouth?: Record<string, number> | null;
  } | null;
}

function lookOf(car: Sidecar): FilmLook {
  const f = car.face ?? null;
  const m = car.material ?? {};
  return {
    face: f
      ? { grid: f.grid, cells: f.cells, shadowTint: f.shadowTint, flatAbove: f.flatAbove, alphaRamp: f.alphaRamp ?? null, jaw: f.jawMorph ? { morph: f.jawMorph, mouth: f.mouth ?? {} } : null }
      : { grid: [1, 1], cells: { neutral: 0 }, shadowTint: [1, 1, 1], flatAbove: 2, alphaRamp: null, jaw: null },
    emissiveScale: typeof m.emissiveScale === 'number' ? m.emissiveScale : 1,
    cutout: m.cutout !== undefined,
    burn: m.burn !== undefined,
    gild: m.gild !== undefined,
    string: null,
    metresPerFilmUnit: car.metresPerFilmUnit ?? METRES_PER_FILM_UNIT,
  };
}

interface Built {
  readonly root: THREE.Group;
  readonly mixer: THREE.AnimationMixer;
  readonly actions: Map<string, THREE.AnimationAction>;
  readonly head: THREE.Bone | null;
  readonly neck: THREE.Bone | null;
  /** The head's and neck's rest rotations: a clip that leaves them alone must not inherit last frame's turn. */
  readonly rest: readonly [THREE.Quaternion | null, THREE.Quaternion | null];
  readonly floor: number;
  readonly textures: THREE.Texture[];
  readonly faceRect: { value: THREE.Vector4 } | null;
  readonly look: FilmLook;
  /** The head's yaw now, eased toward the look target. */
  turn: number;
  /** Each skinned body, its film key direction, and the live uniform a cutscene turns toward the camera. */
  readonly keyed: readonly { readonly mesh: THREE.SkinnedMesh; readonly key: THREE.Vector3; readonly uniform: THREE.Vector3 }[];
  cutKey: boolean;
}

async function build(files: CastModelFiles, light: FilmLight): Promise<Built> {
  const car = files.sidecar as Sidecar;
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(files.glb.slice(0), '');
  const skinned: THREE.SkinnedMesh[] = [];
  gltf.scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh);
  });
  const look = lookOf(car);
  const textures: THREE.Texture[] = [];
  let faceRect: { value: THREE.Vector4 } | null = null;
  const keyed: { mesh: THREE.SkinnedMesh; key: THREE.Vector3; uniform: THREE.Vector3 }[] = [];
  gltf.scene.updateMatrixWorld(true);
  for (const body of skinned) {
    const src = body.material as THREE.MeshStandardMaterial;
    const index = (src.userData as { textures?: Record<string, number> }).textures ?? {};
    const texture = async (name: string, colour: boolean): Promise<THREE.Texture | null> => {
      const i = index[name];
      if (i === undefined) return null;
      const t = (await gltf.parser.getDependency('texture', i)) as THREE.Texture;
      t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    };
    const [base, shade, face, gild] = await Promise.all([texture('base', true), texture('shade', true), texture('face', true), texture('gild', false)]);
    if (!base || !shade) continue;
    const bones = body.skeleton.bones;
    const rest = new THREE.Matrix4().copy(body.matrixWorld).invert().multiply(bones[0]!.matrixWorld).multiply(body.skeleton.boneInverses[0]!).multiply(body.bindMatrix);
    const mats = filmMaterials(light, look, { base, shade, face: look.face.jaw || car.face ? face : null, gild: look.gild ? gild : null }, new THREE.Vector3().setFromMatrixScale(rest).x);
    src.dispose();
    body.material = mats.body;
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;
    if (mats.depth) body.customDepthMaterial = mats.depth;
    const ink = new THREE.SkinnedMesh(body.geometry, mats.ink);
    ink.bind(body.skeleton, body.bindMatrix);
    ink.position.copy(body.position);
    ink.quaternion.copy(body.quaternion);
    ink.scale.copy(body.scale);
    ink.frustumCulled = false;
    body.parent!.add(ink);
    textures.push(...[base, shade, face, gild].filter((t): t is THREE.Texture => t !== null));
    faceRect ??= mats.faceRect;
    keyed.push({ mesh: body, key: (mats.body.uniforms.keyDir!.value as THREE.Vector3).clone(), uniform: mats.body.uniforms.keyDir!.value as THREE.Vector3 });
  }
  const root = new THREE.Group();
  root.add(gltf.scene);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of gltf.animations) {
    const a = mixer.clipAction(clip);
    a.play();
    a.paused = true;
    a.enabled = false;
    actions.set(clip.name, a);
  }
  const roles = car.skeleton?.roles ?? {};
  const bone = (role: string): THREE.Bone | null => {
    const name = roles[role];
    if (!name) return null;
    const found = gltf.scene.getObjectByName(name);
    return found && (found as THREE.Bone).isBone ? (found as THREE.Bone) : null;
  };
  const head = bone('head'), neck = bone('neck');
  return { root, mixer, actions, head, neck, rest: [head?.quaternion.clone() ?? null, neck?.quaternion.clone() ?? null], floor: car.floorM ?? 0, textures, faceRect, look, turn: 0, keyed, cutKey: false };
}

const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const LOOK_LIMIT = 1.1;

/** `expression` may list fallbacks, best first: 'delight|smile'. */
function atlasRect(look: FilmLook, expression: string): [number, number, number, number] {
  const [cols, rows] = look.face.grid;
  const name = expression.split('|').find((e) => look.face.cells[e] !== undefined);
  const cell = (name === undefined ? undefined : look.face.cells[name]) ?? look.face.cells.neutral ?? 0;
  return [(cell % cols) / cols, Math.floor(cell / cols) / rows, 1 / cols, 1 / rows];
}

/** A soft round sprite texture, made once. */
function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Particle {
  readonly sprite: THREE.Sprite;
  readonly vel: THREE.Vector3;
  readonly born: number;
  readonly life: number;
  readonly grow: number;
  readonly gravity: number;
  readonly size: number;
}

const FX_LOOK = {
  dust: { color: 0xb59a74, n: 10, speed: 1.4, life: 1.4, size: 0.9, grow: 1.6, gravity: -0.2, additive: false, rise: 0.4 },
  smoke: { color: 0x6d6a66, n: 10, speed: 0.6, life: 2.6, size: 1.2, grow: 2.2, gravity: -0.6, additive: false, rise: 1 },
  sparks: { color: 0xffd27a, n: 16, speed: 4.5, life: 0.5, size: 0.18, grow: 0.2, gravity: 6, additive: true, rise: 1.5 },
  gold: { color: 0xffcf57, n: 24, speed: 1.2, life: 1.8, size: 0.22, grow: 0.4, gravity: -0.8, additive: true, rise: 1.2 },
  embers: { color: 0xff7a2a, n: 18, speed: 1, life: 2.2, size: 0.16, grow: 0.1, gravity: -1.2, additive: true, rise: 1 },
  feathers: { color: 0xece4d6, n: 14, speed: 1.6, life: 3, size: 0.2, grow: 0, gravity: 0.6, additive: false, rise: 1.4 },
  flash: { color: 0xfff1c9, n: 1, speed: 0, life: 0.45, size: 3.5, grow: 1.5, gravity: 0, additive: true, rise: 0 },
} as const;

export async function createStoryCastView(
  scene: THREE.Scene,
  lightKey: LightKey,
  models: ReadonlyMap<string, CastModelFiles>,
  names: readonly { readonly name: string; readonly base: string }[],
  ground: (x: number, z: number) => number = () => 0,
): Promise<StoryCastView> {
  const light = parseFilmLight(lights, lightKey);
  const built = new Map<string, Built>();
  // One build per actor, not per model: two of a kind (two shades in a cutscene) pose apart.
  await Promise.all(names.map(async ({ name, base }) => {
    const files = models.get(base);
    if (!files) return;
    try {
      const b = await build(files, light);
      b.root.visible = false;
      b.root.matrixAutoUpdate = true;
      scene.add(b.root);
      built.set(name, b);
    } catch (e) {
      console.warn(`story cast ${name} (${base}) did not load`, e);
    }
  }));

  const dot = dotTexture();
  const particles: Particle[] = [];
  const rings: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; born: number; draw: number; life: number }[] = [];
  const mats = new Map<string, THREE.SpriteMaterial>();
  const spriteMat = (kind: keyof typeof FX_LOOK): THREE.SpriteMaterial => {
    let m = mats.get(kind);
    if (!m) {
      const l = FX_LOOK[kind];
      m = new THREE.SpriteMaterial({ map: dot, color: l.color, transparent: true, depthWrite: false, blending: l.additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: true });
      mats.set(kind, m);
    }
    return m;
  };

  /** The Rekha: a band of fire laid on the ground and a low curtain of it above, both drawn round as the line is drawn. */
  const ringMaterial = (curtain: boolean) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uDraw: { value: 0 }, uAlpha: { value: 1 }, uTime: { value: 0 } },
      vertexShader: 'attribute vec2 arcBand; varying vec2 vAB; void main(){ vAB = arcBand; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uDraw; uniform float uAlpha; uniform float uTime; varying vec2 vAB;
        void main(){
          float a = vAB.x;
          if (a > uDraw) discard;
          float flick = 0.8 + 0.2 * sin(uTime * 11.0 + a * 90.0) * sin(uTime * 7.0 + a * 53.0);
          ${curtain
            ? 'float k = 1.0 - vAB.y; float lick = smoothstep(0.0, 0.25, k) * pow(k, 1.6 + 0.8 * sin(a * 140.0 + uTime * 5.0)); vec3 col = mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.8, 0.35), k);'
            : 'float b = 1.0 - abs(vAB.y * 2.0 - 1.0); float lick = b * b; vec3 col = mix(vec3(1.0, 0.35, 0.08), vec3(1.0, 0.88, 0.5), b);'}
          float head = smoothstep(uDraw - 0.015, uDraw, a) * 1.5;
          gl_FragColor = vec4(col * lick * (1.4 + head) * flick * uAlpha, 1.0);
        }`,
    });

  /** A ring laid over the ground (or a curtain standing on it) of `radius`, `width` across or `height` up. */
  const ringGeometry = (at: Vec3, radius: number, curtain: boolean): THREE.BufferGeometry => {
    const seg = 192;
    const pos: number[] = [], ab: number[] = [], index: number[] = [];
    for (let i = 0; i <= seg; i += 1) {
      const t = i / seg, th = t * Math.PI * 2;
      const sx = Math.sin(th), cz = Math.cos(th);
      const g = (r: number) => ground(at[0] + sx * r, at[2] + cz * r) + 0.05;
      if (curtain) {
        const x = at[0] + sx * radius, z = at[2] + cz * radius, y = g(radius);
        pos.push(x, y, z, x, y + 0.55, z);
      } else {
        const r0 = radius - 0.14, r1 = radius + 0.14;
        pos.push(at[0] + sx * r0, g(r0), at[2] + cz * r0, at[0] + sx * r1, g(r1), at[2] + cz * r1);
      }
      ab.push(t, 0, t, 1);
      if (i < seg) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('arcBand', new THREE.Float32BufferAttribute(ab, 2));
    geo.setIndex(index);
    return geo;
  };

  const pin = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.22, 0),
    new THREE.MeshBasicMaterial({ color: 0xffcf57, transparent: true, opacity: 0.92, depthTest: false, fog: false }),
  );
  pin.scale.set(1, 1.6, 1);
  pin.renderOrder = 990;
  pin.visible = false;
  pin.frustumCulled = false;
  scene.add(pin);

  return {
    draw(poses, now, marker, eye = null) {
      pin.visible = marker !== null;
      if (marker) {
        pin.position.set(marker[0], marker[1] + Math.sin(now * 2.6) * 0.12, marker[2]);
        pin.rotation.y = now * 1.8;
        pin.updateMatrixWorld(true);
      }
      const named = new Set<string>();
      for (const p of poses) {
        const b = built.get(p.name);
        if (!b) continue;
        named.add(p.name);
        b.root.visible = p.visible;
        if (!p.visible) continue;
        b.root.position.set(p.pos[0], p.pos[1] - b.floor * p.scale, p.pos[2]);
        b.root.rotation.set(0, p.yaw, 0);
        b.root.scale.setScalar(p.scale);
        for (const a of b.actions.values()) a.enabled = false;
        const cur = b.actions.get(p.clip) ?? b.actions.values().next().value ?? null;
        const from = p.from ? b.actions.get(p.from.clip) ?? null : null;
        if (cur) {
          cur.enabled = true;
          cur.setEffectiveWeight(from && from !== cur ? 1 - p.from!.weight : 1);
          cur.time = cur.loop === THREE.LoopRepeat ? p.time % cur.getClip().duration : Math.min(p.time, cur.getClip().duration);
        }
        if (from && from !== cur) {
          from.enabled = true;
          from.setEffectiveWeight(p.from!.weight);
          from.time = Math.min(p.from!.time, from.getClip().duration);
        }
        if (b.head && b.rest[0]) b.head.quaternion.copy(b.rest[0]);
        if (b.neck && b.rest[1]) b.neck.quaternion.copy(b.rest[1]);
        b.mixer.update(0);
        b.root.updateMatrixWorld(true);
        const want = p.look ? headTurn(b, p.look) : 0;
        b.turn += (want - b.turn) * 0.12;
        if (Math.abs(b.turn) > 1e-3 && b.head) {
          const share = b.neck ? 0.55 : 1;
          for (const [bone, part] of [[b.head, share], [b.neck, 1 - share]] as const) {
            if (!bone || !bone.parent || part <= 0) continue;
            bone.getWorldQuaternion(_q);
            _p.setFromAxisAngle(UP, b.turn * part);
            _q.premultiply(_p);
            bone.parent.getWorldQuaternion(_p).invert();
            bone.quaternion.copy(_p.multiply(_q));
            bone.updateMatrixWorld(true);
          }
        }
        if (p.talking && b.head && b.head.parent) {
          // A speaker's head moves with the words: small nods and a turn, never twice the same.
          const nod = Math.sin(now * 6.1) * 0.035 + Math.sin(now * 2.3 + 1.7) * 0.025;
          const tilt = Math.sin(now * 1.7) * 0.03;
          b.head.getWorldQuaternion(_q);
          _w.set(1, 0, 0).applyAxisAngle(UP, b.root.rotation.y + b.turn);
          _p.setFromAxisAngle(_w, nod);
          _q.premultiply(_p);
          _p.setFromAxisAngle(UP, tilt);
          _q.premultiply(_p);
          b.head.parent.getWorldQuaternion(_p).invert();
          b.head.quaternion.copy(_p.multiply(_q));
          b.head.updateMatrixWorld(true);
        }
        cutsceneKey(b, eye);
        if (b.faceRect) b.faceRect.value.set(...atlasRect(b.look, p.face));
      }
      for (const [name, b] of built) if (!named.has(name)) b.root.visible = false;

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const q = particles[i]!;
        const k = (now - q.born) / q.life;
        if (k >= 1) {
          scene.remove(q.sprite);
          particles.splice(i, 1);
          continue;
        }
        const dt = 1 / 60;
        q.vel.y -= q.gravity * dt;
        q.sprite.position.addScaledVector(q.vel, dt);
        q.sprite.scale.setScalar(q.size * (1 + q.grow * k));
        q.sprite.material.opacity = 1;
        (q.sprite as THREE.Sprite & { userData: { fade: number } }).userData.fade = 1 - k;
        q.sprite.updateMatrixWorld(true);
      }
      for (let i = rings.length - 1; i >= 0; i -= 1) {
        const r = rings[i]!;
        const age = now - r.born;
        if (age > r.life) {
          scene.remove(r.mesh);
          r.mat.dispose();
          r.mesh.geometry.dispose();
          rings.splice(i, 1);
          continue;
        }
        r.mat.uniforms.uDraw!.value = Math.min(1, age / r.draw);
        r.mat.uniforms.uAlpha!.value = Math.min(1, (r.life - age) / 1.5);
        r.mat.uniforms.uTime!.value = now;
      }
    },

    fx(burst, now) {
      if (burst.kind === 'rekha') {
        for (const curtain of [false, true]) {
          const mat = ringMaterial(curtain);
          const mesh = new THREE.Mesh(ringGeometry(burst.at, burst.size, curtain), mat);
          mesh.renderOrder = 900;
          mesh.frustumCulled = false;
          scene.add(mesh);
          mesh.updateMatrixWorld(true);
          rings.push({ mesh, mat, born: now, draw: Math.max(0.5, Math.min(burst.seconds, 3)), life: Math.max(burst.seconds, 4) });
        }
        return;
      }
      const l = FX_LOOK[burst.kind];
      for (let i = 0; i < l.n; i += 1) {
        const s = new THREE.Sprite(spriteMat(burst.kind));
        const a = Math.random() * Math.PI * 2;
        const sp = l.speed * (0.5 + Math.random() * 0.7) * burst.size;
        s.position.set(burst.at[0] + Math.cos(a) * 0.2 * burst.size, burst.at[1] + 0.2 + Math.random() * 0.3, burst.at[2] + Math.sin(a) * 0.2 * burst.size);
        s.scale.setScalar(l.size * burst.size);
        s.renderOrder = 950;
        scene.add(s);
        particles.push({ sprite: s, vel: new THREE.Vector3(Math.cos(a) * sp, l.rise * (0.5 + Math.random()), Math.sin(a) * sp), born: now, life: l.life * (0.7 + Math.random() * 0.5), grow: l.grow, gravity: l.gravity, size: l.size * burst.size });
      }
    },

    head(name) {
      const b = built.get(name);
      if (!b || !b.root.visible) return null;
      const bone = b.head ?? b.root;
      bone.getWorldPosition(_v);
      return [_v.x, _v.y, _v.z];
    },

    dispose() {
      for (const b of built.values()) {
        scene.remove(b.root);
        b.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
          }
        });
        for (const t of b.textures) t.dispose();
      }
      for (const q of particles) scene.remove(q.sprite);
      for (const r of rings) scene.remove(r.mesh);
      scene.remove(pin);
      pin.geometry.dispose();
      dot.dispose();
    },
  };
}

/**
 * A cutscene's key: the film's key light swung most of the way toward the camera and a little above it, and the
 * sun's shadow map no longer cast over the body, so a face turned from a low red sun or a dusk sky still reads. The
 * actor's shadow on the ground stays. Out of a scene the film's own key comes back.
 */
function cutsceneKey(b: Built, eye: Vec3 | null): void {
  const on = eye !== null;
  if (on !== b.cutKey) {
    b.cutKey = on;
    for (const k of b.keyed) {
      k.mesh.receiveShadow = !on;
      (k.mesh.material as THREE.Material).needsUpdate = true;
      if (!on) k.uniform.copy(k.key);
    }
  }
  if (!eye) return;
  const at = b.head ?? b.root;
  at.getWorldPosition(_v);
  _w.set(eye[0] - _v.x, eye[1] - _v.y + 1.2, eye[2] - _v.z).normalize();
  for (const k of b.keyed) k.uniform.copy(k.key).lerp(_w, 0.7).normalize();
}

/** The head's yaw, relative to the body, that faces the target: clamped so a turn never twists past the shoulder. */
function headTurn(b: Built, target: Vec3): number {
  const bone = b.head ?? b.root;
  bone.getWorldPosition(_v);
  _w.set(target[0] - _v.x, 0, target[2] - _v.z);
  if (_w.lengthSq() < 1e-4) return 0;
  const want = Math.atan2(_w.x, _w.z);
  const body = b.root.rotation.y;
  let d = want - body;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.max(-LOOK_LIMIT, Math.min(LOOK_LIMIT, d));
}
