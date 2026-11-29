# Frame: the whole game, by 5:00 on 2026-11-30

## What the owner asked

At 00:00 on 2026-11-30 the owner wrote: "after all the dynamics please integrate it with the cutscenes. Make the game cutscenes as detailed as possible, and have the ingame cutscenes. and make the full stage playable. dont ask for my choices. do whatever you feel right. By 5am i want the whole game."

A few minutes later: "reimagine everything, have ingame cutscenes as well with the prerendered cut scenes."

So the whole story becomes playable on the new 3D combat game, from the title to the vow:
- Ram's guided arrows, Laxman's sword and the swap between them;
- the leap over obstacles, the demons' dodge, Divya Drishti, the kill cam and the last stand.

The story is told two ways:
- **The film's six pre-rendered cutscenes,** played at their moments.
- **Detailed in-game cutscenes,** real-time on the 3D models: camera shots, the actors moving and acting, dialogue with portraits, letterbox and music, under the film's light for each beat.

It is reimagined, not ported: each beat is designed for the new game. The owner does not want to be asked; we decide and report.

## What we keep

- **The owner's story words.** Every line of dialogue, caption and card is in `~/Projects/Games/archive/aranya-mobile/docs/SCRIPT.md` and the archived stage files `archive/aranya-mobile/src/stages/*.ts`.
  - Use those lines word for word. Never change one.
  - A reimagined beat may need a line the script lacks. Write it in the same voice, mark it `// new line` in the chapter file, and list it in your report.
- **The films.** These are in `archive/aranya-mobile/public/assets/films/`, with their shot times in `manifest.json` under `films`, and their captions in the archived stages and SCRIPT.md "The films' captions".

  | Film | Length |
  | --- | --- |
  | prologue | 42 s |
  | abduction | 20 s |
  | jatayu | 8 s |
  | vow | 6 s |
  | lamp | 3 s |
  | passed | 7 s |

- **Sounds, music and portraits.** These are in `archive/aranya-mobile/public/assets/sounds/` and `portraits/`. The films carry their own sound.
- **The film's light per beat.** These are in `bake/lights.json`: morning is c1, the red sky c6, dusk c3 and the rain c7.
- **The cast as 3D models.** These are in `assets/chars/`: rama, laxman, sita, deer (the golden deer), maricha, shade, jatayu, pushpaka, and the four rakshasas. There is no Ravana model: the abduction is the film's.
- **The archived story language.** `archive/aranya-mobile/src/core/api.ts` and `script.ts` define a stage as `play({ world, beats })` with generator beats. Its verbs include:
  - `s.scene` and `s.say(speaker.mood, line)`;
  - `s.camera.pan`;
  - `actor.walkTo` and `actor.act`;
  - `s.spawn` and `x.defeated()`;
  - `s.until`, `s.wait` and `s.all`;
  - `s.music` and `s.film`;
  - `tutorial.teach` and `guide.lead`.

  Its screens are `screen({ *run })`.

## The game, reimagined

1. **Title.** It opens on the lamp film. Then New game, Continue, Chapter select, and Settings.
2. **Prologue.** The prologue film with its captions.
3. **Choose.** Ram's path or Laxman's, with the archived portraits. The brother you choose leads, and the swap is on wherever both brothers are present.
4. **Chapter 1, Panchavati,** under the morning light. It opens on an in-game cutscene at the leaf hut: Sita sees the golden deer, Laxman warns, and Ram goes. Then the paths split.
   - **Ram's path.** Hunt the golden deer through the forest: leaps over logs, the brook and the bamboo.
     - Shades and rakshasas ambush him.
     - In the glade of illusions, Divya Drishti shows the demons' true forms.
     - In the clearing, the deer is revealed as Maricha and fought as a boss. An in-game cutscene plays his dying cry in Ram's voice.
   - **Laxman's path.**
     - Practice at the hut teaches his combo, parry, lunge and Rekha.
     - Rakshasa scouts probe the hut, and he defends Sita.
     - The cry, as an in-game cutscene.
     - The line: Laxman draws the Lakshman Rekha around the hut, an in-game cutscene using his power's ring. Then he leaves.
   - **The abduction.** The abduction film, framed by in-game cutscenes on either side.
5. **Chapter 2, the chase,** with both brothers and the swap on. Its beats:
   - the empty hut, an in-game cutscene;
   - fire and trees: a run through burning forest, with leaps and falling trees;
   - thorns;
   - the ambush, a big fight;
   - the river: a crossing by leaps;
   - the last run, with the Pushpaka overhead;
   - the ridge, an in-game cutscene as the Pushpaka escapes south.
6. **Chapter 3, Jatayu,** under the red sky.
   - The search follows the feathers.
   - Jatayu is an in-game cutscene with the dying Jatayu, then the jatayu film.
   - The pyre, an in-game cutscene.
7. **Chapter 4, the vow,** at dusk into the rain. An in-game cutscene, the vow film, and the end card.
8. **Passed.** The passed film marks time passing where the story needs it. The story engine places it.

Every chapter is playable end to end in one flow on the phone:
- checkpoints at every beat;
- Continue after a reload;
- every cutscene skippable;
- chapter select from the title.

## Units, from 00:20

| Unit | What | Branch, worktree, ports |
| --- | --- | --- |
| S2 | **The story engine and the cutscene system.** Beats, scenes, dialogue, films, actors, the cutscene camera, tutorials, guide, checkpoints, the title, prologue and choose, and assets. Then the cutscene detail pass across all chapters. | `story`, `~/Projects/Games/aranya-s2`, 5310 and 4310 |
| S3 | **Chapter 1,** Panchavati on both paths and the abduction: worlds, encounters, the shade and Maricha categories, in-game cutscenes. | `ch1`, `~/Projects/Games/aranya-s3`, 5320 and 4320 |
| S4 | **Chapters 2 to 4,** the chase, Jatayu and the vow: worlds, encounters, set pieces, in-game cutscenes. | `ch2`, `~/Projects/Games/aranya-s4`, 5330 and 4330 |
| X2 | **Laxman in the game,** already running. | `laxman`, `~/Projects/Games/aranya-x2` |

### The seam

The seam is the archived story language, moved into 3D: positions are metres and marks are named 3D points, with the same verbs and the same shapes.
- **S2.** Commit `src/story/api.ts` (types plus a runtime enough for chapter files to type-check and run), and tag it `story-seam`, by **01:05**.
- **S3 and S4.** Until then, build their 3D worlds and encounters, and draft their beats against the archived verbs. They merge `story-seam` when told.

### Times

| By | What |
| --- | --- |
| 01:05 | `story-seam` |
| 02:45 | Every unit has a skeleton where every beat is reachable end to end, committed. I merge skeletons as they come. |
| 04:15 | Polish ends, with final commits and reports. |
| 04:15 to 05:00 | I integrate, build and verify, and put the game on the owner's phone. |

## Rules for every unit

- **Never use the Fable model.** The owner has a usage limit, so use at most one delegate at a time, Sonnet for routine work.
- **Owned files.** Use your own worktree and branch, and never merge.
- **Shared files.** These are `src/shell/main.ts`, `src/render/renderer.ts`, `src/render/props.ts`, `src/sim/stage.ts` and `src/sim/combat/world.ts`. Keep your edits there small and additive, and put new work in new files of your own. I resolve merge conflicts.
- **The GPU lock.** It is held by an idle leftover process, PID 1605445. Never touch it, and do not wait on the lock. Run one Chrome at a time, briefly.
- **Disk.** It is 95% full. Copy only the assets the game uses (films, sounds, portraits), and never the archive's 2D actor sheets.
- **Processes.** Close everything you start, by PID. Leave ports 5190 and 5191 alone.
- **Permissions.** If something is denied by a permission prompt, stop and report it.
