import * as THREE from 'three';
import type { LightKey } from '../sim/stage';

/**
 * The air of a beat, drawn around the eye wherever it goes: gold motes in the morning, fireflies at dusk, embers
 * under the red sky, rain in the rain. Each is one draw: the points wrap through a box centred on the eye in the
 * vertex shader, so a frame costs one uniform write, not a loop over particles.
 */
export interface StoryAir {
  update(eye: readonly [number, number, number], now: number): void;
  dispose(): void;
}

interface Kind {
  readonly count: number;
  readonly box: readonly [number, number, number];
  readonly vel: readonly [number, number, number];
  readonly wander: number;
  readonly colour: number;
  readonly size: number;
  readonly opacity: number;
  /** Rain is drawn as streaks along its fall; the rest as soft points that pulse. */
  readonly streak: boolean;
  readonly blink: number;
}

const AIR: Readonly<Record<LightKey, readonly Kind[]>> = {
  morning: [{ count: 260, box: [26, 9, 26], vel: [0.12, 0.05, 0.06], wander: 0.35, colour: 0xffe2a0, size: 0.045, opacity: 0.75, streak: false, blink: 0.25 }],
  dusk: [
    { count: 120, box: [26, 6, 26], vel: [0.05, 0.02, 0.04], wander: 0.6, colour: 0xd8ff7a, size: 0.06, opacity: 0.9, streak: false, blink: 1 },
    { count: 160, box: [26, 9, 26], vel: [0.08, 0.03, 0.05], wander: 0.3, colour: 0xffc28a, size: 0.035, opacity: 0.45, streak: false, blink: 0.2 },
  ],
  'red-sky': [{ count: 240, box: [28, 12, 28], vel: [0.35, 0.9, 0.2], wander: 0.5, colour: 0xff7a2a, size: 0.05, opacity: 0.9, streak: false, blink: 0.7 }],
  rain: [{ count: 1800, box: [30, 16, 30], vel: [-1.2, -13, 0.6], wander: 0, colour: 0xaab8c8, size: 0.4, opacity: 0.32, streak: true, blink: 0 }],
};

const VERT = `
uniform vec3 uEye; uniform vec3 uBox; uniform vec3 uVel; uniform float uTime; uniform float uWander; uniform float uSize; uniform float uStreak;
attribute vec4 seed; attribute float tail;
varying float vPulse; varying float vFade;
void main(){
  vec3 p = seed.xyz * uBox + uVel * uTime + uWander * vec3(sin(uTime * 0.7 + seed.w * 6.28), sin(uTime * 0.5 + seed.w * 11.0), cos(uTime * 0.6 + seed.w * 7.0));
  p = mod(p - uEye + uBox * 0.5, uBox) - uBox * 0.5 + uEye;
  p -= normalize(uVel) * tail * uSize * uStreak;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // Clamped, and faded out close to the lens: a mote a hand from the eye would be a blot, not a speck.
  gl_PointSize = min(uSize * 900.0 / -mv.z, 7.0);
  vPulse = seed.w;
  vec3 d = abs(p - uEye) / (uBox * 0.5);
  vFade = (1.0 - smoothstep(0.7, 1.0, max(d.x, max(d.y, d.z)))) * smoothstep(1.0, 3.0, -mv.z);
}`;

const FRAG = `
uniform vec3 uCol; uniform float uOpacity; uniform float uTime; uniform float uBlink; uniform float uStreak;
varying float vPulse; varying float vFade;
void main(){
  float a = 1.0;
  if (uStreak < 0.5) { vec2 q = gl_PointCoord * 2.0 - 1.0; a = smoothstep(1.0, 0.1, dot(q, q)); }
  float pulse = mix(1.0, 0.5 + 0.5 * sin(uTime * (2.0 + vPulse * 3.0) + vPulse * 40.0), uBlink);
  gl_FragColor = vec4(uCol * pulse, a * uOpacity * vFade * pulse);
}`;

export function createStoryAir(scene: THREE.Scene, light: LightKey): StoryAir {
  const parts: { obj: THREE.Points | THREE.LineSegments; mat: THREE.ShaderMaterial }[] = [];
  for (const k of AIR[light]) {
    const verts = k.streak ? 2 : 1;
    const seed = new Float32Array(k.count * verts * 4);
    const tail = new Float32Array(k.count * verts);
    for (let i = 0; i < k.count; i += 1) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let v = 0; v < verts; v += 1) {
        seed.set(s, (i * verts + v) * 4);
        tail[i * verts + v] = v;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(k.count * verts * 3), 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    geo.setAttribute('tail', new THREE.BufferAttribute(tail, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: k.streak ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: {
        uEye: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...k.box) }, uVel: { value: new THREE.Vector3(...k.vel) },
        uTime: { value: 0 }, uWander: { value: k.wander }, uSize: { value: k.size }, uStreak: { value: k.streak ? 1 : 0 },
        uCol: { value: new THREE.Color(k.colour) }, uOpacity: { value: k.opacity }, uBlink: { value: k.blink },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    const obj = k.streak ? new THREE.LineSegments(geo, mat) : new THREE.Points(geo, mat);
    obj.frustumCulled = false;
    obj.renderOrder = 960;
    obj.matrixAutoUpdate = false;
    scene.add(obj);
    obj.updateMatrixWorld(true);
    parts.push({ obj, mat });
  }
  return {
    update(eye, now) {
      for (const p of parts) {
        p.mat.uniforms.uEye!.value.set(eye[0], eye[1], eye[2]);
        p.mat.uniforms.uTime!.value = now % 10000;
      }
    },
    dispose() {
      for (const p of parts) {
        scene.remove(p.obj);
        p.obj.geometry.dispose();
        p.mat.dispose();
      }
    },
  };
}
