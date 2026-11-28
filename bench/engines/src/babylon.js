import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene, ScenePerformancePriority } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import '@babylonjs/core/Animations/animatable';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import { CellMaterial } from '@babylonjs/materials/cell/cellMaterial';
import { CFG, NOANIM, TUNED, grassGeometry, grassMatrices, groundGeometry, robotPlacements, run, setupCanvas, showError } from './common.js';

const hex = (h) => new Color3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);

async function main() {
  const { canvas, dpr } = setupCanvas();
  const engine = new Engine(canvas, false, { powerPreference: 'high-performance', alpha: false, stencil: false, preserveDrawingBuffer: false });
  engine.setHardwareScalingLevel(1 / dpr);
  engine.resize();

  const scene = new Scene(engine);
  if (TUNED) {
    scene.performancePriority = ScenePerformancePriority.Aggressive;
    scene.skipPointerMovePicking = true;
    scene.autoClear = true;
  }
  scene.useRightHandedSystem = true;
  scene.clearColor = Color4.FromColor3(hex(CFG.fogColor), 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = hex(CFG.fogColor);
  scene.fogStart = CFG.fogNear;
  scene.fogEnd = CFG.fogFar;

  const camera = new FreeCamera('cam', new Vector3(0, 6.5, 11), scene);
  camera.setTarget(new Vector3(0, 0.8, 0));
  camera.fov = (45 * Math.PI) / 180;
  camera.minZ = 0.1;
  camera.maxZ = 100;

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.diffuse = hex(0xdde8ff);
  hemi.groundColor = hex(0x556644);
  hemi.intensity = 0.9;
  const sun = new DirectionalLight('sun', new Vector3(...CFG.lightDir).normalize(), scene);
  sun.position = new Vector3(-CFG.lightDir[0], -CFG.lightDir[1], -CFG.lightDir[2]);
  sun.diffuse = hex(0xfff1d8);
  sun.intensity = 1.2;
  sun.autoUpdateExtends = false;
  sun.autoCalcShadowZBounds = false;
  Object.assign(sun, { orthoLeft: -10, orthoRight: 10, orthoTop: 10, orthoBottom: -10, shadowMinZ: 1, shadowMaxZ: 40 });
  const shadows = new ShadowGenerator(CFG.shadowMap, sun);
  shadows.usePercentageCloserFiltering = true;

  const toon = (color) => {
    const m = new CellMaterial('cell', scene);
    m.diffuseColor = hex(color);
    m.computeHighLevel = true;
    return m;
  };

  const g = groundGeometry();
  const ground = new Mesh('ground', scene);
  const gd = new VertexData();
  const flipped = g.indices.slice();
  for (let i = 0; i < flipped.length; i += 3) [flipped[i + 1], flipped[i + 2]] = [flipped[i + 2], flipped[i + 1]];
  Object.assign(gd, { positions: g.positions, normals: g.normals, uvs: g.uvs, indices: flipped });
  gd.applyToMesh(ground);
  ground.material = toon(0x6f8f4a);
  ground.receiveShadows = true;

  const b = grassGeometry();
  const grass = new Mesh('grass', scene);
  const bd = new VertexData();
  Object.assign(bd, { positions: b.positions, normals: b.normals, indices: b.indices });
  bd.applyToMesh(grass);
  const grassMat = toon(0x9bd05a);
  grassMat.backFaceCulling = false;
  grass.material = grassMat;
  grass.thinInstanceSetBuffer('matrix', grassMatrices(), 16, true);
  grass.receiveShadows = true;
  grass.alwaysSelectAsActiveMesh = true;

  const container = await LoadAssetContainerAsync(CFG.modelUrl, scene, { pluginOptions: { gltf: { animationStartMode: 0 } } });
  const toonByColor = new Map();
  const robots = robotPlacements().map((p) => {
    const inst = container.instantiateModelsToScene((n) => n, false);
    const root = inst.rootNodes[0];
    root.position = new Vector3(p.x, p.y, p.z);
    root.rotation = new Vector3(0, p.yaw, 0);
    root.scaling = new Vector3(1, 1, 1).scale(CFG.robotHeight / CFG.modelHeight);
    for (const m of root.getChildMeshes()) {
      const c = m.material.albedoColor;
      const key = ((c.r * 255) << 16) | ((c.g * 255) << 8) | (c.b * 255);
      if (!toonByColor.has(key)) toonByColor.set(key, toon(key));
      m.material = toonByColor.get(key);
      if (TUNED) {
        m.isPickable = false;
        m.doNotSyncBoundingInfo = true;
        m.alwaysSelectAsActiveMesh = true;
      }
    }
    shadows.addShadowCaster(root, true);
    const groups = inst.animationGroups;
    groups.forEach((a) => a.stop());
    const clips = [groups.find((a) => a.name === CFG.clipA), groups.find((a) => a.name === CFG.clipB)];
    if (!NOANIM) clips[0].start(true, 1, clips[0].from, clips[0].to);
    return { clips, cur: 0, timer: p.offset % CFG.swapEvery, fading: -1 };
  });

  const frame = (dt) => {
    for (const r of NOANIM ? [] : robots) {
      r.timer += dt;
      if (r.timer >= CFG.swapEvery) {
        r.timer -= CFG.swapEvery;
        const next = 1 - r.cur;
        const to = r.clips[next];
        to.start(true, 1, to.from, to.to);
        to.setWeightForAllAnimatables(0);
        r.fading = 0;
      }
      if (r.fading >= 0) {
        r.fading += dt;
        const w = Math.min(r.fading / CFG.fade, 1);
        const from = r.clips[r.cur];
        const to = r.clips[1 - r.cur];
        from.setWeightForAllAnimatables(1 - w);
        to.setWeightForAllAnimatables(w);
        if (w >= 1) {
          from.stop();
          to.setWeightForAllAnimatables(1);
          r.cur = 1 - r.cur;
          r.fading = -1;
        }
      }
    }
    engine.beginFrame();
    engine._drawCalls.fetchNewFrame();
    scene.render();
    engine.endFrame();
  };
  frame(1 / 60);
  const tLoaded = performance.now();
  run({
    engine: 'babylon',
    canvas,
    frame,
    tLoaded,
    engineStats: () => ({ calls: engine._drawCalls.current, activeMeshes: scene.getActiveMeshes().length, meshes: scene.meshes.length }),
  });
}

main().catch(showError);
