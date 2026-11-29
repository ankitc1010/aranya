# Brief S4: chapters 2 to 4, the chase, Jatayu and the vow

## Goal

Read `docs/FRAME_STORY.md` first. The owner wants the whole game by 5:00, playable from the title to the vow on the new 3D combat game. It has detailed in-game cutscenes alongside the film's pre-rendered ones. "reimagine everything ... dont ask for my choices."

Your unit builds the second half. Both brothers are together throughout, so the swap is on.
- **The chase:**
  - the empty hut;
  - fire and trees;
  - thorns;
  - the ambush;
  - the river;
  - the last run under the Pushpaka;
  - the ridge.
- **Jatayu:** the search, Jatayu with the jatayu film, and the pyre.
- **The vow:** with the vow film and the end card.

Read the archived stages `archive/aranya-mobile/src/stages/50-chase.ts`, `60-jatayu.ts` and `70-vow.ts`, and SCRIPT.md's chase, Jatayu and vow sections, on both paths, for the beats and every line. Use the lines word for word. Where the paths differ, the path chosen at the start picks the lines.

## What to do

1. **The worlds.** Build them in 3D, reimagined from the archived layouts. Choose a scale (about 0.1 m for each archived pixel) and keep the archive's places as named 3D marks. Put new art in your own files under `src/world/chase/`, `src/world/jatayu/` and `src/world/vow/`.
   - **The chase** is a long run, and the leap is its main verb.
     - **Fire and trees:** burning trees that fall across the way, with fire as toon flames and embers.
     - **Thorns:** a thicket that slows and hurts.
     - **The river:** a crossing by stones and leaps.
     - **The Pushpaka** seen in the sky during the last run.
     - **The ridge:** where it escapes south.
   - **Light.** Use the film's light per beat, as `bake/lights.json` gives it: the red sky (c6) for the chase and Jatayu, dusk (c3), and the rain (c7) for the vow.
2. **The enemies.** Use the four rakshasa categories. The ambush is the big fight of the second half, against a squad that flanks and dodges. If S3's `shade` category lands on main before 03:00, you may use it.
3. **The beats,** in `src/chapters/50-chase.ts`, `60-jatayu.ts` and `70-vow.ts`. Write them against S2's seam: the archived story language in 3D.
   - **Until `story-seam` lands (about 01:05),** build the worlds and set pieces, and draft the beats with the archived verbs. When I tell you, merge main.
   - **Every in-game cutscene must be detailed.** Use several shots, actors who move and act, the dialogue word for word, and music. Include:
     - the empty hut's discovery;
     - the ridge;
     - the dying Jatayu on the `jatayu` model, then the film;
     - the pyre;
     - the vow.
4. **Order of work.**
   - **By 02:45,** all three chapters must be playable end to end in skeleton form, committed.
   - **Then polish until 04:15:** detail, set pieces, tuning and the art.

## Checks

- `npm run check` and `npx vitest run` pass, with tests under `test/s4/`:
  - each beat is reachable and completes in a scripted headless run in Node;
  - every line is word for word from SCRIPT.md, or marked `// new line`.
- `node tools/owners.mjs S4,F1 main` exits 0, apart from the shared files FRAME_STORY names.
- **A headless browser run.** It plays all three chapters with cutscenes skipped, with no console errors.
- **Stills** at 844x390:
  - the empty hut;
  - fire and trees mid-leap;
  - the river crossing;
  - the Pushpaka over the last run;
  - the ambush;
  - the dying Jatayu;
  - the pyre;
  - the vow.

  Give full paths, and look at each one yourself.

## Rules

- `docs/FRAME_STORY.md`'s rules apply.
- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b ch2 ../aranya-s4 main`. Symlink `node_modules` to `../aranya-slice/node_modules`.
- **Ports.** Use 5330 and 4330.
- **Report.** Give:
  - what plays;
  - the set pieces;
  - any new lines;
  - the stills, with full paths;
  - the commits;
  - what is unproven.

  Report by 04:15.
