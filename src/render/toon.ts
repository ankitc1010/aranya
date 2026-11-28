import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../sim/math';
import type { LightKey } from '../sim/stage';

type RGB = readonly [number, number, number];

/** One film light, parsed from src/look/lights.json at load. Field names follow the bake's file. */
export interface FilmLight {
  readonly key: Vec3;
  readonly keyCol: RGB;
  readonly amb: RGB;
  readonly rim: Vec3;
  readonly rimCol: RGB;
  readonly bounce: Vec3;
  readonly bounceCol: RGB;
  /** The sky's top, middle and bottom colours. */
  readonly envT: RGB;
  readonly envM: RGB;
  readonly envB: RGB;
  /** Where lit turns to shadow on N·L, and how soft the step is. */
  readonly edge: number;
  readonly soft: number;
  /** Ink width in px at 1080p, and its colour. */
  readonly ink: number;
  readonly inkCol: RGB;
  readonly fogCol: RGB;
  /** The film's fog: density per film unit, start in film units, height falloff, base height (shade.frag). */
  readonly fog: readonly [number, number, number, number];
}

/** The film's world is 0.1129 m a unit (rama.json `metresPerFilmUnit`): its fog numbers are in units. */
export const METRES_PER_FILM_UNIT = 0.11290322580645161;

/**
 * The film's c1 camera looks toward -Z with its key on the camera's side. The game's camera sits behind a hero facing
 * +Z, so the film's lights are turned half a revolution about Y to keep the same light relative to the viewer.
 */
export function toGameFrame(v: Vec3): Vec3 {
  return [-v[0], v[1], -v[2]];
}

function vec3(raw: unknown, where: string): Vec3 {
  if (!Array.isArray(raw) || raw.length !== 3 || raw.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new Error(`${where}: want three numbers`);
  return [raw[0], raw[1], raw[2]];
}

function num(raw: unknown, where: string): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error(`${where}: want a number`);
  return raw;
}

/** `raw` is the whole lights.json; `key` picks the entry. Throws, naming the key and the field, on a bad file. */
export function parseFilmLight(raw: unknown, key: LightKey): FilmLight {
  const entry = (raw as Record<string, { light?: Record<string, unknown> } | undefined> | null)?.[key];
  const l = entry?.light;
  if (!l) throw new Error(`lights.json: no light "${key}"`);
  const at = (f: string) => `lights.json ${key}.light.${f}`;
  const v = (f: string) => vec3(l[f], at(f));
  const n = (f: string) => num(l[f], at(f));
  const fog = Array.isArray(l.fog) && l.fog.length === 4 ? l.fog.map((x, i) => num(x, at(`fog[${i}]`))) : null;
  if (!fog) throw new Error(`${at('fog')}: want four numbers`);
  const sunk = (c: Vec3): Vec3 => toGameFrame(c);
  return {
    key: sunk(v('key')),
    keyCol: v('keyCol'),
    amb: v('amb'),
    rim: sunk(v('rim')),
    rimCol: v('rimCol'),
    bounce: sunk(v('bounce')),
    bounceCol: v('bounceCol'),
    envT: v('envT'),
    envM: v('envM'),
    envB: v('envB'),
    edge: n('edge'),
    soft: n('soft'),
    ink: n('ink'),
    inkCol: v('inkCol'),
    fogCol: v('fogCol'),
    fog: [fog[0]!, fog[1]!, fog[2]!, fog[3]!],
  };
}

/** The film's exponential fog in metres: how much of the fog colour covers a surface `distance` metres away. */
export function fogAmount(light: FilmLight, distance: number): number {
  const start = light.fog[1] * METRES_PER_FILM_UNIT;
  const density = light.fog[0] / METRES_PER_FILM_UNIT;
  return 1 - Math.exp(-Math.max(0, distance - start) * density);
}

type U<T> = { value: T };

/** Uniforms every toon and ink material of one light shares, so one write per frame reaches all of them. */
export interface ToonShared {
  readonly keyCol: U<THREE.Vector3>;
  readonly ambDark: U<THREE.Vector3>;
  readonly rimCol: U<THREE.Vector3>;
  readonly rimDirV: U<THREE.Vector3>;
  readonly bounceCol: U<THREE.Vector3>;
  readonly bounceDirV: U<THREE.Vector3>;
  readonly edge: U<number>;
  readonly soft: U<number>;
  readonly fogCol: U<THREE.Vector3>;
  readonly fogStart: U<number>;
  readonly fogK: U<number>;
  readonly inkCol: U<THREE.Vector3>;
  readonly inkPx: U<number>;
  readonly res: U<THREE.Vector2>;
  readonly time: U<number>;
  [k: string]: U<unknown>;
}

const shared = new WeakMap<FilmLight, ToonShared>();

const v3 = (c: RGB) => new THREE.Vector3(c[0], c[1], c[2]);

/**
 * The film paints its shadow side as shade colour times ambient, and the ambient is a fifth of the key's luminance:
 * kept as is, a shadow is near black. The dark side keeps the ambient's hue, lifted to half the key's brightness.
 */
export function ambientDark(light: FilmLight): RGB {
  const lum = (c: RGB) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const target = lum(light.keyCol) * 0.55;
  const s = target / Math.max(lum(light.amb), 1e-4);
  return [Math.min(1, light.amb[0] * s), Math.min(1, light.amb[1] * s), Math.min(1, light.amb[2] * s)];
}

export function toonShared(light: FilmLight): ToonShared {
  let s = shared.get(light);
  if (!s) {
    s = {
      keyCol: { value: v3(light.keyCol) },
      ambDark: { value: v3(ambientDark(light)) },
      rimCol: { value: v3(light.rimCol) },
      rimDirV: { value: new THREE.Vector3(...light.rim).normalize() },
      bounceCol: { value: v3(light.bounceCol) },
      bounceDirV: { value: new THREE.Vector3(...light.bounce).normalize() },
      edge: { value: light.edge },
      soft: { value: light.soft },
      fogCol: { value: v3(light.fogCol) },
      fogStart: { value: light.fog[1] * METRES_PER_FILM_UNIT },
      fogK: { value: light.fog[0] / METRES_PER_FILM_UNIT },
      inkCol: { value: v3(light.inkCol) },
      inkPx: { value: light.ink },
      res: { value: new THREE.Vector2(1, 1) },
      time: { value: 0 },
    };
    shared.set(light, s);
  }
  return s;
}

const _rim = new THREE.Vector3();
const _bounce = new THREE.Vector3();

/** Rotates the rim and bounce directions into the camera's view space, once a frame. */
export function updateToonView(light: FilmLight, camera: THREE.Camera): void {
  const s = toonShared(light);
  s.rimDirV.value.copy(_rim.set(...light.rim).transformDirection(camera.matrixWorldInverse));
  s.bounceDirV.value.copy(_bounce.set(...light.bounce).transformDirection(camera.matrixWorldInverse));
}

const GLSL_COMMON = /* glsl */ `
uniform vec3 uKeyCol, uAmbDark, uRimCol, uRimDirV, uBounceCol, uBounceDirV, uFogCol, uInkCol, uShadeTint;
uniform float uEdge, uSoft, uFogStart, uFogK;
float lum(vec3 c){return dot(c, vec3(.2126,.7152,.0722));}
vec3 tone(vec3 x){vec3 k=vec3(.72);vec3 s=k+(1.-k)*(1.-exp(-(x-k)/(1.-k)));return mix(x,s,step(k,x));}
`;

const TOON_COMPOSE = /* glsl */ `
vec3 nV = normalize(normal);
#ifdef DOUBLE_SIDED
nV *= faceDirection;
#endif
vec3 V = normalize(vViewPosition);
vec3 L = directionalLights[0].direction;
float dif = dot(nV, L)*.5+.5;
#ifdef TOON_AO
float ao = diffuseColor.a;
#else
float ao = 1.0;
#endif
float kk = smoothstep(uEdge-uSoft, uEdge+uSoft, dif*mix(.80,1.,ao)) * reflectedLight.directDiffuse.r;
vec3 base = diffuseColor.rgb;
#ifdef TOON_SHADEMAP
vec3 sh = texture2D(shadeMap, vMapUv).rgb;
#else
vec3 sh = base * uShadeTint;
#endif
vec3 kc = mix(vec3(lum(uKeyCol)), uKeyCol, .66);
vec3 lit = mix(base*kc, vec3(lum(base))*uKeyCol, .10);
vec3 dark = sh*uAmbDark;
dark *= mix(.80,1.,smoothstep(.08,.42,dif));
vec3 c = mix(dark, lit, kk);
float fr = pow(1.-max(0.,dot(nV, V)),3.);
#ifndef TOON_NORIM
float rim = smoothstep(.30,.50, fr*max(0., dot(nV,uRimDirV)*.9+.35));
c += uRimCol*rim*mix(.4,1.,ao);
#endif
c += base*uBounceCol*max(0.,dot(nV,uBounceDirV));
float fogA = 1.-exp(-max(0.,length(vViewPosition)-uFogStart)*uFogK);
c = mix(c, uFogCol, fogA);
vec3 outgoingLight = tone(c);
`;

export interface ToonSpec {
  /** Flat colours (linear). Without them the material reads the vertex or instance colour. */
  readonly base?: RGB;
  readonly shade?: RGB;
  /** The shadow colour as a multiple of the base, where there is no shade colour or texture. */
  readonly shadeTint?: RGB;
  readonly vertexColors?: boolean;
  /** False for floors and foliage, which take no rim light, as in the film. */
  readonly rim?: boolean;
  /** The film's lit colour (alpha: ambient occlusion) and shadow colour textures. */
  readonly map?: THREE.Texture;
  readonly shadeMap?: THREE.Texture;
}

const DEFAULT_TINT: RGB = [0.5, 0.55, 0.72];

/** `extra.vertex` rewrites the vertex shader (grass wind); `extra.uniforms` are its own. */
export function patchToon(mat: THREE.MeshLambertMaterial, light: FilmLight, spec: ToonSpec, extra: { vertex?: (s: string) => string; uniforms?: Record<string, U<unknown>>; key: string }): void {
  const s = toonShared(light);
  const tint = spec.shade && spec.base ? spec.shade.map((c, i) => c / Math.max(spec.base![i]!, 1e-3)) : spec.shadeTint ?? DEFAULT_TINT;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uKeyCol: s.keyCol, uAmbDark: s.ambDark, uRimCol: s.rimCol, uRimDirV: s.rimDirV, uBounceCol: s.bounceCol, uBounceDirV: s.bounceDirV,
      uEdge: s.edge, uSoft: s.soft, uFogCol: s.fogCol, uFogStart: s.fogStart, uFogK: s.fogK,
      uShadeTint: { value: new THREE.Vector3(tint[0], tint[1], tint[2]) },
      ...(spec.shadeMap ? { shadeMap: { value: spec.shadeMap } } : {}),
      ...extra.uniforms,
    });
    const defs = (spec.map ? '#define TOON_AO\n' : '') + (spec.rim === false ? '#define TOON_NORIM\n' : '') + (spec.shadeMap ? '#define TOON_SHADEMAP\nuniform sampler2D shadeMap;\n' : '');
    shader.vertexShader = extra.vertex ? extra.vertex(shader.vertexShader) : shader.vertexShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${defs}${GLSL_COMMON}\nvoid main() {`)
      .replace('#include <lights_lambert_pars_fragment>', THREE.ShaderChunk.lights_lambert_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', 'reflectedLight.directDiffuse += vec3( directLight.color.r );'))
      .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', TOON_COMPOSE);
  };
  mat.customProgramCacheKey = () => `toon:${extra.key}:${spec.map ? 'a' : ''}${spec.shadeMap ? 's' : ''}${spec.rim === false ? 'r' : ''}`;
}

/**
 * The film's toon: N·L stepped at `edge` (smoothed by `soft`) between a material's base and shade colours (the
 * sidecar's palette, or a prop's art), plus ambient, bounce and a rim. One shadow map from the key, read through the
 * same step. Built with onBeforeCompile over MeshLambertMaterial so skinning, instancing and shadows come from three.
 * The scene's one directional light is white at intensity 1, so its colour channel carries only the shadow factor.
 */
export function toonMaterial(light: FilmLight, spec: ToonSpec = {}): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
    color: spec.base ? new THREE.Color().setRGB(spec.base[0], spec.base[1], spec.base[2], THREE.LinearSRGBColorSpace) : 0xffffff,
    vertexColors: spec.vertexColors ?? false,
    map: spec.map ?? null,
  });
  patchToon(mat, light, spec, { key: 'base' });
  return mat;
}

const hullGeometry = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Hard-edged low-poly meshes split their normals, which would tear the hull open at every crease: weld them. */
function weld(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = hullGeometry.get(geometry);
  if (!g) {
    const pos = new THREE.BufferGeometry();
    pos.setAttribute('position', geometry.getAttribute('position'));
    if (geometry.index) pos.setIndex(geometry.index);
    g = mergeVertices(pos, 1e-4);
    g.computeVertexNormals();
    hullGeometry.set(geometry, g);
  }
  return g;
}

/** Nearest the ink thins from: farther than this many metres its width shrinks in proportion. */
const INK_NEAR = 5;

/**
 * Inverted-hull ink: a back-face copy pushed out along normals by `ink` scaled to screen space, drawn in the ink
 * colour. One more draw per inked mesh and no full-screen pass, which a phone's fill rate cannot spare at 4x throttle.
 * Works on skinned and instanced meshes because it shares their skeleton or instance matrices. A skinned mesh keeps
 * its own normals and reads the ink weight from COLOR_0.r; any other mesh is welded first.
 */
export function inkHull(mesh: THREE.Mesh, light: FilmLight, ink?: RGB): THREE.Mesh {
  const s = toonShared(light);
  const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh === true;
  const weighted = skinned && mesh.geometry.getAttribute('color') !== undefined;
  const geometry = skinned ? mesh.geometry : weld(mesh.geometry);
  const mat = new THREE.MeshLambertMaterial({ side: THREE.BackSide, vertexColors: weighted });
  const inkCol = ink ? { value: v3(ink) } : s.inkCol;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uInkCol: inkCol, uFogCol: s.fogCol, uFogStart: s.fogStart, uFogK: s.fogK, uInkPx: s.inkPx, uRes: s.res });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `uniform float uInkPx; uniform vec2 uRes;\nvoid main() {`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        float inkW = ${weighted ? 'clamp(vColor.r, 0.0, 1.0)' : '1.0'};
        vec2 inkDir = (projectionMatrix * vec4(-transformedNormal, 0.0)).xy;
        float inkLen = length(inkDir);
        float inkPx = uInkPx * (uRes.y / 1080.0) * inkW * clamp(${INK_NEAR.toFixed(1)} / max(-mvPosition.z, 0.1), 0.45, 1.15);
        inkPx = max(inkPx, inkW * 1.4);
        if (inkLen > 1e-5) gl_Position.xy += inkDir / inkLen * inkPx * 2.0 / uRes * gl_Position.w;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uInkCol, uFogCol; uniform float uFogStart, uFogK;\nvoid main() {')
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        'vec3 outgoingLight = mix(uInkCol, uFogCol, (1.-exp(-max(0.,length(vViewPosition)-uFogStart)*uFogK))*.85);',
      );
  };
  mat.customProgramCacheKey = () => `ink:${weighted ? 'w' : ''}`;
  let hull: THREE.Mesh;
  if (skinned) {
    const src = mesh as THREE.SkinnedMesh;
    const h = new THREE.SkinnedMesh(geometry, mat);
    h.bind(src.skeleton, src.bindMatrix);
    hull = h;
  } else if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
    const src = mesh as THREE.InstancedMesh;
    const h = new THREE.InstancedMesh(geometry, mat, src.count);
    h.instanceMatrix = src.instanceMatrix;
    hull = h;
  } else hull = new THREE.Mesh(geometry, mat);
  hull.frustumCulled = mesh.frustumCulled;
  hull.castShadow = false;
  hull.receiveShadow = false;
  hull.matrixAutoUpdate = mesh.matrixAutoUpdate;
  return hull;
}
