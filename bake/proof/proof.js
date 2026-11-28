// A baked film character in three.js with the film's toon shading (lau/glsl/shade.frag, without cast shadows, paper and stipple)
// and inverted-hull ink.  ?cfg=<json> names the glb, its sidecar, the clip and time, the light and the cameras.  The canvas holds
// one column per camera: the shaded picture on top and the bare silhouette (no ink) under it, for the comparison against the film.
addEventListener('error', (e) => { document.title = 'error: ' + e.message; });
addEventListener('unhandledrejection', (e) => { document.title = 'error: ' + e.reason; });
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const cfg = await (await fetch(new URLSearchParams(location.search).get('cfg'))).json();
const side = await (await fetch(cfg.sidecar)).json();
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(cfg.glb);
const K = side.metresPerFilmUnit;
// a figure whose colours change by a uniform carries one material per look (KHR_materials_variants); cfg.mood mixes the first two
const mats = gltf.parser.json.materials, mv = side.material.moodVariants, byVariant = (v) => mats.find((m) => m.extras.variant === v);
const tex = (mv ? byVariant(mv[0]) : mats[0]).extras.textures, tex2 = (mv ? byVariant(mv[1]) : mats[0]).extras.textures;
const load = async (i) => { if (i === undefined) return new THREE.DataTexture(new Uint8Array(4), 1, 1); const t = await gltf.parser.getDependency('texture', i); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
const [tBase, tShade, tFace, tBase2, tShade2] = await Promise.all([load(tex.base), load(tex.shade), load(tex.face), load(tex2.base), load(tex2.shade)]);
const cutout = side.material.cutout ? 1 : 0, burnOn = side.material.burn ? 1 : 0;
// Maricha's gild threshold (sidecar material.gild): data, not colour, so no sRGB decode
const tGild = tex.gild === undefined ? null : await gltf.parser.getDependency('texture', tex.gild);
const L = cfg.light;
const v3 = (a) => new THREE.Vector3(...a);
const dir = (a) => v3(a).normalize();

const skinVS = `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
attribute vec2 uv1;
varying vec2 vUv; varying vec2 vUv1; varying vec3 vN; varying vec4 vC; varying vec3 vPw; varying float vY;
void main(){
  #include <beginnormal_vertex>
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  vUv = uv; vUv1 = uv1; vC = color; vY = position.y;
  vN = normalize(mat3(modelMatrix) * objectNormal);
  vec4 wp = modelMatrix * vec4(transformed, 1.); vPw = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// class 0 in the shade atlas is no surface (a feather's or a pennon's cut-out); COLOR_0.b is the deer's burn threshold
const cutFS = `
uniform sampler2D tShade; uniform float cutout, burnOn, burn;
varying vec2 vUv; varying vec4 vC;
float burnEdge(){ return (vC.b * .93 + .05) - 1.03 * burn; }
bool gone(){
  if (cutout > .5 && texelFetch(tShade, ivec2(vUv * vec2(textureSize(tShade, 0))), 0).a < .5 / 8.) return true;
  return burnOn > .5 && burn > 0. && burnEdge() < 0.;
}`;
const toonFS = cutFS + `
uniform sampler2D tBase, tFace, tBase2, tShade2, tGild; uniform float faceCell, flatAbove, mood, emissiveScale, gild, hasGild, unitM; uniform vec3 faceTint; uniform vec2 faceRamp;
uniform vec3 keyDir, keyCol, ambCol, rimDir, rimCol, bounceDir, bounceCol, envT, envM, envB;
uniform float edge, soft, hiAmt, air;
varying vec2 vUv1; varying vec3 vN; varying vec3 vPw; varying float vY;
float lum(vec3 c){ return dot(c, vec3(.2126, .7152, .0722)); }
vec3 hexc(float r, float g, float b){ return pow(vec3(r, g, b) / 255., vec3(2.2)); }
void main(){
  if (gone()) discard;
  vec4 B = mix(texture2D(tBase, vUv), texture2D(tBase2, vUv), mood), S = mix(texture2D(tShade, vUv), texture2D(tShade2, vUv), mood);
  ivec2 tc = ivec2(vUv * vec2(textureSize(tShade, 0))); float cls = floor((mood <= .5 ? texelFetch(tShade, tc, 0).a : texelFetch(tShade2, tc, 0).a) * 8. + .5);
  vec3 base = B.rgb, sh = S.rgb; float ao = B.a, ink = vC.r, mask = vC.g;
  bool gilt = false;
  if (hasGild > .5 && gild > 0.) {
    float gt = texelFetch(tGild, ivec2(vUv * vec2(textureSize(tGild, 0))), 0).r, q = 1.15 * (gild - gt);
    if (gt > 0. && q > 0.) { base = hexc(255., 224., 168.); sh = hexc(128., 80., 48.); cls = 2.; ao *= .9; gilt = true; }
    else if (gt > 0. && gild < 1. && q > -.035) { base = mix(hexc(255., 90., 16.), hexc(255., 224., 128.), smoothstep(-.035, 0., q)) * (1.3 + .6 * sin(5. * vY / unitM)); cls = 4.; gilt = true; }
  }
  if (!gilt && mask > 0. && vUv1.x >= 0. && vUv1.y >= 0. && vUv1.x <= 1. && vUv1.y <= 1.) {
    vec2 cell = vec2(mod(faceCell, 4.), floor(faceCell / 4.)); vec4 d = texture2D(tFace, (cell + vUv1) / 4.);
    float a = (faceRamp.y > 0. ? smoothstep(faceRamp.x, faceRamp.y, d.a) : d.a) * mask; base = mix(base, d.rgb, a); sh = mix(sh, d.rgb * faceTint, a); if (a > flatAbove) cls = 6.;
  }
  if (burnOn > .5 && burn > 0.) { float e = burnEdge();
    if (e < .035) { cls = 4.; base = mix(vec3(3.2, 1.5, .35), vec3(1.6, .28, .03), e / .035); ink = 0.; }
    else if (e < .10) { float k = smoothstep(.10, .035, e); base *= mix(vec3(1.), vec3(.22, .10, .06), k); sh *= 1. - .8 * k; } }
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.);
  vec3 rd = normalize(vPw - cameraPosition);
  float dif = dot(n, keyDir) * .5 + .5;
  float k = smoothstep(edge - soft, edge + soft, dif * mix(.80, 1., ao));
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
  gl_FragColor = vec4(c, 1.);
  #include <colorspace_fragment>
}`;

const inkVS = `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
uniform float px; uniform vec2 res; varying float vInk;
void main(){
  #include <beginnormal_vertex>
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  vec4 cp = projectionMatrix * modelViewMatrix * vec4(transformed, 1.);
  vec3 vn = normalize(normalMatrix * objectNormal);
  cp.xy += normalize(vn.xy + 1e-6) * px * color.r / res * 2. * cp.w;
  gl_Position = cp; vInk = color.r;
}`;
// a hull with no push would only fight the surface it lies on (a feather's back): where the ink weight is 0 there is no hull
const inkFS = `uniform vec3 inkCol; varying float vInk; void main(){ if (vInk < .004) discard; gl_FragColor = vec4(inkCol, 1.);
#include <colorspace_fragment>
}`;

const toon = new THREE.ShaderMaterial({
  vertexShader: skinVS, fragmentShader: toonFS, vertexColors: true, side: THREE.DoubleSide,
  uniforms: {
    tBase: { value: tBase }, tShade: { value: tShade }, tFace: { value: tFace }, faceCell: { value: 0 },
    tBase2: { value: tBase2 }, tShade2: { value: tShade2 }, mood: { value: cfg.mood ?? 0 }, emissiveScale: { value: side.material.emissiveScale ?? 1 }, cutout: { value: cutout }, burnOn: { value: burnOn }, burn: { value: 0 },
    tGild: { value: tGild }, hasGild: { value: tGild ? 1 : 0 }, gild: { value: 0 }, unitM: { value: K },
    faceTint: { value: v3(side.face?.shadowTint ?? [1, 1, 1]) }, flatAbove: { value: side.face?.flatAbove ?? 1 }, faceRamp: { value: new THREE.Vector2(...(side.face?.alphaRamp ?? [0, 0])) },
    keyDir: { value: dir(L.key) }, keyCol: { value: v3(L.keyCol) }, ambCol: { value: v3(L.amb) }, rimDir: { value: dir(L.rim) }, rimCol: { value: v3(L.rimCol) },
    bounceDir: { value: dir(L.bounce) }, bounceCol: { value: v3(L.bounceCol) }, envT: { value: v3(L.envT) }, envM: { value: v3(L.envM) }, envB: { value: v3(L.envB) },
    edge: { value: L.edge }, soft: { value: L.soft }, hiAmt: { value: L.hi }, air: { value: L.air },
  },
});
const inkMat = new THREE.ShaderMaterial({
  vertexShader: inkVS, fragmentShader: inkFS, vertexColors: true, side: THREE.BackSide,
  uniforms: { px: { value: L.ink * cfg.h / 1080 }, res: { value: new THREE.Vector2(cfg.w, cfg.h) }, inkCol: { value: v3(L.inkCol) } },
});
const white = new THREE.ShaderMaterial({ vertexShader: skinVS, fragmentShader: cutFS + 'void main(){ if (gone()) discard; gl_FragColor = vec4(1.); }', vertexColors: true, side: THREE.DoubleSide,
  uniforms: { tShade: toon.uniforms.tShade, cutout: toon.uniforms.cutout, burnOn: toon.uniforms.burnOn, burn: toon.uniforms.burn } });

let body; gltf.scene.traverse((o) => { if (o.isSkinnedMesh) body = o; });
body.material = toon; body.frustumCulled = false;
const ink = new THREE.SkinnedMesh(body.geometry, inkMat); ink.bind(body.skeleton, body.bindMatrix); ink.frustumCulled = false; body.parent.add(ink);
const scene = new THREE.Scene(); scene.add(gltf.scene);
const str = side.gear?.string; const strLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([0, 1, 2].map(() => new THREE.Vector3())), new THREE.LineBasicMaterial({ color: str?.colour ?? '#fff' }));
strLine.frustumCulled = false; if (str) scene.add(strLine);
const placeString = () => { if (!str) return; scene.updateMatrixWorld(true); const p = strLine.geometry.attributes.position;
  str.bones.forEach((b, i) => { const v = body.skeleton.getBoneByName(b).localToWorld(v3(str.points[i])); p.setXYZ(i, v.x, v.y, v.z); }); p.needsUpdate = true; };
const mixer = new THREE.AnimationMixer(gltf.scene);
const action = (name) => mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, name));
const shots = cfg.shots ?? cfg.cams.map((c) => ({ ...c, clip: cfg.clip, t: cfg.t }));

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(cfg.w * shots.length, cfg.h * 2); renderer.setClearColor(0x000000, 0);
document.body.appendChild(renderer.domElement); renderer.setScissorTest(true);
const renderAll = () => { renderer.clear(); shots.forEach((c, i) => {
  mixer.stopAllAction(); const name = c.clip ?? cfg.clip; const a = action(name);
  if (!side.clips[name].loop) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
  a.play(); mixer.setTime(c.t); placeString();
  const fname = c.face ?? cfg.face ?? side.clips[c.clip ?? cfg.clip]?.face ?? 'neutral'; toon.uniforms.faceCell.value = side.face?.cells[fname] ?? 0;
  const ji = body.morphTargetDictionary?.[side.face?.jawMorph]; if (ji !== undefined) body.morphTargetInfluences[ji] = side.face.mouth?.[fname] ?? 0;
  const gv = side.clips[name].gild; toon.uniforms.gild.value = gv ? gv[Math.min(gv.length - 1, Math.round(c.t * 60))] : 0;
  const bc = side.clips[name].burn; toon.uniforms.burn.value = cfg.burn ?? (bc ? bc[Math.min(bc.length - 1, Math.round(c.t * 60))] : 0);
  // The film stops each ray at the first surface and drops the pixel where that surface has burnt away, so a burning body is drawn front
  // faces only (a hole shows what is behind the figure, not its inside), and without the inverted-hull ink, which would show through.
  const burning = toon.uniforms.burn.value > 0; toon.side = white.side = burning ? THREE.FrontSide : THREE.DoubleSide;
  const cam = new THREE.PerspectiveCamera(c.fov, cfg.w / cfg.h, .05, cfg.far ?? 200);
  cam.position.copy(v3(c.eye).multiplyScalar(K)); cam.lookAt(v3(c.at).multiplyScalar(K));
  for (const [row, mask] of [[1, false], [0, true]]) {
    renderer.setViewport(i * cfg.w, row * cfg.h, cfg.w, cfg.h); renderer.setScissor(i * cfg.w, row * cfg.h, cfg.w, cfg.h);
    ink.visible = !mask && !burning; strLine.visible = !mask; body.material = mask ? white : toon; renderer.render(scene, cam);
  }
}); };
// A pass can come back with a viewport left empty (seen one run in two while programs compile): read every viewport back, redraw until all hold pixels.
const gl = renderer.getContext();
const filled = (x, y) => { const px = new Uint8Array(cfg.w * cfg.h * 4); gl.readPixels(x, y, cfg.w, cfg.h, gl.RGBA, gl.UNSIGNED_BYTE, px); for (let k = 3; k < px.length; k += 4) if (px[k]) return true; return false; };
const covered = () => shots.every((c, i) => filled(i * cfg.w, 0) && filled(i * cfg.w, cfg.h));
let tries = 0;
do { renderAll(); await new Promise(requestAnimationFrame); tries++; } while (!covered() && tries < 8);
if (!covered()) throw new Error('a viewport stayed empty after 8 passes');
document.title = 'done';
