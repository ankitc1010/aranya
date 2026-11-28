# Frame: Aranya, a new 3D game

## The owner's goal

The owner wants a new game built around the gameplay of their reference clip, Amiko Legends. Frames from the clip are in `docs/ref/amiko/`: `sheet.jpg` and `frames/`. The clip is a 3D world. The camera follows close behind a hero who runs fast and freely. Companions fight beside the hero, enemies burst into loot, and the screen shows a pickup feed, a minimap and a party bar.

Their words over the last days:
- "completely overhaul the gameplay as it is very clunky and mouse based, and it is not that fluid."
- "I want the controls like gameboy advanced in which the screen is at the center and the controls are there on both the sides."
- "this will be mobile first game."
- "the gameplay should be fast and fluid in nature."
- "i gave you the gameplay clip of a game, i wanted you to delete the existing game and work on the new one."

On 2026-11-28 they chose:
- **The old game.** It is archived, not deleted, in `~/Projects/Games/archive/`.
- **The camera.** 3D, close behind the hero, as in the clip.
- **The story.** The Ramayana as before: Ram, Sita and Laxman in the Aranya Kanda, with the golden deer, the abduction, the chase after the Pushpaka, Jatayu dying and Ram's vow. The player chooses Ram or Laxman.
- **The art.** The characters of their film (`~/Projects/Movies/ramayana`, the LAU engine, read only) are converted into 3D models, so the game looks like the film.
- **No Fable.** No agent runs on the Fable model.

They added later the same day: "i want the game to be played in the horizonal view in which 60% of the screen is the screen of the game and rest 40% should be the controls. Make it as if a triple a game giant like rockstar would handle the character animations and movements." That means two things:
- **Landscape, split 60/40.** The game view takes the middle 60% of the width. Each side column takes 20% and holds the controls. Portrait shows a prompt to turn the phone.
- **Animation and movement at a AAA standard.** Characters move with weight and stay responsive. The bar:
  - Animation sampled at 60 fps from the film's own pose functions, with no stepped look.
  - Blends between clips that never pop, using inertialization or an equivalent.
  - Feet that do not slide: the stride matches the speed, and contact feet are planted.
  - Foot IK on uneven ground.
  - Lean into turns and acceleration.
  - Start, stop and turn transitions that read physically, without ever delaying control by more than a frame.
  - Head look-at toward targets and points of interest.
  - Hit reactions with physical weight.
  - A follow camera on a damped spring arm that avoids walls.

## Kept from the archive (content, not code)

- **The story's words.** All dialogue and captions are in `archive/aranya-mobile/docs/SCRIPT.md` and the stage files `archive/aranya-mobile/src/stages/`. The owner's words never change without asking.
- **The cutscenes.** Six pre-rendered MP4s on a longer timing, with the film's own sound, are in `archive/aranya-mobile/public/assets/films/`. The manifest's `films` section gives each shot's start time.
- **Music and sound effects.** These come from the film's own synth, through `archive/aranya-mobile/public/assets/sounds/` and `bake/sounds.py`.
- **Portraits.** `public/assets/portraits/` and `bake/portraits.py`.
- **The film's lights per story beat.** `bake/lights.py` and `lights.json`: morning is c1, the red sky is c6, dusk is c3 and the rain is c7.
- **Each actor's poses and animations.** `bake/cast.py`, with the film engine reached through `bake/engine.py`.
- **Lessons.**
  - Measure in JS, never by screenshot timing.
  - Chrome launched from this shell needs `__EGL_VENDOR_LIBRARY_DIRS` unset for WebGL.
  - Python EGL needs `__EGL_VENDOR_LIBRARY_DIRS=/usr/share/glvnd/egl_vendor.d`.
  - `/tmp` has a per-user quota, so keep big outputs on the home disk.
  - Never kill processes by name.

## Definition of done for the first milestone (the vertical slice)

The owner plays it on their phone over Wi-Fi and judges the feel.

1. **Ram as a film-faithful 3D model.** He is converted from the film by a rerunnable bake, skinned, with the film's idle, run and attack animations. Beside the film engine's own render of the same pose, he reads as the same character.
2. **Ram runs in a 3D forest clearing.** It has a third-person camera close behind him, and the film's toon shading and ink outlines under one film light.
3. **GBA-style controls, 60/40 landscape.** The game view takes the centre 60% of the width. The side columns hold a D-pad on the left that also reads analog, A B X Y on the right, L and R on top, and Start and Select. Keys and a gamepad map to the same buttons.
   - The movement is fast and fluid, with a dash.
   - The camera follows behind him on a spring arm.
4. **Animation to the AAA bar above, each item measured.**
   - Foot slide in cm while a foot is in contact.
   - The largest pose jump in a blend.
   - Ticks from input to motion.
   - Lean angle against lateral acceleration.
   - A side-by-side capture against the film's pose at the same moment.
5. **Frame rate and size.** It holds 60 fps at 844x390 under Chrome's 4x CPU throttle, measured in JS. GPU memory and download size are within a phone budget the slice states and justifies.

## The full game, after the slice (planned, not started)

The whole story in 3D, built stage by stage:
- The forest at Panchavati, the deer hunt (Ram) and practice (Laxman), and the abduction.
- The chase after the Pushpaka with hurdles, Jatayu, and the vow.

Its systems: combat with enemies, companions who fight, loot bursts with a feed, a minimap and party bar, and the dialogue and cutscenes reused from the archive. The game stays modular, so new stages and mechanics are easy to add, as the owner asked at the very start.

## The first two units, in parallel

| Unit | What | Agent |
| --- | --- | --- |
| C1 | Convert the film's characters to animated glTF: Ram first, then the cast. | Opus, branch `chars` |
| S1 | The runtime slice: engine, third-person controller and camera, GBA layout with touch, keys and pad, toon shading and ink, and a forest clearing, with a placeholder model until C1 delivers. | Opus, branch `slice` |

The seam between them is a glTF 2.0 binary file per character, with:
- A skinned mesh and its materials.
- Named clips sampled at 60 fps:
  - At minimum: `idle`, `walk`, `run`, `run_start`, `run_stop`, `turn_l`, `turn_r`, `dash` and `hurt`.
  - Each hero's attacks: Ram's bow draw and release, and Laxman's sword strikes.
  - Where the film's poses do not hold a clip, the bake authors it from the film's rig and says so.
- A JSON sidecar with:
  - The height in metres.
  - Each clip's root speed and stride length.
  - The foot-contact intervals per clip.
  - The face texture's place and the film palette.

The runtime uses the sidecar to match stride to speed and to plant feet.

The decision trail is `.audit/decisions.tsv` in this repo.
