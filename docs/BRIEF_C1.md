# Brief C1: the film's characters as animated 3D models

## Goal

Read `docs/FRAME.md` first: the owner's words, their choices, the slice's definition of done, and the seam between your unit and S1. In short, the owner wants a new 3D game in which the camera follows close behind the hero. It should be mobile first, with animation at the standard of a AAA studio such as Rockstar, and the characters must be their film's characters turned into 3D models.

The film (`~/Projects/Movies/ramayana`, the LAU engine, read only) draws characters by ray-marching signed distance functions on the GPU. That cannot run in 3D on a phone. Your unit builds the bake that turns a film character into a skinned, animated glTF a phone can draw, and proves it on Ram first.

## What you start from

- **The film engine.** Read `ENGINE.md`, `lau/stage.py`, `lau/rig.py` (`solve`), `lau/gl.py`, and the shaders `lau/glsl/fig_head.glsl` and `fig_main.glsl` plus a character's glsl (for example `chars/rama.glsl` or the file the rama module uses).
  - A figure program evaluates `map(p)`, which returns (distance, part id), in figure space.
  - Uniforms carry the rig: joints `J` and bone bases from `rig.solve(pose)`, plus `Mf`/`Mi`, palettes `Pb Ps Pc`, and a face texture in `faceBox`.
  - An adult is 15.5 film units tall.
- **The archived game's bake.** In `~/Projects/Games/archive/aranya-mobile/bake/`:
  - `engine.py` runs the film engine from outside its repo.
  - `cast.py` holds each actor's looks, animations and pose functions of time. The film animates on twos at 24 fps, but the pose functions take continuous time.
  - `lights.json` holds the film lights.
  - Copy what you need into this repo's `bake/`. Do not import from the archive.
- **The archived live renderer.** On `~/Projects/Games/archive/aranya-lau` (`bake/lau.py`), it already exports the film's figure programs and per-frame rig uniforms to WebGL2. It is useful for how to drive the film engine and read the rig.
- **Python.** Use `~/Projects/Movies/ramayana/.mm/env/bin/python`. If `eglInitialize` fails, set `__EGL_VENDOR_LIBRARY_DIRS=/usr/share/glvnd/egl_vendor.d`.

## What to do

1. **Design first.** Prototype on Ram before you build the pipeline, and settle three things.
   - **Surface extraction.** One way is to evaluate `map()` on a dense 3D grid on the GPU and run marching cubes or dual contouring, then decimate.
   - **Skinning.** How each vertex gets bone weights. Candidates are part ids mapped to bones, the bone frames the character's SDF is built in, or measuring how each vertex's surface moves when each bone moves.
   - **Look.** How colour, shadow colour and ink class carry over: per-part materials or vertex colours, plus the painted face as a texture on the head that swaps by expression.

   Write the choice and the losers in `docs/DESIGN_CHARS.md`.
2. **Animation at 60 fps from the film's own poses.** Sample `cast.py`'s pose functions through `rig.solve` at 60 fps, not on twos, into glTF clips.
   - Name the clips as `FRAME.md` asks.
   - Where the film has no clip, such as `run_start`, `run_stop` or the turns, author it from the film's rig and the film's poses. Mark it authored in the sidecar.
   - The sidecar carries each clip's root speed, stride length and foot-contact intervals, measured from the poses.
3. **Budget for a phone.**
   - Choose a triangle count and texture size per character, and justify them. A common hero budget is 10 to 20k triangles at most and one or two 1024 textures.
   - Keep file size small. Draco or meshopt compression is allowed if the runtime can decode it: name the decoder and its licence.
4. **Prove it.**
   - Put the converted Ram, drawn in a plain three.js page with toon shading, beside the film engine's own render of the same pose, from front and side, for idle and mid-run. Report what differs.
   - Run the glTF through `gltf-validator` or an equivalent.
5. **Then the cast**, once Ram is good: Laxman, Sita, the golden deer, Maricha, the rakshasa variants, Jatayu and the Pushpaka. Report each one's numbers.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first. Its principles apply.
- **Never use the Fable model.**
- Work in `~/Projects/Games/aranya-chars`, branch `chars`. Commit in small verified steps, and do not merge anywhere. Keep generated models in commits of their own.
- The film repo is read only.
- **GPU.** Wrap GPU work in `flock ~/Projects/Games/.gpu.lock <command>`, because S1 measures frame rates on the same GPU.
- **Disk.** Keep big outputs under `~/Projects/Games/aranya-chars/bake/out/` (ignored by git), not `/tmp`. `/tmp` has a small per-user quota that filled once already.
- **Chrome.** Prefer headless Chrome. Close every Chrome you start, by PID. Never kill by name.
- **Report.** Open with the owner's goal in your own words. Then give the method, the numbers (triangles, file size, clips, foot-slide or contact data), the comparison stills with full paths, the commits, and what is still unproven.
