# Brief X2: Laxman in the game

## Goal

The owner is building a 3D Ramayana action game for high-end phones held sideways. The game view fills the screen and PUBG-style controls float over it.
- Ram is an archer. His arrows fly at the nearest demon you can see.
- Demons dodge now and then.
- Crouch and cover are gone, and Ram leaps over obstacles.

The owner asked: "i would like you to work on laxman powers". They chose to switch between Ram and Laxman mid-fight with a button, with the brother you are not playing fighting beside you as an AI.

Your unit builds Laxman into the game, from the design that is on main. When you finish, the owner can pick up their phone, press the swap button and fight as Laxman, with Ram covering him.

Read these first:
- `docs/DESIGN_LAXMAN.md` in full. It is your design. Section 8 is your build sequence, step by step, with its tests and gates. Section 2 is the seam's additions. The rest covers his kit and cancel table, the swap, both brothers as AI, health, down and revive, time scale with two brothers, and the budget.
- `docs/laxman/kit.draft.ts` and `docs/laxman/check.ts`. The kit is already typed against the combat code. Move it into the game, don't rewrite it.
- `docs/owner/2026-11-29-evening.md`, and the last section of `docs/FRAME_COMBAT.md`.
- `docs/DESIGN_COMBAT.md`, including the G1 and A1 reconciliation sections:
  - G1: no cover, the leap, the flank on a pinned hero.
  - A1: nearest-visible targeting, guided arrows, and the demon dodge, which already answers melee blows. Laxman's strikes go through that path.
- `docs/DESIGN_MOTION.md`, M4's Laxman section. His 73 clips are baked in `assets/chars/laxman.*`.

## The owner's defaults

The design lists decisions for the owner. They have not overruled any of them, so build these:
- sword alone;
- the Lakshman Rekha on Special 2;
- the finisher ends in ash, with no gore;
- separate health with down and revive;
- the last demon falls only to the player;
- Laxman at twice the world's speed in slow motion;
- the AI brother is weaker than the player;
- the download budget rises to 10 MB;
- the swap sits in the old Crouch slot.

## What to do

Build section 8's ten steps in order. Commit each step separately, with its tests passing.
- **Step 2.** Copy `assets/chars/laxman.*` into `public/chars/`.
- **Step 9, his motion bake, is done.** Unit M5 is now fixing a few of his clips (strike3's declared speed, joint snaps) and rebaking. When I tell you M5 has landed, merge main and copy `laxman.*` to `public/chars/` again.

Then:
- **Fold the draft kit in.** Delete `docs/laxman/kit.draft.ts` and its tsconfig once the kit lives in `src/heroes/`. Keep `check.ts` working against the real kit, or fold its checks into `test/x2/`.
- **The owner must feel it.** Laxman's strikes must land with weight: hit-stop, a spark, the demon's reaction, and his combo carrying him forward. The swap must be instant and readable. The Rekha's ring must be clearly visible in the film's toon look.

## Checks

- `npm run check` and `npx vitest run` pass.
- `node tools/owners.mjs X2,P1,F1,M1 main` exits 0. Coordinator files (`actor.ts`, `space.ts`, `arena.ts`, `math.ts`, `index.html`) need my approval: list every line you change there, with its reason.
- **The design's headless gates:**
  - every Laxman move fires;
  - the AI Laxman cuts melee hits on Ram to 40% or less;
  - ten swaps in a fight;
  - an exact count of the second hero's added work.
- **The headless driver** `test/browser/drive.mjs` at 844x390 still passes its state checks. Add a Laxman pass: swap, his combo, a parry and counter, the lunge, the Rekha, and a swap back.
- **Stills** at 844x390:
  - Laxman's combo mid-strike;
  - a parry flash;
  - the lunge;
  - the Rekha ring around Ram;
  - the finisher;
  - the swap button and his relabelled controls;
  - both brothers fighting together on Panchavati.

  Give full paths, and look at each one yourself.
- **Keep browser work short.** There is no frame-rate sweep in this wave.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Never use the Fable model.** The owner has a usage limit: at most two delegates at a time, and Sonnet for routine work.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b laxman ../aranya-x2 main`. Symlink `node_modules` to `../aranya-slice/node_modules`. Commit in small verified steps, and do not merge anywhere.
- **Not yours while M5 runs.** Unit M5 (branch `motion-fix5`) is changing:
  - `src/sim/anim/locomotion.ts`: the held-facing strafe reversal;
  - the upper body's return to facing after an attack;
  - `bake/motion/laxman*.py`, `assets/chars/*` and `public/chars/rama.*`.

  Don't edit those. If you need a change there, tell me what and why.
- **Ports.** Use 5300 and 4300.
- **The GPU lock.** It is held by an idle leftover process, PID 1605445. Never touch it, and do not wait on the lock. Run browser checks without `flock`, one Chrome at a time.
- **Disk.** It is 95% full. Keep outputs small and under your worktree.
- **Processes.** Close everything you start, by PID. Leave ports 5190 and 5191 alone.
- **Permissions.** If something is denied by a permission prompt, stop and report it.
- **Report.** Open with the owner's goal in your own words. Then give:
  - what was built, by step;
  - the gate numbers;
  - the stills, with full paths;
  - the commits;
  - any coordinator lines;
  - what is still unproven.
