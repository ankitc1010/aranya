# Brief S3: chapter 1, Panchavati, and the abduction

## Goal

Read `docs/FRAME_STORY.md` first. The owner wants the whole game by 5:00, playable from the title to the vow on the new 3D combat game. It has detailed in-game cutscenes alongside the film's pre-rendered ones. "reimagine everything ... dont ask for my choices."

Your unit builds chapter 1:
- the morning at the leaf hut;
- Ram's path: the golden deer hunt, the ambushes, the glade of illusions, and Maricha revealed and fought;
- Laxman's path: practice, scouts, the cry, and the line;
- the abduction, the film framed by in-game cutscenes.

Read the archived stages `archive/aranya-mobile/src/stages/30-panchavati-ram.ts`, `30-panchavati-laxman.ts` and `40-abduction.ts`, and SCRIPT.md's Panchavati and abduction sections, for the beats and every line. Use the lines word for word.

## What to do

1. **The world.** Build Panchavati in 3D, reimagined from the archived layout. The archived coordinates are 2D pixels, so choose a scale (about 0.1 m each) and keep its places as named 3D marks. Build:
   - the leaf hut, as new procedural art in the toon look;
   - Sita's ashoka;
   - the path;
   - the brook (water);
   - the bamboo;
   - the glade;
   - the clearing;
   - logs and rocks to leap;
   - the Godavari's edge, if it helps the frame.

   Use the morning light (c1). Put new art in your own files under `src/world/panchavati/`.
2. **The enemies.** Use the four rakshasa categories, plus two new categories in `src/foes/`, each with at least five attacks that `checkCategory` holds unique and a dodge, as A1's are:
   - **`shade`,** on the `shade` model: illusions, fast and evasive;
   - **`maricha`,** a boss on the `maricha` model, in phases. He starts as the golden deer (the `deer` model) and is revealed.

   Divya Drishti shows the shades' true forms in the glade of illusions.
3. **The beats,** in `src/chapters/30-panchavati-ram.ts`, `31-panchavati-laxman.ts` and `40-abduction.ts`. Write them against S2's seam: the archived story language in 3D.
   - **Until `story-seam` lands (about 01:05),** build the world and encounters, and draft the beats with the archived verbs. When I tell you, merge main.
   - **Every in-game cutscene must be detailed.** Use several shots, actors who move and act, the dialogue word for word, and music. Laxman drawing the Rekha uses X2's ring effect once X2 lands. Until then, use a stand-in ring.
   - **Gameplay between the cutscenes:**
     - leaps over obstacles while following the deer;
     - ambushes that use the demons' dodge;
     - a boss with phases;
     - Laxman's tutorial for combo, parry, lunge and Rekha;
     - defending Sita at the hut.
4. **Order of work.**
   - **By 02:45,** both paths and the abduction must be playable end to end in skeleton form, committed.
   - **Then polish until 04:15:** detail, encounter tuning, the boss and the art.

## Checks

- `npm run check` and `npx vitest run` pass, with tests under `test/s3/`:
  - each beat is reachable and completes in a scripted headless run in Node;
  - both new categories pass `checkCategory`, and every attack fires in a headless run;
  - every line is word for word from SCRIPT.md, or marked `// new line`.
- `node tools/owners.mjs S3,F1 main` exits 0, apart from the shared files FRAME_STORY names.
- **A headless browser run.** It plays both paths with cutscenes skipped, to the abduction film, with no console errors.
- **Stills** at 844x390:
  - the hut cutscene;
  - the deer in the forest;
  - a shade fight;
  - the glade under Divya Drishti;
  - Maricha revealed;
  - Laxman's practice;
  - the Rekha being drawn.

  Give full paths, and look at each one yourself.

## Rules

- `docs/FRAME_STORY.md`'s rules apply.
- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b ch1 ../aranya-s3 main`. Symlink `node_modules` to `../aranya-slice/node_modules`.
- **Ports.** Use 5320 and 4320.
- **Report.** Give:
  - what plays;
  - the new categories;
  - any new lines;
  - the stills, with full paths;
  - the commits;
  - what is unproven.

  Report by 04:15.
