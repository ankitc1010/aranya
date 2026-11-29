# Brief M5: motion fixes before Laxman goes in

## Goal

The owner is building a 3D Ramayana action game for high-end phones. They chose to swap between Ram and Laxman mid-fight, and they want Laxman to move aggressively and differently from Ram. Unit M4 baked Laxman's 73 clips and Ram's leap, and they are on main. Unit X2 will build Laxman into the game next.

Your unit clears the motion defects M4 left, so X2 builds on clean motion. All of it is M1's code: `src/sim/anim/**`, `bake/**` and `assets/chars/**`.

Read these first:
- `docs/DESIGN_MOTION.md`, including M4's Laxman section.
- The M4 row in `.audit/decisions.tsv`.
- `test/m1/laxman.test.ts`, whose `OPEN_GAIT` and `OPEN_JUMP` hold M4's known misses.
- `test/m1/gates.test.ts`, which holds Ram's gates.

## What to do

1. **The held-facing reversal.** In `src/sim/anim/locomotion.ts`, a quick reversal above 2.5 m/s enters `run_stop`, and the stop ends only once he faces the stick. With his facing held (aiming or guarding) that never happens, and his legs slide under the feet layer. It hits Laxman on any strafe reversal above about 2.9 m/s, and Ram as well at higher speed.
   - Fix it at the root, so a reversal with a held facing goes to the strafe set.
   - Then remove its row from `OPEN_JUMP`. The row must pass at 1.5 or less.
2. **`strike3_<d>`'s declared speed.** It is 0.053 to 0.056 m/s off what the feet plant. Fix the bake so it declares what it plants, rebake, and remove the four `OPEN_GAIT` rows.
3. **Snaps.** Eight clips have a joint turning more than 100° in one frame: `strike2` in four directions, `heavy_full`, `riposte`, `finisher_cut` and `get_up`. Remove the snaps without blunting the strikes' speed. Fix the wrist and elbow paths, as M4 did for the 23 it already fixed.
4. **lastStand's 2.85.** The jump is 0.71°, against a clip that is nearly still. Either show the gate's ratio is the wrong measure there and fix the gate in a change of its own, or fix the clip. Then remove the row.
5. **Ram's crouch and cover motion.** It is dead now that crouch and cover have left the game. Remove from the motion source its crouch and cover stances, their blend spaces, and anything only they use. Remove `crouch_*` and `cover_*` from Ram's bake, rebake `rama`, and copy `assets/chars/rama.*` to `public/chars/`.
   - Every other Ram clip must stay byte-identical; prove it.
   - Report the download saved.

## Checks

- `npm run check` and `npx vitest run` pass, with `OPEN_GAIT` and `OPEN_JUMP` gone.
- `node tools/owners.mjs M1 main` exits 0. The only exception is `public/chars/rama.*`: name it in your report.
- `bake/check_events.py` passes on both sidecars, and Ram's 24 gates still pass.
- **Contact sheets** of the eight de-snapped clips, before and after. Give full paths, and look at each one yourself.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Never use the Fable model.** The owner has a usage limit: at most two delegates at a time, and Sonnet for routine work. Keep this unit tight.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b motion-fix5 ../aranya-m5 main`. Symlink `node_modules` to `../aranya-slice/node_modules`. Commit in small verified steps, and do not merge anywhere.
- **Not yours.** Unit A1 is changing the hero, the demons and the renderer (P1 and F1) on branch `arrows`. Do not touch those files.
- **The GPU lock.** It is held by an idle leftover process, PID 1605445. Never touch it, and do not wait on the lock.
- **Disk.** It is 95% full. Never copy the MotionBricks model files; point at them or symlink them. Stop and report if free space drops below 6 GB.
- **Processes.** Close everything you start, by PID. Leave ports 5190 and 5191 alone.
- **Permissions.** If something is denied by a permission prompt, stop and report it.
- **Report.** Open with the owner's goal in your own words. Then give:
  - each fix and its numbers before and after;
  - the contact sheets, with full paths;
  - the download change;
  - the commits;
  - what is still unproven.
