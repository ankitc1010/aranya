import * as THREE from 'three';
import type { FilmLight } from './toon';

/**
 * The sky: one full-screen triangle at the far plane, drawn after the opaque scene so only the pixels nothing covered
 * are shaded. Fog colour at the horizon, then the film's middle and top colours, with a soft sun toward the key.
 */
export function createSky(light: FilmLight): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const col = (c: readonly number[]) => new THREE.Vector3(c[0], c[1], c[2]);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uInvProj: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uTop: { value: col(light.envT) },
      uMid: { value: col(light.envM) },
      uBottom: { value: col(light.envB) },
      uFog: { value: col(light.fogCol) },
      uSun: { value: new THREE.Vector3(...light.key).normalize() },
      uKeyCol: { value: col(light.keyCol) },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uInvProj, uCamWorld;
      varying vec3 vDir;
      void main() {
        gl_Position = vec4(position.xy, 1.0, 1.0);
        vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
        vDir = mat3(uCamWorld) * (v.xyz / v.w);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uMid, uBottom, uFog, uSun, uKeyCol;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 c = mix(uFog, uMid, smoothstep(0.0, 0.22, y));
        c = mix(c, uTop, smoothstep(0.18, 0.75, y));
        c = mix(c, mix(uFog, uBottom, 0.5), smoothstep(0.0, -0.25, y));
        float s = dot(d, uSun);
        c += uKeyCol * (smoothstep(0.985, 0.992, s) * 0.9 + pow(max(s, 0.0), 24.0) * 0.28);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
  });
  const sky = new THREE.Mesh(g, mat);
  sky.frustumCulled = false;
  sky.renderOrder = 1000;
  return sky;
}

export function updateSky(sky: THREE.Mesh, camera: THREE.Camera): void {
  const u = (sky.material as THREE.ShaderMaterial).uniforms;
  (u.uInvProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
  (u.uCamWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);
}
