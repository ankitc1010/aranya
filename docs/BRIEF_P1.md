# Brief P1: Ram's combat and the engine

## Goal

The owner is building a 3D Ramayana action game for phones held sideways, with the game in the centre 60% and the controls in the side columns. After playing the slice they asked for PUBG's third-person shooter mechanics and Max Payne's cinematic combat: Divya Drishti slow motion, the shoot-dodge, cover, kill cams and a last stand. They also want fluid momentum movement, with Ram as a precision archer who draws and looses while he runs, slides and dives.

Your unit builds the combat engine and Ram's whole combat kit on the seam unit D1 designed.

Read these first:
- `docs/FRAME_COMBAT.md`. Items 1, 2, 3, 6 and 7 of the second milestone are yours, and item 5's arena geometry.
- `docs/owner/2026-11-29-notes.md`.
- `docs/DESIGN_COMBAT.md` in full. It is your design: the systems, the time model, the cancel table, aim, camera, controls, the motion seam, the ownership map and the sequencing.
- `docs/DESIGN_RUNTIME.md`, for the slice you are extending.

## What to do

1. **P1.0, the engine,** as DESIGN_COMBAT's "Next implementation step" says.
   - `stepAct`, `phaseAt` and `inWindow`, with a test for every cell of the cancel table.
   - Actor capsules and statics in physics.
   - Resolve, with hitboxes on bones, poise, iframes and projectiles.
   - The cover map.
   - `createWorld` wired into `game.ts` with the hero as the only actor, deleting `stepHero` in the same wave.

   The slice's gates must stay green.

   **Hand-off.** When P1.0 is done and green, commit it, run `git tag p1.0` on that commit, and keep going. The demon unit F1 builds on it. I merge the tag into main and tell F1.
2. **Ram's kit,** following DESIGN_COMBAT sections 3 to 6.
   - **Controls.**
     - The new button table, replacing the old one in the same change.
     - The floating stick with its sprint lock.
     - The look drag and its touch ownership.
     - Settings: sensitivity, invert, aim assist and the left-handed mirror.
     - The HUD.
   - **The camera.** The lens modes.
   - **The aim layer** in `look.ts`.
   - **Archery.** Draw while moving, release, quick-draw, arrows with drop, headshots, and the bow as a staff.
   - **Movement.** The roll, the dive or shoot-dodge, the slide, the vault, the jump, the crouch and cover.
   - **The Max Payne layer.** Divya Drishti with its meter, the kill cam and the last stand.
   - **A gym stage** in your number range, with an arena of cover, low walls to vault and a few training targets, so every move can be driven and measured before the demons arrive.
3. **Motion.** Unit M1 is putting Ram's new moves on the film's rig: strafes, crouch, rolls, dives, slide, vault, jump, cover, hits, knockdown, last stand and death. Its branch is `motion`, in `~/Projects/Games/aranya-motion`.
   - Until I merge M1's door, `createAnimator(ch, source)` with a `PoseDrive`, use the move-to-clip table the design describes, plus procedural fallbacks.
   - When I tell you M1 has landed on main, merge main and move onto it.
   - Never edit M1's files. They are in `tools/owners.json`.

## Checks

- `npm run check` and `npx vitest run` pass.
- `node tools/owners.mjs P1 main` exits 0. You change only files P1 owns.
- **Frozen contracts.** A contract another unit imports is frozen. If you must change one, make it a commit of its own whose message starts with `Contract:`, and record it under P1 in DESIGN_COMBAT's "Implementation reconciliation".
- **The headless driver** at 844x390 presses only the on-screen controls. It runs, strafes, sprints with the lock, slides, vaults, rolls, dives with a shot, draws while running, looses, quick-draws, swings the staff, enters and leaves cover, peeks and shoots, toggles Divya Drishti, and takes the last stand. It records:
  - input to motion;
  - foot slide while planted;
  - the largest pose jump;
  - the torso's settle time and error on a new aim while the legs run in each of eight directions;
  - slide distance against entry speed;
  - the frame interval under Chrome's 4x CPU throttle.
- **Screenshots** at 844x390, 932x430, 667x375 and portrait 390x844. Add stills of the draw while running, the dive with a shot, cover with a peek, Divya Drishti and the kill cam. Give full paths in your report.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first. Its principles apply.
- **Never use the Fable model,** for any subagent or panel. Use Opus or Sonnet.
- **Where you work.** Work in `~/Projects/Games/aranya-hero2`, on branch `hero2`. Commit in small verified steps, and do not merge into any other branch.
- **Ports.** Use 5230 for dev and 4230 for preview.
- **The GPU.** Wrap timed runs in `flock ~/Projects/Games/.gpu.lock <command>`.
- **Disk.** Keep large outputs under your worktree, ignored by git, never in `/tmp`.
- **Chrome and processes.** Prefer headless Chrome. Close every Chrome you start, by PID. Never kill any process by name. Leave the Wi-Fi server on port 5190 alone.
- **Report.** Open with the owner's goal in your own words. Then give:
  - what was built;
  - each gate's number, before and after;
  - the screenshots, with full paths;
  - the commits and the `p1.0` tag;
  - any contract changes;
  - what is still unproven.
