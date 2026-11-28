# Engine bakeoff results

Date 2026-11-28. Decision this serves: which engine the runtime slice (`docs/BRIEF_S1.md` step 1) is built on. Pages: `src/three.js`, `src/babylon.js`, `src/playcanvas.js`, `src/rapier.js`. Raw JSON: `/home/ankit-chauhan/Projects/Games/aranya-slice/out/bench/raw/` (ignored by git), table dump `out/bench/report.md`, summary `out/bench/summary.json`, bundle sizes `out/bench/bundle-sizes.json`, screenshots `out/bench/raw/shot-{three,babylon,playcanvas}.png`.

## Verdict

On this scene PlayCanvas costs about a third of the main-thread time of three.js and Babylon.js at identical GL work (893 draw calls, 197,639 triangles per frame, counted at the WebGL call). Under Chrome's 4x CPU throttle it holds 60 fps (median 16.7 ms, p95 16.8 ms) where three.js and Babylon.js sit at 30 fps (median 33.3 ms, p95 50 ms). three.js has the smallest bundle (142 KB gzip against 323 KB and 425 KB). The scene is a deliberate stress case (24 skinned characters of 22 primitives each, shadow pass doubling the calls), so it shows the per-draw-call and per-skinned-mesh cost of each engine, not the cost of the slice's one hero. The throttle is a CPU proxy only. The GPU here is a desktop RTX 2060 SUPER, so nothing below says anything about a phone GPU.

## Setup

- GPU, read from `WEBGL_debug_renderer_info` in every run: `ANGLE (NVIDIA, Vulkan 1.4.329 (NVIDIA NVIDIA GeForce RTX 2060 SUPER (0x00001F06)), NVIDIA)`. WebGL 2.0. Zero runs had console errors or exceptions.
- Chrome: `/usr/bin/google-chrome --headless=new --use-angle=vulkan --enable-features=Vulkan --ignore-gpu-blocklist --remote-debugging-port=0`, fresh `--user-data-dir` under `.cache/chrome/`, `__EGL_VENDOR_LIBRARY_DIRS` unset, window 844x390.
- Device pixel ratio: measured at 2 through `Emulation.setDeviceMetricsOverride` (844x390, scale 2), so the 506x390 CSS canvas has a 1012x780 drawing buffer. A phone is at or above 2 and the brief caps at 2. Headless Chrome at ratio 1 would have halved the fill cost.
- CPU throttle: `Emulation.setCPUThrottlingRate` 4. A fixed 2e7-iteration JS loop on the idle page took 44 ms (43-45) unthrottled and 179 ms (175-182) at 4x, so the throttle took effect (4.07x).
- Timing: one `requestAnimationFrame` loop per page, deltas of the rAF timestamp over 10 s after a 3 s warm-up (about 600 frames), 3 runs per cell, a fresh Chrome per run, engines interleaved within each repeat, every run under `flock /home/ankit-chauhan/Projects/Games/.gpu.lock`. Three runs, not five, because the spread is already tiny; the cost is that a rare slow run could be missed.
- A fresh headless Chrome loses its first WebGL context while the GPU process starts (reproduced on a blank page with no engine). Every run therefore first burns a throwaway context on a `data:` page for 2.5 s, then navigates. Without it three.js and Babylon.js recover on their own but PlayCanvas does not, so the first PlayCanvas numbers were a blank frame at 2 ms. The PlayCanvas page also passes `xrCompatible: false` (its default turns on when `navigator.xr` exists).
- Other load: another unit bakes on the same GPU and queues behind the lock, and the box load average was 1 to 1.5 on 12 cores, so wall time was long but each timed run held the lock.
- Same scene everywhere: 506x390 CSS canvas, 128x128-segment ground (60x60, gentle height), one directional light with a 1024 shadow map (PCF), linear fog, 24 clones of `RobotExpressive.glb` crossfading `Idle` and `Running` with a 1 s fade every 2 s (staggered per robot, so about half are mid-blend at any moment), one instanced mesh of 4000 grass blades, antialiasing off, `powerPreference: high-performance`. Animation is not paused while the scene is judged: four screenshots 700 ms apart differed in every engine (`tools/alive.mjs`).
- Materials. three.js: `MeshToonMaterial` with a 3-step gradient map. Babylon.js: `CellMaterial` from `@babylonjs/materials` (the only toon-style material in the Babylon packages; it is an extra package and its two shaders are in the Babylon bundle). PlayCanvas: no toon material exists, so `StandardMaterial` (PBR lit). PlayCanvas therefore ran a not-cheaper fragment path than the other two. Colours and lighting are not matched across engines, so the screenshots differ in look.
- Tuning. Every page uses the engine's defaults plus its own tree-shaken entry points, except the "tuned" rows below. A tuned variant of three.js (static ground and grass matrices frozen) and Babylon.js (`ScenePerformancePriority.Aggressive`, no picking, no bounding-box sync, no culling on the robots) was measured because those two lose; PlayCanvas has no equivalent switch to flip. The main matrix was measured on the build before the `noanim` and `tuned` switches were added; the switches are off by default and the bundle sizes below are from the final build.

## Run commands

```
cd /home/ankit-chauhan/Projects/Games/aranya-slice/bench/engines
npm install
npm run build                                   # builds three, babylon, playcanvas, rapier into dist/<page>/ and copies the model
npm run preview &                               # vite preview on 127.0.0.1:4290; stop it by its PID
node tools/run.mjs                              # free, sync, uncapped at 1x and 4x, plus count, 3 runs each, under the GPU lock
node tools/run2.mjs                             # animation switched off (noanim), 4x and 1x
node tools/run3.mjs                             # tuned variants of three and Babylon, then a final count run
node tools/alive.mjs                            # animation-is-moving check
node tools/sizes.mjs                            # bundle bytes
node tools/report.mjs > ../../out/bench/report.md
```

Modes: `free` is the timing run. `sync` adds a 1-pixel `readPixels` after each frame so the callback time includes the wait for the GPU. `uncapped` adds `--disable-frame-rate-limit --disable-gpu-vsync` to show headroom beyond the 60 Hz cap. `count` wraps the WebGL draw calls to count calls and triangles. `noanim` never samples a clip. `tuned` is described above.

## Bundle (production `vite build`, minified, JS only, model excluded)

| page | JS the page fetches, gzip -9 | brotli | raw minified | emitted by the build |
|---|---|---|---|---|
| three.js 0.170.0 | 142.3 KB | 116.8 KB | 564.4 KB | 1 file, same |
| Babylon.js 9.38.0 (core, loaders, materials) | 425.4 KB (29 chunks) | 347.0 KB | 1,687.3 KB | 110 files, 673.9 KB gzip: the other 81 are lazy shader and loader chunks the page never requests, mostly the WGSL twins of the GLSL shaders |
| PlayCanvas 2.24.3 | 322.9 KB | 249.3 KB | 1,236.1 KB | 1 file, same |
| Rapier compat 0.21.0 alone | 1,604.7 KB | 1,167.5 KB | 4,232.2 KB | 1 file |

Rapier's compat build embeds the wasm as base64 inside the JS, which gzips poorly. The wasm file itself is 3,082,103 bytes raw and 1,168,722 bytes gzip -9. Served as a separate wasm file it would save about 436 KB gzip. Whichever engine wins, Rapier is the largest single download, 4 to 11 times any engine's cost. The Rapier page runs (a capsule dropped on a floor rests at y 0.900).

## Measurements

Each cell is the mean of 3 runs with the min-max across runs in brackets. "cost" is the time inside the rAF callback.

### Frame interval (ms), mean of runs with min-max across runs
| engine | mode | throttle | n | median | p95 | p99 | frames>20ms | fps (1000/mean) |
|---|---|---|---|---|---|---|---|---|
| three | free | 1x | 3 | 16.70 (16.70-16.70) | 16.70 (16.70-16.70) | 16.80 (16.80-16.80) | 0 (0-0) | 60.0 (60.0-60.0) |
| babylon | free | 1x | 3 | 16.70 (16.70-16.70) | 16.70 (16.70-16.70) | 16.80 (16.80-16.80) | 0 (0-0) | 60.0 (60.0-60.0) |
| playcanvas | free | 1x | 3 | 16.70 (16.70-16.70) | 16.77 (16.70-16.80) | 16.80 (16.80-16.80) | 0 (0-0) | 60.0 (60.0-60.0) |
| three | free | 4x | 3 | 33.30 (33.30-33.30) | 50.00 (50.00-50.00) | 50.07 (50.00-50.10) | 283 (282-284) | 28.5 (28.3-28.7) |
| babylon | free | 4x | 3 | 33.30 (33.30-33.30) | 50.00 (50.00-50.00) | 50.10 (50.10-50.10) | 272 (269-274) | 27.2 (26.9-27.4) |
| playcanvas | free | 4x | 3 | 16.70 (16.70-16.70) | 16.80 (16.80-16.80) | 22.30 (16.80-33.30) | 6 (3-12) | 59.4 (58.8-59.7) |
| three | uncapped | 1x | 3 | 11.03 (11.00-11.10) | 12.13 (11.90-12.40) | 13.27 (12.70-14.40) | 1 (1-2) | 89.5 (88.5-90.5) |
| babylon | uncapped | 1x | 3 | 11.37 (11.30-11.40) | 12.30 (12.20-12.40) | 13.50 (12.70-14.60) | 0 (0-1) | 87.1 (86.6-87.6) |
| playcanvas | uncapped | 1x | 3 | 6.97 (6.90-7.00) | 7.40 (7.30-7.50) | 8.13 (7.90-8.60) | 0 (0-0) | 143.5 (142.7-144.9) |
| three | uncapped | 4x | 3 | 34.73 (34.00-35.80) | 50.97 (50.70-51.20) | 51.63 (51.40-51.90) | 248 (247-250) | 28.5 (28.1-29.1) |
| babylon | uncapped | 4x | 3 | 36.70 (36.40-37.20) | 42.43 (40.40-44.80) | 48.63 (43.20-51.40) | 264 (261-266) | 27.2 (26.7-27.5) |
| playcanvas | uncapped | 4x | 3 | 16.13 (16.10-16.20) | 33.10 (32.70-33.40) | 34.27 (34.10-34.60) | 57 (44-72) | 61.0 (60.3-61.5) |

### Per-frame main-thread cost (ms): rAF callback time, update plus render submit; sync mode adds a 1-pixel readPixels so the wait for the GPU is included
| engine | mode | throttle | n | cost median | cost p95 |
|---|---|---|---|---|---|
| three | free | 1x | 3 | 5.83 (5.70-6.00) | 7.00 (6.70-7.40) |
| babylon | free | 1x | 3 | 6.53 (6.50-6.60) | 7.53 (7.40-7.70) |
| playcanvas | free | 1x | 3 | 2.17 (2.10-2.20) | 2.57 (2.50-2.60) |
| three | free | 4x | 3 | 25.13 (24.60-25.40) | 29.73 (29.40-30.20) |
| babylon | free | 4x | 3 | 27.77 (27.50-28.10) | 31.07 (30.40-31.70) |
| playcanvas | free | 4x | 3 | 8.40 (8.30-8.50) | 10.23 (9.80-10.80) |
| three | sync | 1x | 3 | 8.53 (8.40-8.60) | 9.43 (9.20-9.60) |
| babylon | sync | 1x | 3 | 8.93 (8.90-9.00) | 9.67 (9.40-9.90) |
| playcanvas | sync | 1x | 3 | 4.90 (4.90-4.90) | 5.23 (5.10-5.30) |
| three | sync | 4x | 3 | 29.53 (29.40-29.70) | 33.87 (32.80-35.20) |
| babylon | sync | 4x | 3 | 31.53 (31.10-32.10) | 36.40 (34.30-39.90) |
| playcanvas | sync | 4x | 3 | 11.13 (11.00-11.30) | 12.63 (12.50-12.80) |

### Animation switched off (noanim): per-frame cost (ms) against the same scene animated, free mode
| engine | throttle | animated cost | noanim cost | animation share |
|---|---|---|---|---|
| three | 1x | 5.83 (5.70-6.00) | 5.70 (5.70-5.70) | 0.13 ms (2%) |
| babylon | 1x | 6.53 (6.50-6.60) | 4.90 (4.90-4.90) | 1.63 ms (25%) |
| playcanvas | 1x | 2.17 (2.10-2.20) | 1.53 (1.50-1.60) | 0.63 ms (29%) |
| three | 4x | 25.13 (24.60-25.40) | 25.07 (24.20-25.60) | 0.07 ms (0%) |
| babylon | 4x | 27.77 (27.50-28.10) | 20.30 (20.20-20.50) | 7.47 ms (27%) |
| playcanvas | 4x | 8.40 (8.30-8.50) | 5.93 (5.80-6.20) | 2.47 ms (29%) |

### Tuned variants (three: static ground and grass matrices frozen; Babylon: Aggressive performance priority, no picking, no bounding sync, no culling on robots), free mode
| engine | throttle | n | interval median | interval p95 | cost median | untuned cost median |
|---|---|---|---|---|---|---|
| three | 4x | 3 | 33.30 (33.30-33.30) | 50.03 (50.00-50.10) | 25.67 (24.70-26.90) | 25.13 (24.60-25.40) |
| babylon | 4x | 3 | 33.30 (33.30-33.30) | 49.97 (49.90-50.00) | 25.13 (24.90-25.50) | 27.77 (27.50-28.10) |
| three | 1x | 3 | 16.70 (16.70-16.70) | 16.73 (16.70-16.80) | 5.87 (5.80-6.00) | 5.83 (5.70-6.00) |
| babylon | 1x | 3 | 16.70 (16.70-16.70) | 16.73 (16.70-16.80) | 5.90 (5.80-6.00) | 6.53 (6.50-6.60) |

### Time from navigation to first rendered frame (ms), free mode
| engine | throttle | first frame | model loaded and first frame submitted |
|---|---|---|---|
| three | 1x | 212 (208-215) | 194 (190-198) |
| babylon | 1x | 496 (482-523) | 478 (464-503) |
| playcanvas | 1x | 270 (261-279) | 265 (255-273) |
| three | 4x | 589 (574-606) | 526 (511-540) |
| babylon | 4x | 1639 (1632-1644) | 1574 (1567-1581) |
| playcanvas | 4x | 707 (701-711) | 681 (671-687) |

### Draw calls and triangles per frame (counted at the WebGL call, shadow pass included)
| engine | gl draw calls | gl triangles | engine-reported |
|---|---|---|---|
| three | 893 (893-893) | 197639 (197639-197639) | {"calls":437,"triangles":119951,"geometries":21,"textures":101,"modelHeight":4.791423411505935} |
| babylon | 893 (893-893) | 197639 (197639-197639) | {"calls":893,"activeMeshes":459,"meshes":482} |
| playcanvas | 893 (893-893) | 197639 (197639-197639) | {"cameras":0,"shaders":0} |

### JS speed probe on the idle page (2e7 sqrt loop, ms): shows the throttle took effect
| throttle | probe ms |
|---|---|
| 1x | 44 (43-45) |
| 4x | 180 (175-183) |

GL renderer strings: ANGLE (NVIDIA, Vulkan 1.4.329 (NVIDIA NVIDIA GeForce RTX 2060 SUPER (0x00001F06)), NVIDIA)
Drawing buffers: 1012x780; runs with errors or console problems: 0

## What limits each number

- **16.70 ms at 1x (all three).** The 60 Hz presentation cap of headless Chrome, not the engines. Per-frame cost is 5.8 ms (three.js), 6.5 ms (Babylon.js), 2.2 ms (PlayCanvas), so all three have headroom and the interval cannot separate them. The uncapped runs show the headroom: 11.0, 11.4 and 7.0 ms per frame (90, 87 and 144 fps). The uncapped interval is 2 to 2.5 ms above the synchronous frame cost for each engine; that gap is presentation of the 1012x780 buffer (a guess, not measured).
- **33.3 ms median and 50 ms p95 at 4x (three.js, Babylon.js).** Main-thread JS. The per-frame cost grows 4.3x with the throttle (three.js 5.83 to 25.13 ms, Babylon.js 6.53 to 27.77 ms, PlayCanvas 2.17 to 8.40 ms), the same as the 4.07x slowdown of the idle JS probe. A cost over 16.7 ms misses the next vsync, so frames land at 2 vsyncs (33.3) and occasionally 3 (50). The wait for the GPU is small and does not grow much: the sync run minus the free run is 2.7, 2.4 and 2.7 ms at 1x and 4.4, 3.8 and 2.7 ms at 4x. On this desktop GPU, then, it is the CPU. A phone GPU is unmeasured.
- **Where the JS goes.** Not animation clip sampling and blending. Switching the clips off removed about 0 ms of three.js's 25 ms, 7.5 ms (27%) of Babylon.js's 28 ms, 2.5 ms (29%) of PlayCanvas's 8.4 ms at 4x. The rest is per-draw and per-skinned-mesh work in the render path: 893 draw calls (437 main pass plus 456 shadow pass, the model has 22 primitives per robot), which is 28 us per call for three.js, 31 us for Babylon.js and 9.4 us for PlayCanvas at 4x. Why PlayCanvas is about 3x cheaper per call is not profiled here; I have no CPU profile to point at, so treat any mechanism as a guess. The tuned variants did not change the order: three.js 25.7 ms (untuned 25.1), Babylon.js 25.1 ms (untuned 27.8), both still 33.3/50 ms.
- **PlayCanvas at 4x has a tail.** Median 16.7 ms, p95 16.8 ms, p99 22.3 ms in the capped runs, 3 to 12 frames over 20 ms of about 600 (0.5 to 2%). Uncapped at 4x its median is 16.1 ms and p95 33 ms, so it is near the edge of the budget at 4x on this scene, not far inside it.
- **First frame.** Navigation to first rendered frame is dominated by parsing and compiling the bundle on the main thread and, for Babylon.js, compiling shaders: three.js 212 ms (1x) and 589 ms (4x), PlayCanvas 270 and 707 ms, Babylon.js 496 and 1,639 ms. This is from a local server with no network time, the model is 464 KB, and the numbers scale 2.8 to 3.3x with the throttle, which fits main-thread parse and compile.

Checks from the benchmark checklist. Did it break limits: the GL-level draw counts and triangles are identical across the three engines (893 and 197,639, one earlier Babylon.js run counted 35 more triangles), so each engine did the same GL work. Engine-reported counts differ (three.js reports 437 calls and 119,951 triangles because it resets its counters per pass and so misses the shadow pass; PlayCanvas's `app.stats` counters were not populated in the tree-shaken build), which is why the GL-level count is the one to trust. Did it error: no console errors in any run. Did it happen: frames differ over time in every engine, and the screenshots show the scene. Was it tuned: see Setup; all sides on defaults, plus a tuned pass for the two that lose. Open issue: in the PlayCanvas screenshot some robots' grey foot pieces look detached from the legs; I did not find out whether that is the engine's blend of a mid-fade pose or a skinning mistake on my side, and it does not change the cost numbers.

## Feature table

Paths are under `/home/ankit-chauhan/Projects/Games/aranya-slice/bench/engines/node_modules/`.

| | three.js 0.170.0 | Babylon.js 9.38.0 | PlayCanvas engine 2.24.3 |
|---|---|---|---|
| Licence | MIT (`three/LICENSE`) | Apache-2.0 (`@babylonjs/core/package.json`, `loaders`, `materials` the same) | MIT (`playcanvas/LICENSE`) |
| Skinned animation blending with weights | `AnimationMixer` actions with `setEffectiveWeight`, `crossFadeFrom`, `warp` (`three/src/animation/AnimationAction.js`, `AnimationMixer.js`). Used in the bench. | `AnimationGroup.weight`, `setWeightForAllAnimatables` (`@babylonjs/core/Animations/animationGroup.pure.d.ts:178`), plus per-animation `enableBlending` and `blendingSpeed` (`animation.pure.d.ts:82,132`). Used in the bench, with weights ramped by hand. | `AnimComponent` state graph with timed transitions (`AnimComponentLayer.transition(to, time)`), layer `weight` (`playcanvas/build/playcanvas/src/framework/components/anim/component-layer.js:72`), blend trees `ANIM_BLEND_1D`, `_2D_*`, `_DIRECT`. Used in the bench. |
| Additive layers | `action.blendMode = AdditiveAnimationBlendMode` (`three/src/constants.js:151`) and `AnimationUtils.makeClipAdditive` (`src/animation/AnimationUtils.js:214`) | `AnimationGroup.isAdditive` (`animationGroup.pure.d.ts:173`), bone and target masks in `animationGroupMask.d.ts` | `ANIM_LAYER_ADDITIVE` layer blend type and layer `mask` (`component-layer.js:16,90`, constants exported in `playcanvas/build/playcanvas.d.ts`) |
| Built-in IK or look-at | No IK in core. `CCDIKSolver` is an example addon (`three/examples/jsm/animation/CCDIKSolver.js`). `Object3D.lookAt` aims a whole object (`src/core/Object3D.js:271`); a head look-at on a bone is hand-written. | `BoneIKController` (two-bone IK) and `BoneLookController` (head or bone look-at) in core (`@babylonjs/core/Bones/boneIKController.d.ts`, `boneLookController.d.ts`) | No IK anywhere in the engine or its `scripts/` folder (searched). `GraphNode.lookAt` aims a node. Foot IK and head look-at are hand-written. |
| glTF loader | `GLTFLoader` (`three/examples/jsm/loaders/GLTFLoader.js`), an addon import | `@babylonjs/loaders` glTF 2.0 (`@babylonjs/loaders/glTF/2.0`) | Built in: `ContainerHandler` and glb parser (`playcanvas/build/playcanvas/src/framework/parsers/glb/`) |
| Draco | `DRACOLoader` plus `setDRACOLoader` (`GLTFLoader.js:263`). Decoder files ship in the package: `three/examples/jsm/libs/draco/` (Draco, Apache-2.0 upstream, see that README). | Extension `KHR_draco_mesh_compression` in `@babylonjs/loaders/glTF/2.0/Extensions/`. Decoder fetched by default from `cdn.babylonjs.com` (`@babylonjs/core/Meshes/Compression/dracoCompression.js:44-45`), not in `node_modules`; the URL is configurable. Upstream licence Apache-2.0. | `khr-draco-mesh-compression.js` in the glb parser. Decoder not shipped; `dracoInitialize({ jsUrl, wasmUrl })` takes your URLs (`framework/parsers/draco-decoder.js:146-159`). Upstream Apache-2.0. |
| Meshopt | `setMeshoptDecoder` (`GLTFLoader.js:277`); decoder `three/examples/jsm/libs/meshopt_decoder.module.js`, MIT (file header, meshoptimizer) | `EXT_meshopt_compression` extension; decoder from `cdn.babylonjs.com` by default (`meshoptCompression.js:100`), configurable. Upstream MIT. | `meshopt-compression.js` in the glb parser; `meshoptInitialize` takes your URL, decoder not shipped. Upstream MIT. |
| KTX2 and Basis | `KTX2Loader` plus `setKTX2Loader`; transcoder `three/examples/jsm/libs/basis/` (Basis Universal, Apache-2.0 per its README:44-46) | `KHR_texture_basisu` extension and `khronosTextureContainer2`; transcoder from `cdn.babylonjs.com` by default (`khronosTextureContainer2.js:431`), configurable. Upstream Apache-2.0. | `texture-source.js` reads `KHR_texture_basisu`; `basisInitialize({ glueUrl, wasmUrl, fallbackUrl })` takes your URLs, transcoder not shipped (`framework/handlers/basis.js:53,201`). Upstream Apache-2.0. |
| Toon material | `MeshToonMaterial` in core | `CellMaterial` in the extra `@babylonjs/materials` package, supports skinning and instancing in the bench | None; `StandardMaterial` or a custom `ShaderMaterial` or shader chunk |

I did not check the licence files of Babylon's hosted decoder copies or of PlayCanvas's recommended decoder builds, only the upstream projects' licences. Self-hosting any of them for a shipped game is a decision for the design doc.

## Recommendation

Build the slice on PlayCanvas's engine as a tree-shaken renderer library (AppBase plus four component systems, as `src/playcanvas.js` does), keep three.js as the named fallback, and keep the game code behind a thin render adapter so the switch stays cheap. This overturns the brief's three.js default, so it needs the owner's agreement.

Reasons, in order of weight:

1. The goal is 60 fps at 4x throttle, and that is a main-thread JS number. On identical GL work PlayCanvas costs 8.4 ms per frame at 4x against 25.1 ms (three.js) and 27.8 ms (Babylon.js), and it is the only one of the three that holds 16.7 ms. Tuning three.js and Babylon.js with their documented switches moved them 0 to 10%, nowhere near the gap.
2. The animation system is not the deciding feature. The brief asks for inertialization, foot IK and a locomotion blend, none of which any of the three ships ready-made (Babylon.js has two-bone IK and look-at controllers; the other two have none), so the game will own its animation layer and write bone transforms either way. What the engine supplies is skinning, rendering and the glTF loader, which is where PlayCanvas is cheapest.
3. Bundle size does not decide it. The engine differs by 180 KB gzip between three.js and PlayCanvas, while Rapier alone is 1,605 KB gzip (1,169 KB as a separate wasm).

What counts against PlayCanvas, and what is unproven: it has no toon material, so the toon shading and ink outlines are custom shader work (three.js has `MeshToonMaterial`, and Babylon.js `CellMaterial`); its documentation and examples are thinner than three.js's, which matters for code written fast; the 3x gap is unexplained (no profile), and the stress scene (893 calls) is not the slice's scene (one hero, instanced trees and grass). Its 4x tail (up to 2% of frames over 20 ms) leaves little margin. Babylon.js is last on this evidence: the largest bundle, the slowest first frame (1.6 s at 4x), the highest frame cost, and decoders fetched from its CDN by default.

Next evidence to collect before the design doc is final: a CPU profile of three.js and PlayCanvas on this page to name where the 28 us and 9 us per call go, and the same measurement on the slice's real scene (one hero, about 100 to 300 draw calls with shadows, instanced foliage) so the choice is checked at the load it will carry. If three.js comes within 16.7 ms at 4x on that scene, its toon material, documentation and smaller bundle would make it the better choice.
