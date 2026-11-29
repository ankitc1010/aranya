# Brief F1: the demons

## Goal

The owner is building a 3D Ramayana action game for phones held sideways. It plays with PUBG's third-person shooting and Max Payne's cinematic combat, with Ram as an archer. About the demons they wrote: "the ai should be versatile as each demon should be of some categories and they shouldnt just have one attack they should have atleast 5 different ways they attack the player and all of them unique".

Your unit builds four rakshasa categories from the film's models (`rk_brute`, `rk_archer`, `rk_spear` and `rk_sword`), at least five unique attacks each, a squad AI that flanks and pressures cover, and one forest encounter.

Read these first:
- `docs/FRAME_COMBAT.md`. Items 4 and 5 of the second milestone are yours.
- `docs/owner/2026-11-29-notes.md`.
- `docs/DESIGN_COMBAT.md` in full. Section 7 is your design. It covers the category format, attacks as data, uniqueness as `checkCategory` checks it, the draft table of twenty attacks, perception, utility AI, the squad director and cover. Section 8 covers encounters, and the ownership map and sequencing follow.

## What to do

1. **The pure work first,** as the design's sequencing says.
   - The four category files in `src/foes/`. The brute exists in the skeleton. Improve the draft attacks where play needs it, and keep each attack unique by telegraph, reach and shape, and counter.
   - `checkCategory` and `kitOf`.
   - `decideFoe`, `perceive`, the squad director with roles, token leases and `flankPoints`.
   - `initEncounter` and `stepEncounter`.

   Each is unit-tested against fixtures.
2. **The motion each attack needs.** Each attack's motion need is what unit M1 bakes from. Make each one precise enough to author from: the key poses, in words tied to the film's rig, and which phase each pose belongs to. Unit M1 (branch `motion`, `~/Projects/Games/aranya-motion`) makes the motions. Until they land, attacks play the design's procedural fallback, so their timing and telegraphs are readable without the clips.
3. **The models.** The four `rk_*` sidecars hold event times as fractions, so `parseCharacter` refuses them. M1 is fixing that at the root, in the bake. When I tell you the fix is on main, merge main and copy the four models into `public/chars`. Until then, work on the pure parts and against fixtures. Do not patch the sidecars yourself.
4. **On the real world.** When I tell you P1's engine, the tag `p1.0`, is on main, merge main and build the rest:
   - `render/encounter.ts`, with the demons drawn in the film's toon look and every telegraph cue visible and distinct;
   - the forest encounter stage near Panchavati in your number range, with cover from trees, rocks and a ruined ashram wall, low obstacles, at least three waves and a checkpoint;
   - the headless gates.

## Checks

- `npm run check` and `npx vitest run` pass.
- `node tools/owners.mjs F1 main` exits 0. You change only files F1 owns.
- **Frozen contracts.** If you must change a frozen contract, make it a commit of its own whose message starts with `Contract:`, and record it under F1 in DESIGN_COMBAT's "Implementation reconciliation".
- **Headless gates,** on the real world at 844x390:
  - for each category, a run in which every attack fires at least once, with its hit or miss on the hero logged;
  - a run in which a flank happens while the hero holds cover, read from the frame's `flank` events;
  - a run with eight demons active that holds 60 fps under Chrome's 4x CPU throttle, measured in JS, with draw calls, triangles, GPU memory and download against DESIGN_COMBAT's budget.
- **Stills** of each category's attacks in their telegraph and active phases, and of the squad flanking. Give full paths in your report.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first. Its principles apply.
- **Never use the Fable model,** for any subagent or panel. Use Opus or Sonnet.
- **Where you work.** Work in `~/Projects/Games/aranya-foes`, on branch `foes`. Commit in small verified steps, and do not merge into any other branch.
- **Ports.** Use 5240 for dev and 4240 for preview.
- **The GPU.** Wrap timed runs in `flock ~/Projects/Games/.gpu.lock <command>`.
- **Disk.** Keep large outputs under your worktree, ignored by git, never in `/tmp`.
- **Chrome and processes.** Prefer headless Chrome. Close every Chrome you start, by PID. Never kill any process by name. Leave the Wi-Fi server on port 5190 alone.
- **Report.** Open with the owner's goal in your own words. Then give:
  - the final table of all attacks;
  - the AI's behaviour, with evidence;
  - each gate's numbers;
  - the stills, with full paths;
  - the commits;
  - any contract changes;
  - what is still unproven.
