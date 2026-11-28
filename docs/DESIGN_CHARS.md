# How a film character becomes a game model

The owner's film draws every character by ray-marching signed distance functions (SDFs) in the LAU engine. A phone cannot do that in 3D at 60 fps. So the bake (`bake/make.py`) reads each character out of the film engine itself and writes a skinned glTF with clips. This page explains the three choices the brief asked to settle first (surface, skinning and look) and the choices that followed, with the alternatives each one beat. Every number here comes from a script in `bake/` that you can rerun. Ram (`chars.rama.EXILE`) is the worked case.

## The film is read in place, never ported

`film.Probe` compiles a figure's own GLSL (`fig_head.glsl`, the character's `.glsl`) with a `main()` of ours in place of `fig_main.glsl`. It sets the same uniforms `Stage.fig` sets, from `lau.rig.solve(pose)`. It then reads `map()` (distance and part) and `surf()` (base, shadow, class, ink, shading normal, AO) at any list of points or on a grid. Nothing of the rig, the shapes or the colours is re-implemented, so a change in the film shows up on the next bake. A 4.6M-point grid takes 0.37 s on the RTX 2060 SUPER.

## Surface: marching cubes on the film's grid, cut where the film draws

| Choice | Result | Kept |
| --- | --- | --- |
| Marching cubes on a .03-unit grid of `map()`, then quadric decimation (`fast_simplification`) | Grid .3 s, marching cubes .4 s, 556k triangles; at 15k triangles the surface sits .0027 units (.3 mm) off the SDF on average, .0078 at p95 | yes |
| The same at 8k and 30k triangles | .0040 and .0018 mean | 14k body + 2.5k gear chosen |
| Dual contouring | not built: the decimated marching-cubes error is already under a millimetre, and dual contouring's gain is sharp edges the film's smooth unions do not have | no |

The film's ray-march stops when the field falls under `.0008 × ray length` (`fig_main.glsl`). So it draws every figure slightly fat: a camera 130 units out sees a band that averages .07 units (.11 at p90) beyond the zero set. That was measured with a distance transform of the film's G-buffer coverage against the three.js silhouette. A mesh cut at the zero set read as a thinner Ram, with an IoU of .868 from the front and .844 from the side. The bake cuts at `ISO = .05`, the band a medium shot about 85 units out sees. That raised the idle IoU to .935 and .920.

The bind pose (`make.BIND`) puts the arms out and down, the elbows a little bent, the fingers open and the feet apart. With that spacing the film's smooth unions never weld a hand to a thigh or an arm to the chest.

## Skinning: measure the film rig, then fit at the clips' frames

### Candidates

1. **Part id to bone.** This fails by construction: Ram's part 1 is all of his skin, and 3,426 of 7.5k vertices span every limb. The film's part ids are materials, not body parts.
2. **Envelope.** Weight by inverse distance to each bone segment (`skin.envelope`). This is the "bone frames the SDF is built in" idea.
3. **Measured.** Turn each bone's subtree a little in the film's own uniforms (`Rig.perturb`) and read the SDF's change at every vertex (`skin.subtree_shares`).
   - The SDF only answers along the normal. So the share of a vertex that rides on a subtree is the least-squares ratio of the measured change to the change a rigid ride would cause, `-grad(d)·delta`, over three axes and both signs.
   - Differences down the tree give each bone's own weight.
   - Vertices with no lever (on a pivot, or moving along the surface) take the harmonic average of their neighbours.
4. **Measured + refit.** Gauss-Newton per vertex, pulled toward the measured weights (`skin.refine`, `lam .2`). It fits the weights so that each vertex, skinned into the clips' own frames, lands on the film's surface at the cut level.

### Results

Scored by `bake/compare_skinning.py rama`: |d − ISO| of the film's SDF at every skinned vertex, over 132 clip frames. Units are figure units, where 1 unit is 11.3 cm. Held-out means sprint, kneel and bow_release, which the refit never saw.

| Weights | Fit clips mean / p95 / p99 | Held-out mean / p95 / p99 |
| --- | --- | --- |
| Envelope | .036 / .146 / .290 | .055 / .231 / .410 |
| Measured | .023 / .128 / .285 | .035 / .196 / .401 |
| **Measured + refit** | **.018 / .089 / .200** | **.027 / .140 / .293** |

Measured weights carry what distance alone cannot see. The torso blends between the pelvis and chest frames along the waist, and the shoulder and chest carry each other through the film's smooth unions. In the archer pose, the envelope's errors gather on the chest and shoulders. The refit's gain is mostly the dhoti. The film rebuilds the dhoti from both legs every pose (`dhotiB`), so it follows a full stride in ways a two-degree turn cannot show.

### Faults found on the way

- **A two-degree turn was too large.** It moved a hand .17 units, past a finger's thickness and a bracelet's edge, and shares came out from −5 to 4. Each subtree now turns just far enough that its far end moves .003 units.
- **Lone mismeasures.** A vertex sitting on the crease between a bracelet and the skin measured .85 for the upper arm and pulled a spike. A share that differs from the median of its two-ring by more than .15 is now refilled from its neighbours.
- **The fit's target.** The fit first aimed at the zero set while the mesh is cut at .05, which pulled vertices .05 inward. It now aims at the cut level.

### Bones

48 body bones, plus Ram's 7 gear bones:

- Hips, spine, chest, neck and head.
- On each side: upper arm, forearm and hand, 15 finger segments, thigh, shin and foot.

Each bone takes its transform from the film's solved uniforms:

- **Film frames.** The pelvis, chest, head, hands and feet use the film's own frames. The left hand's frame is mirrored in the film, and the bone flips it back.
- **Limbs and fingers** use the smallest rotation from their bind direction as seen from the parent. Neighbours never twist against each other, which keeps elbows and knees clean.
- **The spine and neck** sit halfway (slerp) between the frames on either side of them.

Positions are always the film's joints. Bones translate only where the film's rig does: the hips, the shoulders when they shrug, and the chest and head by a hair. The sidecar lists these as `translatedBones`.

## Look: one atlas pair read from the film's `surf()`, and a face that swaps

- **The atlases.** xatlas unwraps the decimated mesh. Every texel is traced to its point on the mesh, moved onto the film's surface along the gradient, and then `surf()` is read there.
  - `base` (sRGB) holds the film's base colour, with AO in its alpha.
  - `shade` (sRGB) holds the film's shadow colour (blue-violet on Ram's skin, not a darker blue), with the shading class / 8 in its alpha. Read the class with `texelFetch`: classes do not blend.
  - So the dhoti's border and fold shading, the painted anatomy lines, the bead strings and the jewellery colours all carry over from the film's own code.
- **The face is not baked.**
  - TEXCOORD_1 is the film's own front projection in head space, `(Bh·(p − J3) − faceBox) / size`.
  - COLOR_0.g is the decal mask. The bake measures it from `surf()` by comparing an opaque white decal with an empty one, so it is the film's own mask for any character.
  - The `face` atlas holds 10 expressions at 256 px, painted by the film's face painter: neutral, blink, determined, fierce, hurt, sad, smile, shout, surprise and grief.
  - The runtime picks a cell, blends it exactly as `rama.glsl` does, and gives class 6 where the decal is opaque. The sidecar's `face` entry has the formula, the shadow tint and the threshold.
- **The other vertex attributes.** COLOR_0.r is the film's ink weight for outlines. NORMAL is the film's shading normal `ns`, which on the head is the smoothed skull normal the film shades faces with.
- **Losers.**
  - Vertex colours cannot hold the eyes or the dhoti's border at 15k triangles.
  - Per-part materials would cost a draw call per class (4 on Ram) and still lose `surf()`'s patterns.
  - A baked face would need a new atlas per expression.

## Clips: the film's poses every 60th of a second, with feet that stay planted

`anim.sample` calls each clip's pose function at 60 fps, solves it with `lau.rig.solve`, and turns it into bone transforms. The timings come from the archived game, which ran the film's cycles as drawings at 12 fps (a .667 s run cycle, 180 steps a minute). The idle breath was slowed to 3 s and the walk to 1 s, because 60 fps shows what twos hid.

The film's walk and run move a planted ankle back at a constant speed while they pitch the foot about the ankle. So the toes sink up to .4 units into the ground and the sole slips. Two passes fix this:

- **`grounded`** raises a sunk foot's ankle target until its sole touches the floor.
- **`plant`** rolls each contact without slipping: the sole point touching the floor stays still while the ground runs back under it at the root speed. The drift is eased away over the swing, so loops still loop.

Slide is the motion of sole points that touch the floor in two frames running, beyond the root's motion:

| Clip | Slide, film pose → planted |
| --- | --- |
| Run | 11.2 → .33 cm |
| Walk | 18.6 → .19 cm |

The authored clips also plant their feet: sprint .03 cm, run_start .36, run_stop .35, turns .3.

The film has no start, stop, turn or sprint, and its run tops out at 3.06 m/s. These clips are built on the film's rig from its poses and marked `source: authored` with a note:

- **run_start** (.5 s): CONTRA into `lau.poses.run`, with eased-out speed, cadence from half to full, a pelvis dip to push off and an overshooting lean. It ends at run phase .925 (`exitPhase`).
- **run_stop** (.6 s): run decelerating to CONTRA, leaning back to brake and settling forward.
- **turn_l / turn_r** (.6 s, 90 degrees): the root carries the yaw (`rootYawDeg`). The head leads, the chest follows and the pelvis lags. The outside foot steps round, then the inside foot settles. Planted feet counter-turn in figure space.
- **sprint** (.6 s cycle): `lau.poses.run`'s shape pushed to 5.52 m/s. Contact is 27% of the cycle, the foot lands 30 cm ahead of the hip, the swing folds the heel and drives the knee, and the arms pump.
- **hurt** (.6 s): the film's STRUCK pose retimed with weight. It snaps past STRUCK in .1 s, holds, and recovers over .35 s with the feet planted.

The bow clips turn the whole figure −90 degrees (`turn`), as the archive did, so the arrow flies along the facing.

## Gear rides on bones

The quiver, the bow and the arrow are bones (`props.py`). Every frame they are placed by the archive's own placement code on the film's props (`PR.place`, `palm_point`, `bow_and_arrow`).

The film's bow bend saturates at a pull of 4.6, and the archer's hands are already 5.0 apart at draw 0. So a bow is either straight (held) or fully bent (drawn). Both are meshed, one is shown by bone scale, and they swap halfway through a release. A first try that turned rigid limbs to the film's tip bent the two limbs unevenly against the film.

The string (.028 units, under a pixel at game size) is not meshed. Its ends ride on two tip bones placed on the film's `tipP()`, and the runtime draws it as two lines to the nock bone. A hidden prop, such as the arrow outside the draw, is scaled to zero.

## Budget for a phone

| Item | Ram | Why |
| --- | --- | --- |
| Triangles | 16,451 (body 14,000, quiver 700, two bows 900 each, arrow 240) | Under the 20k hero ceiling; the surface error is .3 mm at this count |
| Draw calls | 1 (plus the runtime's ink pass) | One mesh, one material |
| Bones | 55 | three.js skins through a bone texture, so there is no uniform limit |
| Textures | base 1024², shade 1024², face 1024² (10 cells of 256²) | At about 460 texels per metre, Ram 200 px tall on a 390 px screen samples the 256 mip; the 1024 level serves close-ups |
| GPU memory | about 16 MB for the three RGBA8 textures with mips | KTX2 (Basis, Apache-2.0 transcoder) would cut this 4 to 8 times; not done yet |
| Download | 1.63 MB GLB (3.0 MB before packing); PNGs are 1.24 MB of it | EXT_meshopt_compression + KHR_mesh_quantization via gltfpack 0.24 (MIT); three.js decodes with `three/addons/libs/meshopt_decoder.module.js` (MIT) |

UVs stay float (`-vtf`), so the runtime needs no texture transform. The shade atlas rides in the occlusion slot at strength 0, and the face atlas rides in the emissive slot on TEXCOORD_1. A standard viewer ignores both, and a packer keeps a texture only when a slot uses it. `material.extras.textures` names them.

## How it is proven

- `bake/validate.mjs`: the Khronos validator reports 0 errors. Its 2 warnings come from the packer's dequantisation node over the skinned mesh.
- `bake/proof.py`: three.js with a port of the film's `shade.frag` (no cast shadows, paper or stipple) and inverted-hull ink, beside the film engine drawing the same pose. The film draws the bake's own grounded and planted pose, from the same cameras, under the morning light (c1). It reports silhouette IoU from the film's G-buffer coverage.
  - Ram: idle .936 front / .913 side, run .930 / .903, sprint .928 / .849, bow_aim .928 / .858, turn_l .921 / .936.
- `bake/strip.py` and `bake/faces.py` show a clip strip and the ten expressions.
- `bake/compare_skinning.py` gives the skinning table above.
