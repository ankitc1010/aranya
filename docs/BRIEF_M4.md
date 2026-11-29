# Brief M4: Laxman's motion

## Goal

The owner is building a 3D Ramayana action game for high-end phones held sideways, with Ram as an archer. They asked for Laxman's powers, and chose to switch between Ram and Laxman mid-fight, with the other brother fighting beside you as an AI.

Unit X1 designed Laxman. Unit X2 will build him into the game later. Your unit bakes his motion now, so X2 never waits on it. The owner's notes ask that Laxman move differently from Ram: "Laxman leans forward and moves aggressively. The difference shows in every locomotion state."

Read these first:
- `docs/DESIGN_LAXMAN.md`, especially its motion section, and `docs/laxman/motion-needs.json`. These list every clip, with its key poses in the bake's pose vocabulary, its phases, and his locomotion numbers (run lean at least 17°; speeds 1.8, 5.9 and 8.2 m/s).
- `docs/DESIGN_MOTION.md` in full. This is the pipeline M1 built for Ram, and you extend it:
  - MotionBricks on the CPU, deterministic and cached;
  - anything faster than 0.6 s is authored on the film's rig, and MotionBricks makes the slower motion;
  - the sidecar keys `rootDirDeg`, `rootSpeedCurve`, `rootRiseCurve` and `events`;
  - the gates.
- `bake/motion/ram.py` and `bake/motion/moves.py`, as your template.
- `assets/chars/laxman.json` and `assets/chars/laxman.glb`, his rig and today's 15 clips.

## What to do

1. **Write `bake/motion/laxman.py`** for his set, from `motion-needs.json`. That is X1's 73 clips:
   - 45 move clips;
   - 16 strafes in his combat stance;
   - his own walk, run and sprint. Today he borrows Ram's, so these must be new;
   - 4 transitions.

   Reuse his five current clips that X1 says stay: idle, hurt, fall, kneel and dash.
2. **Bake.** Write `assets/chars/laxman.glb` and `laxman.json` with the whole set. Every clip's `events` must name the phase starts in his kit, as `bake/check_events.py` checks.
3. **Gates, per clip,** as DESIGN_MOTION's gates section states them:
   - `auditGait`;
   - feet planted when down and still;
   - the pose-jump gate;
   - his run lean and speeds as X1 set them.
4. **Pictures for the owner and me.** Make a contact sheet for each group of clips (combo, heavy, parry and counter, evade, sweep, lunge, Rekha, finisher, locomotion, hits and down). Show three to five key frames per clip, rendered on his film model in the toon look. Give full paths, and look at every sheet yourself before reporting.

## Checks

- `node tools/owners.mjs M1 main` exits 0. You change only M1's files: `bake/**`, `assets/chars/**` and M1's docs. Record your additions in a Laxman section of `docs/DESIGN_MOTION.md`.
- `npm run check` and `npx vitest run` still pass on your branch.
- `bake/check_events.py` passes on the new sidecar.
- **The file size.** Report the glb's size against X1's estimate. First play goes from 6.7 to about 9.0 MB.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Never use the Fable model.** The owner has a usage limit: at most two delegates at a time, and Sonnet for routine work.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b laxman-motion ../aranya-m4 main`. Symlink `node_modules` to `../aranya-slice/node_modules`. Commit in small verified steps, and do not merge anywhere.
- **CPU only.** MotionBricks runs on the CPU, and you need no GPU. If rendering the contact sheets needs the GPU, render them one at a time, without `flock`. The lock is held by an idle leftover process, PID 1605445. Never touch that process.
- **Disk.** Only about 11 GB are free, the disk is 95% full, and you are not the only unit writing. Reuse the MotionBricks model files where they already are, through a symlink or a path, and never copy them. Keep generation caches under your worktree. If free space drops below 6 GB, stop and report.
- **Chrome and processes.** Close everything you start, by PID. Never kill by name. Leave ports 5190 and 5191 alone.
- **Not yours.** Another unit, G1 on branch `nocover`, is removing crouch and cover from the runtime. Do not touch runtime code under `src/`.
- **Report.** Open with the owner's goal in your own words. Then give:
  - the clips, and how each was made;
  - each gate's numbers;
  - the contact sheets, with full paths;
  - the glb's size;
  - the commits;
  - what is still unproven.
