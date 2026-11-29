# Design: the motion source

Unit M1 chose where Ram's new movement comes from, by measurement, and built it. This page gives the choice and the options that lost, how each move is made, and the seam to the runtime.

## Problem

The owner played the slice and asked for movement that is "more dynamic". They want PUBG's shooter feel and Max Payne's cinematic combat:

- momentum from a sprint into slides, rolls and leaps;
- vaults;
- strafing in any direction;
- a torso that aims on its own while the legs keep running.

They pointed to NVIDIA's MotionBricks, "or inspire something from an open source library regarding movement". FRAME_COMBAT item 1 lists the moves and their gates.

Three things make this hard:

- **The film's look.** The film is stylized. Motion capture, and any model trained on it, is realistic.
- **The phone.** Ram must hold 60 fps at 844x390 under a 4x CPU throttle, inside a 6 MB first-play download.
- **Licences.** Most large motion datasets forbid a commercial game.

## MotionBricks, from NVIDIA's own sources

These facts come from the model card at huggingface.co/nvidia/MotionBricks, the code at github.com/NVlabs/motionbricks (commit 54fc563), the project page and arXiv 2604.24833.

- **What it is.** A modular latent generative model with three networks and about 200 million parameters:
  - a pose VQ-VAE (23.4M);
  - a pose predictor, a masked token transformer (136.5M);
  - a root predictor that also picks the duration (40.4M).
- **Skeleton.** SOMA, 30 joints with no fingers: hips, three spine joints, two neck joints, head, jaw, eyes, clavicles, arms, forearms, hands with a thumb tip and a middle-finger tip, and legs with toes. It is y up, +z forward and +x the body's left, which are the film's axes. It works in metres at 30 Hz.
- **What it takes.** Four context poses and one to four target poses. A target can give:
  - a whole body;
  - only where the root should be and which way it should face;
  - both, with the body left free.
- **What it gives.** 6 to 16 tokens of four frames each, so 0.6 to 1.9 s of motion after the boundary frames are trimmed. Each frame has the root, the joint positions, 6D global rotations and four foot contacts. The model chooses the length inside the range it is allowed. Longer motion chains generations, each one's last four frames being the next one's context.
- **Speed.**
  - NVIDIA reports 2.5 ms a generation (FP32, TensorRT, RTX 4090).
  - On this desktop under ONNX Runtime on the CPU, we measured 85 ms on one thread and 38 ms on four.
  - Ram's whole set is 274 generations and rebuilds from a cold cache in 33 s.
- **Smart primitives.** A primitive places target poses around an object. The repository ships eight:
  - avoidance (ducking under an obstacle);
  - jumps over 0.5 and 0.75 m obstacles;
  - three locomotion blend spaces (forward speeds, strafing, crouched strafing);
  - locomotion styles;
  - sitting.

  They cover our strafe, crouch walk and vault in idea only, and nothing else. Every shipped primitive takes its target poses from the bundled sample clips, which their licence limits to evaluating NVIDIA's technology. So none ships here. The idea carries over: our targets are the film's poses, placed where the move should go.
- **Licences.** The weights allow a commercial game. The sample clips and BONES-SEED do not. `public/chars/CREDITS.md` gives each term and what it asks of us.

## The choice

**Ram's movement is MotionBricks run offline on the film's rig, baked into his glTF as clips. The runtime blends those clips with a 2D blend space over direction and speed, behind unit D1's `MotionSource` seam.**

The options, measured on Ram:

| | A. MotionBricks offline, clips, blend space (chosen) | B. Motion matching over a MotionBricks database | C. MotionBricks live in the browser | D. Another open source (CMU) | E. Today: film clips only |
| --- | --- | --- | --- | --- | --- |
| Foot slide while planted, in the bake | 0.12 to 0.91 cm per loop (median 0.27) | same data | not reached | not built | run 0.33, walk 0.19 |
| Foot slide, raw source on one scripted capsule, before foot IK, p95 / max | 23.6 / 72.3 cm | 30.9 / 82.1 cm (best tuning) | | | |
| Largest pose jump, raw source, worst ratio to the clips' motion | 5.0 (1.53 when a 0.15 weight change starts a blend) | 1.24 | | | slice gate 1.5 holds |
| Body against the capsule's direction, mean | 0.3° | 8.5 to 9.9° (locked to 8 directions) | | | forward only |
| Cost per character per tick at 4x | 61 µs mean | 47 to 58 µs | 1012 ms a generation on 1 WASM thread (42 ms a tick spread over 24 ticks) | | today's animator |
| Download per character | Ram's glb 1.68 to 2.54 MB for 48 clips | same, plus 0 to 25 KB of features | 349 MB gzipped FP16 model | | 1.68 MB |
| Moves it covers | all of FRAME_COMBAT item 1 | locomotion only, at this data | all, in principle | what CMU has captured | none of the new ones |

Notes on the rows:

- **Rows 2 to 4.** They come from a throwaway prototype that played the same 16 strafe loops through both sources on one scripted capsule. It measured each raw source before the runtime's foot locks and IK, at the hero's run speed of 5.6 m/s, which plays the 2.8 m/s loops about twice too fast. The production numbers after the feet layer are in Gates.
- **The motion matcher.** It searched every 6 or 10 ticks, with Holden's feature weights and a tuned variant.
- **Row 5.** For C, it was measured in headless Chrome at 4x with onnxruntime-web 1.24.3.

Why A wins:

- **C is out on size alone.** Its model is 58 times the whole first-play budget. One generation also costs a second on a throttled thread, and session creation takes 22 s.
- **B loses to A on the same data.** It slides more and steers worse. Both sources fail in the same places, reversals and stops, because the data has no transitions there. B would need generated brake, pivot and start clips, 16 to 24 directions, and run data at game speed before its search could beat hand-picked blends. It costs the same as A, so cost does not decide.
- **D was not needed.** The brief asks for another open source only if MotionBricks fails, and it did not fail.
  - CMU's data is free for commercial products. It cannot be resold as data.
  - LAFAN1 is CC BY-NC-ND, so it is out.
  - The retarget below takes any skeleton's joint positions, so CMU stays a fallback for moves the model cannot make.
- **E is the baseline the slice shipped.** The film has no strafes, rolls, slides, vaults, cover or falls, and authoring forty of them by hand is what MotionBricks saves.

## How the film's look survives

Motion capture is realistic and the film is stylized. Five rules keep Ram the film's Ram.

1. **The film's rig builds every frame.** Each generated frame is fitted to the film's Pose parameters (`bake/motion/retarget.py`):
   - the pelvis place and turn;
   - the chest and head turns;
   - wrist and ankle targets with their elbow and knee poles;
   - foot yaw and pitch;
   - hand directions.

   `lau.rig.solve` then rebuilds the body. So the limb lengths, hip width, hands and IK are the film's in every frame, by construction. A round trip from film to SOMA and back moves a joint 0.02 to 0.15 film units (2 mm to 1.7 cm).
2. **Distances scale through the leg.** A SOMA position is scaled by the ratio of the two legs (0.965) about the ankle's standing height. A stride or a crouch keeps its proportion to Ram's body. Ankles are placed from the film's own hip, because his pelvis is narrower than SOMA's.
3. **The film's poses are the targets.**
   - The context and every target are film poses converted to SOMA: Ram's idle, his run and sprint, STRUCK, the rakshasas' K_FALL and K_DOWN, and key poses authored on his rig.
   - Each generation ends exactly on its target, after the engine's endpoint correction.
   - The hand shapes are the film's (the bow grip on the left).
4. **Free running stays the film's.** Ram running or sprinting toward where he faces plays the film's own walk, run and sprint. MotionBricks fills what the film never drew: the strafes, crouch, falls and recoveries.
5. **The bow covers the arms.** While Ram aims, the upper-body set replaces his arms with the film's archer, laid over the legs.

Measured posture, mean over each clip:

| Clip | Spine lean | Chest pitch | Head pitch | Hands above the hips |
| --- | --- | --- | --- | --- |
| film run | 12.5° | 17.4° | 6.2° | 23.7 cm |
| strafe_run_f | 10.4° | 15.5° | 8.0° | 1.5 cm |
| strafe_run_l | 10.0° | 16.6° | 13.8° | -4.9 cm |
| film walk | 2.3° | 5.0° | 3.0° | 1.0 cm |
| strafe_walk_f | 3.7° | 7.6° | -1.4° | -8.2 cm |
| crouch_f | 19.1° | 24.7° | 18.4° | -3.0 cm |

The trunk matches the film's within about 2°. The difference is the arms: the film carries its fists high, and the generated strafes let them hang. That only shows when Ram strafes without aiming, because aiming replaces the arms. The crouch looks down 18°, which the look and aim layers lift toward their target.

The film engine's own render of the retargeted pose, against the baked glTF in three.js (silhouette IoU, front and side):

| Clip, time | IoU | The film's run for comparison |
| --- | --- | --- |
| strafe_run_l 0.2 s | .894 / .903 | run 0.167 s: .930 / .903 |
| strafe_run_f 0.2 s | .919 / .884 | |
| crouch_f 0.3 s | .911 / .879 | |
| slide 0.6 s | .879 / .853 | |
| vault 0.5 s | .913 / .908 | |

The skin weights stay fitted on the film's own fifteen clips (`fit` in the roster), so the film's clips rebake byte-identical. The slide, the most extreme pose, skins worst.

Stills:

- `docs/motion/run_film_vs_motionbricks.jpg`: the film's run above a MotionBricks forward strafe.
- `docs/motion/strafe_and_crouch.jpg`.
- `docs/motion/film_engine_vs_glb.jpg`: the film engine beside three.js on the same pose.
- `docs/motion/oneshots.jpg`: slide, vault, jump, rolls, dive, stagger, get-up, last stand and peek.

## How each move is made

`bake/motion/ram.py` holds Ram's set, and `bake/motion/moves.py` holds the builders. Each move becomes a `cast.Motion`, which the existing bake samples at 60 Hz, plants and writes like any film clip. A generation is cached on disk under a hash of its inputs. The model is deterministic (argmax tokens, one ONNX thread), so a cold rebuild gives a byte-identical glb.

| Moves | Clips | How |
| --- | --- | --- |
| Strafe at a walk and a run | `strafe_walk_<d>`, `strafe_run_<d>` for d in f fl l bl b br r fr | `loop_motion`: from the film's idle, chained generations toward four root-only targets 0.8 s ahead along the velocity, facing forward. The steadiest gait cycle is cut out and its seam spread over the loop. 1.1 to 1.3 m/s and 2.6 to 3.0 m/s. |
| Sprint | `sprint` | The film's, unchanged. |
| Roll | `roll_f`, `roll_b`, `roll_l`, `roll_r` | Authored on the film's rig: the `LAND` crouch, a tucked `BALL` turned one full circle about the axis across the travel in 0.32 s, then a rise. MotionBricks' shortest generation (0.6 s) is longer than the whole roll. |
| Shoot-dodge dive | `dive_b`, `dive_l`, `dive_r` | Authored push and air (`DIVE_AIR_B` turned toward the dive), then MotionBricks lands him on his back. |
| Slide | `slide` | The sprint is the context only, trimmed off. An authored 0.12 s drop leads into `SLIDE`, held 0.9 s. MotionBricks then rises him into the run. |
| Vault | `vault` | From the run, MotionBricks goes over the authored one-hand `VAULT_OVER` and back into the run. The hips' rise is lifted out into `rootRiseCurve`, because the capsule carries the height. |
| Jump | `jump` | From the run, MotionBricks goes up to the authored tuck `JUMP_AIR` and down to `LAND`. The rise is lifted out. |
| Leap | `leap` | `ram.leap`, which replaced the vault (G1). From the run, MotionBricks goes over the authored stride leap `LEAP_AIR` (lead knee high, trailing leg back, the bow held ready in front) and onto the lead foot running on. The rise is lifted out. Events: `up` at the take-off, `fall` at `LEAP_AIR`, `land` where the lifted rise is back under 3 cm. 0.05 s of run stays before the take-off: trimming all of it popped the entry at a pose-jump ratio of 2.38, against 0.54 now. Stills: `docs/motion/rama_leap.jpg`. |
| Hit reactions | `hurt_<d>` for f b l r, `stagger_f`, `stagger_b` | An authored 0.12 to 0.15 s snap to the film's STRUCK turned toward the blow, then MotionBricks settles him or takes the catching steps. |
| Knockdown, last stand, get-up, death | `knockdown`, `last_stand`, `get_up`, `death` | A snap, then MotionBricks into the rakshasas' K_FALL and onto his back (K_DOWN). From there, up onto one elbow with the bow raised (`LAST_STAND`), or through a crouch to idle. |
| Upper body | `aim`, `draw`, `release`, `quick_draw`, `staff`, `staff2` | Authored on the film's rig with the pelvis forward, by the upper-body delegate (see below). |

The pattern: **anything faster than 0.6 s is authored on the film's rig, and MotionBricks makes everything slower.** That means locomotion, transitions, recoveries, falls and get-ups, which are the motions with the most physical nuance and the most work to key by hand.

## The seam to the runtime

The sidecar keeps C1's shape and adds four keys per clip, all optional:

- `rootDirDeg`: the direction the clip travels, in degrees from forward toward Ram's left (left is 90, back is 180). `rootSpeed` and `rootSpeedCurve` are speeds along it, and its planted feet move back along it.
- `rootRiseCurve`: the height in metres that the hips would have risen above the first frame, one value per 60 Hz frame. A jump or vault keeps its hips level and its capsule carries the height.
- `events`: in seconds, naming the start of each of the move's phases in D1's kit (`go`, `roll`, `rise` for the roll). A clip source maps a phase and its progress `u` to a time span. `hit`, `release` and `loose` mark gameplay instants.
- `aimPitchDeg`: on the `aim` pose sweep, the pitch range its frames cover.

Clip names are the move's tag in snake case, with `_<d>` for directional variants (`ram.lastStand` is `last_stand`, and `ram.roll` toward the left is `roll_l`). Locomotion sets go by prefix: `strafe_walk_`, `strafe_run_`.

- **Travel.** A planted clip carries a speed curve, and its feet are planted on it. An unplanted clip (a fall, the slide, a dive, a roll) has its speed measured from its touching feet, as the film's own falls do. Every one-shot's hips end where they start: the root path runs from the hips' first ground point to their last.

Layers 1 and 2 of D1's pose stack come from `clipSource` in `src/sim/anim/source-clips.ts`, which implements D1's `MotionSource`. Code outside `sim/anim` builds the body as `createAnimator(ch, clipSource(ch, needs))`, because `animator.ts` re-exports the factory and the layering test allows only that door. The factory works per layer:

- **Loco.** One blend space over the capsule's velocity against his facing: the two nearest of eight spokes, and on each the two speed tiers either side, with idle at 0. Standing and sprinting share it.
  - The forward spoke is the film's walk, run and sprint, with the slice's start, stop and turn. The other seven are the MotionBricks strafes.
  - Every gait clip is sampled at one phase advanced by distance, offset by its own first left landing.
  - A reversal through the strafes is a planted pivot: the phase jumps to where the new direction's clips plant the foot he stands on.
- **Move.** `<who>.<move>` plays the clip named in snake case, or the `<move>_<d>` nearest the move's direction. Each phase spans its clip between events. The source never steers the capsule.
- **Upper.** The upper clip's rotations go over the arms, hands, fingers and gear, plus a share of the spine and chest, by weight. A held draw shows the aim sweep at the asked pitch, on a critically damped spring. The chest then takes the smallest turn that puts the string-hand-to-bow-hand line where the aim clip alone puts it, so the running legs cannot bend a held aim.
- **Keys.** A new source key on any discontinuity, or on a clip weight moving more than 0.15 in a tick, hands the change to the inertializer.

`auditGait` judges every clip, measuring each one's sole motion along its own travel direction.

### The upper-body set

`bake/motion/ram_upper.py` makes the clips the runtime lays over any legs. Each is a full-body clip on a neutral forward stance. The runtime keeps the arms, hands, fingers, gear bones and a share of the spine and chest.

- **How the aim is built.** The film's archer (`lau.poses.archer`) is carried onto a pelvis that faces forward. Every part the film places relative to the arrow turns rigidly from the film's arrow onto the aim: the head, the string hand at the chin, both hands' frames and the elbow poles. The chest turns 55 degrees toward side-on and bows by 60% of the pitch, and the straight bow arm reaches the arrow's line.
- **The arrow's accuracy.** `bake/motion/aim_check/check.py` measures the arrow in the baked sweep. It is within 0.07 degrees of the intended pitch and 0.14 degrees of yaw, read from the glb in three.js.

| Clip | Seconds | Events (s) |
| --- | --- | --- |
| `aim` | a 25-frame sweep, -60 to +60 degrees (`aimPitchDeg`) | |
| `draw` | 0.47 | raise 0, pull 0.16, full 0.47 |
| `release` | 0.33 | loose 0, release 0, nock 0.06 |
| `quick_draw` | 0.50 | snap 0, loose 0.16, release 0.16, nock 0.22 |
| `staff` | 0.47 | windup 0, active 0.10, hit 0.10, recover 0.22 |
| `staff2` | 0.53 | windup 0, active 0.12, hit 0.12, recover 0.24 |

`props.py` gains three gear states: a bow that turns with the hand (for the staff swings), an arrow held in the string hand, and a quiver placed in the chest frame. Stills are in `docs/motion/upper.jpg`.

## The demons' attacks

F1 writes each attack into the category files in `src/foes/`: its `windup`, `active` and `recover` seconds, and key poses in words at (phase, u), often with film-rig numbers. That table drives this pipeline. `bake/motion/attacks.py` turns one row into a clip on the soldier's own rig, and the rows are in `bake/motion/rows_<id>.py`.

- **A row** (`Attack`) has:
  - the soldier's guard as the start pose;
  - F1's three phases with F1's seconds;
  - in each phase, `Key`s authored on the film's rig at fraction u of the phase, each with an easing (`smooth`, `in`, `out`, `linear`) and how far the root moves;
  - the hit at (phase, u), the start of active by default;
  - a direction, and optionally a spin (degrees the root turns over active).
- **How a segment becomes motion.**
  - A segment between keys shorter than MotionBricks' shortest generation (0.6 s) is authored: the previous pose eased into the key.
  - A longer one is generated toward the key and retargeted. It comes in steps of 4/30 s, so the keys after it land a little off F1's seconds.
  - The root moves along a smoothstep over each segment, and the feet are planted on it. A foot only steps where a key lifts it.
- **What the sidecar gets.** Its events are exactly `windup`, `active`, `recover` and `hit`, read off the clip's real times. The runtime should read them, not F1's nominal seconds. The soldier's five archive clips stay byte-identical, and the skin weights stay fitted on them.
- **The tools.**
  - `bake/motion/attacks.py <id> <attack>` draws a row's key poses with the film engine.
  - `foe_check.py <id>` prints each soldier's table and checks it.
  - `foe_strips.py <id>` writes `docs/motion/<id>_attacks.jpg`.

**Adding the next attack.**

1. Copy a row in `rows_<id>.py`. `weapon(c, fingers)` turns the weapon hand so the club, spear or sword points along `c`.
2. Look at the key poses.
3. Rebake the soldier.
4. Run `foe_check.py`.

All twenty are baked, five per soldier. Seconds are measured from the sidecars:

| Soldier | Attack | Clip s | Active from | Recover from | Planted slide cm |
| --- | --- | --- | --- | --- | --- |
| rk_brute | slam | 1.87 | 0.85 | 0.95 | 0.0 |
| | sweep | 1.30 | 0.50 | 0.70 | 0.0 |
| | charge | 2.47 | 0.73 | 1.67 | 2.35 (a run; the capsule carries the 10 m) |
| | grab | 1.68 | 0.54 | 0.69 | 0.0 |
| | stamp | 1.43 | 0.60 | 0.72 | 1.41 |
| rk_sword | slash | 1.05 | 0.35 | 0.64 | 0.0 |
| | stab | 1.13 | 0.45 | 0.65 | 0.0 |
| | spin | 1.75 | 0.55 | 1.15 | 0.03 |
| | cleave | 1.70 | 0.80 | 0.90 | 0.0 |
| | leap | 1.83 | 0.54 | 1.13 | 0.58 |
| rk_spear | thrust | 0.95 | 0.39 | 0.51 | 0.0 |
| | lunge | 1.55 | 0.54 | 0.85 | 0.02 |
| | sweep | 1.40 | 0.54 | 0.80 | 0.01 |
| | throw | 1.70 | 0.73 | 0.78 | 1.08 |
| | vault_strike | 1.90 | 0.65 | 1.20 | 1.08 |
| rk_archer | aimed_shot | 1.22 | 0.72 | 0.77 | 0.0 |
| | volley | 1.77 | 1.02 | 1.07 | 0.66 |
| | fire_arrow | 1.35 | 0.80 | 0.85 | 0.0 |
| | pin_shot | 2.05 | 1.20 | 1.25 | 0.56 |
| | kick | 0.88 | 0.36 | 0.48 | 0.0 |

The fast parts of an attack are authored; MotionBricks makes the slower windups and recoveries (the stamp's, leap's, throw's and vault strike's recoveries, and the volley's draw).

Each figure's stills are `docs/motion/<id>_attacks.jpg`. Some need another pass:

- The brute's sweep through-pose hides the club from the side.
- The archer's `pin_shot` kneel reads as a deep lunge.
- His `kick` leans back hard.
- The spear's vault-strike pole angle is a reading of F1's words.
- The volley's active phase starts at 1.02 s, against F1's 1.10, because its 0.7 s generated draw rounds to the model's steps.

## Gates

FRAME_COMBAT item 1's gates were measured by a Node harness, `test/m1/gates.test.ts` (run with `npx vitest run test/m1/gates.test.ts --silent=false`). It plays the real `public/chars/rama.glb` through `createAnimator(ch, clipSource(ch, needs))` with a `PoseDrive`, and the slice's probe takes the numbers. The harness stands in for P1's capsule and drives: strafing is capped at the loops' own speeds, and the slide uses D1's friction law.

| Gate | Result |
| --- | --- |
| Feet slide at most 2 cm while planted | Pass in every group. Strafing 8 directions: walk 0.06, run 0.00, crouch 0.07 cm. Stick circles: 0.28, 0.17 and 0.61 cm. Reversals: walk 1.25, run 1.09, crouch 0.03 cm. Starts from idle: 1.23, 0.25 and 0.06 cm. At 5.6 m/s: 0.00 cm. |
| The slice's pose-jump gate (worst ratio 1.5) | 36 of 36 scenarios pass. The worst is `roll_b` at 1.49. |
| No sole more than 1 cm under the ground, in every run the file plays | Pass in all 135 runs. The deepest sole under the ground is 0.0 cm, free or locked. |
| Torso settles on a new aim within 3° inside 150 ms, legs running any way | Pass. The slowest is 133 ms (+40 to -40° while walking). The held error is at most 0.29°. |
| Input to motion at most one tick | Pass. The capsule and the shown pose answer in 0 ticks in all 15 rows. The source answers in 0 ticks on 9 of 10 held-facing steps, and in 1 tick on the tenth. |
| Slide distance grows with entry speed | Pass. Entries of 4.5, 5.5 and 6.5 m/s cover 1.72, 2.57 and 3.57 m, with pose-jump ratios of 0.55, 0.71 and 0.54. |
| Cost per character per tick (`node test/m1/bench.mjs`, headless Chrome 844x390) | The source costs 17.5 µs and the whole animator 36.7 µs, mean unthrottled. The animator costs 145 µs at 4x. |

**M1 left three pose-jump scenarios over 1.5.** They were the facing-follows stop (the film's `run_stop` into the cycle, 1.90), `roll_r` (1.74) and cover enter, shuffle and leave (2.33). In each the worst joint was `shin_L`, just after a foot lock let go 11 to 25 cm from the clip's foot. Unit M2 traced the cause:

- **The baked contact windows are right.** On every clip they agree with the audit's sole rule to within 2 frames. Inside the crouch and cover windows the ankle moves at most 3.2 cm.
- **The gaps are what the locks exist to hide.** In the facing-follows stop, a turn on the spot carries the locked idle foot to 25 cm, and it steps. In `roll_r`, a lock forms while the blend out of the roll still carries the foot, 24.6 cm from the clip's planted foot. Cover is the reversal described below.
- **The fade's speed was not the cause.** With the release slowed until the foot moved at the clip's own 8.5 to 9.9 cm a tick, cover's shin still turned 19.8 degrees a tick against the clip's 9.4.
- **The knee was.** The lock leaves the leg at 0.95 to 1.0 of full reach while the clip's leg is at 0.85 to 0.93. Near full reach, two-bone IK bends the knee about twice as fast as the clip does for the same foot motion.

The fix is in `src/sim/anim/feet.ts`. A released leg now eases back to its clip in joint space: the thigh's and shin's turn from the clip's leg to the locked leg fades over the same release time (`FootLock.turn`). Faded in joint space alone, a straightened leg sweeps its foot through the ground, so the ankle stops at the floor, or at the clip's own foot where that is lower. The facing-follows stop went to 1.21 and `roll_r` to 1.23. No other scenario's ratio rose. The planted-slide gate still holds, with crouch reversals at 1.20 cm (0.58 before) and the worst group at 1.46 cm, unchanged.

**M2 left cover enter, shuffle and leave over 1.5, at 2.15.** Its fault is upstream, in the clip source. When the stick reverses in cover, the cover space crosses from `crouch_l` through `crouch_idle` to `crouch_r` at one gait phase. The clip's planted left foot then slides 12 cm over the ground, up to 5 cm a tick, while the clip still calls it planted. The lean adds 18 degrees. The lock holds the foot, which leaves the knee 42 degrees straighter than the clip's. On the lift that knee can only bend back fast or sweep the foot through the floor. The release rules tried that keep the foot above the floor leave cover at 2.03 to 2.60, and the one that brought it to 1.32 put a free sole 37 cm under the ground. M2 recommended a planted pivot for the cover and crouch reversals, like the stand stance's `run_stop`, so the source never slides a planted foot.

M2 also left two open items in the feet. Most locomotion rows put a free sole, the lowest point of a foot no lock holds, 4 to 12 cm under the ground, and M2's release added 2 to 4 cm in the hurt, stagger and knockdown rows. And `lean.ts` said the feet layer re-plants the soles, but `feet.ts` re-planted only x and z, so in cover's 18 degree lean a planted ankle sat 5.7 cm low.

**Unit M3 closed all three.** `test/m1/harness.ts` now measures, on every run, how deep the lowest sole point of a free foot and of a locked foot goes under the ground. The gates file holds every run at 1 cm. Before the fix 132 of its 134 runs failed. The deepest free sole was 21.7 cm (grabbed, thrown, get up) and the deepest locked sole 13.7 cm.

- **The cover reversal is a planted pivot** (`source-clips.ts`). Crouched or in cover, motion that turns more than a right angle from the way he last moved above 0.3 m/s, within 0.3 s, is a reversal. On that tick the gait phase jumps to where the new clips plant the feet the old ones planted, as near as they can to where the old ones had them. The clip's planted foot now ends the reversal where it began. Its only excursion is 4.7 cm toward `crouch_idle`'s stance as he slows. The source reads the capsule's motion, not the stick, because the cover move's request carries no stick. No clip was rebaked. A body move or a stance's transition clip clears the remembered way, so a roll back the other way, or a stand-up and crouch, is not taken for a reversal. Without that, the new scenario crouch left, roll right, crouch on right pops at 3.07; with it, it holds main's 1.15. Cover went from 2.15 to 1.21 on main's feet layer, and crouch reversals' planted slide from 1.20 to 0.14 cm.
- **The soles' first wrong places.** Tracing each layer's sole height found four. The clips themselves never put a sole more than 0.4 cm under their floor (floorM is -0.32 cm). Joint-space blends carried a foot through it by up to 7.2 cm (crouch to sprint), and inertializer offsets by up to 21.7 cm (grabbed, thrown, get up) and 16 to 20 cm in the dives' recovery into idle. The lean swung the downhill foot up to 11 cm down and lifted the uphill one, planted or not. Last, the feet layer kept a goal under its floor. That floor was the rest ankle height, too low for a foot on its toes, so M2's release stopped a stagger's rolled foot at 9.1 cm and left its toes 5.5 cm under.
- **The feet layer now holds the ground** (`feet.ts`), because it is the only layer that knows where the ground is. A blend or an offset may carry a foot anywhere, and terrain differs from the clips' flat floor anyway. Each foot's floor is the ankle height at which its sole, in the orientation it is shown with, touches the ground's plane. No foot's goal goes below it. The lean never sinks a planted foot below its height from before the lean. It may still lift the uphill one, as a body tilting over one foot lifts the other, and a swinging foot leans with the body.
- **The lean still turns about the feet's midpoint.** Pinning the uphill planted foot down as well pulled the hip out of that leg's reach under a full roll: a run start toward back-right dragged the foot 2.07 cm before it stepped. Moving the pivot under the planted foot fixed that and kept locked soles nearer the ground (the lowest point of a locked sole 2.4 cm above it at p95, against 4.6 now and 4.5 on main). But as the support moved from foot to foot, the hips bobbed, and fast strafe reversals popped. At a run, 90 to -90 degrees every 0.8 s, the pivot gave 1.63, against 1.42 now and on main. So the pivot stayed where it was.

After both, the deepest sole is 0.0 cm free and 0.0 cm locked in every run. The worst planted-slide group fell from 1.46 to 1.25 cm. Cover is at 1.21 and left the OPEN map, which is gone. One pose-jump ratio rose and stays under 1.5: walking 8 directions went from 1.00 to 1.38, on the first tick of a start. There the sole floor lifts a planted ankle whose blended toe dips 1 to 2 cm.

Faults still open in the feet and the lean:
- **A locked foot can hover.** A lock forms where the foot is shown, and a planted foot keeps the clip's height, so it can be pinned in the air while a blend still lifts it. Entering `run_stop` in the facing-follows scenario pins one 20.3 cm up for 4 ticks before it steps (19.3 cm on main). Bringing planted feet down to their floor instead pops that stop to 1.65. Jump and vault hold a locked foot 13 to 15 cm up as the capsule rises.
- **P1's ground query.** `ground()` casts its ray as solid. A ray that starts inside a wall answers with its own origin and a zero normal. In F1's sword run, `rk_sword`'s left ankle jumps from 0.28 to 1.35 m in one tick at tick 115, on main as on M3. The feet layer now reads a zero normal as flat, because the new sole floor divided by it and turned that pose to NaN. `test/m1/feet.test.ts` holds that case. The height belongs to `physics.ts`.
- **Pops outside the gate's scenarios.** Ad hoc runs found three, all on main too:
  - Crouched, strafing at 1 m/s, stopping for 0.4 s and going back the other way: 5.62 on main, 6.28 now. The lean unwinds from 16.6 to 8.7 degrees in 5 ticks while the clips are nearly still, which gives a natural motion of 0.66 degrees a tick.
  - Crouched, then a roll while standing, then crouched again: 3.12 on main, 3.28 now.
  - Strafe reversals every 0.5 s: 2.29 at a run (2.35 on main) and 1.62 crouched (1.77 on main).

The still stance change was the fourth failure, at 2.52. It went green (1.09) once MotionBricks transitions (`crouch_in`, `crouch_out`) replaced the blend between two near-still idles.

**The slice's own gates hold on the new file.** These come from `test/browser/drive.mjs`, unmodified, in headless Chrome at 844x390, pressing only the on-screen controls on the production build. The slice still plays through its own animator path, which shares the feet layer with the clip source. Two runs gave identical numbers:

| Measure | DESIGN_RUNTIME final | Now |
| --- | --- | --- |
| Planted slide, walk and run, max / p95 | 1.57 / 1.56 cm over 36 | 1.57 / 1.56 cm over 32 |
| Dash contacts | 1.3 to 1.5 cm | 0.29 cm |
| Attack contacts (open) | 33 to 35 cm | 28.5 cm |
| Pose jump, worst ratio | 0.92 to 1.08 | 1.02 |
| Input to motion | 0 ticks | 0 ticks over 8 inputs |
| Lean RMS / lag | 1.8 to 2.7° / 3 ticks | 1.85° / 3 ticks |
| Frame interval at 4x, median / p95 | 16.7 / 16.7 to 16.8 ms | 16.7 / 16.7 ms |
| Our work a frame at 4x, median / p95 | 2.4 / 3.2 to 3.3 ms | 2.9 to 3.0 / 4.0 to 4.1 ms |
| Download for first play | 3.55 MB | 4.13 MB (budget 6 MB; Ram's glb 2.21 MB of a 4 MB cap, its textures lossless WebP since M2; 4.59 MB with PNG) |

Draw calls (18), triangles (180k) and GPU memory (56.6 MB) are unchanged.

## Laxman

Unit M4 baked Laxman's set from X1's motion needs (`docs/laxman/motion-needs.json`, DESIGN_LAXMAN section 7) on his film rig, `chars.rama.LAKSHMANA`. The owner asked that he lean forward and move aggressively, in every locomotion state. His file has 73 clips. Five are his film clips, kept byte-identical: `idle`, `hurt`, `fall`, `kneel` and `dash`. `slash`, `backslash` and `spin` are dropped, as DESIGN_LAXMAN says. His skin weights stay fitted on his fifteen film clips (`fitMotions` in the roster), so the mesh is unchanged.

`bake/motion/laxman.py` holds his locomotion, his MotionBricks one-shots and the set. `bake/motion/rows_laxman.py` holds his sword moves and authored reactions as `attacks.py` rows. Every row takes its phase names and seconds from `motion-needs.json`, so a clip's events are always the kit's phases. `bake/check_events.py` now fails when a move's clip is missing or names no start for one of its phases.

| Moves | Clips | How |
| --- | --- | --- |
| Gaits | `walk`, `run`, `sprint` | Authored on the film's rig at the kit's speeds, so the runtime anchors each gait at its own speed and plays it at its own cadence. The walk is `lau.poses.walk` with a 3.2-unit stride over 0.8 s, the pelvis 0.55 units lower and pitched 6 degrees more. The run and sprint put a foot down for 27% of a 0.6 s cycle and 22% of a 0.5 s cycle, leaning 23 and 30 degrees. The sword hand keeps his idle's grip, so a blend with the idle never turns the wrist. Each elbow pole follows its arm's swing, so it never lines up with the arm. |
| Transitions | `run_start`, `run_stop`, `turn_l`, `turn_r` | `cast.run_start` and `run_stop` on his own run (they now take a hero's stride pose, period and lean). The turns are cast's from his idle, sinking into LX_STANCE at the middle. |
| Strafes | `strafe_walk_<d>`, `strafe_run_<d>` | MotionBricks with every target carrying `LX_STANCE`, as Ram's crouch carries `CROUCH`, at 1.5 and 3.2 m/s asked (1.2 to 1.5 and 2.7 to 3.0 measured). The model straightens a running trunk by 2 to 10 degrees, so each clip's chest is set back to the stance's mean lean (the head turned back as much), and the sword hand is held as the stance holds it. A run strafe's loop is one gait cycle of 0.45 to 0.9 s cut from 6 s of running. |
| Strikes | `strike1..4_<d>` for f l r b | Rows. The root follows the kit's lunge law, D (1 - (1 - t/T)^2), so the clip's planted feet stay where the capsule leaves them. Footwork is laid on the ground (`Plant`): the lead foot (left going forward or left, right going right or back) steps first, the trail foot follows, and a third step re-forms the stagger. `strike3` turns the root a full circle over its active phase and lands both feet after the turn. |
| Heavy | `charge`, `heavy`, `heavy_full` | Rows. The charge is in place (its stick drive moves the capsule; see below). |
| Guard set | `guard`, `block`, `guard_hit`, `guard_break`, `deflect`, `riposte` | Rows on `LX_STANCE`. The guard and block are full-body clips the upper layer reads, as Ram's upper set is. |
| Evade | `evade_<d>`, `evade_strike` | Rows, not planted: 3.4 and 2.6 m in under half a second leave no foot on the ground long enough. Their speed is measured from the touching feet. |
| Slide, sweep, jump | `slide`, `slide_sweep`, `jump` | The slide and jump are MotionBricks from his sprint and run, as Ram's are, the slide leaning into it. The sweep is a row spinning a full circle on the hip. |
| Powers and finisher | `lunge`, `rekha`, `finisher`, `finisher_cut` | Rows. The lunge is not planted. The finisher turns him 150 degrees away; `finisher_cut` starts from that pose turned and spins the remaining 210. |
| Reactions | `stagger_<d>`, `knockdown`, `get_up`, `grabbed`, `last_stand`, `downed`, `death` | The stagger, get-up, grab and last stand are rows (MotionBricks cannot hang him from a fist or kip him up). The knockdown, death and downed are an authored snap, then MotionBricks into `K_FALL` and onto his back or side. |

**How authored segments mix.** Mixed straight, a hand target crosses through the chest, and an elbow pole or hand frame passing through a degenerate direction turns a forearm or wrist half a circle in one frame. A first bake had 31 clips with a joint turning more than 100 degrees in one frame (a scan of every clip's frame-to-frame joint turn, as `Clip.maxStepDeg` measures it). Laxman's rows mix keys with `arc_mix`: each wrist and elbow swings round its shoulder (directions slerped, reach eased), each knee round its hip, and the hand turns by the shortest rotation, computed through quaternions so a half turn stays stable. A key whose elbow pole lies along its arm gets one that hangs out, down and back. Blows ease linearly into the hit rather than accelerating, which spreads the fastest frame. M4 left eight clips of five moves with a joint step over 100 degrees in one frame; M5 fixed them (see Unit M5), and `laxman.test.ts` now gates every clip at 100.

### Gates

Bake side, `bake/motion/laxman_check.py` (on the clips as the bake samples them):

| Gate | Result |
| --- | --- |
| Speeds at the kit's 1.8, 5.9 and 8.2 m/s within 3% | walk 1.81, run 5.93, sprint 8.23 m/s. The sole rolls heel to toe, which carries the ground 7 to 9% faster than the ankle, so the authored ankle speeds are 5.48 and 7.56. |
| Run spine lean at least 17, chest at least 23 degrees | 18.9 and 25.0 (Ram's run 12.5 and 17.4) |
| Walk spine lean at least 7 | 10.8 (Ram's 2.3) |
| Sprint leaning past the run | spine 25.3, chest 32.6 (Ram's sprint 20.3, 26.8) |
| Run strafes' chest at least 21 | 23.4 to 23.6 in all eight (Ram's strafe_run_f 15.5) |
| Planted slide at most 2 cm, every planted clip | all pass; the worst is `last_stand` at 0.81 cm |

Runtime side, `test/m1/laxman.test.ts` (run with `npx vitest run test/m1/laxman.test.ts --silent=false`). It plays `assets/chars/laxman.glb` through `clipSource` with his kit (`docs/laxman/kit.draft.ts`) and his locomotion tuning, and builds a scenario for every body move in the kit from its starters, cancels and follow-ons: 64 scenarios over 27 of 27 body moves (`flinch` is procedural).

| Gate | Result |
| --- | --- |
| auditGait | 73 of 73 clips agree (M4 left 69: `strike3_<d>`'s declared root speed was 0.053 to 0.056 m/s off its feet; M5 closed it). |
| Planted slide at most 2 cm | Pass. Strafing 8 directions: walk 0.12, run 0.05 cm. Starts from idle: 0.15 and 1.19 cm. Reversals: 0.74 and 0.19 cm (0.80 and 0.85 at M4). Forward walk, run and sprint at the kit's speeds: 0.00 cm. |
| Pose jump at most 1.5 | 74 of 74 rows pass (M4 left two over; M5 closed both, see below). |
| No sole more than 1 cm under the ground | Pass in every run: 0.0 cm free and locked. |

**The two pose-jump failures M4 left** (M5 closed both; see Unit M5 below).

- *Stick steps 135 degrees at a run, facing held: 17.93* (4.48 degrees on `shin_L`, ticks after `run_stop` ends). The fault is in the runtime's locomotion, not the clips. A reversal faster than `stopAbove` (2.5 m/s) enters `run_stop`, and `nextLoco` leaves the stop only when he faces within `pivotDone` of the stick. With his facing held (aiming or guarding), that never happens, so the source holds the stop's last frame while the capsule strafes on and the feet layer moves the legs alone. Ram passes the same scenario only because his brake (0.05 s) takes him under 2.5 m/s on the first tick; Laxman's (0.06 s) from his 2.97 m/s loop speed does not. Any strafe reversal above about 2.9 m/s with his tuning will do it in play. Lowering his strafe speed would only hide it, so it is left for the unit that owns `locomotion.ts`.
- *lastStand hit from the front: 2.85* (0.71 degrees on `thigh_R`). The jump is under a degree. It comes while the inertializer still carries the run into the kneel, as the clip reaches the held kneel and its own motion is at the 0.25 degree floor.

### Contact sheets

Three to five frames per clip (each phase's start, the middle of each phase, the blow), from `assets/chars/laxman.glb` in three.js with the film's toon shading: `bake/motion/contact_sheet.py laxman <group>`.

- `docs/motion/laxman_combo.jpg` (strikes forward), `laxman_combo_dirs.jpg` (left, right, back)
- `docs/motion/laxman_heavy.jpg`, `laxman_parry.jpg`, `laxman_evade.jpg`, `laxman_sweep.jpg`, `laxman_lunge.jpg`, `laxman_rekha.jpg`, `laxman_finisher.jpg`
- `docs/motion/laxman_locomotion.jpg` (gaits and transitions, side view), `laxman_strafes.jpg`
- `docs/motion/laxman_down.jpg` (hits, falls, get-up, grab, last stand, death, and the kept film clips)

### Open for X2

- **The charge moves.** Its drive is the stick at up to 1 m/s, but the clip is in place, so his planted feet will slide or step on the locks while he walks it.
- **Rooted reactions travel.** `guard_break` (0.5 m back) and `stagger_<d>` (0.5 m) travel in the clip, as Ram's stagger does, while their drives are rooted.
- **The jump and slide warp.** Their MotionBricks steps are 0.6 s; the kit's `up` (0.35 s) and `rise` (0.2 s) play them 1.7 and 3 times faster.
- **The finisher's pair.** `finisher` ends turned 150 degrees from the capsule's facing and `finisher_cut` begins there; the runtime must play them back to back with the facing unchanged.
- **The download.** The glb is 1.90 MB, against X1's estimate of 2.3. By X1's arithmetic, the horde stage's first play comes to about 8.6 MB, not measured.

## Unit M5: motion fixes before Laxman goes in

M5 cleared the motion defects M4 left, so the unit that builds Laxman into the game starts on clean motion. Each fix below was measured on `test/m1/gates.test.ts` (Ram) and `test/m1/laxman.test.ts` (Laxman). Every row of both is at most 1.5; the snap fixes moved a few Laxman rows by up to 0.06 either way.

- **The held-facing reversal** (`locomotion.ts`, `source-clips.ts`). A reversal above 2.5 m/s plays `run_stop`, and the stop waited until he faced the stick. A held facing never turns, so the stop held its last frame while the capsule strafed on. The request cannot tell a held facing from a following one on the tick the stop starts. In both, he runs along his facing with the stick behind him, and his facing is still. They part only at the pivot. So the stop now holds only while the capsule still brakes along its heading, or while his facing turns toward the stick; a held facing's reversal then goes to the strafes. With the stop out of the way, Laxman's run reversals through the strafes slid a locked foot 2.12 cm, depending on the gait phase the reversal met. So M3's planted pivot, built for crouch and cover, now runs on the strafes too, and a start, stop or turn clears its remembered direction. Laxman's 135-degree row went from 17.93 to 0.81. A new Ram row at 3.2 m/s, past the stop speed, went from 21.85 to 1.07. Run reversals' planted slide fell from 0.85 to 0.19 cm for Laxman and from 1.09 to 0.22 cm for Ram, and Ram's `roll_b` from 1.49 to 1.03.
- **`strike3_<d>`'s declared speed** (`attacks.py`). The runtime and `anim.plant` carry a frame's speed to the next frame. A row with a drive law declared the law's slope at each frame, and a lunge slows by 0.11 m/s a frame, so its declared travel ran 0.055 m/s ahead of the root. Planted rows were re-planted on the declared speed, which hid it. `strike3` spins, so it is not planted, and its feet stood on the real root. A drive law now declares each frame's own travel. auditGait went from 69 to 73 of 73 clips, and `strike3`'s planted slide from 1.30 to 0.05 to 0.15 cm.
- **lastStand's 2.85** (`animator.ts`, the gate's yardstick). It was not a pop. As the run blends into the kneel, his pinned run foot drops the hips about 5 cm. Once the kneel holds, the feet layer's pelvis spring raises them back over half a second, 4 mm a tick and 8% less each tick, which turned `thigh_R` 0.71 degrees a tick against a clip holding still at the 0.25-degree floor. Halving `pelvisRise` took the row to 0.98, which puts the motion in the spring, not the clip. The yardstick already counted the source a change left while the blend still moved the body. It now also counts it while the hips still rise from that change, faster than 1 mm a tick. Only Laxman's two lastStand rows moved: 2.85 to 0.98, and 1.05 to 0.98.
- **Ram's crouch and cover** (`ram.py`, `source-clips.ts`, `motion.ts`). Both have left the game. The bake drops `crouch_<d>`, `crouch_idle`, `cover_enter`, `cover_leave`, `cover_rise`, `crouch_in` and `crouch_out`; `CROUCH` stays, because `get_up` rises through it. The source loses the crouch and cover spaces, the cover's lateral read, the cover move and the still stance change's transitions, and `Stance` is now `stand` or `sprint`. The other 58 clips are byte-identical. An unchanged rebake first matched main's `rama.glb` and `rama.json` byte for byte. After the removal, every remaining clip's keyframe bytes in the raw glTF, its parsed arrays and its sidecar entry matched, as did the mesh, skin, materials and images. `rama.glb` went from 2,227,776 to 1,985,308 bytes and `rama.json` from 73,045 to 59,643, so the first-play download is 255,870 bytes smaller. Ram's gates lost their crouch rows (24 tests to 21); a run-to-sprint row (0.51) keeps a stance change gated. The crouch rows in the Gates tables above, and `docs/motion/strafe_and_crouch.jpg`, are M1's record of motion that no longer ships.

- **Laxman's eight snaps** (`rows_laxman.py`). `strike2_<d>`, `heavy_full`, `riposte`, `finisher_cut` and `get_up` each had a joint turning 136 to 165 degrees in one frame. A scan of each authored segment showed the keys asked for at most 72 degrees a frame. Most asked for far less: strike2's left hand needed 11 degrees in all, but took 147 in one frame. So the fault was in the path between keys, through one of four singular configurations of the film rig. A folded forearm swung near its swing bone's singular angle. An upper arm passed over the shoulder, opposite its bind direction. A free hand's forearm pointed across the body, where the rig's free-hand frame has no direction. An elbow or knee pole passed through its limb. Each fix changes one key, pole or hand frame, or adds a key on the old path, so no key pose moves.
  - `strike2`: the blow's grip follows the forearm, and the left hand pulls to the waist with the elbow behind him. The blade now goes under, not over, between the push and the blow; both ends are unchanged.
  - `heavy_full`: a key over his head with the elbows held out. Its active and hit move from 0.103 to 0.100 s, the kit's own windup.
  - `riposte`: the left hand as in strike2.
  - `finisher_cut`: the flick's left hand frame written out as the rig gave it.
  - `get_up`: two tucks that swing each leg round its hip in the pelvis's frame.

  The worst steps are now 74 to 94 degrees, and no Laxman clip is over 100 (`evade_strike` 99.7 and `lunge` 99.1 are the nearest). The sword hand's peak speed is unchanged, except in get_up (17.05 to 16.20 m/s). The sheets are `docs/motion/laxman_snaps_before.jpg` and `laxman_snaps_after.jpg`, front view, at the frames either side of each snap. Ram has eleven such clips too (the rolls, dives, draw, release, quick_draw and staff), not gated and not fixed.
- **Ram's upper body after an attack** (`source-clips.ts`, `look.ts`; the gym drive's regression after A1). Letting go of Aim with the bow drawn dropped the upper clip at once. The inertializer then blended a 60-plus degree offset into a still idle, and the aim layer unwound the bow's chest turn at its 0.06 s engage blend; both were judged against the idle's 0.25 degrees a tick. Now an ended upper move holds its last frame and eases its weight out on a critically damped spring (`CLIPS.upperEase`, 0.16 s), as the aim pitch follows its goal. The held aim's chest correction eases by the same share. The aim layer returns to look at the same 0.16 s (`AIM.ease`) and still engages at 0.06 s, so a new aim settles as fast as before. One source runs through the ease, so there is no new key, and while its weight moves the clip counts at its own speed, as a body clip whose weight moves does. `test/m1/aim-release.test.ts` plays it on the real world in Node: 7.39 to 0.79 (drawn at the target ahead, after a run and a loose) and 5.34 to 0.81 (drawn at a target behind him). On the browser drive the worst pose jump went from 19.9 to 1.96, which is still over 1.5. That worst is now a locomotion key on `shin_R`, not the aim. The aim still settles in 83 ms in all eight directions, and all 38 state checks pass.

## What is unproven

- P1's own act step and drives were not run under the clip source. The harness stands in for them: move phases, the slide law, the capsule height on a jump or vault. P1's aim layer was not run on top of the source either.
- Nothing has been measured on a phone.
- `grabbed` has no clip and plays the knockdown.
- Three demon attacks drift from F1's final seconds: volley (-0.08 s), pin_shot (-0.10 s) and vault_strike (recover 0.1 s short). The source warps each phase between the sidecar's events, so it reads the clip's own times.
- Some demon poses read weakly from the side. The list is in the attack section.
- The strafes' arms hang lower than the film's run carries them. This shows only when Ram strafes without aiming.
