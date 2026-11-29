# Brief S2: the story engine and the cutscenes

## Goal

Read `docs/FRAME_STORY.md` first. The owner wants the whole game by 5:00: the story playable from the title to the vow on the new 3D combat game. It has detailed in-game cutscenes alongside the film's pre-rendered ones. "reimagine everything ... dont ask for my choices."

Your unit builds the engine the chapters run on, and owns the cutscene look across the whole game. Two other units, S3 and S4, write the chapters against your seam while you build it.

## What to do

1. **The seam, by 01:05.**
   - **What it is.** `src/story/api.ts` holds the archived story language moved into 3D: `play({ title, world, beats })`, `screen({ *run })`, generator beats, and the verbs listed in FRAME_STORY.
   - **What it adds.**
     - camera shots for cutscenes: cut, pan, dolly, orbit, close-up on an actor's head bone, two-shot and over-the-shoulder;
     - actor direction: walkTo, runTo, face, lookAt, act with a clip name;
     - `s.hero` and `s.brother`, and `s.swap(on)`;
     - checkpoints.
   - **Deliver it.** Commit the types and enough runtime for chapter files to type-check, with one tiny example beat. Then tag it: `git tag story-seam`. Tell me in a short message, and keep going.
2. **The runtime.**
   - **The sequencer.** Title, prologue, choose, chapters 1 to 4, end. Add checkpoints at every beat, with Continue after a reload in `localStorage`, guarded so a failure never breaks the game. Add chapter select.
   - **Beats** run on the game's fixed tick and respect slow motion.
   - **`s.scene`** is an in-game cutscene:
     - letterbox bars, with the controls hidden;
     - the hero's input off;
     - a skip button;
     - the director's camera;
     - the film's light for the beat.
   - **Dialogue.** `s.say` shows a dialogue box with the speaker's portrait and mood from the archived portraits. It advances on time or on a tap, and shows the line word for word.
   - **Films.** `s.film(id, { captions })` plays the MP4 full screen, with captions on the manifest's shot times, and Skip. Copy the six films into `public/assets/films/`.
   - **Music and sound.** `s.music` and sound effects use the archived sounds. Copy only what the game uses.
   - **Non-combatant actors.** Sita, the golden deer, Jatayu and the Pushpaka are drawn with the film's toon look and moved by direction. Their models are in `assets/chars/`; copy them to `public/chars/`. Use their baked clips where they have them, and procedural motion otherwise. The Pushpaka flies a path.
   - **Combat from beats.** `s.spawn(category, mark)`, waves, `defeated()` and objectives, all on the existing encounter and squad systems.
   - **`tutorial.teach(verb, text)`** prompts the new on-screen controls by highlighting the button.
   - **`guide.lead`** puts an objective marker that leads you along a path, following an actor.
   - **Title, prologue and choose.** `src/chapters/00-title.ts`, `10-prologue.ts` and `20-choose.ts`. Open on the lamp film. The prologue film's captions are word for word from the archived `10-prologue.ts`.
3. **The cutscene detail pass, from 02:45.** Once S3 and S4 have skeletons on main, raise every in-game cutscene to the best you can make:
   - shot variety and framing;
   - actors that act, not stand: gestures from their clips, head look-at, walking into frame;
   - pacing, music cues and light.

   Edit the chapter files' scene blocks for this, in small commits, after telling me which files. I will coordinate with S3 and S4.

## Checks

- `npm run check` and `npx vitest run` pass. Add tests under `test/story/`:
  - the beat runner;
  - checkpoint save and load;
  - skip;
  - captions on shot times;
  - every archived line used by the chapters appears word for word in SCRIPT.md, or is marked `// new line`.
- `node tools/owners.mjs S2,P1 main` exits 0, apart from the shared files FRAME_STORY names.
- **A headless run.** It plays the title through the end of the prologue and the choose, with every cutscene skipped and not skipped, and logs no console errors.
- **Stills** at 844x390:
  - the title;
  - a film with a caption;
  - a dialogue box with a portrait;
  - an in-game cutscene with its letterbox;
  - the choose screen.

  Give full paths, and look at each one yourself.

## Rules

- `docs/FRAME_STORY.md`'s rules apply.
- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b story ../aranya-s2 main`. Symlink `node_modules` to `../aranya-slice/node_modules`.
- **Ports.** Use 5310 and 4310.
- **Report.** Give:
  - the seam;
  - what plays;
  - the stills, with full paths;
  - the commits;
  - what is unproven.

  Report by 04:15.
