# Engine bakeoff

The same minimal scene in three.js, Babylon.js and the PlayCanvas engine, plus a Rapier-only page, built with Vite and measured in headless Chrome. Results and run commands are in `RESULTS.md`.

## Model

`assets/RobotExpressive.glb`

- Source: https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/models/gltf/RobotExpressive/RobotExpressive.glb
- Author: Tomás Laulhé, modified by Don McCurdy.
- Licence: CC0 1.0 (public domain dedication).
- The file is untrusted data. It is only fetched by the browser pages and parsed by each engine's own glTF loader.

Clips used for the crossfade: `Idle` and `Running`. The file has 14 meshes in 22 primitives, 2 skins with 43 joints in one, 3 flat-colour materials and 14 clips.

## Layout

- `src/common.js` holds the scene description (ground height, grass matrices, robot placements, constants) and the measurement harness, so only engine calls differ per page.
- `src/three.js`, `src/babylon.js`, `src/playcanvas.js` are the three scenes. `src/rapier.js` only initialises Rapier.
- `tools/one.mjs` runs one timed measurement. `tools/run.mjs` runs the whole matrix under the shared GPU lock. `tools/sizes.mjs` measures bundles. `tools/report.mjs` summarises the raw JSON.
- `vite.config.js` builds one page per `PAGE=` value into `dist/<page>/`, so each page is its own bundle.
