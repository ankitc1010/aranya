import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../sim/math';
import type { LightKey } from '../sim/stage';
import { CLASS_STEPS, type FilmLook } from './film';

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
  /** The film's specular highlight on matte and silk, and how much its silhouettes darken toward the edge. */
  readonly hi: number;
  readonly air: number;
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
  if (!entry?.light) throw new Error(`lights.json: no light "${key}"`);
  return readFilmLight(entry.light, `lights.json ${key}.light`, toGameFrame);
}

/**
 * One light object as the film writes it. `frame` maps its directions into the scene: `toGameFrame` for the game,
 * the identity for a scene in the film's own frame (C1's proof stills).
 */
export function readFilmLight(l: Record<string, unknown>, where: string, frame: (v: Vec3) => Vec3): FilmLight {
  const at = (f: string) => `${where}.${f}`;
  const v = (f: string) => vec3(l[f], at(f));
  const n = (f: string) => num(l[f], at(f));
  const fog = Array.isArray(l.fog) && l.fog.length === 4 ? l.fog.map((x, i) => num(x, at(`fog[${i}]`))) : null;
  if (!fog) throw new Error(`${at('fog')}: want four numbers`);
  return {
    key: frame(v('key')),
    keyCol: v('keyCol'),
    amb: v('amb'),
    rim: frame(v('rim')),
    rimCol: v('rimCol'),
    bounce: frame(v('bounce')),
    bounceCol: v('bounceCol'),
    envT: v('envT'),
    envM: v('envM'),
    envB: v('envB'),
    edge: n('edge'),
    soft: n('soft'),
    hi: n('hi'),
    air: n('air'),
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
vec3 sh = base * uShadeTint;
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
  /** The shadow colour as a multiple of the lit one. */
  readonly shadeTint?: RGB;
  /** Without a map the material reads the vertex or instance colour. */
  readonly vertexColors?: boolean;
  /** False for floors and foliage, which take no rim light, as in the film. */
  readonly rim?: boolean;
  /** The lit colour, its alpha ambient occlusion. */
  readonly map?: THREE.Texture;
}

const DEFAULT_TINT: RGB = [0.5, 0.55, 0.72];

/** `extra.vertex` rewrites the vertex shader (grass wind); `extra.uniforms` are its own. */
export function patchToon(mat: THREE.MeshLambertMaterial, light: FilmLight, spec: ToonSpec, extra: { vertex?: (s: string) => string; uniforms?: Record<string, U<unknown>>; key: string }): void {
  const s = toonShared(light);
  const tint = spec.shadeTint ?? DEFAULT_TINT;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uKeyCol: s.keyCol, uAmbDark: s.ambDark, uRimCol: s.rimCol, uRimDirV: s.rimDirV, uBounceCol: s.bounceCol, uBounceDirV: s.bounceDirV,
      uEdge: s.edge, uSoft: s.soft, uFogCol: s.fogCol, uFogStart: s.fogStart, uFogK: s.fogK,
      uShadeTint: { value: new THREE.Vector3(tint[0], tint[1], tint[2]) },
      ...extra.uniforms,
    });
    const defs = (spec.map ? '#define TOON_AO\n' : '') + (spec.rim === false ? '#define TOON_NORIM\n' : '');
    shader.vertexShader = extra.vertex ? extra.vertex(shader.vertexShader) : shader.vertexShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${defs}${GLSL_COMMON}\nvoid main() {`)
      .replace('#include <lights_lambert_pars_fragment>', THREE.ShaderChunk.lights_lambert_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', 'reflectedLight.directDiffuse += vec3( directLight.color.r );'))
      .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', TOON_COMPOSE);
  };
  mat.customProgramCacheKey = () => `toon:${extra.key}:${spec.map ? 'a' : ''}${spec.rim === false ? 'r' : ''}`;
}

/**
 * The film's toon for the world (the characters use `filmMaterials`): N·L stepped at `edge` (smoothed by `soft`)
 * between a lit colour and its shade, plus ambient, bounce and a rim. One shadow map from the key, read through the
 * same step. Built with onBeforeCompile over MeshLambertMaterial so instancing and shadows come from three. The
 * scene's one directional light is white at intensity 1, so its colour channel carries only the shadow factor.
 */
export function toonMaterial(light: FilmLight, spec: ToonSpec = {}): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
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
 * Inverted-hull ink for the world's props: a welded back-face copy pushed out along normals by `ink` scaled to screen
 * space, drawn in the ink colour. One more draw per inked mesh and no full-screen pass, which a phone's fill rate
 * cannot spare at 4x throttle. Works on instanced meshes because it shares their instance matrices.
 */
export function inkHull(mesh: THREE.Mesh, light: FilmLight): THREE.Mesh {
  const s = toonShared(light);
  const geometry = weld(mesh.geometry);
  const mat = new THREE.MeshLambertMaterial({ side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uInkCol: s.inkCol, uFogCol: s.fogCol, uFogStart: s.fogStart, uFogK: s.fogK, uInkPx: s.inkPx, uRes: s.res });
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `uniform float uInkPx; uniform vec2 uRes;\nvoid main() {`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec2 inkDir = (projectionMatrix * vec4(-transformedNormal, 0.0)).xy;
        float inkLen = length(inkDir);
        float inkPx = uInkPx * (uRes.y / 1080.0) * clamp(${INK_NEAR.toFixed(1)} / max(-mvPosition.z, 0.1), 0.45, 1.15);
        inkPx = max(inkPx, 1.4);
        if (inkLen > 1e-5) gl_Position.xy += inkDir / inkLen * inkPx * 2.0 / uRes * gl_Position.w;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 uInkCol, uFogCol; uniform float uFogStart, uFogK;\nvoid main() {')
      .replace(
        'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
        'vec3 outgoingLight = mix(uInkCol, uFogCol, (1.-exp(-max(0.,length(vViewPosition)-uFogStart)*uFogK))*.85);',
      );
  };
  mat.customProgramCacheKey = () => 'ink';
  let hull: THREE.Mesh;
  if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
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

/* ---------------------------------------------------------------------------------------------------------------
 * The film's own shading for its characters, ported from C1's proof renderer (aranya-chars bake/proof/proof.js,
 * itself lau/glsl/shade.frag without paper and stipple). Kept as close to its text as the game allows, so the two stay
 * comparable line by line. The game adds the shadow map from the key, the scene's fog and a guard that keeps a prop
 * scaled to zero out of the ink; it drops the mood blend, which no shipped character uses.
 * -------------------------------------------------------------------------------------------------------------- */

const FILM_VS = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
attribute vec2 uv1;
varying vec2 vUv; varying vec2 vUv1; varying vec3 vN; varying vec4 vC; varying vec3 vPw; varying float vY;
void main(){
  #include <beginnormal_vertex>
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  #include <shadowmap_vertex>
  vUv = uv; vUv1 = uv1; vC = color; vY = position.y;
  vN = normalize(mat3(modelMatrix) * objectNormal);
  vPw = (modelMatrix * vec4(transformed, 1.)).xyz;
}`;

const FILM_FS = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform sampler2D tBase, tShade;
uniform float emissiveScale, edge, soft, hiAmt, air, fogStart, fogK;
uniform vec3 keyDir, keyCol, ambCol, rimDir, rimCol, bounceDir, bounceCol, envT, envM, envB, fogCol;
#ifdef FILM_FACE
uniform sampler2D tFace; uniform vec4 faceRect; uniform vec3 faceTint; uniform float flatAbove; uniform vec2 faceRamp;
#endif
#ifdef FILM_GILD
uniform sampler2D tGild; uniform float gild, unitM, time;
#endif
#ifdef FILM_BURN
uniform float burn;
#endif
varying vec2 vUv; varying vec2 vUv1; varying vec3 vN; varying vec4 vC; varying vec3 vPw; varying float vY;
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
vec3 hexc(float r, float g, float b){ return pow(vec3(r, g, b) / 255., vec3(2.2)); }
void main(){
  ivec2 tc = ivec2(vUv * vec2(textureSize(tShade, 0)));
  float cls = floor(texelFetch(tShade, tc, 0).a * ${CLASS_STEPS}. + .5);
  #ifdef FILM_CUTOUT
  if (cls < .5) discard;
  #endif
  #ifdef FILM_BURN
  float burnE = (vC.b * .93 + .05) - 1.03 * burn;
  if (burn > 0. && burnE < 0.) discard;
  #endif
  vec4 B = texture2D(tBase, vUv), S = texture2D(tShade, vUv);
  vec3 base = B.rgb, sh = S.rgb; float ao = B.a, ink = vC.r, mask = vC.g;
  bool gilt = false;
  #ifdef FILM_GILD
  if (gild > 0.) {
    float gt = texelFetch(tGild, ivec2(vUv * vec2(textureSize(tGild, 0))), 0).r, q = 1.15 * (gild - gt);
    if (gt > 0. && q > 0.) { base = hexc(255., 224., 168.); sh = hexc(128., 80., 48.); cls = 2.; ao *= .9; gilt = true; }
    else if (gt > 0. && gild < 1. && q > -.035) { base = mix(hexc(255., 90., 16.), hexc(255., 224., 128.), smoothstep(-.035, 0., q)) * (1.3 + .6 * sin(13. * time + 5. * vY / unitM)); cls = 4.; gilt = true; }
  }
  #endif
  #ifdef FILM_FACE
  if (!gilt && mask > 0. && vUv1.x >= 0. && vUv1.y >= 0. && vUv1.x <= 1. && vUv1.y <= 1.) {
    vec4 d = texture2D(tFace, faceRect.xy + vUv1 * faceRect.zw);
    float a = (faceRamp.y > 0. ? smoothstep(faceRamp.x, faceRamp.y, d.a) : d.a) * mask; base = mix(base, d.rgb, a); sh = mix(sh, d.rgb * faceTint, a); if (a > flatAbove) cls = 6.;
  }
  #endif
  #ifdef FILM_BURN
  if (burn > 0.) {
    if (burnE < .035) { cls = 4.; base = mix(vec3(3.2, 1.5, .35), vec3(1.6, .28, .03), burnE / .035); ink = 0.; }
    else if (burnE < .10) { float kb = smoothstep(.10, .035, burnE); base *= mix(vec3(1.), vec3(.22, .10, .06), kb); sh *= 1. - .8 * kb; }
  }
  #endif
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
  vec3 rd = normalize(vPw - cameraPosition);
  float dif = dot(n, keyDir) * .5 + .5;
  float k = smoothstep(edge - soft, edge + soft, dif * mix(.80, 1., ao)) * getShadowMask();
  vec3 kc = mix(vec3(lum(keyCol)), keyCol, .66);
  vec3 lit = mix(base * kc, vec3(lum(base)) * keyCol, .10), dark = sh * ambCol;
  dark *= mix(.80, 1., smoothstep(.08, .42, dif));
  vec3 c = mix(dark, lit, k);
  vec3 rc = mat3(viewMatrix) * reflect(rd, n);
  float fr = pow(1. - max(0., dot(-rd, n)), 3.);
  vec3 Lg = ambCol * .62 + keyCol * (.25 + .55 * k);
  if (cls < 1.5 || cls > 7.5) {
    float k2 = smoothstep(.78, .86, dif * ao) * k; c = mix(c, mix(base, vec3(1.), .20) * keyCol * 1.16, k2 * hiAmt * (cls > 7.5 ? .45 : 1.));
    c = mix(c, dark, smoothstep(.46, .95, 1. - abs(dot(rd, n))) * .34 * air);
    if (cls > 7.5) { float e = rc.y * .8 + rc.x * .35; c += base * keyCol * (smoothstep(.30, .42, e) - smoothstep(.50, .66, e)) * .20 * k; }
  } else if (cls < 2.5) {
    float e = rc.y * .62 + rc.x * .28; float bands = smoothstep(-.35, -.25, e) * .45 + smoothstep(.05, .12, e) * .60 + smoothstep(.55, .62, e) * 1.3;
    vec3 g = mix(hexc(85., 38., 10.), hexc(201., 134., 42.), smoothstep(0., .5, bands)); g = mix(g, hexc(244., 207., 106.), smoothstep(.5, 1.05, bands)); g = mix(g, hexc(255., 246., 207.) * 1.6, smoothstep(1.3, 2.2, bands));
    vec3 env = mix(envB, envM, smoothstep(-.7, .0, rc.y)); env = mix(env, envT, smoothstep(.1, .8, rc.y));
    c = g * base * 1.55 * mix(vec3(lum(Lg)), Lg, .75) * env * mix(.55, 1., ao);
    float sp = smoothstep(.93, .985, dot(reflect(rd, n), keyDir)); c += keyCol * sp * .9;
  } else if (cls < 3.5) {
    c = mix(sh, base, smoothstep(.2, .9, dif)) * Lg; vec3 r = reflect(rd, n); c += keyCol * pow(max(0., dot(r, keyDir)), 28.) * 1.4 + base * .6 * Lg * fr;
  } else if (cls < 4.5) { c = base * emissiveScale; }
  else if (cls < 5.5) { float hb = smoothstep(.10, .0, abs(dot(mat3(viewMatrix) * n, vec3(-.25, .92, .0)) - .62)) * .8; c += base * keyCol * hb * k * 1.2; }
  else if (cls < 6.5) { c = base * mix(ambCol, keyCol, .55); }
  else { float e = rc.y * .7 + rc.x * .2; float b2 = smoothstep(-.2, -.1, e) * .35 + smoothstep(.2, .26, e) * .5 + smoothstep(.6, .66, e) * 1.2; c = base * Lg * (.35 + b2) + keyCol * smoothstep(.95, .99, dot(reflect(rd, n), keyDir)) * .6; }
  if (cls < 3.5 || cls > 4.5) {
    float rim = smoothstep(.30, .50, fr * max(0., dot(n, rimDir) * .9 + .35)); c += rimCol * rim * (cls > 5.5 && cls < 6.5 ? 0. : 1.) * mix(.4, 1., ao) * smoothstep(.22, .52, ink);
    if (cls < 1.5 || cls > 4.5) c += base * bounceCol * max(0., dot(n, bounceDir));
  }
  c = mix(c, fogCol, 1. - exp(-max(0., length(vPw - cameraPosition) - fogStart) * fogK));
  gl_FragColor = vec4(c, 1.);
  #include <colorspace_fragment>
}`;

/**
 * The film's ink at a constant width in pixels (the light's `ink` at 1080 lines) times COLOR_0.r. A vertex whose skinned
 * normal has shrunk below the rest skin's scale belongs to a prop scaled toward zero, and its push shrinks with it, so a
 * hidden prop leaves no ink behind.
 */
const FILM_INK_VS = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform float inkPx, skinScale; uniform vec2 res; varying float vInk; varying float vDist;
void main(){
  #include <beginnormal_vertex>
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  vec4 mv = modelViewMatrix * vec4(transformed, 1.);
  vec4 cp = projectionMatrix * mv;
  float live = min(length(objectNormal) / (skinScale * max(length(normal), 1e-3)), 1.);
  vec3 vn = normalize(normalMatrix * objectNormal + 1e-6);
  cp.xy += normalize(vn.xy + 1e-6) * inkPx * (res.y / 1080.) * color.r * live / res * 2. * cp.w;
  gl_Position = cp; vInk = color.r * live; vDist = length(mv.xyz);
}`;

const FILM_INK_FS = /* glsl */ `
uniform vec3 inkCol, fogCol; uniform float fogStart, fogK; varying float vInk; varying float vDist;
void main(){ if (vInk < .004) discard; gl_FragColor = vec4(mix(inkCol, fogCol, (1. - exp(-max(0., vDist - fogStart) * fogK)) * .85), 1.);
#include <colorspace_fragment>
}`;

/** The film character's textures, as the glb's material extras name them. */
export interface FilmMaps {
  readonly base: THREE.Texture;
  readonly shade: THREE.Texture;
  readonly face: THREE.Texture | null;
  readonly gild: THREE.Texture | null;
}

/** The body, its ink and (for a cut-out figure) its shadow caster, with the uniforms the hero writes as it plays. */
export interface FilmMaterials {
  readonly body: THREE.ShaderMaterial;
  readonly ink: THREE.ShaderMaterial;
  readonly depth: THREE.MeshDepthMaterial | null;
  readonly faceRect: U<THREE.Vector4>;
  readonly gild: U<number>;
  readonly burn: U<number>;
}

/**
 * `skinScale` is how much the skin scales a normal in the rest pose. A quantized mesh's skin carries its
 * dequantization scale, so a normal's skinned length means nothing until divided by it.
 */
export function filmMaterials(light: FilmLight, film: FilmLook, maps: FilmMaps, metresPerFilmUnit: number, skinScale: number): FilmMaterials {
  const s = toonShared(light);
  const faceRect = { value: new THREE.Vector4(0, 0, 1, 1) };
  const gild = { value: 0 };
  const burn = { value: 0 };
  const defines: Record<string, string> = {};
  if (maps.face) defines.FILM_FACE = '';
  if (film.gild && maps.gild) defines.FILM_GILD = '';
  if (film.burn) defines.FILM_BURN = '';
  if (film.cutout) defines.FILM_CUTOUT = '';
  const dir = (d: Vec3) => new THREE.Vector3(...d).normalize();
  const body = new THREE.ShaderMaterial({
    vertexShader: FILM_VS,
    fragmentShader: FILM_FS,
    vertexColors: true,
    side: THREE.DoubleSide,
    lights: true,
    defines,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      tBase: { value: maps.base },
      tShade: { value: maps.shade },
      tFace: { value: maps.face },
      faceRect,
      faceTint: { value: v3(film.face.shadowTint) },
      flatAbove: { value: film.face.flatAbove },
      faceRamp: { value: new THREE.Vector2(...(film.face.alphaRamp ?? [0, 0])) },
      tGild: { value: maps.gild },
      gild,
      burn,
      unitM: { value: metresPerFilmUnit },
      time: s.time,
      emissiveScale: { value: film.emissiveScale },
      keyDir: { value: dir(light.key) },
      keyCol: { value: v3(light.keyCol) },
      ambCol: { value: v3(light.amb) },
      rimDir: { value: dir(light.rim) },
      rimCol: { value: v3(light.rimCol) },
      bounceDir: { value: dir(light.bounce) },
      bounceCol: { value: v3(light.bounceCol) },
      envT: { value: v3(light.envT) },
      envM: { value: v3(light.envM) },
      envB: { value: v3(light.envB) },
      edge: s.edge,
      soft: s.soft,
      hiAmt: { value: light.hi },
      air: { value: light.air },
      fogCol: s.fogCol,
      fogStart: s.fogStart,
      fogK: s.fogK,
    },
  });
  const ink = new THREE.ShaderMaterial({
    vertexShader: FILM_INK_VS,
    fragmentShader: FILM_INK_FS,
    vertexColors: true,
    side: THREE.BackSide,
    uniforms: { inkPx: s.inkPx, skinScale: { value: skinScale }, res: s.res, inkCol: s.inkCol, fogCol: s.fogCol, fogStart: s.fogStart, fogK: s.fogK },
  });
  // The depth pass samples, so its cut can soften at an island's edge; the shadow it casts is all that shows of it.
  const depth = film.cutout ? new THREE.MeshDepthMaterial({ map: maps.shade, alphaTest: 0.5 / CLASS_STEPS }) : null;
  return { body, ink, depth, faceRect, gild, burn };
}
