# Design: the combat runtime and its seam

Ram and every demon are actors of one shape. One move interpreter, one physics pass, one pose stack and one hit resolver run over all of them in a fixed order. The type skeleton is in `src/sim/combat/`, `src/sim/anim/motion.ts`, `src/heroes/ram-combat.ts`, `src/foes/brute.ts` and `src/render/encounter.ts`. Each module's header carries its contract and names its owning unit.

## Problem

The owner wants PUBG's third-person shooting and Max Payne's cinematic combat on a phone held sideways, with Ram as an archer and demons in categories that fight as a squad. Two units build it at once. P1 builds Ram's combat and F1 builds the demons, while M1 picks the motion source. Four things make the shape non-obvious.

- The slice has one hero and props. Its `stepHero` is pure and hero-only, mechanics reach him only through strikes, and its action machine names clips directly (`ActClip` carries a `Clip`). Demons need everything the hero has: a capsule, hit reactions, iframes, a pose, hurtboxes on bones.
- The slice's constraints must survive. There is one owner per piece of state and a deterministic 60 Hz tick with the camera inside it. The capsule leads and the body follows. Content is files, validation happens at the load boundary, and input reaches motion within one tick.
- M1 has not chosen between baked clips and motion matching. The seam must not assume either.
- P1 and F1 work in separate worktrees. Any file both must edit, and any union both must extend, is a collision.

Two facts from C1's files shape the seam. All four rakshasa models (`rk_brute`, `rk_archer`, `rk_spear`, `rk_sword`) carry the same `skeleton.roles` as Ram, arms included (`upperarm_L`, `forearm_L`, `hand_L` and the right twins). Each has five clips today: `idle`, `run`, `attack`, `hurt` and `fall`. So hurtboxes and hit shapes can name bones by role on every actor, and every demon attack beyond one needs motion from M1.

## Usage (caller's view)

**A demon category is one file.** The owner copies `src/foes/brute.ts`, renames it and edits the data. Nothing else changes.

```ts
export default defineCategory({
  id: 'brute', model: 'rk_brute',
  vitals: { health: 420, poise: 140, regenDelay: 2, regen: 30 },
  hurtboxes: [{ bone: 'head', zone: 'head', from: [0, 0.02, 0], to: [0, 0.24, 0], radius: 0.15 }, /* ... */],
  senses: { sight: 30, fov: 2.4, hearing: 20, memory: 4 },
  roles: ['pressure', 'flank'], spacing: [2, 5],
  attacks: [                                              // the type refuses fewer than five
    {
      id: 'slam', range: [1.2, 2.6],
      telegraph: { cue: 'windBack', lead: 0.8 },
      windup: 0.85, active: 0.1, recover: 0.9,
      hits: [{ shape: { kind: 'ring', ahead: 1.8, inner: 0, outer: 1.4, height: 1 }, damage: 40, poise: 70, reaction: 'knockdown', push: 4 }],
      counter: 'dodgeThrough', cooldown: 4, token: 'melee', tracking: 1.6, weight: 1,
      motion: { tag: 'brute.slam', describe: 'overhead two-handed club slam, long windup', fallback: 'procedural' },
    },
    // sweep, charge, grab, stamp
  ],
  reactions: { flinch: { /* phases, motion */ }, stagger: { /* ... */ }, knockdown: { /* ... */ }, launch: { /* ... */ }, grab: { /* ... */ } },
  death: { phases: [{ name: 'fall', dur: 1.4 }, { name: 'dead', dur: 0 }], motion: { /* ... */ } },
});
```

**Ram's kit is the same kind of file.** Its cancel table is data, checked against its own move ids, so a cancel that names a move Ram lacks fails tsc.

```ts
roll: {
  track: 'body', upper: 'claimed',
  phases: [{ name: 'go', dur: 0.1 }, { name: 'roll', dur: 0.32 }, { name: 'rise', dur: 0.18 }],
  iframes: [['go', 0.3], ['roll', 1]],
  drive: { kind: 'lunge', distance: 4.2, dir: 'stick' },
  free: ['rise', 0.5],
  cancels: { roll: from('rise', 0.5), draw: from('rise', 0), quickDraw: from('rise', 0), staff: from('rise', 0), jump: from('rise', 0.5) },
  motion: need('roll', 'directional combat roll, any of eight directions'),
},
dive: { track: 'body', upper: 'free', /* the shoot-dodge: the bow keeps drawing and firing in the air */ },
```

**A stage adds an arena and an encounter.** The arena is geometry, which P1 builds into physics and the cover map. The encounter is who fights there, which F1 runs. A stage with an arena and no encounter is a gym where no demon code runs. Categories are named by import, so a typo fails tsc.

```ts
import brute from '../foes/brute';
import archer from '../foes/archer';
export default defineStage({
  hero: ram, light: 'morning', seed: 11, /* ground, path, scatter, mechanics as today */
  arena: defineArena({
    blocks: [{ at: [6, 0, 14], size: [5, 1.1, 0.6], yaw: 0.3, art: 'ruin' }],
    cover: [{ kind: 'props', kinds: ['tree', 'rock'] }, { kind: 'edge', from: [4, 13], to: [8, 15], height: 'low', every: 1.2, vaultable: true }],
  }),
  encounter: defineEncounter({
    waves: [
      { name: 'scouts', trigger: { kind: 'start' }, spawns: [{ category: archer, at: [10, 30] }, { category: brute, at: [-4, 26] }] },
      { name: 'pack', trigger: { kind: 'cleared', left: 1 }, spawns: [/* ... */] },
      { name: 'chief', trigger: { kind: 'enter', at: [0, 40], radius: 6 }, spawns: [/* ... */] },
    ],
    checkpoints: [{ after: 'pack', at: [2, 34], yaw: 0 }],
  }),
});
```

**The game ticks one world.** P1 replaces the slice's hero step in `game.ts` with this, once.

```ts
const world = await createWorld({ hero: { id, faction: 'ayodhya', file: 'rama', kit: ramKit, brain: heroBrain }, spawn, arena: stage.arena ?? null, encounter: stage.encounter ?? null, settings });
startLoop({ tick: (n) => world.tick(latch.frame(n)), draw: (a) => renderer.draw(world.frames, a), /* ... */ });
```

**A headless gate reads the frame's events.** F1's per-category gate runs the real world in Node.

```ts
const fired = new Set<string>(), landed = new Map<number, 'hit' | 'miss'>();
for (let i = 0; i < 60 * 90; i += 1) {
  world.tick(driver.next(world.frames.cur));
  for (const e of world.frames.cur.events) {
    if (e.kind === 'attack') fired.add(e.move);
    if (e.kind === 'hit') landed.set(e.hit.by.instance, 'hit');
    if (e.kind === 'miss') landed.set(e.ref.instance, 'miss');
  }
}
expect(fired).toEqual(new Set(brute.attacks.map((a) => a.id)));
```

**M1 plugs a motion source in.** It sees moves and phases, never gameplay code.

```ts
export const clipSource: MotionSourceFactory = (ch, needs) => ({
  supports: (need) => (clipFor(ch, need.tag) ? 'yes' : need.fallback === 'procedural' ? 'fallback' : 'no'),
  upperMask: (rig) => armsAndGear(rig),
  sample(req, out) { /* loco: stride-matched cycle; move: clip warped so its phase events land on req.phase boundaries */ },
});
```

**Ram's brain bends the look through aim assist, a pure call.**

```ts
const raw = lookDelta(ctx.input.look, ctx.settings, aiming, DT);
const turn = assistAim(raw, ctx.targets, ASSIST[ctx.settings.aimAssist], { aimPressed, heroStrafe });
```

## Shape

### Data first

| Type | File | Writer | What it is |
| --- | --- | --- | --- |
| `ActorSpec` | `combat/actor.ts` | encounter | id, faction, character file, `Kit`, `Brain` |
| `Body` | `combat/actor.ts` | move | capsule pos, vel, facing, grounded, held cover |
| `Vitals` | `combat/actor.ts` | resolve | health, poise, last hit, `up`, `lastStand` or `dead` |
| `Percept` | `combat/actor.ts` | perceive | a demon's known hostiles (visible or last known) and incoming threats |
| `Orders` | `combat/actor.ts` | direct | role, held tokens, a goal point or cover |
| `Intent` | `combat/actor.ts` | each `Brain` | move wish and stance, aim point, wanted move, holding |
| `Kit<M>` | `combat/moves.ts` | data files | moves, vitals, hurtboxes, senses, locomotion, reactions |
| `MoveDef<M>` | `combat/moves.ts` | data files | track, phases, cancels, iframes, armour, hits, drive, telegraph, motion need |
| `ActState<M>` | `combat/moves.ts` | act | the running body move, the running upper move, buffer, cooldowns |
| `ActOut<M>` | `combat/moves.ts` | act, per tick | wanted velocity, facing goal, iframes, live hits, motion request |
| `Hit`, `Projectile` | `combat/resolve.ts` | resolve | a landed hit with direction and zone; an arrow or missile in flight |
| `ArenaDef`, `CoverMap` | `combat/arena.ts`, `combat/cover.ts` | load | blocks, cover specs; cover points built once |
| `MotionRequest` | `anim/motion.ts` | act | body motion and upper motion by tag, phase and progress |
| `FocusState` | `combat/time.ts` | focus | meter, mode, the three time scales |
| `WorldState` | `combat/world.ts` | (the tables above) | one map per table, keyed by `ActorId` |
| `WorldFrame` | `combat/world.ts` | frame | actors, projectiles, camera, focus, cues, this tick's events, the HUD |

**The hero is the actor whose brain is the input.** `Brain` is a union of `hero` and `foe`. The hero's reads the `InputFrame`, the settings, last tick's view and his aim targets. A demon's reads its percept and orders. Both return the same `Intent`, and from there no system knows which is which. That is what lets a demon archer reuse the upper track to aim while it strafes.

**Two tracks per actor.** The body track runs one body move, or locomotion when none runs. The upper track runs at most one upper move: draw, release, quick-draw or staff. Each body move declares `upper: 'free' | 'claimed'`. The dive, slide, jump, cover and last stand free it, so Ram aims and looses through them. The roll, vault and hit reactions claim it, so they cut a draw. "Aim while moving, sliding, diving and lying in a last stand" comes from one flag, with no special case per pair, per `principle-model-the-domain`.

**Gameplay owns time.** Phase lengths are seconds in the kit. The motion source is told the phase and the share of it, and fits its motion to that. So F1 tunes a brute's windup before M1 has a slam, and a motion matcher, which has no clip events, still honours every window. The slice's `Moment`s that point at sidecar events become phase names the source must honour.

### One writer per table, and the tick order

`SYSTEMS` in `world.ts` holds the order as data, and `createWorld` runs it. Each system is a file with one owner and returns only its own table, per `principle-separate-before-serializing-shared-state`.

| # | System | File | Owner | Writes | Clock |
| --- | --- | --- | --- | --- | --- |
| 0 | encounter | `combat/encounter.ts` | F1 | roster, waves, checkpoint | world |
| 1 | perceive | `combat/perceive.ts` | F1 | demons' percepts | world |
| 2 | direct | `combat/squad.ts` | F1 | squad, orders, tokens | world |
| 3 | decide | hero brain, `combat/foe.ts` | P1, F1 | intents | real (hero look), world |
| 4 | focus | `combat/time.ts` | P1 | meter, mode, scales | real |
| 5 | act | `combat/moves.ts` | P1 | act states, this tick's `ActOut` | actor, per track |
| 6 | move | `sim/physics.ts` via `CombatSpace` | P1 | bodies | actor body |
| 7 | pose | `sim/anim/` + `MotionSource` | M1, P1 | poses | actor body |
| 8 | resolve | `combat/resolve.ts` | P1 | vitals, hits, projectiles | world |
| 9 | lens | `combat/lens.ts` | P1 | camera | real |
| 10 | frame | `combat/world.ts` | P1 | the frame, its events and the HUD | |

A hit logged at 8 reaches its victim at 5 next tick as an `Incoming` reaction, as the slice's strikes did. So no system writes another's table, and the order of actors inside a system never matters. Vitals change on the hit's own tick. Iframes are this tick's, from 5, so a dodge started this tick already protects. Cover occupancy is not stored. Each body says which cover it holds, and `occupancy()` derives the map at read time, so the hero and a demon never both write one claim.

### 1. The combat core

- **Factions.** `ayodhya` and `rakshasa`, with `HOSTILE satisfies Record<Faction, …>`. Resolve tests a hit only against hostile hurtboxes, so friendly fire is off by construction.
- **Health and poise.** Poise is the stagger pool. A hit takes its `poise` from it. At zero the hit's reaction escalates one step (flinch, stagger, knockdown). It refills after `regenDelay`. Armour windows scale poise damage (a brute's charge takes 0.2). A windup with `windupPoise` above 1 invites interrupts.
- **Hurtboxes on bones.** Kits name capsules by bone role. The load boundary resolves each role through `Rig.roles` and fails naming the file and the role, so nothing downstream checks again, per `principle-boundary-discipline`. Resolve places them each tick from the final pose. `ZONE_DAMAGE` is one table for everyone, so a headshot means 2.5 on every demon.
- **Hit shapes.** `blade` is a capsule on a bone, swept from last tick's place so a fast swing never tunnels. `arc`, `line` and `ring` sit on the root. `missile` spawns a projectile. A `ring` with `inner > 0` leaves a safe centre, which is how a stamp is countered by closing in.
- **Damage events with a direction.** `Hit.dir` is the direction the hit travelled. The victim's reaction move gets it as `Running.dir`, and the motion request carries it, so hit reactions play from the side they came from.
- **Invulnerable frames.** `MoveDef.iframes` is a window on the move's own timeline. It counts actor time, so a roll's iframes cover the same share of the roll in slow motion.
- **Projectiles.** Resolve owns the pool. Each steps with gravity under the world dt and sweeps a sphere against statics and hurtboxes. Ram's arrow flies at 62 m/s and drops at 5.5 m/s², about 1.1 m over 40 m, so a long shot needs a small lift above the target, not a high arc. Demons' missiles aim `direct`, `lead` (predicting Ram's motion) or `lob`. `ProjectileSpec.kind` is an art key, so a new missile is data in a category file.

### 2. Time scale

The tick stays 60 Hz of real time. Slow motion scales the dt each system integrates with. The world still gets 60 poses and 60 physics steps each real second, so slow motion is smooth and deterministic. Dropping ticks instead would leave 18 poses a second at 0.3, and input would wait on the slow world's ticks.

| Mode | World | Ram's body | Ram's upper track | Camera, input, meter |
| --- | --- | --- | --- | --- |
| real | 1 | 1 | 1 | real |
| Divya Drishti | 0.3 | 0.3 | 0.6 | real |
| shoot-dodge dive, 0.7 s, no meter | 0.45 | 0.45 | 0.9 | real |
| last stand, 3.5 s | 0.25 | 0.25 | 0.6 | real |
| kill cam | 0.12 | 0.12 | 0.12 | real |

**Ram's body runs at the world's scale, and only his upper track runs faster.** His body runs at the world's scale for three reasons. His dodge covers the distance the encounter was tuned for. His feet stay planted against slowed physics. A demon's windup stays as readable against his own motion as it is at full speed, so a counter learnt at full speed works in slow motion. His upper track runs at twice the world's rate in Divya Drishti. The draw takes 0.8 s of real time instead of 1.5 s, so he chains shots, which is the power the notes describe. The camera and the aim run on real dt, so the crosshair answers the thumb at full speed. Input-to-motion stays zero ticks, because the velocity still answers on the tick. Gameplay windows count actor time. The input buffer counts real time, so a press feels the same at any scale. `Clock.dtOf(actor, track)` is the one place a scale is applied.

**Divya Drishti is a toggle.** A tap starts it, a second tap ends it, and an empty meter ends it. Holding it would pin the right thumb that Aim, Fire and the drag all need. The meter fills from hits, headshots, perfect dodges and kills (`FOCUS.gain`) and drains on real time.

**The kill cam** triggers when resolve predicts that a projectile will land a lethal hit on the encounter's last demon within `KILLCAM_LEAD` (0.35 s world). The prediction is a sweep of the arrow's ballistic path against the victim's current hurtboxes. The camera then follows the arrow and orbits the victim. A dodging victim can spoil the prediction, and then the cam ends with no kill.

**The last stand** starts when Ram's health first reaches zero. Killing the demon that downed him, or landing any headshot, inside the window recovers him and spends the meter. The window running out is death.

### 3. Ram's action machine

Which button asks for which move is the hero brain's job (P1's `combat/hero-brain.ts`), in context. The brain reads its own body, vitals, act state, last intent and the cover map from `BrainCtx`.

| Input | In this context | Asks for |
| --- | --- | --- |
| Fire | drawing | `release` |
| Fire | not drawing, a hostile inside 2.2 m | `staff` |
| Fire | otherwise | `quickDraw` |
| Aim | held | `draw`, holding at full draw |
| Aim | released without Fire | the draw eases back down |
| Dodge | aiming | `dive`, the shoot-dodge |
| Dodge | sprinting | `slide` |
| Dodge | otherwise | `roll`, toward the stick |
| Jump | vaultable low cover ahead within reach, or in low cover | `vault` |
| Jump | otherwise | `jump` |
| Crouch | sprinting | `slide` |
| Crouch | otherwise | toggles the crouch stance |
| stick | pushed into a cover wall for 0.15 s | `coverEnter` |
| stick | pushed away from the wall in cover for 0.2 s | `coverLeave` |
| Divya Drishti | a tap | toggles slow motion; the focus step reads it from the hero's input |

Locomotion (strafe, walk, run, sprint, crouch walk) is the body track with no move running. `Kit.fromLocomotion` lists the moves that may start from it and when (a slide only while sprinting; never a release). A press that cannot start yet waits 150 ms of real time.

**The cancel table.** Rows are the running move and columns are what may cut it. A cell gives the window as phase and share. "Any" is the whole move, a blank cell means never, and "free" is where the stick alone returns to locomotion. A body move that claims the upper track cuts any upper move when it starts.

| From \ into | roll | dive | slide | vault | jump | cover | draw | release | quickDraw | staff | free |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| locomotion | any | any | sprint | any | any | any | any | | any | any | - |
| roll (iframes go 0.3 to roll end) | rise 0.5 | | | | rise 0.5 | | rise 0 | | rise 0 | rise 0 | rise 0.5 |
| dive (upper free; getUp from land 0.3) | land 0 | | | | | | upper free | upper free | upper free | upper free | land 0.7 |
| slide (upper free) | any | | | any | any | slide 0.2 | upper free | upper free | upper free | upper free | slide 0.3 |
| vault | land 0 | | | | | | land 0 | | over 0.7 | land 0 | land 0.5 |
| jump (upper free) | land 0 | | land 0 | | | | upper free | upper free | upper free | upper free | land 0 |
| cover (upper free, peek is the draw) | any | any | | any | | | any | any | any | any | leave |
| hurt | recover 0 | | | | | | recover 0.3 | | recover 0.3 | | recover 0.5 |
| stagger | recover 0.3 | | | | | | | | | | recover 0.7 |
| knockdown, then getUp | ground 0.5 | | | | | | | | | | |
| lastStand (upper free) | | | | | | | any | any | any | | forced by vitals |
| death | | | | | | | | | | | |
| draw (upper) | body | body | body | body | body | body | | pull 0.35 | | any | |
| release (upper) | body | body | body | body | body | body | nock 0.5 | | nock 0.5 | any | |
| quickDraw (upper) | body | body | body | body | body | body | nock 0.4 | | nock 0.4 | any | |
| staff, then staff2 (upper) | body | body | body | body | body | body | recover 0.4 | | recover 0.4 | staff2 at recover 0 | |

"Body" means the upper move keeps running if that body move frees the upper track and is cut if it claims it. "Upper free" means the upper move runs alongside, with no cancel needed. The windows are generous on purpose, as the notes ask. A roll's recovery takes a draw at once, a hit chains into a roll from its recovery, and a vault lands into a shot. The full table is the `cancels` field of each move in `ram-combat.ts` plus its `fromLocomotion` row, and every cell becomes a test (`test/p1/combat.test.ts`). `checkKit` refuses, at load, a window, `holds` or `free` that names a phase its move lacks, so a misspelt phase cannot leave a cancel window that never opens.

**Cover.** Pushing the stick into a cover wall for 0.15 s enters it, and pushing away for 0.2 s leaves it. In cover the stick shuffles along the wall and Aim peeks over low cover or round the nearer edge of high cover. The slide's distance grows with entry speed, since its speed decays from the entry speed by a fixed friction (`Drive.slide`).

### 4. Aim

- **The aim ray from the look drag.** `lookDelta` turns the drag (CSS px over the viewport height, summed over the tick) and the pad stick rate into yaw and pitch, with separate sensitivity for hip and aimed look. Assist bends that delta. The result is the camera's new yaw and pitch, and the crosshair ray from the eye along them meets the world or a hurtbox at the aim point.
- **The upper-body aim target.** The hero brain publishes the aim point in `Intent.aim`, and the pose system hands it to the body as `AnimDrive.aim`. While aiming, the act system sets his facing goal to the aim's yaw and locomotion plays strafes, so large turns go to the legs. The aim layer turns the chest, neck and head toward the point and corrects the residual between the bow's measured axis and the aim ray. That is how the 3° in 150 ms gate is met with the legs running in any direction. The arrow leaves the bow toward the aim point, which removes the shoulder camera's parallax.
- **Aim assist as a pure function.** `assistAim(delta, targets, tuning, { aimPressed, heroStrafe })` returns the delta to apply. Friction shrinks the delta near a target's centre. Magnetism turns a share of the player's own movement toward the target, so a still thumb is never steered. A snap on the press of Aim moves part of the way to the nearest target in a small cone. Targets come in as angular offsets from the crosshair, so assist feels the same zoomed or not. `ASSIST` has `off`, `low`, `moderate` (the default) and `strong` rows. The targets come from `aimTargets` (P1) over the placed hurtboxes with a clear ray, not from perception, so P1's aim never waits on F1.

### 5. The camera

`lens.ts` adds modes to the slice's spring arm. It runs in the tick on real dt.

| Mode | Arm | Shoulder | FOV | Entered by |
| --- | --- | --- | --- | --- |
| follow | 4.6 | 0 | 0.96 | default: auto-recentre and drag look, as in the slice |
| shoulder | 2.2 | 0.45 R | 0.72 | Aim held, or the upper track drawing |
| cover | 2.8 | the peek side | 0.85 | in cover; the shoulder swaps to the side he peeks |
| killcam | 1.2 | - | 0.6 | focus mode killcam: follow the arrow, then orbit the victim |
| lastStand | 1.6 | 0.3 R | 0.8 | focus mode lastStand: low, over him on the ground |

In shoulder mode the camera's yaw and pitch are the brain's aim on the same tick, so the crosshair has no lag. The arm, the shoulder offset and the FOV each ease on their own spring, so tightening never pops. Slow motion never touches the camera's springs, since they run on real dt.

### 6. Input and controls

`COMBAT_BUTTONS` in `combat/controls.ts` is the new button table, with verb, keys, pad and on-screen slot in one row. P1 moves `input.ts`, `layout.ts` and `devices.ts` onto it and deletes the old `BUTTONS` and the orbit verbs in the same change, per `principle-migrate-callers-then-delete-legacy-apis`. The name `InputFrame` stays in `input.ts`, so `world.ts` keeps compiling across the migration.

A slot's x and y are shares of its column inside the safe-area inset, x from the game view's edge outward and y from the top, so a notch never covers a control. Centres at 844x390 with no insets, before the layout's scale. The right thumb pivots near the column's lower outer corner (844, 390) and the left near (0, 390).

| Control | Column | Centre (px) | Size (px) | From its pivot | Why there |
| --- | --- | --- | --- | --- | --- |
| Fire | right | 780, 312 | 72 | 101 | the thumb's rest, the low end of the arc: the most-pressed control |
| Dodge | right | 710, 343 | 56 | 142 | inside Fire: the thumb rolls onto it without lifting |
| Aim | right | 787, 195 | 72 | 203 | above Fire; the drag continues from it while drawn |
| Special 1, 2 | right | 706, 250 and 706, 179 | 46 | 197 and 252 | between Aim and Dodge, a short stretch |
| Jump / Vault | right | 807, 94 | 46 | 299 | top outer: rarely pressed under pressure |
| Divya Drishti | right | 720, 86 | 56 | 329 | top inner, see below |
| stick | left | floating, middle band | - | - | appears where the thumb lands; sprint locks past its ring |
| Crouch | left | 143, 351 | 46 | 148 | bottom inner corner, see below |
| Pause | left | top pill | 44 | - | out of the way, never top centre |

The smallest gap between two drawn controls is 13 px (Dodge and Fire), and every hit rect stays at least 44 px, as the slice's layout rule demands.

- **Divya Drishti goes at the far end of the right arc, top inner.** It is a deliberate choice and never a reflex, so a slipping thumb on Fire or Dodge cannot reach it there. It sits beside the game view, where its meter ring is in sight. It is a toggle, so the thumb leaves it at once. The shoot-dodge does not need it, because the dive brings its own short slow.
- **Crouch goes in the left column's bottom inner corner.** Crouch is a stance chosen before a fight, not a timing verb. Its one timing use, the slide, is Dodge or Crouch pressed while sprinting, and either fires on the tick. Lifting the left thumb off the stick for a beat costs nothing, because the floating stick reappears wherever the thumb lands. Cover is entered by pushing the stick into a wall, so Crouch is not the cover button either. The right arc already holds seven controls at 46 px or more in a 168 px column.
- **The floating stick with its sprint lock.** `readFloatingStick` is pure. A thumb past 1.15 of the ring, within 0.5 rad of straight ahead, sprints. Released there, it locks. Touching the stick, pressing Aim or stopping breaks the lock, as in PUBG Mobile.
- **Touch ownership.** A touch belongs to the control it started on until it lifts. A touch that starts on Aim or Fire presses it and also drags the look. Any other touch on the right column's free space or the right half of the game view is a look drag.
- **The look-drag delta.** `LookInput.drag` is CSS px over the viewport height, summed over the tick, so a sub-tick swipe is not lost and a swipe of the same share of the screen turns the same angle on every phone.
- **The settings.** `ControlSettings` holds hip and aimed sensitivity in degrees per screen height, invert Y, aim assist (`off`, `low`, `moderate`, `strong`) and the left-handed mirror. The mirror swaps the columns and flips the slot x, and only the layout reads it. The sim reads the rest, set between ticks by `world.configure`, so a replay stays deterministic.
- **The HUD.** `WorldFrame.hud` carries health, the meter, the last stand's window, each button's cooldown share and what each contextual button does now (Fire as fire, quick-draw or staff; Jump as jump or vault). The shell only draws it, so the ready and cooldown states note 3 asks for have one source.

### 7. The demons

- **The category file format** is `CategoryDef` in `combat/foe.ts`, one file per category in `src/foes/`. It holds the model, vitals, hurtboxes, senses, locomotion, roles, spacing, at least five attacks (a tuple type), reactions and death. `kitOf` turns it into the same `Kit` Ram runs on.
- **Attacks as data.** Each `AttackDef` has a telegraph (cue and lead), windup, active and recover seconds, one or more hits (shape, reach, damage, poise, reaction, push, through cover, and a window inside the active phase for a two-hit slash), the track it runs on (an archer's shots run on the upper track while it strafes), cooldown, the counter that beats it, the token it needs, tracking during windup (zero once live, which is what makes it dodgeable), armour, utility weight and favoured roles, and its motion need. `TelegraphCue` and `Counter` are closed unions in F1's `foe.ts`, so F1 adds a cue or a counter without touching another unit's file. The cue stays `TelegraphCue` through `MoveDef`, `WorldEvent` and `CombatCue`, so the renderer and the audio can switch on it exhaustively.
- **Uniqueness is checked.** FRAME_COMBAT asks that each attack differ from its category's others "in its telegraph, its reach and shape, and the counter that beats it". `checkCategory` refuses two attacks in one category that share an id, a telegraph cue, a shape and reach, or a counter, and names the file and both attacks. An arc has an inner radius, so the spear's sweep has the dead zone its `close` counter needs. The draft below passes that rule. The brute is in the skeleton, and F1 writes the other three.

| Category | Attack | Telegraph | Reach and shape | Counter |
| --- | --- | --- | --- | --- |
| brute | slam | windBack, 0.8 s | 1.4 m impact circle 1.8 m ahead | dodgeThrough: roll through the impact |
| brute | sweep | crouch, 0.45 s | 2.6 m low arc, 180°, ankle height | jump: jump or vault over it |
| brute | charge | roar, 0.7 s | 10 m straight lunge, 1.4 m wide, armoured | sidestep: it cannot turn once running |
| brute | grab | redFlash, 0.5 s, unblockable | 1.5 m hand reach | interrupt: shoot him in the windup |
| brute | stamp | stamp, 0.55 s | shockwave ring 1.2 to 4.5 m, safe centre | close: stand inside the ring |
| archer | aimedShot | glint, 0.6 s | direct arrow, 45 m | cover: break line of sight |
| archer | volley | groundRing, 1 s | three lobbed arrows on a 3 m ring at Ram | dodgeOut: leave the marked ground |
| archer | fireArrow | chant, 0.6 s | leading arrow, 35 m | sidestep: change direction after the release |
| archer | pinShot | redFlash, 1.2 s, pierces cover | direct heavy arrow, knockdown | headshot: his head is exposed in the long draw |
| archer | kick | windBack, 0.3 s | 1.4 m front arc, when Ram closes | dodgeThrough |
| spear | thrust | glint, 0.35 s | 3.2 m line | sidestep |
| spear | lunge | crouch, 0.5 s | 6 m lunging line | dodgeThrough |
| spear | sweep | windBack, 0.5 s | 3.5 m arc, 270°, dead zone inside 1 m | close |
| spear | throw | roar, 0.7 s | thrown spear, 25 m | cover |
| spear | vaultStrike | stamp, 0.6 s | pole-vault, 1.6 m landing circle 4 m ahead | dodgeOut |
| sword | slash | windBack, 0.3 s | 1.8 m arc, 120°, two hits | dodgeThrough |
| sword | stab | glint, 0.4 s | 4 m lunging line | sidestep |
| sword | spin | roar, 0.5 s | 2.4 m circle around him | dodgeOut |
| sword | cleave | chant, 0.7 s, low windup poise | 2 m overhead blade | interrupt |
| sword | leap | redFlash, 0.5 s, over cover | 6 m leap, 1.5 m landing circle | headshot: shoot him in the air |

- **Perception.** `perceive.ts` writes each demon's percept. It uses a sight cone and range with a ray from eye to chest, hearing for shots and impacts, and memory of the last known position. Rays are capped at 16 a tick, round robin. The hero has no percept; his aim targets come from `aimTargets`.
- **The decision model is utility AI.** `decideFoe` scores each attack (in range, off cooldown, token held), plus approach, strafe, take cover, flank and retreat. The score is base weight times considerations: distance against the band, line of sight, role, health, and the hero's stance and cover. A small bonus goes to last tick's choice so the demon does not dither. It is pure.
- **The squad director** is the one writer of roles and tokens. Roles are `pressure`, `suppress`, `flank`, `hold` and `free`, reassigned on a 0.75 s beat so a flank is readable. At most two melee and two ranged tokens are out at once. Leases are per attack instance and expire, so a dead holder never strands a token. When the hero stays in cover for 3 s, a flanker gets a goal from `flankPoints`. A ranged demon with sight of his cover edge suppresses it. Role changes and flanks are `role` and `flank` events in the frame, which is what the flank gate reads.
- **Cover points** are one map for the hero and the demons (`cover.ts`). It is built once from the arena's edges and from trees and rocks. Each point has an out direction, low or high, peek edges, vaultable and links along the wall. `best` and `protects` are P1's queries for both sides. `flankPoints` is F1's, in `squad.ts`.

### 8. Encounters

A stage file adds two optional fields, so the clearing is unchanged.

- **`arena`** (types in `combat/arena.ts`, frozen; P1 builds it). Blocks are boxes (wall, ruin, log, boulder) that physics collides through `CombatSpace.addStatic`. Cover specs are runs of cover along a block's edge, or solid scatter props of the named kinds. A low edge marked `vaultable` is what Jump vaults.
- **`encounter`** (`combat/encounter.ts`, F1). Waves have triggers (`start`, `cleared` down to n, `enter` a circle, `after` seconds) and spawns that name categories by import. Checkpoints follow a named wave; the hero respawns there at full health with the meter as it was. The encounter system is the only roster writer. Each `Spawn` carries its spec, place, facing and starting role into P1's world, and the system reports the last demon alive, which the kill cam watches.

### 9. The motion seam

`MotionSource` (`anim/motion.ts`) names what the body should do and never how. `BodyMotion` is either locomotion (stance, the stick's intent, stop distance) or a move (tag, instance, phase, share, direction, flight). `UpperMotion` is a tag, phase, share, aim pitch and draw amount. `MotionRequest.future` holds three predicted ground points and facings, which a matcher searches on and a clip source may ignore. The source returns a source key (a new key starts an inertializer transition), contacts, its natural step and the face. `supports(need)` runs at load, and every unmet need becomes a `SeamWarning`. Baked clips, motion matching and an in-browser network all fit behind it.

| Layer | File | Owner | Joints it writes | Reads |
| --- | --- | --- | --- | --- |
| 1 source | M1's `anim/source-*.ts` | M1 | every joint: the body track | `body`, `root`, `future` |
| 2 upper | the same source | M1 | the source's upper mask: clavicles, arms, hands, gear, a weighted share of the spine | `upper`: aim pitch, draw |
| 3 inertialize | `anim/inertialize.ts` | M1 | every joint: the new source plus a decaying offset | the source key (body and upper) |
| 4 lean | `anim/lean.ts` | M1 | hips rotation and translation, every spine joint but the last | root push and velocity |
| 5 aim (was look) | `anim/look.ts` | P1 | last spine joint, neck, head | `AnimDrive.aim`, else the look offer |
| 6 feet | `anim/feet.ts` | M1 | hips height; thigh, shin and foot of both legs | contacts, ground |
| 7 measure | `anim/animator.ts` | M1 | none | the final pose |

**How joint ownership works with the aim layer.** Aim replaces the slice's look layer on the same three joints, so `checkOwnership` and `JointOverlap` are unchanged. The skeleton split the slice's `layers.ts` into `lean.ts` and `look.ts`, so each file has one owner. P1 builds aim inside `look.ts` from `AnimDrive.aim`, which the skeleton added. So P1 never edits `animator.ts`, and M1 never edits `look.ts`. Layers 1 and 2 are sources and run before the inertializer, so an upper-track change (draw into release) is blended like any source change. The leg offsets in that blend are near zero because the legs did not change. The upper mask is the source's to choose, reported by `upperMask(rig)`, and the arm joints are in `Rig.roles`. The animator owns the layer order and its `OWNERS` check.

**The door into the body is `createAnimator`.** The layering test lets code outside `sim/anim` import only `animator.ts` for values, so P1's pose step never imports a source. M1's door is `createAnimator(ch, source)`, whose `step` takes a `PoseDrive`: the `MotionRequest` the act step built, the look target and the aim point. M1's first step on this seam is `clipSource` in a new `anim/source-clips.ts`, which puts the slice's clips and locomotion behind `MotionSource` with the slice's gates unchanged. That makes the interface real before M1's own choice lands.

### 10. The ownership map

Each file has one owner who may change it, and anyone may read anything. The map is data, `tools/owners.json`: ordered rules of a glob and an owner, where the first match wins. `test/owners.test.ts` fails when a file under `src/` matches no explicit rule, so a new source file has to be claimed. Before merging a unit's branch, the coordinator runs `node tools/owners.mjs P1 main` (or `F1`, `M1`). It lists every changed file with its owner and exits 1 when the branch touched a file it does not own. The table below summarizes the rules.

| Owner | Files |
| --- | --- |
| P1, the engine and Ram | `combat/moves.ts`, `world.ts`, `resolve.ts`, `cover.ts`, `time.ts`, `aim.ts`, `controls.ts`, `lens.ts`, new `combat/hero-*.ts`. `sim/move.ts`, `hero.ts` (then deleted), `input.ts`, `camera.ts`, `physics.ts` (which implements `CombatSpace`), `game.ts`, `probe.ts`, `mechanic.ts`. `sim/anim/look.ts`, the aim layer. `src/heroes/`, `src/mechanics/`, `src/shell/`, `src/look/`, `src/render/` except F1's file. Stages `01` and `50` to `99` (its gyms). The slice tests it replaces, `test/browser/`, `test/p1/`, `.audit/p1.tsv`. |
| F1, the demons | `combat/foe.ts`, new `combat/foe-*.ts`, `perceive.ts`, `squad.ts`, `encounter.ts`. `src/foes/`. `render/encounter.ts` and `render/props.ts`. `sim/stage.ts` (prop kinds). Stages `02` to `49`. `public/chars/rk_*`. `test/stage.test.ts`, `test/f1/`, `.audit/f1.tsv`. |
| M1, the body | `sim/anim/` except `look.ts`, new `sim/anim/source-*.ts`. `sim/character.ts`, `glb.ts`, `pose.ts`. `bake/`, `tools/placeholder/`, `public/chars/rama.*` and `CREDITS.md`. The anim, pose, seam and glb tests, `test/m1/`, `.audit/m1.tsv`. |
| coordinator | `combat/actor.ts`, `space.ts`, `arena.ts`, `sim/math.ts`. `tools/owners.*`, `test/owners.test.ts`, `test/layering.test.ts`, `test/fixtures/imports.ts`. The frame and brief docs, `.audit/decisions.tsv`, and anything no rule names. |
| shared | `docs/DESIGN_COMBAT.md`: each unit appends under its own heading in "Implementation reconciliation" and edits nothing else. |

Three rules cover what a file's owner may not change alone.

- **A contract another unit imports is frozen.** That means the coordinator's files, every system's In and Out types and entry signatures (`PerceiveIn`, `DirectIn`, `EncounterOut`, `Spawn`, `ResolveIn`, `ResolveOut`), and the shapes in `moves.ts`, `world.ts`, `motion.ts`, `resolve.ts` and `cover.ts` that the other units read. A change is its own small commit the coordinator merges before either unit relies on it, recorded under "Implementation reconciliation". `npm run check` on the merge catches a change that slipped through.
- **A system's state belongs to its owner and is opaque to the world.** `EncounterState` and `SquadState` are branded, so P1's world can only store them and pass them back, and builds them only through `initEncounter` and `initSquad`. F1 changes their fields freely.
- **Each unit adds tests and layering rules in its own folder.** The import reader lives in `test/fixtures/imports.ts`, so a new layering rule is a new test file in `test/p1/`, `test/f1/` or `test/m1/`, not a line in a shared one. No unit weakens a rule.

**Sequencing, so neither unit waits to start.** Dependencies run one way, from F1 to P1's engine.

- **P1.0 is the engine.** It is the act interpreter with a test per cancel-table cell, actor capsules and statics in physics, resolve and projectiles, the cover map, and `createWorld` wired into `game.ts` with the hero as the only actor. It deletes `stepHero` in the same wave and keeps the slice's gates green. Until M1's door lands, P1.0's pose step drives the slice's animator through `AnimDrive` with a move-to-clip table in its own world code for the moves Ram has clips for (`bow_draw`, `bow_release`, `dash` as the roll, `hurt`). The table assumes clips on purpose, and P1 deletes it when `createAnimator(ch, source)` takes a `PoseDrive`.
- **F1 starts at once on pure work.** That is the four category files and `checkCategory`, `kitOf`, `decideFoe`, `perceive`, the director and `flankPoints`, and `initEncounter` and `stepEncounter`. Each is pure and unit-tested against fixtures of `BrainCtx`, `CombatSpace`, `CoverMap` and `ActOut`. F1's headless gates run on the real world once P1.0 merges.
- **M1** puts the slice's clips behind `clipSource` first, then makes `createAnimator(ch, source)` take a `PoseDrive`, then lands its chosen source. P1 and F1 code against `MotionSource` and `PoseDrive` and get motion as M1 lands it, with `fallback: 'procedural'` until then.

### Interface depth

A content author learns `defineCategory`, `defineKit`, `defineArena` and `defineEncounter`, and writes only data. M1 learns `MotionSource`, three methods. A system author learns `WorldState`, the one table it returns and `Clock`. Behind those functions sit the cancel interpreter, buffering across time scales, iframes and armour, hit placement on bones, projectile sweeps, poise escalation, token leases, the kill cam's prediction and the pose stack. The public API is small because moves, attacks and reactions are one schema, so a demon attack and a Ram move are learned once.

### Deliberately not done

No ECS library, since maps of plain records serve sixteen actors. No ragdoll and no navmesh, since demons steer by cover points and straight lines in the forest. No network, no animation graph asset and no Laxman. Every stub throws `not implemented: <owner unit>`. The slice plays exactly as before, because nothing it runs imports the new files, and the three edits to slice files (the `layers.ts` split, `sim/move.ts`, `Rig.roles`) move code or add a field without changing what runs.

## Synthesis decision

The unit ran the architect skill's arena with two runners from one grounding page, each in its own worktree. Fable was excluded. Each runner was given one direction so the two were structurally distinct.

- **Candidate A** (Sonnet, `combat-seam-cand-sonnet` at 290fd6f) extended the slice's shapes. Ram stayed a pure per-tick step with two cancel tables, each demon category was stepped by one generic demon step, and hits travelled in a per-actor mailbox.
- **Candidate B** (Opus, `combat-seam-cand-opus` at af0f782) built one combat world. Ram and the demons shared one move schema and one interpreter, and fixed systems each owned one table.

A Sonnet cross-judge scored both 25 of 30 on the six-point rubric and recommended A. It gave A 4 and B 3 on parallel build without collision, B 5 and A 4 on domain modelling and on time scale, and A 5 and B 4 on fit with the slice. **D1 took B as the base anyway.** The judge's own two most valuable grafts into A were B's phase-based motion request and B's time model, which are the two seams the other units build against first. B's collision defects sat in its ownership lines, which a dozen small edits moved. A's weak points sat in its core shapes: two action schemas, hero windows timed by the source's events (which a motion matcher does not have), and an `animator.ts` split between M1 and P1 by line region. A maintainer that copies the nearest example gets one schema in B for every move and attack in the game.

The judge's defects in B, each fixed in the skeleton:

1. B's frozen `moves.ts` held F1's attack vocabulary. `Counter` and the telegraph cue moved to F1's `foe.ts`, and `ProjectileSpec.kind` became an art key.
2. B made P1 and F1 wait on each other (P1's act interpreter for F1's demons, F1's resolve for P1's arrows). Resolve, projectiles and the cover map moved to P1, so dependencies run one way. Flank queries stayed with F1 as `flankPoints`.
3. B's frozen files imported `MoveTuning` from `hero.ts`, which P1 deletes. It moved to `sim/move.ts`.
4. B's world typed its tick on `InputFrame`, which P1 migrates. The name stays in `input.ts` across the migration, which the doc now states.

Further fixes from D1's own reading:

- B's hero read his aim targets from F1's perception. They now come from P1's `aimTargets`.
- B's `layers.ts` mixed M1's lean with P1's look. It is split by owner, and `AnimDrive.aim` lets P1 build aim without editing `animator.ts`.
- B had `StageDef.encounter` hold both geometry and waves, so P1's gyms would have run F1's encounter stub. It is now `arena` (P1) and `encounter` (F1).
- B's renderer needed an F1 edit. `render/encounter.ts` is the one render module F1 owns, and P1's renderer calls it.
- Both candidates believed the rig had no arm roles. C1's sidecars carry them for Ram and all four rakshasa models, so `Rig.roles` now exposes them.
- B's Divya Drishti was a hold. It is a toggle, for the reason in section 2.
- B's `clipSource` had two owners. It now has one, M1.
- One shared test file became one per owner.

Grafts from A:

1. The frame carries this tick's events, with `attack`, `miss`, `role`, `flank` and `wave` added. F1's gates read them headless, which A's `world.log` did.
2. `WorldFrame.hud`, from A's `Hud`: cooldown shares and contextual labels, so the buttons' ready states have one source.
3. The optional `AnimDrive.aim`, from A's `AnimDrive.aim?`, so neither M1 nor P1 has to be the one to touch that interface.
4. A's rule that a touch belongs to the control it started on, and that Aim and Fire also drag the look.
5. A's per-unit headings in "Implementation reconciliation".

Rejected from A:

- **Ram's whole body faster than the world** (`HERO_FAVOUR`, 0.70 when the world is at 0.25). It makes a dodge cover more ground than the encounter was tuned for and makes demon windups read differently in slow motion. B gives the edge through the draw and the real-time aim instead. This is open question 1.
- **Per-part inertialization.** B blends both tracks in one inertializer, and the legs' offsets are near zero when only the upper track changes.
- **Hurtboxes from last tick's pose.** B places them from this tick's final pose, which pose then resolve allows.

Both runners converged on these independently, which is strong agreement:

- two tracks, with aim as an upper track over any legs;
- a fixed real tick with a scaled dt, never skipped ticks;
- input, camera and aim on real time;
- a hit reaction one tick after the hit;
- a 150 ms press buffer;
- cancel windows as data;
- a closed counter union and a five-attack tuple type;
- utility AI under a director with two melee and two ranged tokens that expire;
- one cover map for both sides;
- an optional stage field for combat;
- a button table that replaces the old one in one wave;
- Divya Drishti at the top inner edge of the right arc.

### Interrogation

The cross-judge and D1 disagreed on the base, so the synthesized seam went to the `interrogate` skill: two adversaries, Opus and Sonnet, each tried to break it with runs in their own worktree. A comment review (`no-comments`) ran beside them. D1 reran every finding before acting on it.

| Finding, verified by rerun | Fix |
| --- | --- |
| `decideFoe` and the hero brain could not read their own body, vitals, act state, last intent or the cover map, and `Known` had no stance (both adversaries) | `BrainCtx` carries them; `Known.stance`, filled by perception |
| The act step could not resolve a target's body for tracking and lunges, nor learn whom an instance already struck | `ActCtx.target` and `ActCtx.landed` |
| A spawned demon's place never reached P1 | `EncounterOut.spawn` is `Spawn[]` with place, facing and role |
| F1 refining its own state types broke P1's world | system In and Out types frozen; `EncounterState` and `SquadState` branded and built only by `initEncounter` and `initSquad` |
| P1.0 could not reach a motion source, since only `animator.ts` may be imported for values | `PoseDrive`, the door `createAnimator(ch, source)`, and P1.0's clip bridge in its own code |
| The draft table's spear sweep (dead zone), sword slash (two hits) and an archer shooting while it strafes could not be written | `arc.inner`, `AttackDef.hits`, `AttackDef.track` |
| F1's renderer could not tell the hero's arrows from demon arrows | projectiles in the frame carry `owner` and `faction`; the frame carries `hero` |
| `TelegraphCue` widened to `string` downstream | closed through `MoveDef`, `WorldEvent` and `CombatCue` |
| Five attacks with one id passed the type | `CategoryError` gains `duplicateId` |
| A misspelt phase compiled silently; the locomotion row had no home in `Kit` | `checkKit` at load; `Kit.fromLocomotion` |
| Two units adding a layering rule conflicted in one file | the import reader moved to `test/fixtures/imports.ts`; rules go in each unit's own test folder |
| With the notch insets the layout test already uses (47 and 34 px), Fire, Aim and Jump crossed the right safe edge | slots are shares of the column inside the safe-area inset |
| No frame or size budget was stated, which FRAME_COMBAT item 7 asks for | the Budget section below |
| The comment review found the system order, the lens numbers and the button mapping living only in prose | `SYSTEMS` and `LENS` as data; the mapping is a table in section 3 |

Dropped. The Sonnet adversary's report that Crouch sat 25 px from the screen edge measured the left column from the screen edge; under the stated convention (from the game view's edge outward) it is at 143 px, as the table says. The rakshasa models failing to load is real, but it is C1's data, so it is listed under Risks.

## Tradeoffs accepted

- We accept one generic move interpreter that is harder to write than Ram's hand-coded `RULES`, in exchange for demons being data and a demon attack never touching gameplay code.
- We accept that P1 owns the whole engine (act, physics, resolve, cover, world) and so carries the larger load, in exchange for dependencies that run one way and an F1 that never waits to start.
- We accept per-tick allocation of a few small immutable tables, about sixteen actors, in exchange for systems that return only what they own.
- We accept Ram's upper track running on a different clock from his legs in slow motion, in exchange for chained shots without breaking his feet or the encounter's distances.
- We accept that the kill cam's trigger is a prediction a dodging victim can spoil, in exchange for the camera following the arrow before it lands.
- We accept a pose per demon per tick, in exchange for bone hurtboxes and directional reactions on every demon. If eight demons cost too much under the 4x throttle, far demons pose every second tick.
- We accept a second button table in `combat/controls.ts` until P1 migrates, in exchange for the slice playing unchanged at the seam's landing. P1 deletes the old one in the same wave.
- We accept stub bodies that throw. They are the contract, not dead code.

## Alternatives considered

- **Extend the slice's shapes (candidate A).** It keeps Ram's step pure and hand-tuned, and gives each demon a generic step of its own. Its API per module is small, but it holds two action schemas, and the hero's windows come from the source's event times, which ties gameplay to clip events. It lost on domain modelling and on motion-seam neutrality.
- **The hero stays special and demons are mechanics.** Demons would extend `defineMechanic` and aim strikes at Ram as the posts do. Every hero feature demons also need (iframes, reactions, a pose, hurtboxes, aiming archers) would be built twice, and Ram's arrows would need a second hit path onto mechanics.
- **Motion owns time.** Gameplay windows would point at clip events, as the slice's `Moment`s do. It is exact for clips, but it breaks under motion matching, and F1 could not tune a windup before M1 has motion.
- **Slow motion by ticking the world less often.** It is simpler to integrate, but at 0.3 the body gets 18 poses a second, input waits on the slow world's ticks, and the camera and input would need their own loop.
- **Direct damage calls**, where the attacker writes the victim's health. It has the shortest call chain, but it puts writes to Ram's state in every demon file.

## Implementation reconciliation

Each unit records here, under its own heading, every accepted deviation from this design and who accepted it.

### D1 (the skeleton)

The skeleton changes four slice files without changing what runs:

- `sim/anim/layers.ts` is split into `lean.ts` and `look.ts`.
- `MoveTuning` and `MOVE` move from `sim/hero.ts` to `sim/move.ts`.
- `Rig` gains `roles`.
- `AnimDrive` gains an optional `aim`.
- The import reader moves from `test/layering.test.ts` to `test/fixtures/imports.ts`, and the combat todos live in `test/p1/`, `test/f1/` and `test/m1/`.

`StageDef` gains optional `arena` and `encounter` fields. `tsconfig.sim.json` and the layering test treat `src/foes` as simulation.

### P1

Contract changes, each additive, in one `Contract:` commit before anything relies on it (accepted by P1; the coordinator merges):

- `WorldSetup` gains `scene` (the stage's ground, placed props, mechanics and seed) and `characters` (every character file the roster can name, parsed at the boundary). The skeleton's setup had no terrain to collide with and no rig to place hurtboxes on.
- `World` gains `probe` and `warnings`, and `WorldFrame` gains `props`, so the slice's page hook, measurements and mechanic props keep working on the world.
- `ResolveIn.actors` gains `kit` and `intent`, and `ResolveIn` gains `bone(actor, role, local, when)` and `last`. Resolve needs vitals limits and poise regen from the kit, the aim point or target a missile flies at, bone placements for blades and missile spawns, and the encounter's last demon for the kill cam. `ResolveOut` gains `dodges`, the hits iframes avoided, which feed the meter's perfect dodges.
- `buildCover` gains an optional `ground` height function, so cover points sit on hilly ground.

Interpreter rules the cancel table left open, stated in `stepAct`'s header: a cancel window is its own gate and cooldowns gate only starts from locomotion or an idle upper track; a body `holds` phase lasts until cut and an upper one while the brain holds; a body move that frees the upper track and names upper moves in `cancels` allows only those beside it. Kit edits: the roll's iframes start at its first instant, as "a dodge started this tick already protects" requires, and the last stand lists the bow moves it allows, since the table bars the staff there. `test/p1/cancels.test.ts` reads the cancel table from this page and runs every cell.

Two rules the coordinator decided on 2026-11-29, from F1's reading, so the demons' counters keep their meaning:

- **An upper-track reaction cuts only the upper track.** When a kit's reaction move declares `track: 'upper'`, `stepAct` starts it on the upper track, cuts only the upper move and gives no push. Body reactions cut both tracks as before. F1's kits make only the flinch an upper move, so an arrow shakes a demon and cuts an archer's draw, but only a stagger or worse (a poise break) stops a body attack such as the brute's armoured charge. That is section 1's rule that a windup with `windupPoise` above 1 invites interrupts. Ram's reactions are all body moves, so nothing changes for him.
- **Poise damage scales by hit zone, as damage does.** `damageOf` applies `ZONE_DAMAGE` to poise too, so a headshot breaks poise 2.5 times as fast. The pin shot and the leap are countered by a headshot and the grab by an interrupt, and each needs the right hit to break poise in the windup.

Other readings F1 confirmed: `Box.at` is the centre of the block's base, with `at[1]` its height above the ground there; an `edge` spec traces the wall's centre line, with cover points on both sides. P1's world adds `MechanicSpec.actors`, so a gym's training targets are full actors with no demon code; `Running` gains `speed`, the speed the stick asked for at a move's start, which a lunge eases out to; `ActorFrame` gains `upper`, the upper-track move; and mechanics' look points are offered as aim targets, so a training post takes an arrow.

Ram's kit, as built (P1, after p1.0):

- **Controls.** `COMBAT_BUTTONS` replaces the slice's table in `input.ts`, the layout, the devices and the view, and the old `BUTTONS`, orbit and recentre verbs are gone. An `InputFrame` carries the floating stick's sprint and a `LookInput`; the latch sums drags between ticks. The layout puts every slot where section 6's table says at 844x390, gives the stick the left column's free band and the look drag the aiming thumb's half of the game view and column, and mirrors for the left-handed setting. A sprint lock also breaks after half a second standing still, since the shell cannot see him stop otherwise. `index.html` stays the shared page; the view makes its own HUD and settings divs.
- **The brain.** Section 3's table, plus what play showed: in a last stand Fire quick-draws, since the stand bars the staff; a stick held within 60 degrees of a slide lets it run its length, since a sprinting thumb is always pushed forward and the slide's `free` mark (pinned by the table) would cut it at 0.37 s; cover is entered by a 0.15 s push into a point within 1.1 m, shuffled along by the stick's sideways share, peeked by Aim (high cover steps to its nearer edge, low cover stands up), and left by a 0.2 s push away. The aim pitch starts level on each Aim press, apart from the follow camera's framing pitch. The brain publishes its look, the contextual labels and the reticle for the lens and the HUD (`heroLook`).
- **Strafing.** Facing an aim, the velocity law damps straight to the stick at any speed (`moveVelocity`'s `strafe`): the slice's turn-on-the-spot rule read a stick 90 degrees off the aim as a pivot and crept him.
- **The aim layer** (`look.ts`). While `AnimDrive.aim` is set it springs where the bow should point and takes off, each tick and unsprung, the bow's axis measured in the source pose (string hand to bow hand, once the hands are spread), carried across the body's own turning. In eight directions at run speed it settles a 30 degree swing in 83 ms to within 0.35 degrees.
- **The lens.** `stepLens` adds shoulder (the brain's aim exactly), cover (shoulder to the peek side), kill cam (pivot on the arrow, then an orbit of the victim) and last stand to the slice's spring arm, which now takes the view the player steered and the lens's eased arm, shoulder and field of view.
- **The Max Payne layer.** The world feeds `stepFocus` from the focus button (`OWNER_CALLS.focus`), the hero's shoot-dodge (a body move that lunges into the air with the upper track free), resolve's `finishing`, the ridden arrow going, and a recovery. The owner's six open calls are `OWNER_CALLS` in `combat/hero-calls.ts`, one line each, at the coordinator's defaults.
- **The gym.** Stage `50-gym` has no encounter. Its training targets are actors a mechanic places (`MechanicSpec.actors`), wearing the rakshasa archer's model and hurtboxes as data; the renderer draws them, and the gym's blocks, through F1's encounter view, which it now creates on any stage with an encounter, an arena or placed actors. With no encounter the kill cam watches the last hostile standing.
- **The motion seam.** Since M1's merge the world builds each body as `createAnimator(ch, clipSource(ch, needs))` and hands it a `PoseDrive`; P1.0's move-to-clip table is deleted. On Ram as shipped the slice's gates hold (pose-jump ratio 1.01) and the aim gate settles in 83 ms to within 0.27 degrees with the legs strafing in eight directions.

After F1's unit closed (the coordinator's handover, 2026-11-29):

- **P1 owns the eight-demon frame rate**, including `render/encounter.ts` for demon level of detail, and `test/f1/perf*` and `test/f1/profile*`. F1 tried blob shadows and rejected them for the look.
- **The frame gate's window is one set of numbers.** `test/f1/perf-window.mjs` holds the settle, the measured seconds and the hero's health for the run; `perf.mjs` and its Node replay both read it, so the ticks the replay checks are the ticks the browser measured. The run's hero gets 100000 health (`?probe&heroHealth=`, a measurement-only switch), because a passive hero downed mid-window put the world in last-stand slow motion and the demons stopped pressing him, which is not eight demons fighting.
- **Balance is judged on the real pose.** Since the world poses Ram through M1's source, his idle holds the bow where demon hits land more on his torso than they did on P1.0's clip bridge: a passive Ram fell at tick 337 on the horde stage, against 468 before.

The driver's findings (P1, 2026-11-29), each traced to where it starts:

- **Letting go of Aim while running snapped the chest.** The aim layer took the bow's axis off only while aiming, so the term vanished the tick Aim was let go while the aim's weight was still near 1: the chest turned 3.2 degrees in a tick against 0.25 of natural motion. The layer now keeps the last measured axis and fades it with the weight; a release while running in eight directions has a worst pose-jump ratio of 0.54 to 0.96.
- **Arrows that missed at 12 m were the driver's aim.** Hits and misses split by yaw error, not by a run before the volley: at 12 m a degree is about the torso's radius, and assist only bends a moving drag. The driver now fine-aims, and the hook's `state()` gives `hud.reticle` and `view.yaw` for it.
- **The replay builds the drive's own stage** (`ARANYA_STAGE`, with every model the stage names). A gym drive replayed on the clearing diverged; on the gym, Node matches the browser to 15 digits, and `ARANYA_TICKS=a-b` prints those ticks.
- **The gate misses left are past P1's seam, and which one is worst depends on the run's path.** Three are known, each with the motion request constant or owned elsewhere: the hips turning a smooth 8 degrees about four ticks after a stop, at speed 0 with the stick centred, no lean, no aim and the facing still (pose-jump ratio 6.1, M1's source); the left foot turning 5 degrees in a tick against 0.66 natural every 126 ticks while he holds cover, the cover idle's loop length (ratio 7.9, M1's source or M3's feet); and the in-place reversal after a cover leave (loco foot slide 3.5 to 9.0 cm, the case M3 is fixing).
- **Two driver routes were wrong, not the game.** A dive could land Ram north of the high wall, and a route through it pushes into the wall, which takes cover as the owner's push-to-cover means; the route now goes round. The swat pushes him 3 m past its 1.9 m reach, so the driver steps back in.
- **The shell.** A label is sized to fit its button's width as well as its height ("Crouch" spilled at 667x375), and a ready button's sweep is hidden, since its dark stop drew a hairline at 0 degrees.

The eight-demon frame rate (P1's render delegate, 2026-11-29; F1's `perf.mjs`, 3 runs of 8 s, horde, 844x390, dpr 3, 4x; runs with another busy process thrown out):

- **F1's 46% "native GL" is not our GL calls.** It is V8's "(program)" bucket. WebGL calls from JS cost 0.56 ms a frame; a trace splits the rest of the commit into 5.3 ms waiting in `ReadPixels` for the GPU process and 2.3 ms copying, headless Chrome's software compositor reading the canvas back each frame, which a phone's GPU compositor never does.
- **Kept, cumulative:** base 398 frames of 480 and 9.4 ms work median; dynamic resolution 470 and 8.7; static shadows 470 and 8.4; single-pass effect art 470 and 7.8; bone matrices written straight from the pose 468 and 8.0 (p95 10.5). Stills at ticks 300 and 330 match before and after except 0.3% of pixels along one log's shadow edge (a sub-texel shift).
- **Measured and dropped:** sorting draws by program (GL calls 490 to 449 a frame, no gain), one skeleton per demon and its ink, hiding bone subtrees from traversal.
- **Dynamic resolution** is a setting, on by default: it steps the drawing buffer's scale through 1, 0.85, 0.7, 0.6 and 0.5 while frames run late and climbs back once they have room. Under 4x it settled at 0.7 to 0.85.
- **Static shadows** draw the world's instanced casters into a copy of the shadow map only when the shadow box re-centres (every metre he moves) or a prop moves, and draw the characters over it every frame. It wraps three's shadow pass, so a three upgrade must recheck it.

### F1

- **Cross-owner: `test/seam.test.ts`** (M1's file, approved by the coordinator on 2026-11-29). Its "every character in public/chars" block loaded every shipped model with Ram's clip needs, so the four `rk_*` models failed on Ram's required `bow_draw` and `bow_release`. It now loads `rk_*` with `FOE_CLIPS` from `combat/foe.ts` and every other model with Ram's needs.
- **Contract: `createEncounterView` takes the stage's `FilmLight`** as a fourth argument. The demons and the arena's blocks are shaded under the same film light as Ram, and nothing in the old arguments carried it. P1's renderer already parses it (`parseFilmLight(lights, stage.light)`) and passes the same value.

F1's own shapes and readings, none of which another unit's code has to change for. P1's world reads the director and the encounter through the exports named here.

- **The attack format.** `armour` and `windupPoise` became one field, `AttackDef.poise: { window, scale }`. It maps one to one onto `MoveDef.armour`, which holds one window. A scale below 1 is armour, as on the charge, and one above 1 invites the interrupt. `AttackDef.motion` is a `FoeMotion`, a `MotionNeed` with key poses (`keys`, at least one per phase). `checkCategory` refuses an attack with an unkeyed phase.
- **Uniqueness, made checkable.** A shape is the hit's kind plus what a player reads from it. That means a hollow centre, ankle height, being centred on the user, being carried by a lunge, a missile's aim and spread, and whether it pierces cover. Two shapes of one kind count as the same when their reaches, drive included, are within 25%. `checkCategory` also refuses a telegraph lead longer than the windup, a start range more than 0.3 m past the reach, an attack named like a reaction move, and `suppress` or `hold` on a category with no ranged attack. It checks bones against a rig when given the rig's roles. `capabilities(def)` derives `melee` and `ranged` from the attacks' tokens, which is what `DirectIn.squad` carries.
- **The kit.** Reactions are the moves `flinch`, `stagger`, `knockdown`, `launch` and `grabbed`, and death is `death` (`REACTION_MOVE`, `DEATH_MOVE`). The grab reaction is `grabbed` so it never collides with the brute's grab. The flinch runs on the upper track, so it shakes a walking or drawing demon but never cuts a body attack. Only a poise break, a stagger or worse, cuts one, which is what makes `interrupt` and `headshot` real counters. This assumes P1's act starts an incoming reaction on its move's declared track. Attacks free the stick at 60% of their recovery, and a body attack without a drive is `rooted`.
- **Changes to the draft attack table.** The grab and the cleave are root `line` shapes, not `blade` shapes, because a blade on a bone reaches only as far as the motion carries the hand, and under the procedural fallback the hand barely moves. The charge starts from 4 to 11 m, since a 12 m start outreached its 11.2 m line. The stamp starts from 1 to 4.2 m. The archer's kick needs no token, so an archer never counts as a melee demon. The final table is the four files in `src/foes/`, and `src/foes/motion-needs.json` is generated from them for M1.
- **Perception.** Only `rakshasa` actors perceive, and every other actor gets `NO_PERCEPT`. `PerceiveIn` has no dt, so memory ages one `DT` per call, and `memory` counts real seconds. A hostile's started attack inside hearing, or its projectile within 4 m, reveals where it is.
- **The director.** It suppresses by knowledge, not sight. A crouched hero behind low cover is seen by no one, so a ranged demon that knows he is there suppresses, and one in front of his cover goes first. Members who have lost him get the squad's freshest sighting as their goal. A demon keeps `suppress`, or `pressure` against a rival up to 2.5 m nearer, so roles do not flip between beats. The hero's cover is the cover point within 1.5 m of him, and moving along one wall keeps his cover timer. A squad of five or more sends two flankers. `asking` is read as the token-needing move running on either track and `done` as the instances that ended. Leases are made on the first ask, stay with their instance, and end with it, with its holder, or after `SQUAD.lease`. `Orders.tokens` pre-grants the free slots by role and distance, so holders plus grants never pass the cap. P1 reads the results through `ordersOf(squad)` and `squadEvents(squad)`, which give the `role` and `flank` events, a flank event's `cover` being the cover flanked.
- **The encounter.** Demons take ids from `FIRST_FOE_ID` (100). A spawn faces the hero unless it sets a yaw. A checkpoint is reached when the wave it follows is cleared. `dead` may list every dead actor or only this tick's. A body is despawned `CORPSE` (4 s) after death. At most one wave spawns a tick. `restartEncounter(def, s, time)` is what the world calls when the hero dies: it despawns every demon and rewinds to the checkpoint. `encounterEvents(s)` gives the `wave` and `checkpoint` events, and `brainOf(def)` gives one shared brain per category.
- **What the real world taught the brain** (after p1.0). The act dates a cooldown from a move's end, so `decideFoe` reads `ready - cooldown` as the attack's end. A demon starts nothing while either track runs a move, so an upper-track shot is never cut by its own body attack. The act turns a body to its aim in locomotion only while the intent holds, so a demon's `holding` follows its aim. A demon holding cover with no hostile known watches out across its cover. The director hands holders only cover they can shoot from: low cover to rise over, or a point with a peek stand. The brain steps onto that stand, within 0.3 m, when a shot is ready. A role's favoured attack scores ×1.25.
- **Attacks through cover, and reactions on the film's clips.** A cover-piercing attack (the pin shot, the grab, the vault strike, the leap) may fire at a last known place up to 4 s old, as a lob may, and scores ×2.4 against a covered hero. The reactions fall back to the film's own clips each model carries: the stagger and the grab's release to `hurt`; the knockdown, launch and death to `fall`. The flinch stays procedural. Under M1's clip source every attack plays its own clip (`test/f1/models.test.ts`).
- **The perf levers F1 tried.** Culling demons by their reach, and ink only within 20 m, are kept. Blob shadows in place of the shadow map were measured and rejected on the look (`test/f1/shadow-ab.sh`).
- **Stage geometry for the gates.** `src/stages/49-horde.ts` is the frame-rate gate's gym: the Panchavati arena with eight demons from the first tick. `render/encounter.ts` frustum-culls demons against their rest pose's bounding sphere grown 1.2 m for swings, and drops a demon's ink hull past 20 m from the eye.
- **Stages.** `edgeOf(box, …)` in `sim/stage.ts` makes the cover run along a block's long axis, and `placeProps` keeps scatter 1.2 m off every arena block. F1 reads `Box.at[1]` as the block's base on the ground, as D1's example writes it, so the Panchavati clearing is flat at y 0 and its hills start beyond 22 m. P1's `buildCover` decides what an `edge` spec means. F1 gives each block's centreline and expects cover points on both sides.

### M1

### L1 (the full-screen overlay)

The owner played the combat build and wrote on 2026-11-29: "you can make the gamplay screen full with the controls overlaying on the screen, like it is there in pubg". This replaces section 6's 60/40 layout and its slot table (FRAME_COMBAT reading 3, superseded by the owner; BRIEF_L1). Nothing else in section 6 changes: the floating stick and its sprint lock, touch ownership by where a touch starts, the look-drag delta, the settings the sim reads, and the HUD's one source.

- **The canvas fills the viewport**, edge to edge, under the notch and the home bar. Every control, hit rect and HUD bar sits inside the safe area: the viewport less all four `env(safe-area-inset-*)`. Portrait still shows the prompt.
- **A slot is a corner of the safe area and an offset from it.** `ControlSlot` is `{ corner, x, y, size }`. The centre sits `x` px in from the corner's side edge and `y` px from its top or bottom edge, on a 390 px tall phone, times the layout's scale, `clamp(min(h / 390, safe width / 760), 0.8, 1.5)`. The left-handed mirror lays out with the side insets swapped and flips about the centre line, so the notch stays where it is.

| Control | Corner | Centre at 844x390 | Size | From the right thumb's corner | Why there |
| --- | --- | --- | --- | --- | --- |
| Fire | bottom right | 744, 294 | 72 | 139 | the thumb's rest |
| Dodge | bottom right | 654, 338 | 56 | 197 | inside Fire along the bottom: the thumb rolls onto it |
| Aim | bottom right | 772, 184 | 72 | 218 | above Fire, upper right; the drag continues from it |
| Special 1 | bottom right | 658, 244 | 46 | 237 | above Fire and Dodge, a short stretch |
| Special 2 | bottom right | 678, 168 | 46 | 278 | above Special 1 |
| Jump / Vault | top right | 792, 74 | 46 | 319 | top right, as note 3 asks |
| Divya Drishti | top right | 694, 62 | 56 | 353 | the far end of the arc, as before: a choice, never a slip |
| stick | bottom left | rests at 150, 260 | 120 | | floats where the thumb lands on its half |
| Crouch | bottom left | 270, 338 | 46 | | bottom inner, past the stick's rest, as before |
| Pause | top left | 50, 30 | 84 x 44 | | out of the way, never top centre |

A throwaway check over 40,814 viewports (heights 320 to 1024, widths to 2560, four inset sets) found no overlap, every hit rect inside the safe area and at least 44 px wherever the safe width is at least 560. The smallest gap is 16.8 px, Special 1 to Special 2 at 560x320. The layout test runs the same rule over a grid.

- **Touch ownership.** A button's hit rect first. Else the stick's half of the screen (left of the centre line; right for the mirror) lands the floating stick. Else the touch drags the look. In landscape no point belongs to no one. A touch on Aim or Fire also drags the look. A mouse press on a button presses it; anywhere else the mouse reader takes it.
- **The look.** A face is its colour at the button opacity setting (default 0.45, 0.2 to 0.8, beside the left-handed mirror), brighter when pressed. A white rim with a dark hairline is also the ready sweep, and the dark cooldown wedge stays on the face. Labels stay white with a dark halo.
- **The HUD.** Health and the meter stack beside Pause. The crosshair is the screen's centre. The last-stand count sits 30% down.
- **The camera.** Each lens mode keeps its vertical field of view, so his height on screen and the slice's framing (feet 78% down, head 43%) hold, and the wider view shows more world, as PUBG's does: 97 degrees across in follow at 844x390. The follow lens sat the crosshair on his upper back, so it gains a 0.55 m shoulder: his spine at 0.45 of the width, his right shoulder 3.7 degrees left of the crosshair. The shoulder lens goes from 0.45 to 0.6 (spine at 0.33 of the width), cover from 0.45 to 0.55. `CameraShape.lead` now says how much of the sideways look-ahead a mode takes (follow 1, the rest 0); it was `shoulder > 0`, which a follow shoulder would have switched off.
- **Frame rate.** Not measured yet. Full screen draws about 1.7 times the pixels, and dynamic resolution is on. The gym drive at 4x and `test/f1/perf.mjs` on the horde wait on the GPU lock, before (main 1563e9d) and after.
- **Not done here.** `index.html` is the coordinator's, so its `#col-l` and `#col-r` divs stay. No style or script reads them any more.
- **The F1 gates move with the camera.** `world.ts` poses a demon beyond 15 m, or outside the view's cone, every second tick. So the eye's place changes demon poses, and so hits. With the follow shoulder, the sword gate's stab ends a run with one attack still open, against none before; the gate fails above one.

### G1 (no crouch or cover, the leap)

The owner, after playing the full-screen build on 2026-11-29: "i want to abandon the crouch system and the cover system in the gamplay. in gameplay the protagonist can leap over obstacles and the enemies can also dodge the attackes." This section replaces what sections 3, 5, 6 and 7, the reconciliation entries above and L1's slot table say about crouch, cover and the vault (FRAME_COMBAT's evening section, BRIEF_G1). The demons' dodge is A1's.

**Crouch is gone.** That covers the Crouch button, with its keys (C, left Ctrl) and pad buttons (2, 11), and its bottom-left slot, which stays empty for X1's Ram and Laxman swap. The crouch stance and walk, Crouch while sprinting as a slide (Dodge while sprinting still slides), the HUD's crouch label and the crouched sight height go too. The hero's stance is `stand` or `sprint`, which `Intent.move.stance` now enforces.

**Cover is gone.** That covers the cover map (`combat/cover.ts`) and the arena's cover specs, the moves `coverEnter`, `cover` and `coverLeave` (entering by a push, shuffling, peeking, leaving), the lens's cover mode (the shoulder mode lost its side, which only cover set), `OWNER_CALLS.cover`, and `edgeOf`. Open questions 4 and 5 fall with them. Trees, rocks, walls, ruins and logs stay as physics statics. They stop the hero and the demons, block sight, and stop arrows and melee hits. `HitSpec.throughWalls` (was `throughCover`) still lets the grab, the two leaping strikes and the pin shot past them, and the counter `breakSight` (was `cover`) is stepping behind one.

**Contract changes, in files G1 does not own.** `node tools/owners.mjs P1,F1 main` lists exactly these five as foreign; every other changed file is P1's, F1's or this shared page.
- `combat/actor.ts` (coordinator): `Body.cover`, `BrainCtx.cover`, `Known.covered` and `Orders.goal.cover` go, and `Orders.goal` is `{ at } | null`. `Intent.move.stance` excludes `crouch` as well as `cover`. `HeroBrainCtx` gains `space: Pick<CombatSpace, 'ray' | 'sweep'>`, the static geometry the leap probe reads; the world passes its physics.
- `combat/arena.ts` (coordinator): `CoverSpec` and `ArenaDef.cover` go.
- `test/m1/gates.test.ts` (M1): the row for cover enter, shuffle and leave goes, and the vault row becomes a leap row (pose-jump ratio 0.60; the jump row is 0.58).
- `test/m1/bench/main.ts` (M1): the cover line goes and its vault becomes a leap.
- `test/m1/harness.ts` (M1): `case 'vault'` goes, since that drive variant is gone.

**The leap replaces the vault.**
- **Trigger.** On every grounded tick the stick is pushed, the hero brain asks `leapable` (`combat/hero-leap.ts`) what lies ahead along the stick. Jump starts the leap when it finds something, and the Jump button reads Leap then; otherwise Jump is the plain jump.
- **The probe.** A knee-height sweep (0.45 m, radius 0.25) finds a face within 2.5 m. Three rays down, just inside the face at the centre and a probe radius either side, read its top. A sweep 0.35 m above the top checks 2.5 m of room beyond.
- **Heights.** It leaps tops from 0.3 to 1.25 m: logs (0.7 m), rocks (1.1 m) and the ruins' low walls (1.1 to 1.2 m), more than the vault's 1.1 m. Boulders (1.8 m), walls (2.4 m and up) and trees are refused. So is anything a ray starts inside, or anything with no room behind it.
- **The drive.** `leap` is a `jump` drive with `carry: 5.6`: until it lands it keeps at least 5.6 m/s along the way it started, or the sprint's own 7.8, whatever the stick does. It lands into locomotion at that speed. Take-off at 8.9 m/s over the 0.36 s up phase puts the capsule's apex at 1.6 m, 0.35 m over the clear height, for about 0.72 s of air: about 4 m at a run and 5.6 m at a sprint.
- **The rise follows the move's own clock.** It is `up - g t`, no longer the capsule's measured speed less g dt. A leap carried into a log's face gets climbed over its edge by the character controller, which added 2.6 m/s of rise in one tick and lifted the apex from 1.7 to 2.8 m in a gym drive. The plain jump shares the law.
- **Upper track.** The leap frees it, as the jump does, so Ram can draw and loose in the air. It cancels into a roll, a slide or another leap from its land phase.
- **Motion.** The kit asks M1 for `ram.leap`, its need written in `src/heroes/ram-combat.ts`: a one-foot take-off without breaking stride, knees tucked high, the bow held ready across the chest, landing on the lead foot and running on. Until M1 bakes it, the `jump` clip plays phase-synced, since the leap's phases (up, fall, land) are the jump clip's events.

**The demons without cover.**
- **Roles** are `pressure`, `flank`, `hold` and `free`; `suppress` is gone. A `hold` demon is a ranged one that keeps its spacing band and moves (approach, retreat, strafe), with no goal while it knows where the hero is. A demon that has lost him searches his last sighting, as before.
- **Flanking** no longer needs cover. The hero is pinned while he moves under 1 m/s or a melee-capable demon is within 3.5 m of him. Pinned for `SQUAD.flankAfter` (3 s), he draws one flanker (two for a squad of five or more), never the melee demon nearest him. The flanker's goal is the nearest free point at his facing plus 90, plus 180 or minus 90 degrees: 3.5 m out for a melee-only demon, 8 m for the rest. The points are recomputed each beat while he stays pinned, and the flank ends when he is no longer pinned.
- **Events.** The `flank` event carries the flanker and where it is sent: `{ kind: 'flank', actor, at }`.
- **Brain.** The demons' takeCover, holdCover, peeking, watching across cover and attack scoring against a covered hero are deleted. A lob or a wall-piercing attack may still fire at a last known place up to 4 s old, since walls still block sight.

**Gates.**
- **Flank.** The flank gate (`test/f1/gates.test.ts`) now stands the hero still in the open, with a sword demon on him and an archer. A `flank` event must fire between `flankAfter` and `flankAfter` plus two beats and 0.5 s, its goal at least 60 degrees off his facing, and the flanker must come within 1.5 m of it. A squad test shows a hero who keeps moving with nobody on him is never flanked.
- **Kit tests** (`test/p1/kit.test.ts`) drive the leap on the real world through the buttons alone. At a run he leaps the 1.1 m ruin and a 0.7 m log at 5.6 m/s through the air, more than 1.5 m above each. From a sprint he holds 7.8 m/s from take-off to landing. At a 2.4 m wall Jump is a plain jump and he stays in front of it.
- **The browser drive** (`test/browser/drive.mjs`, gym, 844x390) loses its cover step and gains four leaps: over the log at a run and at a sprint, at the high wall (a plain jump that does not go over), and over the ruin at a run. Its stills freeze the sim while the page reads as hidden.

**Drive numbers.** These are before (main 8253f7b, vault and cover steps) and after (nocover, leaps), one run each at the gym, 844x390, dpr 3, no throttle and no frame-rate sweep:

| Measure | Gate | Before | After |
| --- | --- | --- | --- |
| Input to motion, max ticks | at most 1 | 0 | 0 |
| Loco foot slide, max cm | at most 2 | 3.91 | 11.97 |
| Pose jump, worst ratio | at most 1.5 | 1.99 | 1.91 |

Both gates missed before and after. A Node replay of the after run (`test/p1/replay.test.ts`, which matches the browser to the last digit) places both outside the leaps. The pose jump is a loco blend just after the second slide, tick 1616 (shin_R, 9.3 degrees against 4.8 natural). The foot slide is a planted foot during the slow, turning start from rest after the dive, ticks 5092 to 5151. Both sit in M1's feet and lean layers on manoeuvres the old drive also made. Across six after runs, which took different paths through the gym, the worst ratio ranged from 1.52 to 6.23 and the slide from 3.90 to 12.4 cm. Every worst tick was a stop, a start, a slide exit or a collision with a block, never a leap. The leaps' own contacts are the jump clip's two-tick take-off plant, 4 to 22 cm at 5.6 to 7.8 m/s, in the ungated move group beside the roll's 17 cm.

**Left for M1.** M1's motion source still carries crouch and cover, though nothing in gameplay asks for them now: `Stance` keeps `crouch` and `cover`, `source-clips.ts` builds their blend spaces and transitions, rama.json carries the `crouch_*` and `cover_*` clips, and test/m1 keeps its crouch rows.

The cancel table, as it now stands. It replaces section 3's, and `test/p1/cancels.test.ts` reads the last table of this form in the page.

| From \ into | roll | dive | slide | leap | jump | draw | release | quickDraw | staff | free |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| locomotion | any | any | sprint | any | any | any | | any | any | - |
| roll (iframes go 0.3 to roll end) | rise 0.5 | | | rise 0.5 | rise 0.5 | rise 0 | | rise 0 | rise 0 | rise 0.5 |
| dive (upper free; getUp from land 0.3) | land 0 | | | | | upper free | upper free | upper free | upper free | land 0.7 |
| slide (upper free) | any | | | any | any | upper free | upper free | upper free | upper free | slide 0.3 |
| leap (upper free) | land 0 | | land 0 | land 0 | | upper free | upper free | upper free | upper free | land 0 |
| jump (upper free) | land 0 | | land 0 | | | upper free | upper free | upper free | upper free | land 0 |
| hurt | recover 0 | | | | | recover 0.3 | | recover 0.3 | | recover 0.5 |
| stagger | recover 0.3 | | | | | | | | | recover 0.7 |
| knockdown, then getUp | ground 0.5 | | | | | | | | | |
| lastStand (upper free) | | | | | | any | any | any | | forced by vitals |
| death | | | | | | | | | | |
| draw (upper) | body | body | body | body | body | | pull 0.35 | | any | |
| release (upper) | body | body | body | body | body | nock 0.5 | | nock 0.5 | any | |
| quickDraw (upper) | body | body | body | body | body | nock 0.4 | | nock 0.4 | any | |
| staff, then staff2 (upper) | body | body | body | body | body | recover 0.4 | | recover 0.4 | staff2 at recover 0 | |

The input table's rows for Jump, Crouch and the stick now read:

| Input | In this context | Asks for |
| --- | --- | --- |
| Jump | grounded, the stick pushed toward a face within 2.5 m whose top is 0.3 to 1.25 m up, with room over it | `leap` |
| Jump | otherwise | `jump` |

### A1 (arrows to the nearest demon, and demons that dodge)

The owner, 2026-11-29 evening: "Ram ji's arrows always hit the nearest enemies, and we can see the arrows hitting the enemies ... the enemies can also dodge the attackes." They chose "dodges sometimes": every arrow flies at the nearest demon, a demon dodges only now and then, with a cooldown and a visible flinch, so most arrows land and the misses fly past (BRIEF_A1). This section replaces what section 4 and P1's entries say about aim assist and the aim point, and adds to section 7.

**The target.** The next arrow is for the nearest living hostile Ram can see within 60 m, wherever the camera looks, so a demon on his heels is shot even while he runs from it. He sees one when a guided arrow's arc from his bow point to its chest, swept 0.12 m wide in four pieces, meets no wall, rock, tree or ground (`aimTargets`). Sight is tested nearest first and stops past the nearest visible one plus 0.5 m, so a crowd costs the sweeps of its few nearest. The brain keeps the target it is on unless another is 0.5 m nearer, so two demons side by side do not trade the marker every tick. `Intent.target` names it, and `Intent.aim` is its chest for a quick-draw and its head while he draws, but only while he strikes (Aim held, a bow or staff move running or asked for), since a body move that frees the upper track faces the aim. With no hostile in sight he shoots where the view looks, as before. The HUD's `reticle.target` is the target, and the renderer marks it.

**Quick-draw and full draw.** Fire without Aim quick-draws at the chest (20 damage). A release after a draw (Aim held) strikes the head (34 x 2.5 = 85). A release from the pull, before full, also goes to the head; the cancel table is unchanged.

**The flight.** Ram's release and quick-draw are `aim: 'guided'` missiles. A guided arrow leaves from `bowPoint` (1.45 m up, 0.4 m toward its goal, where the bow hand is at the loose), locks onto the zone of the target's hurtboxes nearest the aim point, and flies a parabola that reaches it after distance / speed, rising 3% of its length at the middle (0.9 m over 30 m). Each tick resolve solves the arc again against the zone's hurtbox where it is now, so a target that runs is still hit. A target in iframes breaks the lock: the arrow keeps its arrival time and flies to a point 0.75 m beside where the target was, on the side away from his dodge (wider when broken close in, so its path still clears him by 0.75 m), then flies free into the ground or a tree. An arrow whose target fell to another arrow first ends in the body with no hit. Walls still stop arrows, and an arrow strikes a demon that steps into its path.

**What you see** (`render/arrows.ts`). The arrow in flight with a short white-gold trail (at least 3 CSS px wide, so it reads at 30 m) and a glint at its head; a spark where it lands; the arrow left in the body, riding the bone it struck, for 3 s, or in the world for 4 s; a gold marker over the target's head. The kill cam rides 0.35 rad round from straight behind the arrow, so it sees the arrow and its trail from the side with the victim ahead, and the renderer hides Ram when the eye is inside him. The prediction that starts it counts a guided arrow by its lock, from the tick after the loose, when the target has had its chance to dodge.

**The dodge.** Each category file has a `dodge`. `kitOf` makes it the body move `dodge`: a rooted flinch (`tell`), then a lunge (`Drive.lunge.from: 'go'`) across the attack's path or back from it, facing the attacker, with iframes over both. It starts only from locomotion, so a demon in a body attack of its own cannot dodge, and only off its cooldown, dated from the dodge's end. `foe-dodge.ts` decides it: the first incoming threat whose roll, a hash of the demon, the attack's instance and a salt, falls below the chance. The motion falls back to the film's `hurt` clip, a flinch, under the lunge, until M1 bakes the needs in `motion-needs.json`.

| Category | Chance | Cooldown | Tell | Move | Counter |
| --- | --- | --- | --- | --- | --- |
| sword | 0.4 | 2.5 s | 0.1 s flinch | quick sidestep 2.2 m in 0.22 s | a second arrow inside 2.5 s; or shoot him mid-attack |
| spear | 0.3 | 3.5 s | 0.1 s flinch | hop back and aside 2 m in 0.3 s, off his feet 0.4 s | the same, inside 3.5 s |
| archer | 0.25 | 4 s | 0.12 s flinch | side dive 2.4 m in 0.32 s | the same, inside 4 s; or catch it drawing |
| brute | 0.12 | 6 s | 0.16 s flinch | lurch 1.2 m in 0.3 s | rarely needed: a second arrow inside 6 s |

**What counts as incoming** (`perceive.ts`). A shot drawn at the demon, from the start of its draw (a quick-draw's 0.16 s snap), seen only by the demon it is aimed at; an arrow locked on it, whenever it lands; any other projectile on a collision course, as before; and a hostile's melee blow about to go live with the demon in reach and in front. `PerceiveIn.blows` carries each actor's next hit, built by `stepFoes` from each actor's running move and last tick's intent target (`FoesIn.actors[].target`). So Ram's staff is dodged through the same path, and Laxman's strikes will be.

**The slash.** The sword demon's two-hit slash never landed its second cut on someone its first cut struck: resolve let one move instance strike a victim once. It is now once per hit of the move: `Running.struck` holds `{ part, to }`, and live hits, `Hit` and `Projectile` carry `part`, the hit's index in its move's `hits`.

**Aim assist is gone**, with its setting, its panel row, the strafe pull, `OWNER_CALLS.assistDrop` and its tests. The look drag, its sensitivities and the shoulder camera on Aim stay. Open question 7 falls with it.

**Contract changes**, all in P1's or F1's files, none in the coordinator's: `PlacedHurtbox.bone`; `Projectile.guide` and `.part`; `Guide`, `Impact`, `ResolveOut.impacts` and `.evaded`; `WorldEvent` `impact` and `dodge`; the missile aim `guided`; `Drive.lunge.from`; `Running.struck` as `Struck[]`, `ActOut.live[].part`, `Hit.part`; `AimTarget`'s new fields (`kind`, `chest`, `head`, `dist`, `off`); `ControlSettings.aimAssist` removed; `CategoryDef.dodge` and `DODGE_MOVE`; `PerceiveIn.blows`; `FoesIn.actors[].target`.

**Gates** (`test/p1/arrows-gate.test.ts`, the real world in Node, a thumb that shoots on a cadence, every fourth shot a full draw, and backs away from a demon that closes).
- Gym, four training targets, a route round its walls and log: 102 arrows, 102 struck.
- Horde, its demons three times as hardy so the fight passes sixty arrows: 120 arrows, 112 struck, 8 dodged, none blocked or struck another demon. Dodged arrows passed the dodger's chest by 0.82 m or more.
- Dodge rate in a duel on open ground against one undying demon, about 170 arrows each: sword 16.7% (band 8 to 25%), archer 11.3% (4 to 18%), spear 8.0% (5 to 20%), brute 5.2% (1 to 10%).

**The browser drive** (`test/browser/drive.mjs`, gym, 844x390, dpr 3, every step but the throttled sweep). Its archery now checks that the reticle names each far target at the head while Ram draws and that each falls to two aimed arrows at most, and that in the last stand the next arrow is for the swatter with no turn of the view. The aim settle runs once every target is down, since with a hostile in sight the bow aims at it and not where the drag puts the view: 83 ms to within 0.25 degrees in all eight directions. All 38 state checks pass. Three of its own harness faults were fixed: a leap's frozen still froze the sim on every poll when no stills were asked for, the wait for a take-off line had no time bound, and a swat could leave Ram outside the swatter's arc for good. The numeric gates that missed before still miss: foot slide 9.7 cm (gate 2), and pose jump 17.0 (gate 1.5; main measured 2.4 on the same steps). The worst pose jump is the chest as Aim is let go while he runs and his bow had been turned to a target off his run, the swatter behind him; aiming all round is what turns him there.

### X2 (Laxman, the swap, and the brother beside you)

The owner asked for Laxman's powers and chose to swap between Ram and Laxman mid-fight, with the other brother fighting beside you as an AI (`docs/owner/2026-11-29-evening.md`). X2 builds `docs/DESIGN_LAXMAN.md` in its section 8 order. This section records each contract change as it lands.

**Step 1, the seam.** Types and stubs only; with one hero the game plays as before (699 tests unchanged, the replay test still matches the browser to the last digit).
- `actor.ts` (coordinator): `VitalState` gains `down { at, revive }`; `HeroBrainCtx` gains `foes` and `parried`; `FoeView` and `AllyBrainCtx` are new; `Brain` gains `ally`; `Orders` gains `target`; `ActorSpec` gains `ally`. `FoeView.attack` carries `doneIn` beside the design's `liveIn`, the world seconds until the attack's last hit window ends, which the AI Laxman holds his guard to.
- `moves.ts`: `Guard`, `GuardClass` and `Guarded`; `MoveDef.guard`; `Kit.guarded`, `Kit.down` and `Kit.fast`; `ActOut.guard`; `ActCtx.guarded`, optional so Ram's tests need no change; `Incoming.sure`; the `ward` hit shape; `HitSpec.execute`; the lunge's `steer` direction. Vitals force `Kit.down` while `down`, as they force the last stand.
- `resolve.ts`: `Ward`, `ResolveIn.controlled`, `.wards` and `.actors[].shielded`, `ResolveOut.wards` and `.parries`, `Hit.guarded`. A shielded actor takes no hit and logs nothing.
- `world.ts`: `WorldSetup.heroes`, a non-empty list whose first is controlled at the start; `WorldState.swap` and `.wards`; `Hud.label` keyed by `hero`; `Hud.brother`.
- `stage.ts`: `StageDef.heroes`, migrated in every stage and test in one wave.
- `time.ts`: `FocusMode` gains `parry`, `swap` and `hitstop`, and the kill cam follows `by: { projectile } | { instance }`, with a `hold` for the finisher's cut; `FOCUS` gains their scales and `killcamMelee`; the meter gains `perfectParry` and `finisherKill`. The hit-stop and the melee kill cam's hold snap to their scale instead of easing, since a 0.12 s hit-stop under a 0.12 s ease would never reach it.
- `squad.ts`: `DirectIn.heroes` (with `controlled`, `up` and `ward`) and `.struck`; `Lease.target`.
- `controls.ts`: the `swap` row, appended last so every recorded input's bits keep their meaning. The HUD hides it while `Hud.brother` is null.

**Step 3, the guard.** `stepAct` takes `ActCtx.guarded` beside the incoming reactions in the design's order: a parry wins the tick and deflect's iframes take the rest, a body reaction wins over a broken guard, a broken guard over a block, and a block drops a flinch beside it. An `Incoming.sure` reaction lands inside iframes. In `resolve.ts`, `guardClassOf` applies the three rules, and `land` meets the guard after the dodge check: a parry stages a 0-damage, 60-poise stagger on the attacker with a 2.5 m/s push (`Hit.sure`), a block chips 20% of the damage and 60% of the poise and pushes at 40%, and a blocked missile stops as on a wall. Two choices the design left open:
- **A blocked hit counts as a torso hit.** The blow meets the sword at the chest. Without this, a brute's slam ring lands on the thigh (zone 0.7), and three blocked slams wear 88 of his 100 poise instead of breaking the guard, as the design's arithmetic (70 x 0.6 x 3) intends.
- **A lob falls in from above only when it does.** The archer's volley from the middle of its range (15 m) comes in at more than 20% of its speed across the ground and is blocked, as the design's table says; from its nearest (8 m) it falls steeper and lands. `test/x2/guard.test.ts` pins both.
The world turns `Hit.guarded` and `ResolveOut.parries` into `WorldState.guarded` for the next tick's act step.

**Step 5, two brothers and the swap.** `createWorld` takes `heroes` and keeps `hero` as the controlled brother's spec, reassigned on a swap; every hero hook reads it, and the systems that must cover both (precise physics, full posing, mechanics' strikes, props, kits, respawn) read `brothers`. A hero file now carries its brains (`HeroDef.brain`, `HeroDef.ally`), so a stage that imports Laxman gets his player and AI brains with his kit, and `createGame` builds every brother. Each player brain gains `reset()` (`PlayerBrain` in `hero-brain.ts`). The swap press is read at the start of decide. Refused (the brother not up, the player not up, the kill cam, a swap inside 2 s, one hero), it logs `swapRefused` and the HUD shakes the button. Taken, it logs `swap`, resets the incoming brain, shields him for 0.3 s of world time, starts the `swap` slow mode, and glides the lens pivot from where the brother left stood over 0.35 s on a smoothstep, or cuts behind a 0.08 s fade to white-gold and a 0.12 s fade back (`Hud.fade`) when they are more than 20 m apart or a static lies between their chests. `WorldState.swap` carries `by`, `shield` and `cut` beside the design's `at` and `from`. `FoeView` gains `file` and `attack.instance`, so the brothers' brains need not guess an attack's identity or a demon's category. `WorldEvent` gains `swap`, `swapRefused` and `parry`. The renderer draws each brother with his own hero view (`createRenderer`'s `brothers`), draws every `ayodhya` arrow as a hero arrow, and marks Laxman's target with a gold ring under its feet. The HUD relabels his buttons, shows Lunge and Rekha with their cooldowns, glints Block gold while the parry is ready, hides the crosshair, and shows the swap button with the other brother's emblem inside a ring that is his health, and his health in a smaller bar under the main one. The gym stays Ram's alone, so the recorded drive still replays to the last digit; `test/x2/swap.test.ts` runs the gym with both.

**Step 6, the brothers' AI.** `ally-ram.ts`, `ally-laxman.ts` and `BROTHERS` in `brothers.ts`, wired through the hero files' `ally`. Resolve scales damage by the brother not controlled (`ResolveIn.actors[].ai`): an AI Ram deals 0.7, an AI Laxman 0.8, and either takes 0.5. The director writes `Orders.target`. With one brother up it runs exactly as before, everyone after him; with two, each beat pairs melee demons with brothers by the design's cost (distance, 6 m off for aggro, 2 m off for the current target, 8 m on for a brother inside a rekha the demon is outside), at most two to each, sends a ranged demon after the brother it has aggro for or the controlled one, and nobody flanks. A demon mid token attack keeps its brother until the attack ends, and one whose brother is down is reassigned. Token caps are per brother: SQUAD.tokens for the controlled one, 2 melee and 1 ranged for the other, and `Lease.target` carries the brother. Aggro lasts 4 s from a brother's hit or parry (`DirectIn.struck`). `decideFoe` takes its director's target when it can see him, else the nearest hostile. The encounter's `enter` trigger fires for either brother who is up, and a spawn without a yaw faces the nearer brother. `ActorFrame.target` shows whom each actor's intent is after. Two faults the world found in the AI Ram, both fixed: his draw's clock holds at full draw, so the hold is timed from reaching it; and he holds the draw on the tick he looses, since a draw let go ends in the act step before a release can cut it.

**Step 7, health, down and death.** In `resolve.ts`, a brother is an actor whose kit has `down`; Ram's kit gains `downed` (`fast: 'upper'` too), with the knockdown clip as its motion until M1 bakes one. At zero health with no last stand a brother goes `down` while another brother is up or in his last stand, and dies otherwise; a last stand running out does the same. A last stand is now saved by either brother killing the demon that downed him. The revive runs in resolve on world time: the brother who is up, within 1.6 m, with no body move running and at most 2.0 m/s, fills it over 2.5 s; anything else drains it at 0.5 a second; full, he is up at 40% health and full poise, and `downed` goes to `getUp`. A cleared wave gets every downed brother up at 40%. When the player's brother goes down while the other stands, the world hands the player the one standing, as a swap without the press: his brain resets and the lens glides or cuts. Death of the last brother standing respawns both at the checkpoint, as before.

**Step 8, the powers and the finisher.** `resolve.ts` spawns a `ward` hit as a `Ward` round the caster's brother who is up, else round the caster, with `around` and `floor` beside the design's fields. Each tick it strikes, at most once in its `every`, each hostile whose centre is within its radius plus 0.3 m, a `Hit` from the rekha's instance thrown outward, and it lets pass a demon in an armour window or running a red-flash attack. A hostile missile whose step crosses the wall from outside below its height burns there; one over the top falls through. The last-demon rule lives in `land`: a killing blow on `ResolveIn.last` that is not the controlled brother's arrow or `execute` hit leaves it at 1 health, staggered. The lunge drive gains `until: 'hit'`, which stops it dead the tick its hit lands (see DESIGN_LAXMAN's lunge). The world sends focus `finishing` with the instance when the controlled brother starts a move with an `execute` hit and a `then` at the last demon, `cut` when his killing hit lands on it, and `landed` when his execute moves end; the `finisher` lens mode pivots on the pair's chests at 1.2 m, starts 70 degrees round to his sword side, 10 degrees below eye level, and orbits 35 degrees over 2 s, paused through the hold. **Hit-stop on every blow of his.** The brief asks that Laxman's strikes land with weight, so the controlled brother's melee hits each start the `hitstop` mode, its length by the reaction they land with (0.04 s a flinch, 0.06 s a stagger or grab, 0.09 s a knockdown or launch, 0.12 s a finisher's cut on a lesser demon), from real time only; `FocusEvent.hitstop` carries the length, capped at `FOCUS.hitstop.length`. `WorldFrame.wards` carries the rekhas for `render/blade.ts`, which draws the ring of light and its wall, a spark where a brother's blow lands, the parry's flash and ring, the finisher's white-gold streak, and the ash and embers of a finisher's kill. The kill event says `finisher`, for the meter's 0.12.

**Step 10, the headless gates** (`test/x2/gates.test.ts`, the real world in Node with F1's driver, whose `demonsOf` now counts only rakshasa actors and which gains a swap thumb and a held sprint). `ActorFrame.attack` carries a demon's next hit as the brothers' brains see it, what a parry cue or a scripted thumb reads, and `World.work` counts last tick's animator steps and precise capsule moves.
- **Every move.** A scripted Laxman with the horde three times as hardy: every move with hits starts and every hit lands (strike1 18 of 20 starts, heavyFull 2 of 2, riposte 5 hits from 3, the Rekha 9 hits from 1 cast, the finisher 8 of 8). The script is a player's round, each action when its distance comes and he is on his feet, practising the moves it has not yet landed, over 150 s, not the design's 90: in the horde each action waits for its distance and the demons' blows, and 90 s holds about two rounds. Played on a fixed six-second clock it struck at demons 15 m away, charged while knocked down, and its counter taps let go of its own charge.
- **The protector.** On Panchavati's pack (two sword demons and a spear demon, three times as hardy) at a standing, shooting Ram: 36 melee hits on him alone, 0 with Laxman beside him; Laxman parried 2 of the 2 guardable blows that went live at him (the rest his blade cut short). On the horde the gate cannot pass as written: six melee demons and the director's caps send two at Ram whatever his brother does.
- **The swap.** 13 swaps in a 60 s horde run, every press honoured or refused by its rule, no NaN.
- **The cost.** With two brothers and eight demons, 6 animator steps and 2 precise capsule moves a tick against 5 and 1 with one hero: exactly one more of each. `world.tick`, the median of five interleaved runs of 300 ticks: 0.82 ms with one hero, 0.90 ms with two, measured in Node and not gated.
Two behaviours the gates found and fixed. Fire held through strike4, which cannot charge, asked for `charge` until the hold died; a hold now asks for the next strike until one that can charge runs, as the design's "a hold charges from any point in the combo" says. The AI Laxman struck into blows he could have parried; it now holds a new strike while a guardable blow aimed at him goes live within 0.45 s.

## Budget

FRAME_COMBAT item 7 gates the combat slice at 60 fps at 844x390 under Chrome's 4x CPU throttle with eight demons active, within a stated budget. The slice's own budget (DESIGN_RUNTIME) carries over, raised only where four demon models must load. The measured columns are from this unit's drive of the slice; the projections add eight demons from the four `rk_*` files and are guesses until P1 and F1 measure them.

| Measure | Slice budget | Combat budget | Slice, measured | Eight demons, projected |
| --- | --- | --- | --- | --- |
| Draw calls | under 120 | under 120 | 18 | about 45: two a demon (mesh and ink hull), instanced arrows and missiles, the arena's blocks by art kind |
| Triangles | under 250k | under 400k | 180k | about 360k: each demon 11k, 22k with its ink hull |
| GPU memory | under 128 MB | under 256 MB, for high-end phones | 56.6 MB | about 95 MB: each category's textures and geometry about 9.5 MB, shared by its instances |
| Download for first play | under 6 MB | under 8 MB | 3.55 MB | about 6.8 MB: four demon models at 0.8 MB each |
| Main-thread work a frame at 4x, median | | under 8 ms, half the 16.7 ms frame, leaving the rest to the browser and the driver | 2.8 ms | unknown: eight pose stacks and capsules |

The download on the horde stage, by `test/f1/perf.mjs`, was 8.13 MB with the bake's PNG textures. The bake now writes them as lossless WebP (`EXT_texture_webp`), which uploads the same texels. Ram's re-encoded glb brings the download to 7.67 MB. Copying the four re-encoded `rk_*` files from `assets/chars` into `public/chars` brings it to 6.70 MB.

**High-end phones.** The owner, on the full-screen build (2026-11-29): "it runs pretty fast you can increase the resolution, i am targeting high end phones". The pixel ratio cap rises from 2 to 3, a high-end phone's full density, and the sun's shadow map from 1024 to 2048. Dynamic resolution still steps down from the new cap while frames run late. GPU memory, by the renderer's own count with `?probe` at 844x390 and dpr 3 in headless Chrome: gym 72.4 to 112.7 MB, horde 74.3 to 114.5 MB. Headless Chrome stepped dynamic resolution to 0.85 of 3x; the full 3x adds about 27 MB. Earlier runs found the headless frame interval set by the compositor's readback, which a phone does not do, so the scale a phone settles at is unmeasured.

The triangle budget rises because eight inked demons add about 176k triangles, and the bakeoff found the phone's cost per draw call, not per triangle, to be the limiter. If a measured run goes over, the levers in order are: ink hulls only on demons within 20 m, fewer grass instances in the encounter's stage, and far demons posed every second tick.

## Open questions for the owner

1. In Divya Drishti, should Ram's draw speed up while his body stays at the world's slow speed (this design)? The alternatives are his whole body moving faster than the world, or everything at one speed as in Max Payne, where the only edge is real-time aim.
2. Is Divya Drishti a toggle (this design) or a hold? A hold pins the right thumb that aims.
3. Should the shoot-dodge dive bring its own short slow motion with no meter (this design), so it is cinematic without Divya Drishti? Or should it slow time only when the meter pays for it?
4. Should cover be entered by pushing the stick into a wall (this design), by the Crouch button, or automatically when near?
5. Is the bottom inner corner of the left column right for Crouch, and the top inner corner of the right arc right for Divya Drishti?
6. "All of them unique": is it enough that each attack differs from the others in its category in telegraph, shape and counter (this design checks all three)?
7. Should aim assist compensate for arrow drop at long range on a phone, or should drop stay the player's skill as in PUBG (this design)?
8. Should the last stand be available every time health reaches zero, or once per checkpoint? Does it need a minimum meter?

## Risks

- Eight demons, each with a full pose stack and a capsule, under Chrome's 4x CPU throttle at 60 fps is unmeasured. The fallback is to pose far demons every second tick.
- None of the four rakshasa models loads through `parseCharacter` today. Each `attack` clip is 0.5 s long, but its event sits past the end, at 0.6 s (`hit`) or 0.8 s (`release` for the archer), so the loader refuses it (`unknownEvent`). This is C1's data in `aranya-chars`. It blocks F1's rendering, the bone-role check on demon hurtboxes and M1's demon motion, so it needs a C1 rebake or a sidecar fix before F1 copies the models.
- The four rakshasa models have five clips each today, so most of the twenty attacks play `fallback: 'procedural'` until M1 delivers their motion.
- P1 carries the engine and Ram's whole kit, so it is the longer unit, and F1's headless gates wait on P1.0.

## Next implementation step

P1.0: `stepAct`, `phaseAt` and `inWindow` against Ram's cancel table with a test per cell, then actor capsules, resolve and `createWorld` wired into `game.ts` with the hero as the only actor, deleting `stepHero` and keeping the slice's gates green.
