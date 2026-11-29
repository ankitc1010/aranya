# Brief D1: the combat design and its seam

## Goal

The owner is building a 3D Ramayana action game for phones, played sideways, with the game in the centre 60% of the width and controls in the side columns. They played the slice and asked for:
- PUBG's third-person shooter mechanics;
- Max Payne's cinematic combat: slow motion, shoot-dodge, cover, kill cams and a last stand;
- fluid momentum movement;
- Ram as an archer and Laxman as a melee fighter;
- demons in categories, each with at least five unique attacks, that fight smartly.

Your unit designs the combat runtime and lands its type skeleton. Two units then build on it in parallel: P1 builds Ram's combat (controls, camera, aim, archery, slow motion, cover) and F1 builds the demons (categories, attacks, squad AI, encounter). Your design is what keeps them from colliding.

Read these first:
- `docs/FRAME.md` and `docs/FRAME_COMBAT.md`. The second milestone's definition of done is what your design must make buildable.
- `docs/owner/2026-11-29-notes.md` in full.
- `docs/DESIGN_RUNTIME.md` and the code in `src/`. The slice's shapes are a fixed-tick sim apart from rendering, `InputFrame`, the `Action` union, the pose layers, `defineStage` and `defineMechanic`. Extend them, or redesign where the new needs demand it, per `principle-redesign-from-first-principles`.

## What to design

`docs/DESIGN_COMBAT.md`, plus the type skeleton in `src/`, must cover each of these:

1. **The combat core.**
   - Actors and factions.
   - Health and poise.
   - Hitboxes on bones and the hurtboxes they strike.
   - Damage events with a direction, so hit reactions can be directional.
   - Invulnerable frames.
   - Projectiles: arrows with drop, and the demons' missiles.
2. **Time scale,** for Divya Drishti and kill cams. Decide how slow motion meets the fixed 60 Hz tick. Input and the camera stay real time. Say whether the hero runs slower than the world or at the same scale, and why.
3. **Ram's action machine.**
   - The actions: move, aim while moving, fire, quick-draw, the bow as a staff, the dodge (a roll, a dive or a shoot-dodge), the slide, the vault, the jump, the crouch, cover (enter, peek and leave), hurt, the knockdown, the last stand and death.
   - A table of which action cancels into which, and when. The notes ask for generous cancel windows.
4. **Aim.**
   - The aim ray from the look drag.
   - The upper-body aim target that the pose pipeline turns the torso toward.
   - Aim assist with magnetism and friction, as a pure function.
5. **The camera.**
   - The shoulder camera, with its aiming mode.
   - The kill cam.
   - Slow motion.
6. **Input and controls.**
   - The new button table.
   - The floating stick with its sprint lock.
   - The look-drag delta.
   - The settings: sensitivity, left-handed mirror and aim assist.
   - The 60/40 placement in the right thumb's arc, and where Crouch and Divya Drishti go and why.
7. **The demons.**
   - **A category file format,** one file per category, so the owner adds categories by copying a file.
   - **Attacks as data:** telegraph, windup, active frames, hit shape and reach, damage, cooldown, the counter that beats it, and the motion it needs.
   - **Perception.**
   - **A decision model,** such as utility AI.
   - **A squad director** with roles (pressure, suppress, flank) and attack tokens.
   - **Cover points** for demons and the hero alike.
8. **Encounters.** What a stage file adds: cover, vaultables, waves and checkpoints.
9. **The motion seam.** Unit M1 is choosing the motion source in parallel: clips baked from MotionBricks, or motion matching. The `MotionSource` interface for pose layer 1 must not assume either choice. Name the other layers and their order, including the new upper-body aim layer. M1 works in `~/Projects/Games/aranya-motion` on branch `motion`. Read its `docs/DESIGN_MOTION.md` there if it appears while you work.
10. **The ownership map.** Which files P1 owns, which F1 owns, which M1 owns, and which shared files each may touch and how.

## How

- Use the architect skill (`~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/architect/SKILL.md`). Any panel it runs uses Opus and Sonnet only, never Fable.
- **Name the data shapes first.** Prefer tables, registries and state machines to scattered conditionals, per `principle-model-the-domain`.
- **Land the skeleton:** types, and stubs that compile, with no behaviour beyond what the types need.
  - `npm run check` passes.
  - `npx vitest run` passes as it does on main, which is 225 passed and 2 skipped.
  - The slice still plays as before.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first. Its principles apply.
- **Never use the Fable model.**
- **Where you work.** Work in `~/Projects/Games/aranya-seam`, on branch `combat-seam`. Commit in small verified steps, and do not merge anywhere.
- **Ports.** If you need a dev server, use 5220.
- **Chrome and processes.** Close every Chrome you start, by PID. Never kill any process by name. Leave the Wi-Fi server on port 5190 alone.
- **Keep it short.** This unit is a design and a skeleton, not features. Aim to finish in about two hours.
- **Report.** Open with the owner's goal in your own words. Then give the design's key decisions and the losers, the ownership map, the commits, and the open questions only the owner can answer.
