# Design: the S1 runtime slice

The simulation owns the body. The type sketch this page describes is the code in `src/`, and each module's header carries its contract.

## Problem

The slice has to make one hero feel like a AAA studio's hero, on a phone held sideways, with the game in the centre 60% of the width. Five constraints make the shape non-obvious.

- Responsiveness and planted, weighty animation pull opposite ways. If clips move the capsule (root motion), feet plant for free, but every start, stop and turn waits on its clip, and FRAME.md forbids delaying control by more than a frame. If the capsule moves first, control is instant, but the feet slide unless the animation is fitted to the capsule every tick.
- The engine is still in a bakeoff. three.js, Babylon.js and PlayCanvas differ most in exactly the animation features this bar needs: blending, additive layers and IK.
- The character comes from C1 in parallel, and C1 has not fixed the sidecar's keys. Swapping the placeholder for Ram must be a file swap.
- The simulation compiles without the DOM library, as the archive's did, and unit tests must cover the controller's numbers and the input mapping in Node.
- The owner adds stages and mechanics over time, often through an agent that copies the nearest file.

## Usage (caller's view)

**Booting.** `src/shell/main.ts` is the whole wiring. Each call is one module's public door.

```ts
const { stage } = pickStage(location.search);                       // the folder of stage files is the registry
const [glb, sidecar] = await Promise.all([bytes(`chars/${stage.hero.file}.glb`), json(`chars/${stage.hero.file}.json`)]);
const parsed = await parseCharacter(glb, sidecar, stage.hero.clips); // the seam's one door
if (!parsed.ok) return showSeamCard(stage.hero.file, parsed.errors);  // names the file and each bad key

const game = await createGame(stage, parsed.value, parsed.warnings);
const renderer = await createRenderer(canvas, stage, game.world, { glb, character: parsed.value });
const latch = createLatch();
attachTouch(controlsLayer, latch, () => current, haptics);
attachKeys(window, latch);
startLoop({
  beforeTicks: () => pollPads(latch),
  tick: (n) => { game.tick(latch.frame(n)); cues.push(...game.frames.cur.cues); },
  draw: (alpha) => renderer.draw(game.frames, alpha, cues),
  frame: (ms) => frameTimes.push(ms),
  paused: () => current.kind === 'portrait' || document.hidden,
});
```

**A stage file.** One file in `src/stages/`. Its numeric prefix orders it, and the rest of its name is its id. It names its hero and its mechanics by importing them, so its imports are the list of what it uses.

```ts
export default defineStage({
  hero: ram,
  light: 'morning',                                   // a key of lights.json; a typo fails tsc
  seed: 7,
  ground: { size: 96, height: hills({ amp: 1.8, scale: 30, seed: 7 }), pathWidth: 1.6 },
  path: [[-40, -10], [-12, -2], [0, 0], [16, 8], [40, 6]],
  spawn: { at: [0, 0], yaw: 0 },
  scatter: [{ kind: 'tree', count: 70, ring: [14, 46], avoidPath: 3, gap: 2.5 }, { kind: 'grass', count: 2400, ring: [0, 30] }],
  mechanics: [sparringPost({ at: [6, 9] }), sparringPost({ at: [-9, 5], swingEvery: 1.8 })],
});
```

**A mechanic file.** One file in `src/mechanics/`. It places props, reads the hero, reacts to his hits, and aims strikes, look targets and cues at him. It cannot write hero state.

```ts
export const sparringPost = defineMechanic((o: { at: Vec2; swingEvery?: number }) => ({
  props: [{ kind: 'post', at: o.at }],
  start() {
    let next = o.swingEvery ?? 2.5;
    return {
      tick(ctx) {
        ctx.offerLook([o.at[0], 1.4, o.at[1]], 7);                       // his head turns to it when near
        if (ctx.struck.length > 0) ctx.cue({ kind: 'vibrate', ms: 14 });
        if (ctx.time >= next) { next += o.swingEvery ?? 2.5; ctx.strike({ at: [o.at[0], 1, o.at[1]], radius: 1.7, power: 1 }); }
      },
    };
  },
}));
```

**The measurement driver.** Headless Chrome at 844x390 touches only the on-screen controls, at the rects the layout rule produced, and reads the numbers from the page hook (`?probe`).

```js
const L = await page.evaluate(() => __aranya.layout());               // control and hit rects, CSS px
await touch.hold(centre(L.controls.dpad), { dy: -0.6 * L.controls.dpad.h }, 2500);  // run
await touch.tap(centre(L.controls.b));                                // dash
await touch.tap(centre(L.controls.a));                                // draw and loose
const m = await page.evaluate(() => __aranya.metrics());
// m.frameMs.{median,p95}, m.render.{drawCalls,triangles,gpuBytes,downloadBytes},
// m.footSlideCm, m.poseJumpDeg, m.inputToMotion, m.lean
```

**C1's Ram drops in.** Copy C1's `assets/chars/rama.glb` and `rama.json` over `public/chars/rama.glb` and `rama.json`, run `npm run seam`, and reload. No code changes. The seam test parses every pair in `public/chars`, applies the clip policy, and checks the sidecar's gait figures against the motion measured from the clips' sole vertices.

The sidecar is C1's own shape, as its bake writes it (`aranya-chars` `bake/make.py` `build()` and `bake/anim.py` `contacts()`). The arena proposed a schema of its own; by the time the sketch landed C1 had already baked Ram, so the writer's shape became the contract and the placeholder bake (`tools/placeholder/bake.py`) writes the same one. Its load-bearing keys: `heightM`; `skeleton { bones, parents, roles }` with C1's bone names (`hips`, `spine`, `chest`, `neck`, `head`, `thigh_L`, `shin_L`, `foot_L` and the right twins); per clip `seconds`, `loop`, `frames`, `events` (seconds), `feet.L/R.intervals` (seconds), `rootSpeed`, `stride`, `rootSpeedCurve` on starts and stops, `rootYawDeg` on turns, `translatedBones`; `face` (an expression atlas); `palette` by film class; `gear` (the prop bones C1 shows and hides by scale).

A missing clip follows `CORE_CLIPS` in `sim/character.ts`. `idle` and `run` are required, and without them Ram does not load. `walk`, `sprint` and `dash` fall back to `run` at a speed-matched rate. `run_start`, `run_stop`, `turn_l`, `turn_r` and `hurt` are optional, and each row says what its layer does without it. Each fallback and absence is a warning in the dev overlay and in `__aranya.state()`.

## Shape

**Data first.** Six types carry the design, and a reader can trace a tick through them.

- `InputFrame` (`sim/input.ts`). A camera-relative stick, an analog orbit value, and `held`, `pressed` and `released` as branded bitmasks over the button table.
- `Action` (`sim/hero.ts`). A union of `move`, `dash`, `attack` and `hurt`, each with its own clock. The transition table is in the file's header.
- `Character` (`sim/character.ts`). A `Rig` with joints branded `Joint` (the glb skin's order, which the renderer's bones share), and `Clip`s resampled to 60 Hz into dense arrays, with travel and turn curves lifted out of the hips. Its `clips` type derives from the need table, so a required clip is `Clip` and an optional one is `Clip | null`.
- `Pose` (`sim/pose.ts`). Float32Arrays of local rotations and translations for every joint, preallocated and written in place.
- `CameraRig` (`sim/camera.ts`). A dozen numbers of spring state.
- `Frame` (`sim/game.ts`). What the renderer reads: hero root and pose, camera view, prop poses and cues. The game keeps the last two.

**The capsule leads and the body follows.** The action machine and the velocity law decide motion, and velocity moves on the tick the input arrives, so input-to-motion is zero ticks by construction. Starts, stops and turns are not action states. The animator chooses them from what the capsule already did, and a new push mid-stop simply changes the source. Control therefore never waits on a clip. The velocity law is a first-order damper (`math.damp2`), chosen over a spring because a spring's first tick barely moves. Its closed-form stopping distance is what the stop clip matches.

**We own the pose pipeline, and the engine only skins.** The body runs in `sim/anim/` as plain TypeScript on Float32Arrays, once per tick. Each layer edits the result of the ones before it and writes only its own joints:

| Layer | Joints it writes | Measured here |
| --- | --- | --- |
| 1 source | every rotation and the hips' translation, from an act clip at the action's clock or from locomotion | |
| 2 inertialize | every joint, as the new source plus a decaying offset | in-a-blend flag |
| 3 lean | hips rotation and translation about the feet, spine counter-roll | applied roll against atan(a_lat / g) |
| 4 look | last spine joint, neck, head | |
| 5 feet | hips height, and thigh, shin and foot of both legs | foot world positions and contacts |
| 6 measure | none | largest joint change since the last tick |

Four techniques carry the AAA bar, each with pseudocode where it lives.
- **Stride matching** (`locomotion.ts`). Gait phase advances by distance, `phase += v·dt / stride(v)`, and every cycle clip is sampled at that shared phase, offset by its own first left landing. A planted foot slides back under the hero exactly as fast as the capsule moves forward, at any speed in the walk, run and sprint blend.
- **Distance and angle matching** (`locomotion.ts`). The start clip shows the frame whose travel equals the distance the capsule has covered. The stop clip shows the frame whose remaining travel equals the capsule's predicted stop distance. A turn clip shows the frame whose yaw matches the yaw the facing spring has turned. The clip follows the capsule and never steers it.
- **Inertialization** (`inertialize.ts`). On a source change the new source plays at once, plus the offset and velocity difference from what was on screen, decaying through a critically damped spring. One source is evaluated, nothing stops dead, and a change mid-decay re-measures from what is shown, so offsets never stack.
- **Foot locks and IK** (`feet.ts`). A foot the source calls planted locks where it landed in the world until the source lifts it, and it lets go early only past 25 cm of slack. The terrain under each foot lifts or drops it, the hips drop when the farther foot cannot reach, and analytic two-bone IK with soft reach places the legs.

Because the engine only skins, the bakeoff can replace `src/render/` without touching the body, and the body runs headless in Node against the real files. Per `principle-separate-before-serializing-shared-state`, each layer owns its own springs, and the layers compose in one fixed order in `animator.ts`. Two layers touch the same joint only where the table says so: lean then feet on the hips, lean then look on the chest.

**One door for the seam.** `parseCharacter` is the only reader of the sidecar and of the glb's skin and animations (`glb.ts` is importable only from it). It validates every rig name, interval and event, resolves each clip by its need, lifts root motion out of the hips, and resamples to 60 Hz. Errors name the file and the key, and nothing downstream checks again, per `principle-boundary-discipline`. Rig roles come from the sidecar, so the runtime never guesses joint names. `auditGait` measures speed, stride and contacts from the clips with one rule; it writes the placeholder's sidecar and checks C1's, so both answer to the same measurement. That is the lever per `principle-build-the-lever`.

**Everything that moves runs in the 60 Hz tick, the camera included.** The camera is a spring arm in the simulation. It sweeps a sphere from the hero's shoulder and pulls the arm in on the same tick a wall appears, then eases out. Camera-relative movement therefore reads a yaw that does not depend on the display rate, and "a wall never comes between" is a unit test. The hero latches the camera yaw he reads the stick against while the stick is held, so an auto-recentre never bends a straight run. The renderer interpolates root, pose and camera between the last two frames.

**Content is files, and mechanics never write hero state.** A stage is one file found by `import.meta.glob`, and a mechanic is one file a stage imports. A mechanic reaches the hero only through strikes, look offers and cues. Strikes land on the hero's next step, where the dash's iframes live, so the order of mechanics never matters to him. That gives one owner per piece of state, per `principle-model-the-domain` and `principle-separate-before-serializing-shared-state`. Prop kinds are a union. `PROP_BODIES` in the simulation and `PROP_ART` in the renderer are each `satisfies Record<PropKind, …>`, so a new kind fails the build until both exist. There is no hand-synced list.

**One button table, one layout rule.** `BUTTONS` holds every verb, key code and pad index. `Button` and `Verb` derive from it, and `Layout.controls` is a `Record` over it, so a new button forces a rect. Pad indices map by position, so the right face button is A on every pad, matching the screen's diamond. The `Latch` keeps each device's holds apart and latches edges, so a tap inside one tick is still a press. It is DOM-free, so the input tests run in Node. `layout()` is pure and gives both drawn rects and hit rects. The D-pad's hit area is the whole column between L and Select, so a drifting thumb still steers.

**Measurements are taken where the numbers are made.** The animator emits a sample per tick, and `probe.ts` turns samples into foot slide, pose jump, input-to-motion and lean statistics. The shell owns frame times and render counts. The page hook merges the two halves when read.

**Module map.** About 30 files.

```
src/sim/        no DOM lib, no three (tsconfig.sim.json); content folders compile under it too
  math input character glb hero physics camera stage mechanic probe game
  anim/         pose locomotion inertialize layers feet animator
src/render/     renderer toon                      the only three.js
src/shell/      main layout devices loop hook stages   the only DOM
src/heroes/ram.ts   src/stages/01-clearing.ts   src/mechanics/sparring-post.ts
test/behaviour.test.ts                             the promises, as it.todo
```

Asking why a foot moved crosses three files: `game.ts` for the order, `animator.ts` for the pipeline, and the one layer file.

**Interface depth.** The shell learns `createGame` (`tick`, `frames`, `world`, `probe`, `warnings`), `createRenderer` (`draw`, `resize`, `stats`), `createLatch` with three device readers, and `layout` with `hitTest`. A stage author learns `defineStage`, `hills` and the prop kinds. A mechanic author learns `defineMechanic` and a nine-member context. C1 learns one schema and one test command. Behind those doors sit inertialization, stride, distance and angle matching, foot locks and IK, the camera's springs and collision, edge latching, Rapier and GLB decoding.

**Deliberately not done.** No motion matching, ragdoll, jump, ECS, mechanic registry, animation graph asset, or post-process outlines. The tick is deterministic, so replays are possible later, but none are built.

## Engine

**three.js 0.187 (MIT) with Rapier 0.21 compat (Apache 2.0), chosen on the bakeoff's evidence and the slice's draw-call budget.** The bakeoff (`bench/engines/RESULTS.md`) drew one stress scene in all three engines: 24 skinned characters, 893 draw calls and 198k triangles a frame, at 844x390 and device pixel ratio 2, three runs each, under Chrome's 4x CPU throttle.

| | three.js | Babylon.js | PlayCanvas |
| --- | --- | --- | --- |
| JS fetched, gzip | 142 KB | 425 KB | 323 KB |
| Frame interval at 4x, median / p95 | 33.3 / 50.0 ms | 33.3 / 50.0 ms | 16.7 / 16.8 ms |
| Main-thread cost a frame at 4x | 25.1 ms | 27.8 ms | 8.4 ms |
| Cost a draw call at 4x | 28 µs | 31 µs | 9.4 µs |
| First frame at 4x | 589 ms | 1639 ms | 707 ms |
| Toon material | built in | extra package | none |
| Built-in IK or look-at | addon only | two-bone and look controllers | none |
| Decoders (Draco, meshopt, KTX2) | ship in the package | fetched from Babylon's CDN by default | you supply them |

The limiter is main-thread JS per draw call and per skinned mesh. Animation was a small share: switching the clips off saved about 0 ms of three.js's 25 ms. Tuning three.js and Babylon.js moved them by 0 to 10%. Spread was under 3% in every cell. The GPU is a desktop RTX 2060 SUPER, so these are CPU numbers only.

Why three.js anyway: the cost that separates the engines scales with draw calls, and the slice draws one hero, one ground, a sky and instanced foliage. Its budget is under 120 calls, which at three.js's 28 µs costs about 3.4 ms of the 16.7 ms frame at 4x. PlayCanvas would save about 2.2 ms of that, and would cost a hand-written toon material, hand-supplied decoders and thinner documentation. three.js also has the smallest bundle and ships its decoders. No engine provides inertialization, distance matching or foot locks, so the pose pipeline is ours either way, and the engine only skins and draws. Babylon.js lost on every measured row.

The trigger that reverses this: if the slice's measured main-thread render cost at 4x exceeds 6 ms, or the frame misses 60 fps at 4x with draw calls inside budget, `src/render/` moves to PlayCanvas. The layering test keeps three.js inside that folder, so the move touches two files.

## Synthesis decision

Three runners sketched the runtime from one grounding page: Opus (this design), Sonnet and Haiku. Fable was excluded by the brief. A Sonnet cross-judge scored them on a seven-point rubric (seam fidelity, sim and render separation, animation pipeline, input and layout, extensibility, interface depth, buildable now). Totals: this design 30, the Sonnet design 25, the Haiku design 19. The orchestrator's own reading agreed on the base. **This design is the base** because it is the only one whose start, stop and turn transitions are distance- and angle-matched to what the capsule already did, whose seam reads the real glb in Node, and whose every AAA measurement has a home where the number is made. All three runners converged on the core independently: animation as engine-free TypeScript over a pose inside the fixed tick, inertialization in place of cross-fades, the capsule leading and the clips following, one button table, and stages as files.

Grafts, binding on the implementation:

1. **Joint ownership is checked (from the Sonnet design).** Layers 3 to 5 each declare the joints whose rotation they write, and `createAnimator` throws on an overlap. Lean takes every spine joint but the last, and look takes the last. The hips' translation is the one shared channel, composed in order.
2. **The pose-jump gate reads the clips' own motion (from the Sonnet design).** `Clip.maxStepDeg` is measured at load. A blend's worst tick is judged as a ratio against the playing clips' natural motion, `worstRatio <= 1.5`, rather than against a live baseline that depends on what the run happened to play.
3. **Seam errors and warnings are typed unions (from the Haiku design).** `SeamError` and `SeamWarning` in `sim/character.ts` replace strings, so "a missing clip has a tested behaviour" is an assertion on a kind. Warnings ride in the probe report, so a degraded run is never silent.
4. **A phone budget is stated (from the Haiku design)**, in the Budget section below, and the registry gets a test that copying a stage file touches no other file.

Defects the judge found in the base, fixed in the sketch: lean and look both wrote the last spine joint; the stop-distance closed form overstated the discrete damper by about 5 cm, so `math.stopDistance` is now the one formula; a hero clip that reuses a core clip name is refused at load; a dead tie rule in `hitTest` is gone. The layering test is real rather than a todo, allows type-only imports of `sim/anim` shapes, and was checked against a seeded violation.

## Budget

Stated for a mid-range phone (Adreno 6xx or Mali-G57 class Android, iPhone 11 class iOS) playing over Wi-Fi:

- 60 fps at 844x390 under Chrome's 4x CPU throttle, measured in JS. That leaves about 16.7 ms per frame for the simulation, the pose pipeline, skinning upload and the draw.
- Draw calls under 120 per frame. Mobile WebGL drivers spend most of their CPU per call, and the slice has one hero, instanced foliage and one ground.
- Triangles under 250k per frame, the hero at most 20k, with ink hulls counted.
- GPU memory under 128 MB, counted from geometry buffers, textures with mips, the shadow map and the framebuffers at the device pixel ratio actually used.
- Download under 6 MB for the first play, compressed, the hero glb at most 4 MB.
- The canvas renders at a device pixel ratio capped at 2.

These are the gates the measurement driver checks. Each is justified by its line above, and the driver reports the measured value beside it.

## Tradeoffs accepted

- We accept writing and owning about 1,500 lines of pose code (sampling, blending, inertialization, matching, IK) in exchange for a body that is engine-free, tested headless on the shipped files, measured where it is computed, and safe from the bakeoff's verdict.
- We accept parsing the glb twice, once for skin and animations in the simulation and once for meshes in three, in exchange for the simulation reading the real file in Node.
- We accept up to one tick (16.7 ms) of display latency from interpolation in exchange for smooth motion on 90 and 120 Hz screens and a deterministic 60 Hz simulation.
- We accept a first-order velocity law with no jerk smoothing in exchange for motion on the input's tick. The weight comes from the animation's lean, starts and stops.
- We accept that a stop or start can be cut at any frame and the inertializer, not the state machine, makes that look right.
- We accept that mechanics reach the hero only through strikes, look offers and cues, in exchange for one owner of hero state.
- We accept physics queries inside the tick for the camera in exchange for camera tests that need no browser.
- We accept inverted-hull ink, one extra draw per inked mesh, in exchange for no full-screen pass on a fill-rate-bound phone.

## Alternatives considered

- **The engine's animation system** (three's AnimationMixer with crossfades and CCDIKSolver). It is a smaller surface to write, but it exposes the engine to every animation caller. Crossfades evaluate two moving clips and blur them rather than carrying velocity, CCD legs jitter, it runs per render frame, it cannot compile without the DOM, and the bakeoff could strand it.
- **Root motion drives the capsule.** It hides foot planting for free, but it exposes clip timing to control. Every start, stop and turn waits on its clip, which breaks the one-frame rule.
- **Motion matching over a pose database.** It is the state of the art for this bar, but it needs far more motion than C1's dozen clips, and a feature search per tick on a throttled phone. The inertializer and distance matching here are its first half, so the design can grow into it.
- **Animation and camera in the render loop at display rate.** It is smoother without interpolation, but nondeterministic, untestable headless, and every measurement would depend on the device's frame rate.
- **Mechanics found by a folder glob with string ids.** It makes dropping in a file enough, but an unused mechanic runs everywhere, and ids are strings. The stage's typed imports already list what it uses.

## Implementation reconciliation

Five workers built the sketch in their own worktrees (seam, anim and hero on Opus, shell and render on Sonnet), and the orchestrator merged each after reading its diff and re-running the suite. Each line is a place where the code differs from the sketch, with its source.

Seam and shared types:

- The sidecar is C1's real shape, not the arena's `SidecarV1` (source: C1's bake had already written `rama.json`). The wire types are private to `sim/character.ts`, and `Look` carries C1's face atlas and class palette.
- `Pose` lives in `sim/pose.ts`, not `sim/anim/pose.ts`, because the seam's gait audit and the animator both need sampling and forward kinematics (source: orchestrator, before fan-out). `sampleClip` writes every joint.
- `Clip.pos` holds every joint's translation per frame, because C1's clips translate the chest, head and upper arms as well as the hips.
- `auditGait` measures contact on the feet's sole vertices, C1's own rule. The sketch's ankle rule read C1's rolling feet 8.6% slow (source: seam worker, measured).
- `SeamWarning` gains `droppedChannel`, and `GaitDisagreement` uses C1's key names.

Simulation:

- `Frame.hero` gains `action` and `vel`, which the page hook and the driver read (source: shell and hero workers).
- The hero's velocity law separates steering from speed: `MoveTuning` gains `steerHalflife` and `pivotFrom`. With one damper a 90 degree turn lost 29% of the speed (source: hero worker, measured).
- On the ground the capsule's vertical velocity is 0 and physics moves it along the slope; the sketch's -2 m/s cost 9% of speed up a 10 degree slope.
- The camera stores how much of its arm is clear rather than a length, loses `minArm`, looks sideways ahead only, and frames the hero with a 4.6 m arm at pitch -0.24, which puts his feet 78% down the view and the horizon at 26%, as in the owner's reference frames.
- `createAnimator(ch, tuning)` takes an optional tuning, and `AnimSample.naturalDeg` includes the stride warp and the source left during a blend, floored at 0.25 degrees a tick (source: anim worker).
- Gait speed is matched by cadence alone on Ram (`cadenceShare` 1): Ram's run already reaches 99.6% of the leg at toe-off, so any stride warp cost reach uphill (source: anim worker, measured on C1's file).

Shell and render:

- Face-button hit areas are the arms of a cross, not squares, so 44 px targets fit the diamond without overlap. The layout needs 660 px of viewport width; 667x375 fits by one pixel.
- Props are built in code (`render/props.ts`), and `PROP_ART` became `buildPropArt()` with the same `satisfies` check. The film's light is turned half a turn about Y, because the film's camera looks down -Z and the game's camera sits behind a hero facing +Z.

Integration (orchestrator):

- Test fixtures and mocks written before a neighbour landed were moved onto the real code once it did: the hero tests read the shell's `hasVerb`, the anim tests the seam's `planted()`.
- `test/play.test.ts` plays the touch driver's script on the real game in Node and breaks the probe's numbers down by action and tick. Its first run found that dash contacts, a 7g reversal skid and a 5g swerve produced the large slide and lean numbers, and that C1's prop bones popped the pose-jump measure.

Tune and fidelity (after Ram was swapped in):

- The probe's definitions are written in `src/sim/probe.ts`'s header and gate what a player sees: walking and running contacts are gated, contacts that touch a dash, an attack or a hurt are reported separately, the pose jump is measured over body joints (C1's prop bones are skipped), and lean is judged against clamp(atan(a_lat/g), the lean limit) from the push of his own feet (source: tune worker).
- The hero's sideways and braking pushes are capped at 2.5 g (braking floor 1 g); a 180 degree reversal is a planted pivot on the stop clip of about 0.4 s; the dash is an airborne lunge on a ballistic arc with the landing foot pinned; each blend's halflife grows with the gap it closes (source: tune worker, measured).
- `Clip.scl` and `Pose.scl` carry C1's per-joint xyz scale, so props hide and show; `Clip.locksFeet` is the sidecar's `planted`, and a clip that says false gets no world locks; `Clip.face` names its expression and the animator puts it in `Frame.hero.face` (source: C1's sidecar rules, via the coordinator).
- `Look` carries `face.alphaRamp`, `material`, `string` (the bow string) and `metresPerFilmUnit`, read once by the seam; `src/render/standin.ts` reads them only for C1's non-human cast in the proof harness (source: orchestrator, after the fidelity worker found the game's Ram had no string).
- The renderer draws Ram with C1's proof shader logic: base and shade textures, the film class by texelFetch, eight class branches, the face atlas through TEXCOORD_1, the jaw morph, the bow string as two inked ribbons (source: fidelity worker).
- The physics heightfield sits a fraction of a millimetre off the grid, because Rapier 0.21 loses a move or a ray that starts exactly on a vertex and the spawn sits on one; that removed a one-tick delay on the first push (source: tune worker found it, orchestrator fixed it at its cause).


## Measurements

All on this desktop (RTX 2060 SUPER, Chrome headless through ANGLE on Vulkan), measured in JS. The CPU throttle stands in for a phone's CPU; nothing here measures a phone's GPU.

Animation, from `test/browser/drive.mjs` pressing only the on-screen touch controls at 844x390 on the production build with C1's final Ram. Each run has a scripted segment at full CPU speed (run, swerve, dash, reversal, stop, bow, dash-cancel, camera swing) and a 10 s thumb sweep with dashes at 4x CPU throttle. Ranges are over four runs:

| Measure | Gate | First integrated run | Final, scripted | Final, 4x sweep |
| --- | --- | --- | --- | --- |
| Foot slide while planted, walking and running, max / p95 | 5 / 2 cm | 96.8 / 70.7 cm (every contact, dashes included) | 1.57 / 1.56 cm over 36 contacts | 0.0 / 0.0 cm over 50 contacts |
| Foot slide, dash contacts | reported | counted above | 1.3 to 1.5 cm | 0.5 cm |
| Foot slide, attack contacts | reported | counted above | 33 to 35 cm (a dash cancelling the bow draw; open) | none in the sweep |
| Largest pose jump, worst ratio to the clips' own motion | 1.5 | 5.69 | 0.92 to 1.08 | 0.89 to 0.90 |
| Ticks from input to motion, max over 8 inputs | 0 | 1 | 0 | 0 |
| Lean against lateral acceleration, RMS error / lag | 3 deg / 6 ticks | 12.7 deg / 6 ticks | 1.8 to 2.7 deg / 3 ticks | 2.6 to 3.3 deg / 3 ticks (one run of four over the gate) |

The first integrated run counted every contact in one group and judged lean against raw atan(a_lat/g); the final columns group contacts by action and judge lean against the lean limit, as `src/sim/probe.ts`'s header defines. The 2.5 g caps on the hero's pushes are part of the improvement, not only the animation. A stick swing counts as answered when his heading turns toward it: the sweep at 4x first read 30 ticks under a rule that only looked for a speed change along the stick, and a replay in Node (`test/sweep.test.ts`) showed his heading closing on every step within one tick. The pose jump is judged against the clips' own motion alone, as graft 2 binds.

Frame and size, same runs, 10 s at 4x CPU throttle:

| Measure | Budget | Placeholder (before the swap) | C1's Ram (final) |
| --- | --- | --- | --- |
| Frame interval, median / p95 | 16.7 ms | 16.7 / 16.7 ms | 16.7 / 16.7 to 16.8 ms |
| Our main-thread work a frame, median / p95 | | 2.1 / 3.1 ms | 2.4 / 3.2 to 3.3 ms |
| Draw calls | under 120 | 17 | 18 |
| Triangles | under 250k | 144k | 180k |
| GPU memory (scene total / hero alone) | under 128 MB | 39.3 MB / not counted | 56.6 MB / 17.6 MB |
| Download for first play | under 6 MB | 2.36 MB | 3.55 MB |

The interval sits on the display's 60 Hz cap, so the work time is the headroom: about five times at 4x. Fidelity, from `test/browser/proof.mjs` against C1's 18 film stills of Ram: silhouette IoU 0.943 (C1's own three.js render 0.935) and mean colour difference 28.0 (C1's 31.1).

## Open questions and risks

- Is sprint by holding B through the dash the control the owner wants? The alternative is sprinting after a second of full stick.
- X and Y have no verb in the slice. Should they stay visible and idle, or be hidden until a verb exists?
- Will C1 add the rig role map, clip `events`, `root_motion: "baked"` on start, stop and turn clips, and a `sprint` clip? The design works without the last two, at lower quality.
- Does the bow's release fire a hitscan ray in the slice, or must arrows fly?
- Is up to one tick of interpolation latency acceptable, or should the hero's root extrapolate?
- Without turn clips, turning on the spot at idle releases plant locks by slack, which reads as a small foot slide. Should the placeholder bake author turn clips, or should a procedural step be added?
- The GLB reader must keep pace with C1's compression choices, meshopt and quantization among them. The seam test fails on the day it does not.
- Pose evaluation runs in JS on a throttled phone. One hero, about 60 joints and at most four clips per tick should cost well under half a millisecond. That is a guess until the scaffold measures it.

## Next implementation step

Build `parseCharacter`, `readGlb`, `auditGait` and the seam test against the placeholder glb first, because every later layer reads `Character`, and the sidecar schema is the contract C1 needs now.
