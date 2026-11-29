# Brief G1: no crouch, no cover, and a leap

## Goal

The owner is building a 3D Ramayana action game for high-end phones held sideways. The game view fills the screen and PUBG-style controls float over it. Ram is an archer. After playing the latest build they wrote: "i want to abandon the crouch system and the cover system in the gamplay. in gameplay the protagonist can leap over obstacles and the enemies can also dodge the attackes."

Your unit takes crouch and cover out of the game, and gives Ram a leap over obstacles in their place. The demons' dodge is a later unit's (A1), so leave it out.

Read these first:
- `docs/owner/2026-11-29-evening.md`: the owner's words and choices.
- `docs/FRAME_COMBAT.md`, the last section, which overrides the items above it.
- `docs/DESIGN_COMBAT.md`: the systems, the cancel table, the controls, the squad director, and the reconciliation sections, including L1's.

## What to do

1. **Crouch goes.** That means:
   - the Crouch button: the control table, its layout slot, and the keys and gamepad mapping;
   - Ram's crouch moves and states, and the crouch walk;
   - anything in the lens, look or animation layers that exists only for crouch.

   Leave the freed slot empty. Unit X1 may give it the Ram/Laxman swap.
2. **Cover goes.** That means:
   - the cover map, `src/sim/combat/cover.ts`;
   - the cover moves (enter, peek, shuffle, leave) and the cover lens mode;
   - the HUD and camera behaviour that only cover needed;
   - the demons' behaviour that answers the player's cover: suppressing it, and flanking once the player has stayed in cover.

   Also:
   - **Demons in cover.** Ranged demons that seek cover for themselves now hold their range and move instead.
   - **Flanking.** It may stay as a general tactic, for example on a hero who stands still or is fighting another demon. It must not depend on cover.
   - **Gates.** Rewrite or remove the flank gate and any cover gates to match.
   - **The world stays.** Trees, rocks and walls remain, as obstacles and as blockers of sight and arrows.
3. **The leap.**
   - **What triggers it.** Jump, pressed near an obstacle and moving toward it, carries Ram over it.
   - **What he can clear.** Logs, rocks and low walls, up to a height you choose and state, at least what the vault cleared.
   - **Feel.** From a sprint the leap keeps his momentum and lands running. It should look heroic, in Ram's measured archer's posture.
   - **What it replaces.** The leap replaces the vault. A plain jump away from obstacles stays.
   - **Motion.** Use the clips that exist (jump, vault, roll) with the procedural layers. If a clip is missing, write the need into `src/heroes/` or the motion needs the way M1's pipeline reads them, so it can be baked later.
4. **Migrate callers, then delete,** in one wave. No dead flags, no unused states, no "kept for later". Record what changed under a G1 heading in DESIGN_COMBAT's "Implementation reconciliation".

## Checks

- `npm run check` and `npx vitest run` pass.
- `node tools/owners.mjs P1,F1 main` exits 0. You own both the hero's (P1) and the demons' (F1) files.
- **The headless driver.** `test/browser/drive.mjs` at 844x390 on the gym loses its crouch and cover steps and gains leaps:
  - over a log;
  - over a low wall;
  - from a sprint;
  - toward something too tall, which must not leap.

  Its state checks pass. Report its numbers before and after: input to motion, foot slide, pose jump.
- **Stills.** Mid-leap over a log and over a wall, and the overlay with the Crouch slot gone. Give full paths, and look at each one yourself.
- **Keep browser work short.** The owner asked us to stop long test runs, so this wave has no frame-rate measurement.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Never use the Fable model.** The owner has a usage limit: at most two delegates at a time, and Sonnet for routine work.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b nocover ../aranya-g1 main`. Symlink `node_modules` to `../aranya-slice/node_modules`. Commit in small verified steps, and do not merge anywhere.
- **Ports.** Use 5270 and 4270.
- **The GPU lock.** It is held by an idle leftover process, PID 1605445. Do not touch it, and do not wait for it. Run your browser checks without `flock`, one Chrome at a time.
- **Disk.** Keep large outputs under your worktree, never in `/tmp`.
- **Chrome and processes.** Close every Chrome and server you start, by PID. Never kill by name. Leave ports 5190 and 5191 alone: they are the owner's live builds.
- **Report.** Open with the owner's goal in your own words. Then give:
  - what was deleted;
  - how the leap works and the heights it clears;
  - how the demons fight without cover;
  - the numbers before and after;
  - the stills, with full paths;
  - the commits;
  - what is still unproven.
