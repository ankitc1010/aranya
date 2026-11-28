import {
  AnimComponentSystem, AnimStateGraph, AppBase, AppOptions, BUFFER_STATIC, CameraComponentSystem, Color, ContainerHandler,
  CULLFACE_NONE, DEVICETYPE_WEBGL2, Entity, FOG_LINEAR, LightComponentSystem, Mesh, MeshInstance, PRIMITIVE_TRIANGLES,
  RenderComponentSystem, RESOLUTION_AUTO, SHADOW_PCF3_32F, StandardMaterial, TextureHandler, Vec3, VertexBuffer, VertexFormat,
  createGraphicsDevice,
} from 'playcanvas';
import { CFG, NOANIM, grassGeometry, grassMatrices, groundGeometry, robotPlacements, run, setupCanvas, showError } from './common.js';

const hex = (h) => new Color(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);

async function main() {
  const { canvas, dpr } = setupCanvas();
  const device = await createGraphicsDevice(canvas, { deviceTypes: [DEVICETYPE_WEBGL2], antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance', xrCompatible: false });
  device.maxPixelRatio = dpr;
  const options = new AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem, AnimComponentSystem];
  options.resourceHandlers = [TextureHandler, ContainerHandler];
  const app = new AppBase(canvas);
  app.init(options);
  app.setCanvasResolution(RESOLUTION_AUTO);
  app.scene.ambientLight = new Color(0.55, 0.6, 0.65);
  app.scene.fog.type = FOG_LINEAR;
  app.scene.fog.color = hex(CFG.fogColor);
  app.scene.fog.start = CFG.fogNear;
  app.scene.fog.end = CFG.fogFar;

  const camera = new Entity('cam');
  camera.addComponent('camera', { fov: 45, nearClip: 0.1, farClip: 100, clearColor: hex(CFG.fogColor) });
  camera.setPosition(0, 6.5, 11);
  camera.lookAt(0, 0.8, 0);
  app.root.addChild(camera);

  const sun = new Entity('sun');
  sun.addComponent('light', {
    type: 'directional', color: hex(0xfff1d8), intensity: 1.2, castShadows: true, shadowResolution: CFG.shadowMap,
    shadowType: SHADOW_PCF3_32F, shadowDistance: 40, normalOffsetBias: 0.05, shadowBias: 0.2, numCascades: 1,
  });
  sun.lookAt(new Vec3(...CFG.lightDir));
  sun.rotateLocal(90, 0, 0);
  app.root.addChild(sun);

  const standard = (color) => {
    const m = new StandardMaterial();
    m.diffuse = hex(color);
    m.metalness = 0;
    m.gloss = 0.1;
    m.useMetalness = true;
    m.update();
    return m;
  };

  const g = groundGeometry();
  const groundMesh = new Mesh(device);
  groundMesh.setPositions(g.positions);
  groundMesh.setNormals(g.normals);
  groundMesh.setUvs(0, g.uvs);
  groundMesh.setIndices(g.indices);
  groundMesh.update(PRIMITIVE_TRIANGLES);
  const ground = new Entity('ground');
  ground.addComponent('render', { meshInstances: [new MeshInstance(groundMesh, standard(0x6f8f4a))], castShadows: false, receiveShadows: true });
  app.root.addChild(ground);

  const b = grassGeometry();
  const bladeMesh = new Mesh(device);
  bladeMesh.setPositions(b.positions);
  bladeMesh.setNormals(b.normals);
  bladeMesh.setIndices(b.indices);
  bladeMesh.update(PRIMITIVE_TRIANGLES);
  const grassMat = standard(0x9bd05a);
  grassMat.cull = CULLFACE_NONE;
  grassMat.update();
  const grassMi = new MeshInstance(bladeMesh, grassMat);
  const vb = new VertexBuffer(device, VertexFormat.getDefaultInstancingFormat(device), CFG.grassCount, { usage: BUFFER_STATIC, data: grassMatrices().buffer });
  grassMi.setInstancing(vb);
  const grass = new Entity('grass');
  grass.addComponent('render', { meshInstances: [grassMi], castShadows: false, receiveShadows: true });
  app.root.addChild(grass);

  const asset = await new Promise((ok, ko) => {
    app.assets.loadFromUrl(CFG.modelUrl, 'container', (err, a) => (err ? ko(new Error(String(err))) : ok(a)));
  });
  const tracks = Object.fromEntries(asset.resource.animations.map((a) => [a.resource.name, a.resource]));
  const graph = new AnimStateGraph({
    layers: [{
      name: 'base',
      states: [{ name: 'START' }, { name: 'A', speed: 1, loop: true }, { name: 'B', speed: 1, loop: true }],
      transitions: [{ from: 'START', to: 'A', time: 0, priority: 0 }],
    }],
    parameters: {},
  });
  const scale = CFG.robotHeight / CFG.modelHeight;
  const robots = robotPlacements().map((p) => {
    const e = asset.resource.instantiateRenderEntity({ castShadows: true, receiveShadows: false });
    e.setPosition(p.x, p.y, p.z);
    e.setEulerAngles(0, (p.yaw * 180) / Math.PI, 0);
    e.setLocalScale(scale, scale, scale);
    app.root.addChild(e);
    if (!NOANIM) {
      e.addComponent('anim', { activate: true });
      e.anim.loadStateGraph(graph);
      e.anim.assignAnimation('A', tracks[CFG.clipA]);
      e.anim.assignAnimation('B', tracks[CFG.clipB]);
    }
    return { e, cur: 0, timer: p.offset % CFG.swapEvery };
  });

  app.start();
  cancelAnimationFrame(app.frameRequestId);

  const frame = (dt) => {
    for (const r of NOANIM ? [] : robots) {
      r.timer += dt;
      if (r.timer >= CFG.swapEvery) {
        r.timer -= CFG.swapEvery;
        r.cur = 1 - r.cur;
        r.e.anim.baseLayer.transition(r.cur ? 'B' : 'A', CFG.fade);
      }
    }
    app.update(dt);
    app.render();
  };
  frame(1 / 60);
  const tLoaded = performance.now();
  run({
    engine: 'playcanvas',
    canvas,
    frame,
    tLoaded,
    engineStats: () => ({ drawCalls: app.stats.frame.drawCalls, triangles: app.stats.frame.triangles, shadowDrawCalls: app.stats.frame.shadowDrawCalls, cameras: app.stats.frame.cameras, shaders: app.stats.frame.shaders }),
  });
}

main().catch(showError);
