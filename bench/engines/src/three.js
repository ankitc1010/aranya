import {
  AnimationMixer, BufferAttribute, BufferGeometry, Box3, Color, DataTexture, DirectionalLight, Fog, HemisphereLight,
  InstancedMesh, LoopRepeat, Mesh, MeshToonMaterial, NearestFilter, PCFShadowMap, PerspectiveCamera, RedFormat,
  Scene, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CFG, NOANIM, TUNED, grassGeometry, grassMatrices, groundGeometry, robotPlacements, run, setupCanvas, showError } from './common.js';

async function main() {
  const { canvas, dpr } = setupCanvas();
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
  renderer.setPixelRatio(dpr);
  renderer.setSize(CFG.canvasCssW, CFG.canvasCssH, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  scene.background = new Color(CFG.fogColor);
  scene.fog = new Fog(CFG.fogColor, CFG.fogNear, CFG.fogFar);
  const camera = new PerspectiveCamera(45, CFG.canvasCssW / CFG.canvasCssH, 0.1, 100);
  camera.position.set(0, 6.5, 11);
  camera.lookAt(0, 0.8, 0);

  scene.add(new HemisphereLight(0xdde8ff, 0x556644, 1.2));
  const sun = new DirectionalLight(0xfff1d8, 2.2);
  sun.position.set(-CFG.lightDir[0], -CFG.lightDir[1], -CFG.lightDir[2]);
  sun.castShadow = true;
  sun.shadow.mapSize.set(CFG.shadowMap, CFG.shadowMap);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
  scene.add(sun);

  const ramp = new DataTexture(new Uint8Array([90, 170, 255]), 3, 1, RedFormat);
  ramp.minFilter = ramp.magFilter = NearestFilter;
  ramp.needsUpdate = true;
  const toon = (hex) => new MeshToonMaterial({ color: hex, gradientMap: ramp });

  const g = groundGeometry();
  const groundGeo = new BufferGeometry();
  groundGeo.setAttribute('position', new BufferAttribute(g.positions, 3));
  groundGeo.setAttribute('normal', new BufferAttribute(g.normals, 3));
  groundGeo.setAttribute('uv', new BufferAttribute(g.uvs, 2));
  groundGeo.setIndex(new BufferAttribute(g.indices, 1));
  const ground = new Mesh(groundGeo, toon(0x6f8f4a));
  ground.receiveShadow = true;
  scene.add(ground);

  const b = grassGeometry();
  const grassGeo = new BufferGeometry();
  grassGeo.setAttribute('position', new BufferAttribute(b.positions, 3));
  grassGeo.setAttribute('normal', new BufferAttribute(b.normals, 3));
  grassGeo.setIndex(new BufferAttribute(b.indices, 1));
  const grassMat = toon(0x9bd05a);
  grassMat.side = 2;
  const grass = new InstancedMesh(grassGeo, grassMat, CFG.grassCount);
  grass.instanceMatrix.array.set(grassMatrices());
  grass.receiveShadow = true;
  grass.frustumCulled = false;
  scene.add(grass);
  if (TUNED) {
    for (const o of [ground, grass]) {
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    }
  }

  const gltf = await new GLTFLoader().loadAsync(CFG.modelUrl);
  const toonByColor = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const key = o.material.color.getHex();
    if (!toonByColor.has(key)) toonByColor.set(key, toon(key));
    o.material = toonByColor.get(key);
    o.castShadow = true;
  });
  const clipA = gltf.animations.find((c) => c.name === CFG.clipA);
  const clipB = gltf.animations.find((c) => c.name === CFG.clipB);
  const modelHeight = new Box3().setFromObject(gltf.scene).getSize(new (scene.position.constructor)()).y;
  const scale = CFG.robotHeight / modelHeight;

  const robots = robotPlacements().map((p) => {
    const root = clone(gltf.scene);
    root.position.set(p.x, p.y, p.z);
    root.rotation.y = p.yaw;
    root.scale.setScalar(scale);
    scene.add(root);
    const mixer = new AnimationMixer(root);
    const actions = [mixer.clipAction(clipA), mixer.clipAction(clipB)];
    actions.forEach((a) => a.setLoop(LoopRepeat, Infinity));
    if (!NOANIM) {
      actions[0].play();
      mixer.update(p.offset);
    }
    return { mixer, actions, cur: 0, timer: p.offset % CFG.swapEvery };
  });

  const frame = (dt) => {
    for (const r of NOANIM ? [] : robots) {
      r.timer += dt;
      if (r.timer >= CFG.swapEvery) {
        r.timer -= CFG.swapEvery;
        const from = r.actions[r.cur];
        r.cur = 1 - r.cur;
        r.actions[r.cur].reset().play().crossFadeFrom(from, CFG.fade, false);
      }
      r.mixer.update(dt);
    }
    renderer.render(scene, camera);
  };
  frame(1 / 60);
  const tLoaded = performance.now();
  run({
    engine: 'three',
    canvas,
    frame,
    tLoaded,
    engineStats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, modelHeight }),
  });
}

main().catch(showError);
