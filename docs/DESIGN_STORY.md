# The story engine

The story engine plays the game from the title to the vow on the 3D combat game. The chapters in `src/chapters/` are written in the archived story language, moved into 3D. This document covers how the engine runs them, how the director shoots them, and how to check them.

## The flow

`src/story/boot.ts` runs one fixed-tick loop. `src/story/flow.ts` reads `src/chapters/NN-name.ts` in prefix order:

| Prefix | Stage |
| --- | --- |
| 00 | title |
| 10 | prologue |
| 20 | choose |
| 30, 31 | chapter 1, Ram's path or Laxman's |
| 40 | the abduction |
| 50 | the chase |
| 60 | Jatayu |
| 70 | the vow |

- **Path chapters.** A chapter `for` one brother is skipped on the other's path.
- **The passed film.** The engine plays it before the chapter whose id is `vow`.
- **After the last chapter,** the flow returns to the title.

**Checkpoints.** Every beat is one. Entering a beat saves `{ chapter, beat, lead }` and the chapters reached to `localStorage` under `aranya.story.v1`, behind a guard, so a blocked or full storage never stops play.
- Continue resumes the saved beat.
- Chapter select lists the chapters reached.

A fall reloads the beat. Its world is rebuilt, its light restored, and its start marks used.

## A chapter

`src/story/chapter.ts` builds the chapter's `defineStage` world with three overrides:
- the story's heroes: `[lead]`, or `[lead, brother]` with `brothers: true`;
- a spawn at the beat's start;
- an encounter whose waves the beats append.

So `s.spawn`, `s.foes` and `s.waves` run on F1's encounter, squad and corpse systems. Foe ids are predicted from 100 in wave order.

**Outside a scene.** The player drives the lead.
- A locked lesson masks its button.
- `s.swap(false)` masks the swap.
- `s.hero.walkTo` pushes the stick.

**A scene.**
- **Entering.** The world freezes, and the brothers become puppets the story directs. The scene opens from black, under the letterbox, with the controls hidden and Skip shown.
- **Ending.** The scene fades out on its last shot. `world.place` stands the brothers where the puppets stopped, and play resumes from black on the game camera.
- **Skip.** It cancels the scene's body and runs every actor to the end of its walk.

**Story actors.** Sita, the deer, Jatayu, the Pushpaka and the puppets are drawn by `src/render/story-cast.ts` in the film's toon materials. They play their baked glTF clips through three's mixer, with a head turn on top. Their state lives in `src/story/actors.ts`, which is pure:
- one task at a time: walk, fly or act;
- an actor told to stand in a trunk, hut or boulder stands beside it.

## The director

`src/story/director.ts` holds shots as functions of time. A shot that names an actor keeps tracking him, and a glide blends from the last view. Every held shot drifts a couple of centimetres.

**Every shot is ray-tested before it is taken** (`src/story/occlusion.ts`). Rays go from the eye to each subject's head (and chest, for a figure) against:
- each prop's body;
- the crowns of trees;
- the arena's blocks.

A blocked shot takes the smallest clearing change: a swing round the look point in 15-degree steps, a lower or higher eye, or a closer one. If nothing clears every subject, the shot hiding the fewest wins. The eye never goes inside a prop or below the ground. A moving shot is re-tested twice a second. Use `?noocclusion` to take shots as written.

**Coverage.** A line said in a scene, with no shot ordered since the line before, is cut as an editor cuts dialogue:
- the speaker's close-up from his listener's side, pushing in;
- the reverse over the listener's shoulder, when the speaker faces him;
- a two-shot every fourth line;
- inside a long line, a cut to the listener's reaction.

A scene whose first tick orders nothing opens on an establishing shot. `s.camera.coverage(false)` turns coverage off.

**Acting.**
- The speaker's painted face shows his line's mood, and his head moves with the words.
- He looks at his listener, and listeners turn their heads to him.
- Everyone blinks.
- An idle deer grazes and looks round, and Sita looks up.
- A frightened Sita shrinks back.

**Air.** `src/render/story-air.ts` draws each light's air around the eye in one draw: gold motes in the morning, fireflies at dusk, embers under the red sky, rain in the rain.

## Checking it

| What | How |
| --- | --- |
| Types | `npm run check` |
| Tests | `npx vitest run test/story`: the beat runner, checkpoints, captions on the films' shot times, skip, the director, occlusion, and the owner's words in every chapter |
| Front of the game | `node test/story/run.mjs --base http://localhost:5310/ --only skip` (and `watch`): the title, the prologue and the choose into chapter 1, with no console errors |
| A chapter's scenes | `node test/story/run.mjs --only none --chapter jatayu --lead laxman --beat 1 --watch --seconds 40` writes a still every 2.5 s to `out/story/` |
| Every key scene | `test/story/tour.sh <base> <seconds> chapter:lead:beat ...` writes a contact sheet per beat |
| One chapter in the browser | `/?chapter=<id>&lead=rama\|laxman&beat=<n>&storylog` |

Run the browser checks on a built snapshot served with `vite preview`, not on the dev server. An edit made during a run reloads the dev page under it.
