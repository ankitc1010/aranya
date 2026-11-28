# Brief S1: the runtime slice

## Goal

Read `docs/FRAME.md` first: the owner's words, their choices, the slice's definition of done, and the seam with C1. In short, this is a new 3D Ramayana game that is mobile first and played on a phone held sideways.
- The game view is the centre 60% of the width. Controls fill the 20% columns on both sides, laid out like a Game Boy Advance: a D-pad on the left, A B X Y on the right, L and R on top, and Start and Select.
- The camera follows close behind the hero, like the owner's reference clip, Amiko Legends.
- Movement is fast and fluid. Animation is handled the way a AAA studio such as Rockstar would handle it.

Your unit builds the runtime slice: one hero running in a forest clearing, to that standard.

## What to do

1. **Choose the engine with evidence.**
   - three.js (MIT) with a physics library such as Rapier (Apache 2.0) is the default.
   - Babylon.js and PlayCanvas's engine are alternatives.
   - Judge on mobile frame cost, skinned-animation support (blending, additive layers, IK), the glTF loader and decoders, and bundle size.
   - Write the choice in `docs/DESIGN_RUNTIME.md`.

   Keep the game modular, because the owner adds stages and mechanics over time. Use a fixed-tick simulation separate from rendering, as the archived game did (`~/Projects/Games/archive/aranya-mobile/docs/ARCHITECTURE.md`), and let stages and mechanics be files. Read it for the idea, and write the code fresh.
2. **The layout.**
   - **Landscape.** The game canvas takes 60% of the width and full height, centred. The side columns take 20% each.
   - **Touch.**
     - Pointer events with multi-touch.
     - The D-pad reads analog from the thumb's offset.
     - A B X Y sit in a diamond.
     - L and R sit at the column tops.
     - Start and Select sit at the bottom.
     - Every touch target is at least 44 CSS px.
     - Vibration is used where the device supports it.
   - **Portrait** shows a prompt to turn the phone.
   - **Keys and a gamepad** (Gamepad API) map to the same buttons.
   - **Desktop** shows the same layout, so it plays as it will on a phone.
3. **The character controller and animation, to the AAA bar in `FRAME.md`.**
   - A capsule controller on the physics world. Movement is relative to the camera, with acceleration and turning tuned to feel fast and weighty at once.
   - A locomotion blend of idle, walk, run and sprint by speed, with the stride matched to the speed from the sidecar.
   - Start, stop and turn transitions.
   - Blends that never pop, using inertialization or an equivalent.
   - Foot IK on uneven ground, with planted feet during contact.
   - Lean into turns and acceleration.
   - A dash on B with invulnerable frames.
   - An attack on A that a dash can cancel.
   - Head look-at toward a target.

   Use a placeholder rigged glTF until C1 delivers Ram. A CC0 or MIT model is fine: name it and its licence, and keep the seam in `FRAME.md`, so C1's Ram drops in.
4. **The camera.** A spring-arm third-person camera close behind the hero, damped, with collision so walls never come between, a little look-ahead, and auto-recentre behind the hero when he runs. L and R can swing it. The owner judges the feel.
5. **The look.** Toon shading with ink outlines, under one film light from the archive's `bake/lights.json` (the morning light, c1), in a small forest clearing with gentle hills, a path, trees and grass. CC0 assets are allowed for the slice, with sources and licences named. The film-faithful world comes later.
6. **Measure.**
   - Frame interval median and p95 at 844x390 under Chrome's 4x CPU throttle, in JS.
   - Draw calls, triangles, GPU memory and download size against a phone budget you state.
   - The animation numbers from `FRAME.md`: foot slide while in contact, the largest pose jump in a blend, ticks from input to motion, and lean against lateral acceleration.

## Checks

- Type checks and unit tests pass, including tests for the controller's numbers and the input mapping.
- A headless Chrome driver presses only on-screen touch controls at 844x390. It runs, dashes, attacks and turns, and records the numbers above.
- Screenshots at 844x390, 932x430, 667x375 and portrait 390x844, with full paths in your report.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first. Its principles apply. Use the architect skill before the module shapes are fixed.
- **Never use the Fable model.**
- Work in `~/Projects/Games/aranya-slice`, branch `slice`. Commit in small verified steps, and do not merge anywhere. Use port 5200 for the dev server and 4200 for preview.
- **GPU.** Wrap timed runs in `flock ~/Projects/Games/.gpu.lock <command>`, because C1 bakes on the same GPU.
- **Disk.** Keep big outputs under the worktree, ignored by git, not `/tmp`.
- **Chrome.** Prefer headless Chrome, and use headed Chrome only for final frame-rate runs. Close every Chrome you start, by PID. Never kill by name.
- **Report.** Open with the owner's goal in your own words. Then give the engine choice, the numbers before and after tuning, the screenshots, the commits, and what is still unproven.
