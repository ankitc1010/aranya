# Design: Laxman, the swap, and the brother beside you

Laxman is the second playable brother. You swap between him and Ram with one button mid-fight, and the brother you are not playing fights beside you on his own. Ram is the archer who keeps his distance. Laxman is the swordsman who closes in, parries and protects. This page gives his kit, the swap, both brothers as AI, their health, Laxman's motion, and the order unit X2 builds it in.

Laxman's kit is data in `src/heroes/laxman-combat.ts`, on the seam with section 2's extensions. Its tables on this page are the spec: `test/x2/kit.test.ts` runs `docs/laxman/check.ts`'s checks on the kit, and `test/x2/cancels.test.ts` runs every cell of the cancel table below through `stepAct`. A window tuned in the kit is edited in that cell by hand in the same commit. From the repo root:

```sh
npx tsx docs/laxman/check.ts           # the kit checks; exit 1 on a finding or a stale motion-needs.json
npx tsx docs/laxman/check.ts --write   # after editing the kit: refresh motion-needs.json, which M1's bake reads
```

## Problem

The owner asked: "i would like you to work on laxman powers". Asked how Laxman should appear, they chose to switch between Ram and Laxman mid-fight with a button, with the other brother fighting beside you as an AI. Their notes of 2026-11-29 (`docs/owner/2026-11-29-notes.md`) describe him as "the aggressive melee protector". He has combos that move him, parry into counter, mobility, crowd control by moving, a decapitation or disarm finisher, and a forward-leaning, aggressive gait.

Seven facts about the code and the files shape the design.

- **The seam has no guard.** A hit meets only iframes and armour (`resolve.ts` `land`). Armour scales poise and nothing else, so a hit's listed reaction always lands, and every reaction Ram's kit maps is a body move that cuts both tracks. A melee hero built on that seam unchanged would have every combo cut by every flinch.
- **The world has one hero.** `WorldSetup.hero` is one `ActorSpec`, and every hero hook keys on that one id. The hooks are the input, the time scale, the focus meter, the last stand, the kill cam, the lens, the HUD and the respawn. Hostility, hits, projectiles, the act step and physics already key on `Faction`, so a second `ayodhya` actor is hit, hits and moves correctly today. Section 8 lists every place to change, with its line.
- **Demons attack whoever is nearest.** `decideFoe` takes `percept.hostiles[0]`, the nearest visible hostile, and the squad director measures everything against one `DirectIn.hero`.
- **Laxman's model carries a sword in the right hand, a bow slung on his back and a quiver on his chest, and no shield** (`assets/chars/laxman.json`, `gear`). A shield bash needs a model C1 has not made.
- **The rakshasa models have no gear bones.** Their weapons are skinned into the body mesh (`rk_*.json`), so nothing can fly out of a demon's hand, and no head can come off, without new demon art.
- **Laxman's run is Ram's run.** Both sidecars build the run from `lau.poses.run(stride 4.2, lift 2.4, lean 16)`, and the walk and sprint come from the same sources. His aggressive gait has to be baked new. Reusing his current locomotion would make the brothers run alike.
- **Hit-zone choice is safe for wide swings.** A root shape lands on the hurtbox nearest its own middle height (`rootTouch`), so a waist-high arc lands on the torso, not the head. Laxman's damage numbers can assume torso hits.

Crouch and cover are leaving the game (unit G1), Ram's arrows will fly at the nearest demon, and demons will dodge now and then (unit A1). This page is written as if those have landed.

## His kit at a glance

Laxman fights with one sword, as the film's model does. He has eight attacking tools, and each one differs from the others in shape and reach, in what it is for, and in what answers it. `check.ts` holds them apart with the rule F1's `checkCategory` uses for a demon category. A shape is its kind plus what a player reads from it (ankle height, a hollow centre, carried by a lunge). Two shapes of one kind count as the same when their reaches, drive included, are within 25%.

| Entry | Input | Shape | Reach m | Purpose | Answered by |
| --- | --- | --- | --- | --- | --- |
| combo | Fire, tapped | arc wide high solid | 3.1 | pressure | trade |
| heavy | Fire, held through a strike | line driven | 5 | break | interruptCharge |
| counter | Fire, after a perfect parry | line driven | 2.6 | punish | secondAttacker |
| dodgeAttack | Fire, during the evade | arc wide high solid | 5 | flank | areaAttack |
| slideSweep | Fire, during the slide | arc round low solid | 2 | trip | airborne |
| lunge | Special 1 | line driven | 10.6 | close | sidestep |
| rekha | Special 2 | ward brother | 3.5 | protect | lob |
| finisher | Fire, by a broken demon | paired | 2.2 | finish | none |

The answers read as follows.

- **Trade.** His light strikes only flinch a demon, and a demon's flinch runs on its upper track, so a demon already swinging keeps swinging. The combo does not stop an attack. A parry or an evade does.
- **Interrupt the charge.** A stagger or worse cuts the charge. Ranged demons are the usual source, through the fire arrow and the spear throw, and so is the brute's red-flash grab.
- **A second attacker.** The counter's iframes end with its active phase, and a demon that was not parried can still hit him in its recovery.
- **An area attack.** The evade strike goes round a demon's flank. A ring centred on the demon (the sword demon's spin, the brute's stamp) covers the flank too.
- **Airborne.** The slide sweep cuts at the ankles (0 to 0.6 m) and passes under a leaping demon (the sword's leap, the spear's vault strike).
- **The sidestep.** The lunge's direction is fixed on its first tick and it cannot turn, so a demon that sidesteps lets it fly past. It also carries him up to 9 m from Ram.
- **The lob.** The rekha burns missiles that cross its wall, but a lobbed volley falls in from above. Red-flash attacks and armoured charges cross the line.
- **None.** The finisher has iframes for all but its last 0.25 s and strikes only its target, through the target's iframes. Its price is the condition that opens it, a broken demon within 2 m.

## 1. His kit

### What each button does for Laxman

Laxman's brain is P1's hero brain in shape, a new file `combat/hero-laxman.ts`. It reads the input against last tick's camera and asks for moves by context. The stick basis, the floating stick, the sprint lock and the look drag are Ram's, unchanged.

| Input | In this context | Asks for |
| --- | --- | --- |
| Fire, pressed | `deflect` running | `riposte` |
| Fire, pressed | a finisher is open (below) | `finisher` |
| Fire, pressed | `evade` running | `evadeStrike` |
| Fire, pressed | `slide` running | `slideSweep` |
| Fire, pressed | `strike1`, `strike2`, `strike3` or `strike4` running | the next strike: 1 to 2 to 3 to 4 to 1 |
| Fire, pressed | otherwise | `strike1` |
| Fire, held 0.2 s real time since the press | a strike running | `charge` |
| Fire up | `charge` running, in `full` | `heavyFull`, asked every tick while Fire is up |
| Fire up | `charge` running, before `full` | `heavy`, asked every tick while Fire is up |
| Aim, pressed | `guard` off cooldown | `guard`, the parry and block |
| Aim, pressed | `guard` on cooldown | `block` |
| Aim, held | neither `guard` nor `block` running | `block` |
| Aim, released | | the guard lowers (`holding` false) |
| Dodge | sprinting | `slide` |
| Dodge | otherwise | `evade` toward the stick; with the stick centred, the brain sets `move.dir` away from his target for that tick, at speed 0, so the evade goes back |
| Jump | an obstacle ahead within leap reach | `leap` |
| Jump | otherwise | `jump` |
| Special 1 | | `lunge`, at its own target (below) |
| Special 2 | | `rekha` |
| Divya Drishti | a tap | toggles slow motion, as for Ram |
| Swap | | the swap, section 3; a world action, not a move |

**His target.** One pure function, `meleeTarget(foes, body, stick, viewYaw, current)`, picks the demon his strikes turn onto and his `target` drives fly at. The candidates are demons that are up and within 6 m, flat. The reference direction is the stick if pushed, else the camera's forward. Each candidate scores its distance in metres plus 1.5 times its angle off the reference in radians. The current target scores 1.0 less while it stays within 6 m. A demon whose attack targets Laxman and goes live within 0.6 s scores 1.5 less. The lowest score wins. With no candidate there is no target, and strikes go along the stick or the facing. The brain sets `Intent.target` to it, and `Intent.aim` to its chest while a guard or block runs, so he strafes facing it. A ring under the target's feet is the HUD's `reticle.target`. There is no lock-on button.

**The lunge's target** is picked by `lungeTarget`, apart from `meleeTarget`. The candidates are demons that are up, 4 to 10.5 m away flat, within 30 degrees of the reference direction. The lunge's reach is 10.6 m, its 9 m drive plus its 1.6 m line. Each scores its distance, less 3 m if it has a ranged attack. The lowest wins. With none, the lunge goes at the melee target, and with no target at all, along the stick or the facing.

**The parried demon.** `HeroBrainCtx` gains `parried: ActorId | null`, the attacker of his last perfect parry while `deflect` runs. During `deflect` the brain sets `Intent.target` to it, so the counter flies at the demon he parried.

**The charge ends on a level, not an edge.** The brain asks for `heavy` or `heavyFull` on every tick that `charge` runs and Fire is up. A charge that started from the buffer after Fire was let go is released on its next tick, instead of holding at `full` for ever.

**A finisher is open** when a demon within 2.0 m flat and within 60 degrees of his facing is broken. Broken means its body track runs `stagger` or `grabbed`, or its health is at most 25% of its maximum, and in either case it is not in `knockdown`, `launch` or `getUp`. The Fire label reads "Finish", and the brain sets `Intent.target` to that demon. Of two broken demons, the nearer wins.

### The light combo

Four strikes chain on Fire. Each strike moves him with a `steer` lunge of 1.0 to 1.4 m. The lunge's direction is set on its first tick, along the stick if it is pushed and at his target with the stick centred. Tracking turns him onto the target at 10 to 12 rad/s for the whole strike. Without tracking past the windup, `faceGoal` would turn a lunging move to its direction of travel, and a strike that retreats would cut away from the demon. A scratch probe of `stepAct` on the draft showed it, with the facing goal going from 0 to 3.14 rad at 0.13 s before the fix, and holding 0 after it. So the stick picks what the owner asked for. Pushing toward the target steps in, sideways circles, and away retreats with the cut. The motion source picks the directional clip (`strike1_f`, `_l`, `_r`, `_b`) from the lunge's direction against his facing.

- `strike1` is a stepping forehand, 2.1 m and 120 degrees.
- `strike2` is a lunging backhand, 2.2 m and 140 degrees.
- `strike3` is a travelling spin cut, 2.4 m all round, with half poise damage taken while it spins. It staggers, which pushes demons out of the circle. This is the owner's "wide arcs and spins that clear space while advancing".
- `strike4` is a two-handed rising cut, 2.3 m and 100 degrees, that knocks down. It ends the combo.

The next strike opens a quarter of the way into the recovery, and a press waits for it in the 150 ms buffer. The evade, the lunge and the finisher open at the start of the recovery, and the guard and the rekha 30% into it. In each strike's last phase the stick moves him at his locomotion speed, as every lunge-driven move does (`drive` in `moves.ts`).

Four strikes chained at their earliest windows take 1.57 s and deal 84 to one target, 53.5 damage a second.

Ram's released arrow deals 34 to the torso in a draw and release cycle of about 0.8 s, 42 a second, and 85 to the head. Laxman's steady rate beats Ram's body shots and loses to his headshots, and Laxman pays for it with the risk of melee.

### The heavy

Holding Fire through a strike's recovery turns the next beat into `charge`. A press always starts `strike1` on its tick, so the light strike never waits to learn whether the press is a tap. A hold therefore opens with a quick cut and then charges, from any point in the combo.

- `charge` gathers for 0.3 s and builds for 0.5 s, then holds at `full` until Fire is up. He shuffles at 1.0 m/s. From `build` on, he takes half poise damage.
- Releasing before `full` gives `heavy`, an overhead cleave along a 3.2 m line. It deals 38 and staggers.
- Releasing at `full` gives `heavyFull`, a leaping cleave that splits the ground along a 4.4 m line. It deals 70 and 150 poise, which breaks a brute's 140 in one blow, and it knocks down. He takes 0.3 poise through its windup and active phases.
- Dodge or Aim cancels the charge at any time.

### Block, parry and the counter

The guard is on Aim. `guard` and `block` are upper-track moves, so he strafes facing his target on any legs behind them, as Ram strafes behind a draw. The brain caps his speed at his walk (1.8 m/s) while either runs.

- **The perfect parry.** `guard` opens with a 0.2 s `parry` phase. A guardable melee hit that meets him in its first 0.18 s, from inside his 140 degree front arc, is parried. The parry costs him nothing. The attacker staggers, through its armour. At main no demon attack has iframes (`foe.ts` gives its attack moves none), so the parry needs no rule for them. If A1 gives a demon's attack iframes, the parry's stagger carries `sure` as the finisher's does. Laxman goes into `deflect` for 0.34 s, with iframes throughout. `deflect` takes a counter, an evade, the lunge or a finisher on its first tick. This is the owner's "parry into counter with no recovery pause". The controlled brother's parry also starts the parry slow motion (section 6) and fills the meter by 0.15.
- **The block.** While Aim is held, a hit from inside the arc is blocked. It deals 20% of its damage, and 60% of its poise, through the guard, then pushes him back at 40% of its push. He plays `guardHit` for 0.24 s and keeps guarding through it, which covers a second demon's blow. With Aim held, `block` cuts it after 0.144 s and guards from its own first tick, so the guard never drops. A blocked hit adds him to that swing's struck list, as a landed hit does, so a two-hit slash blocked once does not strike him again.
- **The guard break.** When a blocked hit takes his poise to zero, the guard breaks. He reels in `guardBreak` for 0.75 s with no guard, and his poise refills, as any poise break does.
- **The counter.** `riposte` is a 2.0 m thrust on a 0.6 m lunge at the parried demon. It deals 55 and knocks down, with iframes through its windup and active phases. It chains into `strike2`, and into a finisher on a broken demon.
- **No spamming.** `guard` has a 0.35 s cooldown from its end. An Aim press inside the cooldown raises `block`, with no parry window. Tapping Aim fast gives a block, not a string of parries.

Whether a hit can be blocked or parried follows from data the demons already carry, so no category file changes. The order of the rules matters.

1. **A red flash cannot be blocked or parried.** That covers the brute's grab, the archer's pin shot and the sword's leap. A red flash already means "unstoppable" on screen.
2. **A missile, a ring, or a hit whose top is at most 0.8 m high can be blocked but not parried.** The sword meets a blade, not an arrow, a shockwave or an ankle sweep.
3. **Every other melee hit can be blocked or parried.** These are arcs, lines and blades.

As a closed union, `GuardClass` is `'parry' | 'block' | 'none'`, from `guardClassOf(telegraph, hit)`. Applied to the twenty demon attacks:

| Category | Parry and block | Block only | Neither |
| --- | --- | --- | --- |
| brute | charge (it staggers mid-charge) | slam, sweep (ankle height), stamp | grab |
| archer | kick | aimedShot, volley, fireArrow | pinShot |
| spear | thrust, lunge, sweep | throw, vaultStrike | |
| sword | slash, stab, cleave | spin | leap |

A hit from outside the arc, from behind for instance, lands as usual. For a missile, the direction it came from is its velocity reversed, on the ground plane. A missile falling at less than 20% of its speed across the ground comes from above and lands.

**Two outcomes on one tick.** A parry wins over everything that tick, since `deflect`'s iframes cover it. Otherwise a body reaction, a stagger or worse, wins over a broken guard, and a broken guard over a block. A flinch beside a block is dropped.

**In his last stand.** Hits on an actor in a last stand never land (`land` returns at `resolve.ts:113`). For Laxman, the guard check runs before that return. A parry is the one outcome that can reach him there, and the last-stand loop, which runs after the hits, counts the parry as a rescue on the same tick. On the next tick his vitals say `up`, the last stand no longer holds, and the parry's outcome starts `deflect`.

### The evade and the dodge attack

Laxman's dodge is a dash, never a roll. `evade` drives 3.4 m in its first 0.27 s, then the stick moves him through its 0.15 s `settle`. It has iframes for those first 0.27 s and a 0.2 s cooldown. Ram's roll covers 4.2 m in 0.6 s. Laxman's is shorter and sooner, and it chains into another evade halfway through its `settle`. It tracks his target at 10 rad/s throughout, so he dashes in any direction while facing the demon, and the motion has four directions (`evade_f`, `_b`, `_l`, `_r`).

Fire from 40% of the dash on gives `evadeStrike`. That is a 200 degree turning cut of 2.4 m, on a further 2.6 m lunge that carries the dash's momentum round the demon's flank. It keeps iframes through half its active phase, which is the owner's "short window of reduced vulnerability". It joins the combo at `strike2`.

### Slide, sweep, jump and leap

- **Slide.** Dodge while sprinting slides 0.7 s on the left hip, decaying at 6 m/s², as Ram's slide does. It needs at least 4.5 m/s to start.
- **Slide sweep.** Fire during the slide gives `slideSweep`. The sword sweeps 300 degrees round him at ankle height, 2.0 m out, and knocks down. The rising uppercut from the notes waits for a later wave.
- **Jump.** Ram's jump numbers, with `strike1` open on landing.
- **Leap.** G1's leap, with Ram's numbers, under the tag `laxman.leap`. Its cancels in and out are `jump`'s, so it starts wherever `jump` can, and it takes `evade`, `slide`, `strike1` and another leap from its landing. It has no hits, so it joins no entry. Its motion is a new need in `motion-needs.json`; until M1 bakes it, it plays his `jump` clip.

### The two powers

**Special 1 is the lunge.** He springs at once toward `lungeTarget`, with no crouch. A lunge drive is fastest on its first tick (`drive` in `moves.ts`), so a crouch phase would already carry him 2 m. The drive covers up to 9 m over the dash and the cut, 0.38 s, with iframes for the 0.3 s dash and 0.3 poise throughout. A demon within 1.6 m ahead of him takes 34 and staggers. The lunge's drive ends the tick its hit lands (`until: 'hit'`), so it stops dead at the first demon in its way. Capsule collision alone did not stop it: his capsule slid off the first demon and the drive carried him on to strike the one behind. It is how a swordsman closes on an archer. It reaches an archer up to 10.5 m away, and one holding 22 m away needs a sprint first. Its cooldown is 7 s.

**Special 2 is the Lakshman Rekha.** He kneels and draws a line on the ground with the sword tip, 0.85 s in all. The line becomes a ring of light 3.5 m in radius and 3 m high, centred where his brother stands at that moment. With no brother up, it rings Laxman instead. The ring stays 8 s and does three things.

1. A hostile whose body is inside the ring, within its radius plus its capsule's radius, takes 10 damage and staggers outward at 7 m/s. That covers a demon that crosses the line and one standing inside when it forms. Each demon is struck at most once in 0.8 s. Each strike is a `Hit` from the rekha's move instance, so the frame's events show it, and the demon turns its attention to Laxman (section 4).
2. A hostile missile whose path crosses the wall below 3 m burns.
3. It lets three things through. A demon in an armour window crosses it, which covers the brute's charge. So does a red-flash attack. A lobbed missile entering through the top lands.

He takes 0.3 poise through the whole draw. The cooldown is 18 s. Ram's AI stays at least 0.8 m inside the ring while it lasts.

**Why these two.** The owner offered sweep, lunge and shield bash, "or a case for something better".

- The sweep already lives in his kit twice, as the combo's spin and as the slide sweep. A sweep power would be a third circle round him.
- A shield bash needs a shield, and the film's Laxman has none. The bash's job, stopping a demon mid-attack, belongs to the parry.
- The rekha is the protector power the notes ask for with "protective auras", and the one moment in the epic everyone knows Laxman for. It is also the one power that changes what the other brother can do. A ringed Ram can stand and shoot while Laxman fights outside the line.

### The finisher

On a broken demon within 2 m, Fire starts the finisher in two moves, so each hit is its own move instance. Resolve lets one instance strike a victim once.

1. `finisher` is 0.45 s. He steps in 0.8 m at the demon and cuts across its weapon arm. That hit is `execute`, so it strikes only his target, through its iframes. Its `Incoming` carries `sure`, so the target's act step takes it inside its iframes too. It deals no damage, and its reaction is `grab`, which holds the demon in its `grabbed` move for 0.5 to 0.6 s.
2. `finisherCut` is 0.6 s. He spins back with a flat reverse cut at the neck. That hit is also `execute`. It deals 9999, so it kills, and it knocks down.

He has iframes from the first tick until halfway through `finisherCut`'s recovery.

**Disarm or decapitation.** It is both, implied. The disarming cut flings the demon's weapon arm wide, and the killing cut passes the neck at the kill cam's slowest instant. A white-gold streak follows the blade, the demon falls through its `death` move, and its body bursts into ash and embers. Nothing is severed and no blood shows. The rakshasa models' weapons and heads are part of one skinned mesh, so a weapon that flies away or a head that comes off needs new demon art from C1. That is the owner's call, below.

**The kill cam.** When the controlled Laxman's act reports `started` for `finisher` and his `Intent.target` is the encounter's last demon, the world sends focus a `finishing` event with the finisher's instance in place of the arrow's projectile.

- The world and Laxman run at 0.35 while the camera orbits the pair.
- The `finisher` lens mode has a 2.6 m arm, no shoulder offset and a 0.62 rad vertical field of view. It pivots on the midpoint of the two chests at 1.2 m.
- The camera starts 70 degrees off the line between them, on Laxman's sword side, 10 degrees below eye level and looking up. It orbits 35 degrees at a constant real-time rate.
- When a lethal hit by the controlled brother lands on the victim, the world holds at 0.06 for 0.3 s real time and the orbit pauses. That hit is `finisherCut`'s, a new instance, since `then` starts one.
- Afterwards the camera holds 0.8 s and eases back to the follow lens over 0.5 s.

A finisher on any other demon moves no camera. The world drops to 0.1 for 0.12 s real time as the cut lands, a hit-stop.

**The last demon falls to the player.** Every major fight ends on a slow-motion camera that follows the final arrow or sword strike. A hit on the last demon that would kill it leaves it at 1 health, and its reaction becomes a stagger, unless the hit is the controlled brother's arrow or his `execute` hit. The rule covers every other hit, the AI brother's, the rekha's and the controlled Laxman's own strikes alike. A demon knocked down at 1 health can be finished once it is up again. At 1 health it is broken, so a controlled Laxman finishes it with the finisher's kill cam. A controlled Ram's arrow takes the kill cam that exists today. The AI brother never ends a fight.

### Divya Drishti and the last stand

**Divya Drishti** is the same toggle and the same meter. While Laxman is controlled, his body runs at 0.6 and the world at 0.3, so his combos, dashes and counters run twice as fast as the demons around him. That is the owner's "rapid multi-hit combos" in slow motion. Every window counts his own actor time. His 0.18 s parry window lasts 0.3 s of real time, and the demon's swing he must meet is slowed to 0.3, so the parry is far easier to time. Ram's edge stays as it is, a faster draw over a body at the world's speed. Each kit names the track that runs fast, as `Kit.fast`. Ram's is `'upper'` and Laxman's is `'body'`. The controlled brother's upper track runs at the mode's `heroUpper`, and his body at `heroUpper` when `fast` is `'body'`, else at `heroBody`. `OWNER_CALLS.upperFast` switches both edges off.

The meter fills from the controlled brother only:

| Event | Gain |
| --- | --- |
| a hit (once per move instance, however many it strikes) | 0.04 |
| a headshot | 0.10 |
| a perfect dodge | 0.15 |
| a perfect parry | 0.15 |
| a kill | 0.08 |
| a finisher's kill | 0.12 |

**His last stand.** When the controlled Laxman's health first reaches zero, he drops to one knee with the sword planted (`lastStand`). The world runs at 0.25 for 3.5 s real time, as for Ram. His upper track stays free, so his guard and block still work, and his guard runs at 0.6. Three things save him.

1. A perfect parry, by the rule under "In his last stand" above. He rises straight into `deflect`, then the counter, at 35% health.
2. A kill of the demon that downed him, by either brother. Today only his own hits count, so this is a change.
3. His own headshot. That is rare with a sword, but the rule is Ram's and stays.

When the window runs out he goes down if his brother is up, and dies if not (section 5).

### Reactions

A flinch never stops him. Laxman's `flinch` is an upper-track move with procedural motion, so it shakes his torso and cuts only his guard. It never cuts a strike, a charge or a power. Only a stagger or worse cuts his body moves. A poise break escalates a flinch to a stagger, and his poise is 100. That makes him the brawler the notes describe, who trades blows. His other reactions follow Ram's: `stagger` (0.54 s), `knockdown` then `getUp` (0.9 s, then 0.45 s), and `grabbed` (1.6 s, then a knockdown). Launches play the knockdown.

His vitals are health 130 (Ram has 100), poise 100 (Ram has 60), poise regen 50 a second after 1.0 s without a hit, and Ram's hurtboxes, since the two share a rig.

### Every move

Generated from `kit.draft.ts`. Seconds are actor time. Windows are seconds from the move's start, both ends inclusive.

| Move | Track | Phases (s) | Total s | Iframes s | Armour | Guard and hits | Drive | Cooldown s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| strike1 | body | windup 0.1, active 0.1, recover 0.24 | 0.44 |  |  | arc 2.1 m, 120°, 0.4-1.9 m high; 18 dmg, 24 poise, flinch, push 1.5 (live 0.1-0.2 s) | lunge 1 m (steer) |  |
| strike2 | body | windup 0.1, active 0.1, recover 0.26 | 0.46 |  |  | arc 2.2 m, 140°, 0.4-1.9 m high; 20 dmg, 26 poise, flinch, push 2 (live 0.1-0.2 s) | lunge 1.4 m (steer) |  |
| strike3 | body | windup 0.12, active 0.22, recover 0.26 | 0.6 |  | 0.12-0.34 x0.5 | arc 2.4 m, 360°, 0.4-1.7 m high; 16 dmg, 34 poise, stagger, push 3.5 (live 0.16-0.34 s) | lunge 1.2 m (steer) |  |
| strike4 | body | windup 0.16, active 0.1, recover 0.38 | 0.64 |  |  | arc 2.3 m, 100°, 0.2-2.3 m high; 30 dmg, 60 poise, knockdown, push 5 (live 0.16-0.26 s) | lunge 1 m (steer) |  |
| charge | body | gather 0.3, build 0.5, full 0 | 0.8 |  | 0.3-0.8 x0.5 |  | stick, 1 m/s |  |
| heavy | body | windup 0.12, active 0.1, recover 0.4 | 0.62 |  |  | line 3.2 x 1 m, 0-2.2 m high; 38 dmg, 70 poise, stagger, push 4 (live 0.12-0.22 s) | lunge 0.6 m (steer) |  |
| heavyFull | body | windup 0.1, active 0.12, recover 0.46 | 0.68 |  | 0-0.22 x0.3 | line 4.4 x 1.2 m, 0-2.2 m high; 70 dmg, 150 poise, knockdown, push 6 (live 0.1-0.22 s) | lunge 0.6 m (steer) |  |
| guard | upper | parry 0.2, hold 0, lower 0.1 | 0.3 |  |  | guard 0-0.2, parry 0-0.18 |  | 0.35 |
| block | upper | raise 0.08, hold 0, lower 0.1 | 0.18 |  |  | guard 0-0.08 |  |  |
| guardHit | body | jolt 0.24 | 0.24 |  |  | guard 0-0.24 | rooted |  |
| guardBreak | body | reel 0.3, recover 0.45 | 0.75 |  |  |  | rooted |  |
| deflect | body | deflect 0.12, open 0.22 | 0.34 | 0-0.34 |  |  | rooted |  |
| riposte | body | windup 0.06, active 0.08, recover 0.24 | 0.38 | 0-0.14 |  | line 2 x 0.8 m, 0.6-1.9 m high; 55 dmg, 90 poise, knockdown, push 4 (live 0.06-0.14 s) | lunge 0.6 m (target) |  |
| evade | body | go 0.05, dash 0.22, settle 0.15 | 0.42 | 0-0.27 |  |  | lunge 3.4 m (stick) | 0.2 |
| evadeStrike | body | windup 0.06, active 0.12, recover 0.26 | 0.44 | 0-0.12 |  | arc 2.4 m, 200°, 0.3-1.9 m high; 24 dmg, 36 poise, stagger, push 3 (live 0.06-0.18 s) | lunge 2.6 m (steer) |  |
| slide | body | drop 0.1, slide 0.7, rise 0.2 | 1 |  |  |  | slide, friction 6 |  |
| slideSweep | body | windup 0.06, active 0.16, recover 0.3 | 0.52 |  |  | arc 2 m, 300°, 0-0.6 m high; 14 dmg, 40 poise, knockdown, push 2 (live 0.06-0.22 s) | slide, friction 10 |  |
| jump | body | up 0.35, fall 0.4, land 0.1 | 0.85 |  |  |  | jump 4.5 m/s |  |
| leap | body | up 0.36, fall 0.36, land 0.12 | 0.84 |  |  |  | jump 8.9 m/s, carry 5.6 m/s |  |
| lunge | body | dash 0.3, cut 0.08, recover 0.4 | 0.78 | 0-0.3 | 0-0.78 x0.3 | line 1.6 x 1.2 m, 0.3-1.9 m high; 34 dmg, 70 poise, stagger, push 5 (live 0-0.38 s) | lunge 9 m (target), until it lands | 7 |
| rekha | body | draw 0.45, seal 0.15, recover 0.25 | 0.85 |  | 0-0.85 x0.3 | ward ring 3.5 m round his brother, 3 m high, 8 s; 10 dmg, 60 poise, stagger, push 7 (live 0.45-0.45 s) | rooted | 18 |
| finisher | body | close 0.15, disarm 0.3 | 0.45 | 0-0.45 |  | line 2.2 x 0.8 m, 0.5-1.9 m high; 0 dmg, 0 poise, grab, push 0, execute (live 0.15-0.15 s) | lunge 0.8 m (target) |  |
| finisherCut | body | cut 0.1, recover 0.5 | 0.6 | 0-0.35 |  | line 2.2 x 0.8 m, 0.5-1.9 m high; 9999 dmg, 999 poise, knockdown, push 3, execute (live 0.05-0.05 s) | rooted |  |
| flinch | upper | jolt 0.1, settle 0.14 | 0.24 |  |  |  |  |  |
| stagger | body | hit 0.18, recover 0.36 | 0.54 |  |  |  | rooted |  |
| knockdown | body | fall 0.45, ground 0.45 | 0.9 |  |  |  | rooted |  |
| getUp | body | rise 0.45 | 0.45 |  |  |  |  |  |
| grabbed | body | held 1.2, thrown 0.4 | 1.6 |  |  |  |  |  |
| lastStand | body | down 0.3, hold 0 | 0.3 |  |  |  | rooted |  |
| downed | body | fall 0.6, hold 0 | 0.6 |  |  |  | rooted |  |
| death | body | fall 1.2, dead 0 | 1.2 |  |  |  | rooted |  |

### The cancel table

Rows are the running move. Each cell gives what may cut it, from which phase and share. "any" is the whole move, and "free" is where a pushed stick alone returns him to locomotion. A body move that claims the upper track cuts the guard when it starts. That is how Fire out of a held block starts `strike1` with no cell of its own. X2's cancel test reads this table from this page and runs every cell, as `test/p1/cancels.test.ts` does for Ram's.

| From | Into, with the window | Free |
| --- | --- | --- |
| locomotion | strike1 any, evade any, slide sprinting, jump any, leap any, guard any, block any, lunge any, rekha any, finisher any | - |
| strike1 | strike2 recover 0.25, charge recover 0, evade recover 0, guard recover 0.3, block recover 0.3, lunge recover 0, rekha recover 0.3, finisher recover 0, jump recover 0.5, leap recover 0.5 | recover 0.6 |
| strike2 | strike3 recover 0.25, charge recover 0, evade recover 0, guard recover 0.3, block recover 0.3, lunge recover 0, rekha recover 0.3, finisher recover 0, jump recover 0.5, leap recover 0.5 | recover 0.6 |
| strike3 | strike4 recover 0.25, charge recover 0, evade recover 0, guard recover 0.3, block recover 0.3, lunge recover 0, rekha recover 0.3, finisher recover 0 | recover 0.6 |
| strike4 | strike1 recover 0.5, evade recover 0.2, guard recover 0.4, block recover 0.4, lunge recover 0.2, rekha recover 0.4, finisher recover 0 | recover 0.7 |
| charge | heavy gather 0 to build 1, heavyFull full 0, evade any, guard any, block any |  |
| heavy | evade recover 0.3, guard recover 0.5, block recover 0.5, strike1 recover 0.6, lunge recover 0.3, finisher recover 0 | recover 0.7 |
| heavyFull | evade recover 0.3, guard recover 0.5, block recover 0.5, strike1 recover 0.6, lunge recover 0.3, finisher recover 0 | recover 0.75 |
| guard | none |  |
| block | none |  |
| guardHit | block jolt 0.6, evade jolt 0.4, strike1 jolt 0.7 | jolt 0.8 |
| guardBreak | evade recover 0.4 | recover 0.8 |
| deflect | riposte any, evade any, lunge any, finisher any, strike1 open 0.3 | open 0.6 |
| riposte | strike2 recover 0.25, evade recover 0, guard recover 0.3, block recover 0.3, lunge recover 0, finisher recover 0 | recover 0.5 |
| evade | evadeStrike dash 0.4, lunge dash 0.5, strike1 settle 0, guard settle 0, block settle 0, evade settle 0.5, jump settle 0, leap settle 0 | settle 0.5 |
| evadeStrike | strike2 recover 0.25, evade recover 0.3, guard recover 0.4, block recover 0.4, lunge recover 0, finisher recover 0 | recover 0.6 |
| slide | slideSweep slide 0, evade any, jump any, leap any | rise 0 |
| slideSweep | evade recover 0.3, strike1 recover 0.5 | recover 0.6 |
| jump | evade land 0, slide land 0, strike1 land 0 | land 0 |
| leap | evade land 0, slide land 0, strike1 land 0, leap land 0 | land 0 |
| lunge | strike2 recover 0.2, evade recover 0.2, guard recover 0.4, block recover 0.4, finisher recover 0 | recover 0.6 |
| rekha | evade recover 0.3, guard recover 0.3, block recover 0.3 | recover 0.6 |
| finisher | none; then finisherCut |  |
| finisherCut | evade recover 0.4, guard recover 0.6, block recover 0.6, strike1 recover 0.6 | recover 0.7 |
| flinch | guard settle 0, block settle 0 |  |
| stagger | evade recover 0.3, guard recover 0.5, block recover 0.5 | recover 0.7 |
| knockdown | evade ground 0.5; then getUp |  |
| getUp | evade rise 0.4, guard rise 0.6, block rise 0.6 | rise 0.8 |
| grabbed | none; then knockdown |  |
| lastStand | guard any, block any; then getUp |  |
| downed | none; then getUp |  |
| death | none |  |

## 2. What the seam gains

These are contract changes. X2 makes each one its own `Contract:` commit before anything relies on it, and records it under an X2 heading in DESIGN_COMBAT's "Implementation reconciliation". `kit.draft.ts` declares the move-level ones locally, and they compile against the seam as it is (`npx tsc -p docs/laxman`).

**`moves.ts` (P1's).**

- `MoveDef.guard?: Guard`, with `Guard` as in the draft. It holds a window, a full arc, a damage chip, a poise share, and an optional parry window.
- `Kit.guarded?: { block: M; parry: M; broken: M }` names the moves a guarded hit starts. `Kit.down?: M` names the move vitals force while an actor is down. `Kit.fast?: 'upper' | 'body'` names the track that runs fast in slow motion (section 6).
- `ActOut.guard: (Guard & { parry: boolean }) | null` is this tick's guard, from the running move on either track, the same way `invulnerable` and `armour` are.
- `ActCtx` gains `guarded: readonly { kind: 'block' | 'parry' | 'broken'; dir: Vec3; push: number }[]`, the outcomes resolve logged for this actor last tick, delivered beside `incoming`. `stepAct` takes them in its step 3 with the incoming reactions, by section 1's order for two outcomes on one tick, and starts `kit.guarded[kind]` as a body move that cuts both tracks. A block or a break also pushes, at the given push. A parry pushes nothing.
- `Incoming` gains `sure?: true`, set on an `execute` hit's reaction. `stepAct` takes a sure incoming inside the body move's iframes, where today it logs `dodged` and drops it (`moves.ts:303`).
- The lunge `Drive` gains `dir: 'steer'`. That is the stick if pushed, else toward `ctx.target`, else the facing. It is one more case in `dirFor`.
- The `forced` start (`moves.ts:292`), `forcedHold` and `holdsBody` treat `kit.down` as they treat `kit.lastStand`. Vitals in `down` start it, it holds while they say `down`, and it goes to its `then` once they say `up`.
- `checkKit` checks `guard.window` and `guard.parry` like any window. `check.ts` already does this for the draft.

**`resolve.ts` (P1's).**

- `HitShape` gains `ward`, as in the draft. A ward hit spawns a `Ward` on its window's first tick, as a missile spawns a projectile. `Ward` is `{ id, owner: ActorId, faction, ref: MoveRef, hit: HitSpec, at: Vec2, radius, height, until: Seconds, struck: ReadonlyMap<ActorId, Seconds> }`, with `struck` the world time each hostile was last struck. `ResolveIn`, `ResolveOut` and `WorldState` gain `wards`, and resolve is its one writer. Each tick, resolve strikes hostiles inside a ward and burns hostile missiles whose step crosses its circle from outside to inside below its height, by section 1's three rules. A ward ends at `until`, its spawn time plus `life` in world time.
- The new `ward` kind breaks three exhaustive switches over `HitShape`: `reachOf` and `shapeKey` in `foe.ts`, and the switch in `render/encounter.ts` that draws an attack's ground marking. `rootTouch`'s parameter type excludes it as it excludes `blade` and `missile`. Each gets a `ward` case.
- `HitSpec.execute?: true` makes a hit test only `intent.target`'s hurtboxes and ignore that target's iframes.
- In `land`, before damage, the guard applies with `guardClassOf(telegraph, hit)`. The attacker's move gives the telegraph, and for a projectile its `ref.move` does. Inside the arc, a parry turns into a synthetic `Hit` from the guard's instance to the attacker. That hit is a stagger with 0 damage, 60 poise and a 2.5 m/s push, and it lands through the attacker's armour and iframes. A blocked hit lands with the chip, and a blocked projectile stops as on a wall. The arc test compares the victim's facing with the direction back toward the source.
- `Hit` gains `guarded?: 'block' | 'broken'`. `ResolveOut` gains `parries: readonly { by: MoveRef; to: ActorId }[]`, which feeds the meter, the parry slow motion and the last stand's rescue.
- `ResolveIn` gains `controlled: ActorId`, the brother the player plays. `ResolveIn.actors` gains `shielded: boolean`, true for the brother inside his swap iframes. A hit on a shielded actor is dropped with nothing logged. It is not a dodge, so it fills no meter.
- The last-demon rule (section 1), the AI damage scales (section 4), and the down state and revive (section 5) all live in `land` and the last-stand loop.
- `finishing` counts only the controlled brother's projectiles. Today any hostile projectile counts, so an AI Ram's arrow would start the kill cam.

**`actor.ts` (the coordinator's).**

- `Brain` gains `{ kind: 'ally'; decide(ctx: AllyBrainCtx): Intent<M> }`. `ActorSpec` gains `ally?: Extract<Brain<M>, { kind: 'ally' }>`, the brain that plays a hero when the player plays his brother.
- `FoeView` is what the brothers' brains see of each demon. The world builds it once a tick from its own tables, as Ram's aim targets come from `aimTargets` and not from perception. Its fields are `id`, `pos`, `vel`, `facing`, `melee`, `ranged`, `health` (a share of the maximum), `broken`, `last`, and `attack`. `attack` is `{ move, target, liveIn, guard: GuardClass, reach } | null`, where `liveIn` is the world seconds until its next hit goes live.
- `HeroBrainCtx` gains `foes: readonly FoeView[]` and `parried: ActorId | null`. `AllyBrainCtx extends BrainCtx` with `brother: { id, body, vitals, act }` (always the controlled brother), `foes`, `wards`, `parried`, `seed`, and `since`, the real seconds since this brain took over.
- `Orders` gains `target: ActorId | null`, written by the director (section 4).
- `VitalState` gains `{ kind: 'down'; at: Seconds; revive: number }`, where `revive` runs from 0 to 1.

**`world.ts` (P1's).**

- `WorldSetup.hero` becomes `heroes: readonly [ActorSpec, ...ActorSpec[]]`. The first entry is controlled at the start.
- `WorldState` and `WorldFrame` keep `hero` and redefine it as the controlled id, so the renderer, the hook and the shell keep compiling. `WorldState` gains `swap: { at: Seconds; from: Vec3 } | null`, the real time and the camera pivot of the last swap.
- `Hud.label` becomes a union keyed by `hero: 'ram' | 'laxman'` (section 3). `Hud` gains `brother: { hero; health; maxHealth; state: 'up' | 'down'; revive: number } | null`.
- `StageDef.hero` becomes `heroes`, an ordered list of hero imports.

**`time.ts`, `lens.ts` and `squad.ts`.**

- `FocusMode` gains `parry` and `swap`, both `{ until }`, and `hitstop`. The kill cam's `projectile` becomes `by: { projectile: number } | { instance: number }`.
- `LENS` gains the `finisher` mode and the swap glide.
- `DirectIn.hero` becomes `heroes: readonly { id; pos: Vec2; controlled: boolean; up: boolean; ward: { at: Vec2; radius: number } | null }[]`, with `ward` the rekha around that brother. `DirectIn` gains `struck: readonly { by: ActorId; to: ActorId }[]`, this tick's hits, parries and ward strikes. `Lease` gains `target`, and `settleLeases` caps leases per kind and target.
- The swap verb is a new row in `COMBAT_BUTTONS`. It reaches `src/sim/input.ts`, `src/shell/layout.ts`, and `src/shell/view.ts`, whose `Record<CombatButton, …>` names and `crouch` label G1 will already have changed.

## 3. The swap

**The button.** Swap takes the Crouch slot G1 frees, at the bottom-left corner of the safe area, 270 px in and 52 px up, at size `medium` (56 px). The left thumb leaves the floating stick for a beat to press it, and the stick reappears wherever the thumb lands next. The right thumb never leaves Fire, Aim and Dodge, which a fight needs every moment. A swap is a choice, as Crouch was, not a reflex. Its face shows the other brother's emblem (a bow for Ram, a sword for Laxman) inside a ring that is his health. The cooldown is a dark wedge over the face. At size `medium` its centre is 143 px from the stick's resting centre, a 55 px gap between the two circles. X2 reruns `test/layout.test.ts`'s grid, which L1's rule covers.

```ts
swap: { verb: 'swap', keys: ['KeyQ', 'Tab'], pad: [2], slot: { corner: 'bottomLeft', x: 270, y: 52, size: 'medium' } },
```

**What a press does.** The world reads `swap` from the input at the start of the decide step, before any brain runs, so the press tick's other presses already go to the new brother.

- **Cooldown.** 2.0 s of real time from the last swap. A press inside it is ignored, and the button shakes.
- **When it is refused.** The brother is not up. The controlled brother is in his last stand. The kill cam runs. There is only one hero on the stage, and then the button is hidden.
- **Iframes.** The incoming brother is shielded for 0.3 s of world time (section 2's `shielded`). The outgoing brother gets none.
- **Slow motion.** From real time only, the world runs at 0.5 for 0.3 s real time, with no meter cost, so the player finds the new brother. Divya Drishti, already slower, keeps running and takes the new brother's fast track.

**The camera.** The view's yaw and pitch carry over, so the world does not turn on screen and the stick still means the same compass direction. The spring arm's pivot glides from the old brother to the new one over 0.35 s real time, on a smoothstep. If the brothers are more than 20 m apart, or a ray between their chests hits a static, the pivot cuts instead. The cut is a 0.08 s fade out to white-gold, the cut itself, and a 0.12 s fade in. The lens mode resets to follow, and the incoming brother's brain starts with no view of its own, so the follow camera may recentre.

**An attack in progress.** No move is cut by the swap.

- The outgoing brother's running moves play out under his AI brain. For 0.3 s after the swap that brain asks for no new move, and it lets a held guard or draw drop.
- The incoming brother keeps whatever move his AI had running. The player's presses wait in the 150 ms buffer for that move's next window, as any press does.
- A held Aim carries over, as a block for Laxman or a draw for Ram, because a held guard or draw is never a risk. A held Fire does not. An attack needs a fresh press after a swap, so a thumb resting on Fire cannot start a charge or a release by accident.
- The incoming brain resets its own state: the stick basis, the latched yaw, the target and the press timers. Each hero brain gains `reset()`.
- An arrow already in flight flies on, still owned by its archer.

**The controls relabel.** The HUD draws each button's label from `Hud.label`, keyed by the controlled hero.

| Button | Ram | Laxman |
| --- | --- | --- |
| Fire | Fire, Quick draw, Staff | Strike, Counter, Finish |
| Aim | Aim | Block, with a gold glint while the parry is ready |
| Dodge | Roll, Dive, Slide | Evade, Slide |
| Jump | Jump, Leap | Jump, Leap |
| Special 1 | hidden | Lunge, with its 7 s cooldown |
| Special 2 | hidden | Rekha, with its 18 s cooldown |
| Divya Drishti | Divya Drishti | Divya Drishti |
| Swap | Laxman's sword emblem | Ram's bow emblem |

The crosshair shows only while Ram is controlled. Laxman shows the ring under his target.

## 4. Both brothers as AI

The brother you are not playing runs his `ally` brain. Both ally brains are pure and read `AllyBrainCtx`. They return an ordinary `Intent`, so his moves, cooldowns and cancel windows are the same ones the player uses. They choose their target and their goal on a 0.25 s beat and keep both between beats, so they never dither tick by tick. Their defence runs every tick, because the parry needs it. Every chance is `chance(seed, actor, instance, salt)`, a hash to 0 to 1, so a replay is deterministic.

**Ram's AI shoots the nearest demon and keeps his distance.**

| Rule | Number |
| --- | --- |
| Distance from the nearest demon | holds 9 to 15 m. Nearer than 9 m, he backs away at his walk while he shoots. Nearer than 6 m, he rolls away, cooldown allowing, and runs back to the band |
| Distance from Laxman | at most 16 m; beyond it, he runs back |
| His target | the nearest demon with a clear ray from his chest to its chest; it scores 4 m nearer if it is attacking Laxman, and 2 m nearer if it was his last target |
| His shot | `draw`, a 0.3 s hold at full draw, `release`; about 1.1 s a shot |
| Close in | a demon within 6 m while a ray 2 m straight back from his chest meets a static: `quickDraw`. A demon within 2.2 m: `staff` |
| Dodging | an attack aimed at him goes live within 0.3 s, with him inside its reach plus 0.5 m. He rolls across it, with chance 0.7 |
| In the rekha | he stays at least 0.8 m inside the line until it ends |
| Never | Divya Drishti, the dive, the swap |

**Laxman's AI protects.** He intercepts melee demons heading for Ram, takes their attention, and parries.

| Rule | Number |
| --- | --- |
| Where he stands | 2.5 to 4.5 m from Ram, on the side of the nearest demon; never more than 10 m from Ram |
| Intercept | a melee-capable demon within 8 m of Ram has orders that target Ram. He runs to 1.4 m from it on its line to Ram, then fights it. The demon soonest to reach Ram goes first |
| Otherwise | the demon targeting Laxman within 4 m, else the demon nearest Ram within 10 m |
| His strikes | `strike1` to `strike3`, then a 0.35 s pause; `strike4` closes every second chain; `heavy` with a 0.3 s charge on a brute in its recovery |
| Parry | checked every tick. An attack of class `parry` aimed at him rolls its chance once, on the tick he first sees it. With chance 0.6 he presses Aim on the first tick its `liveIn` is at most 0.16 s, so it lands inside his 0.18 s parry window. Otherwise he presses at 0.4 s, so the parry window has passed and the hit is blocked. He holds Aim until the attack's last hit window ends, plus 0.1 s |
| The others | for an attack of class `block` or `none` aimed at him, he evades across it, with chance 0.75 |
| After a parry | `riposte` at once |
| Rekha | two or more melee demons within 6 m of Ram, and the rekha ready |
| Lunge | a ranged demon attacking Ram, 5 to 9 m from him, with no melee demon within 6 m of Ram |
| Finisher | any broken demon within 2 m but the last |
| Never | Divya Drishti, the swap |
| After a swap | for 0.3 s (`since`), he asks for no new move and lets a held guard drop |

**The AI brother is weaker than the player.** An AI Ram deals 0.7 of his damage and an AI Laxman 0.8, so the player stays the one who wins the fight. Either AI brother takes 0.5 of the damage dealt to him, so the player is not reviving him every wave. Both scales are one table, `BROTHERS` in `combat/brothers.ts`, and resolve applies them to the brother who is not `controlled`.

**How demons choose a brother.** The squad director already writes roles and tokens. It now writes each demon's target too, as `Orders.target`. One writer then owns who attacks whom, and the brothers' brains and the demons' brains only read it.

- **Melee pressure.** Each beat (0.75 s), for each pair of a melee-capable demon and a brother who is up, the cost is the flat distance in metres. Aggro toward that brother takes 6 off. Being the demon's current target takes 2 off. The brother standing inside a rekha the demon is outside adds 8. Pairs are assigned cheapest first, at most two melee demons to each brother. A melee demon left over holds at the outer edge of its spacing band from its nearest brother and circles.
- **Ranged.** A ranged demon targets the brother it has aggro toward, else the controlled brother. That keeps arrows coming at the player.
- **Tokens.** The caps are per brother. The controlled brother takes 2 melee and 2 ranged tokens, as the one hero does today. The AI brother takes 2 melee and 1 ranged. Leases carry their target. A demon running a token move keeps its target until the move ends, so no windup turns from one brother to the other.
- **Aggro.** A demon that a brother strikes or parries, or that his rekha repels, holds aggro toward him for 4 s. The director keeps it in its own `SquadState` from `DirectIn.struck`. Hitting a demon is how Laxman takes its attention.
- **Down brothers.** A brother who is down is no one's target. A brother in his last stand stays a target, so the demon that downed him comes to finish him, and he can parry it.
- **One hero.** With one hero the director behaves as it does today, and F1's existing gates must still pass.

`decideFoe` reads `orders.target` and finds that hostile in its percept, and falls back to `percept.hostiles[0]` when the target is unset or unknown. Perception needs no change, because it already lists every `ayodhya` actor it sees. The brothers' brains read `FoeView`, not perception, so they need no percept.

## 5. Health, down and death

Each brother has his own health. One shared pool would lose what makes Laxman the protector, which is that Ram can be hurt while Laxman holds the line. The meter is shared, because one player fills it.

| What happens | When | Then |
| --- | --- | --- |
| last stand | the controlled brother's health reaches zero and `OWNER_CALLS.lastStand` allows it; `lastStandUsed` is kept per brother | 3.5 s real time at 0.25; saved at 35% health (section 1), or down when it runs out |
| down | the AI brother's health reaches zero, the controlled brother's does with no last stand allowed, or a last stand runs out, in each case while the other brother is up | `downed` holds; demons ignore him; control moves to the brother who is up, if it was not his already; the swap is refused |
| revive | the brother who is up stands within 1.6 m of him, with no body move running and at most 2.0 m/s, for 2.5 s of world time | up at 40% health and full poise, through `getUp`; walking away drains the progress at 0.5 a second |
| revive at a wave | the encounter clears a wave | every downed brother gets up at 40% health |
| death | health reaches zero, or a last stand runs out, with the other brother already down | 2.5 s later both brothers respawn at the checkpoint at full health, and the encounter rewinds, as it does today |

The HUD shows the controlled brother's health in the main bar and his brother's in a smaller bar under it. A downed brother's bar turns red and shows the revive's progress as an arc. A marker floats over his body, or points to him from the screen's edge.

The respawn places the controlled brother at the checkpoint and his brother 1.4 m to his left and 0.8 m behind him. An encounter's `enter` trigger fires for either brother who is up, and a spawn with no yaw faces the nearer brother.

Down and revive keep the epic's own beat. Laxman falls to Indrajit's shakti and Ram stands over him.

## 6. Time scale with two brothers

Only the controlled brother gets a hero scale. The AI brother always runs at the world's scale, and only the controlled brother's events start a slow mode. `dtOf(id, track)` keys on `controlled` instead of the one hero and applies section 1's `Kit.fast` rule. The table follows from that one rule. In a last stand Laxman's body runs at 0.6, which changes nothing while he kneels, rooted.

| Mode | World | Ram's body | Ram's upper | Laxman's body | Laxman's upper | Starts on | Length (real) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| real | 1 | 1 | 1 | 1 | 1 | | |
| Divya Drishti | 0.3 | 0.3 | 0.6 | 0.6 | 0.6 | a tap; ends on a tap or an empty meter | |
| dive (Ram) | 0.45 | 0.45 | 0.9 | | | the shoot-dodge | 0.7 s |
| parry | 0.3 | | | 0.6 | 0.6 | the controlled Laxman's perfect parry, from real time | 0.5 s |
| swap | 0.5 | 0.5 | 0.5 | 0.5 | 0.5 | a swap, from real time | 0.3 s |
| hit-stop | 0.1 | 0.1 | 0.1 | 0.1 | 0.1 | a finisher's cut on any demon but the last | 0.12 s |
| last stand | 0.25 | 0.25 | 0.6 | 0.6, rooted | 0.6 | the controlled brother's health at zero | 3.5 s |
| kill cam, arrow | 0.12 | 0.12 | 0.12 | | | the controlled Ram's lethal arrow on the last demon | flight, then 0.6 s |
| kill cam, finisher | 0.35, holding at 0.06 for 0.3 s at the cut | | | 0.35 | 0.35 | the controlled Laxman's finisher on the last demon | the moves, then 0.8 s |

The finisher's kill cam is a row of its own in `FOCUS`, `killcamMelee: { world: 0.35, heroBody: 0.35, heroUpper: 0.35, hold: { world: 0.06, real: 0.3 }, after: 0.8 }`, beside today's `killcam`.

Ranks follow `time.ts` today. The kill cam is 3, the last stand 2, and Divya Drishti, the dive, the parry, the swap and the hit-stop are all 1. A rank-1 mode starts only from real time, except that Divya Drishti may start over any of them.

## 7. Motion needs

Every move's key poses are in `kit.draft.ts`, in F1's vocabulary, at (phase, share of the phase). `check.ts --write` turns them into `docs/laxman/motion-needs.json`, with each key's time in seconds, which is what M1's pipeline reads. It gives each move's tag, clip name, describe line, fallback, track, directional variants and phases. The check refuses a baked move with a phase that has no key, and a fallback that names neither one of his clips nor one of his moves.

**The coordinates.** Keys use the film rig's numbers, as F1's rows and `bake/motion/ram.py` do. Positions are film units (1 unit is 0.113 m on Laxman, `metresPerFilmUnit`), in his root frame, with x to his left, y up from the floor and z forward. `pelr`, `cher` and `hedr` are (yaw, pitch, roll) in degrees. `rh` and `lh` are the hands, `lf` and `rf` the feet. The named poses are the film's: `R_SWORD(t)` (Ravana's sword blow, 0 wound up over the shoulder, 0.45 the blow, 1 the follow-through), `STRUCK`, `KNEEL`, `K_FALL`, `K_DOWN`, `cast.evade`, and Ram's authored `SLIDE`, `JUMP_AIR` and `LAND`.

**LX_STANCE, his combat body.** It starts from his film idle, which already holds the sword low and forward. From there:

- the pelvis sits 0.5 units (6 cm) lower and 0.4 units further forward, pitched forward 14 degrees;
- the chest is pitched 22 degrees and yawed 10 degrees to his right, so the left shoulder leads;
- the head is pitched back up 12 degrees, so the eyes stay level;
- the sword hand is forward at the waist, at `rh` (-2.4, 8.6, 3.6), with the blade angled up and forward;
- the left hand is open, low in front, at `lh` (2.2, 9.8, 2.8);
- the feet are staggered, left foot forward, at `lf` (1.2, 0.75, 1.8) and `rf` (-1.3, 0.75, -1.4).

Every strafe carries LX_STANCE along its velocity, the way `crouch_<d>` carries `CROUCH`. The owner's "forward-leaning and aggressive" then shows on every leg the guard and the aim layer run over.

**His locomotion against Ram's.** Ram's figures are DESIGN_MOTION's measured means. Laxman's are targets, and X2's gate measures them the same way.

| Measure | Ram | Laxman |
| --- | --- | --- |
| run, spine lean | 12.5° | at least 17°, from `lau.poses.run(stride 4.6, lift 2.8, lean 23)` |
| run, chest pitch | 17.4° | at least 23° |
| sprint | the film's, lean 26 | lean 30, the sword hand pumping low at the hip |
| walk, spine lean | 2.3° | at least 7°, the film walk with the pelvis pitched 6° more |
| strafe run, chest pitch | 15.5° | at least 21° (LX_STANCE) |
| hands while strafing | hang 1.5 cm above the hips | the sword hand held forward at the waist (LX_STANCE) |
| walk, run, sprint speed | 1.7, 5.6, 7.8 m/s | 1.8, 5.9, 8.2 m/s (`Kit.locomotion`) |
| speed halflives | accelerate 0.07 s, brake 0.05 s | accelerate 0.05 s, brake 0.06 s, so he gets going sooner and carries his momentum further |
| facing halflife, still and running | 0.05, 0.05 s | 0.04, 0.06 s |

**Which of his clips are reused.** He has fifteen today.

| Clip | Use |
| --- | --- |
| `idle` | kept, since it already holds the sword low and forward, and LX_STANCE starts from it |
| `hurt` | kept as the source of `stagger_f` and `stagger_b`'s snap |
| `fall` | kept as the source of `knockdown`, `downed` and `death` |
| `kneel` | kept as the source of `lastStand`'s hold and `rekha`'s draw |
| `dash` | kept as the source of `evade_f` |
| `slash`, `backslash`, `spin` | their `R_SWORD` poses seed `strike1`, `strike2` and `strike3`; dropped once those are baked |
| `walk`, `run`, `sprint` | rebaked with his own lean, stride and arms (above), since today they are Ram's |
| `run_start`, `run_stop`, `turn_l`, `turn_r` | regenerated from the new run and LX_STANCE |

Until the bake lands, his fifteen clips play as fallbacks. Each move's `fallback` names one of his clips or `procedural`, and `check.ts` refuses anything else, because `source-clips.ts` does not follow a fallback through another move. So X2's gameplay never waits for motion. The look does wait, since a strike played on `slash` has no phase events and plays by share.

**What the bake makes.** The bake makes 45 move clips, listed in `motion-needs.json`. They are four strikes in four directions, the evade in four, the stagger in two, and 23 single clips. It also makes 16 strafes (`strafe_walk_<d>` and `strafe_run_<d>` in eight directions, carrying LX_STANCE), 3 rebaked gaits, and 4 regenerated transitions. That is 68 clips to make, 73 in his final set. `flinch` has no clip. It is procedural by design, so it never takes the sword arm away from a strike.

**How the bake makes them.** It follows DESIGN_MOTION's rule, which is that anything faster than 0.6 s is authored on the film's rig, and MotionBricks makes everything slower.

1. Copy `bake/motion/ram.py` as `bake/motion/laxman.py` for the locomotion, reactions, last stand and get-up.
2. Write the strikes, the heavy, the guard set, the powers and the finisher as rows in `bake/motion/rows_laxman.py`, read by `attacks.py`. Every key in the draft becomes a `Key` at its (phase, u), with the root's travel set to the move's drive distance.
3. `attacks.py`'s `Attack` knows only F1's three phases (`windup`, `active` and `recover`). Generalise it to a move's own phase list before writing the rows.
4. The sidecar's events name each phase start, as Ram's do.

MotionBricks runs on the CPU (85 ms a generation), so the bake needs no GPU.

## 8. Build sequence for X2

X2 starts when this design and A1 have landed. G1 and A1 change `squad.ts`, `foe-brain.ts`, `hero-brain.ts` and the controls, so X2 re-reads those files and section 2's line numbers at that main before step 1. Each step ends in its check, and a step starts only when the one before it is green. Every step's gate is `npm run check` and `npx vitest run`, plus its own tests below.

**Ownership.** X2 owns P1's, F1's and M1's files for its run. That extends G1's precedent with M1's, which X2 needs for `bake/motion/attacks.py` and `test/seam.test.ts`. X2 runs `node tools/owners.mjs P1,F1,M1,X2 main` before handing back. The coordinator does four things.

- It adds the rows below to `tools/owners.json`, each before the broader glob that would match first. The two doc rows replace X1's.
- It merges X2's `Contract:` commits to its own `actor.ts`, and to `index.html` if the HUD needs a new node.
- It hands `docs/DESIGN_LAXMAN.md` and `docs/laxman/**` to X2.
- It records that X2 changes `attacks.py`, which every demon's bake reads. X2 reruns `foe_check.py` for all four soldiers and expects their clips byte-identical.

```json
{"glob": "src/heroes/laxman*.ts", "owner": "X2"},
{"glob": "src/sim/combat/brothers.ts", "owner": "X2"},
{"glob": "src/sim/combat/hero-laxman.ts", "owner": "X2"},
{"glob": "src/sim/combat/ally-*.ts", "owner": "X2"},
{"glob": "bake/motion/laxman*.py", "owner": "X2"},
{"glob": "bake/motion/rows_laxman.py", "owner": "X2"},
{"glob": "public/chars/laxman.*", "owner": "X2"},
{"glob": "assets/chars/laxman.*", "owner": "X2"},
{"glob": "docs/laxman/**", "owner": "X2"},
{"glob": "docs/DESIGN_LAXMAN.md", "owner": "X2"},
{"glob": "test/x2/**", "owner": "X2"},
{"glob": ".audit/x2.tsv", "owner": "X2"}
```

**The tables become the spec.** Once step 2 moves the kit into `src/heroes/laxman-combat.ts`, this page's generated tables stop being generated. X2 deletes the `gen:` markers and `check.ts`'s page writer in that step. From then on the cancel table is the spec, and `test/x2/cancels.test.ts` runs every cell against the real kit through `stepAct`, as `test/p1/cancels.test.ts` does for Ram's. When X2 tunes a window, it edits the kit and this page's cell by hand in one commit and records the change under an X2 heading in DESIGN_COMBAT's "Implementation reconciliation".

1. **The seam.** Add section 2's types and stubs, with every new system body a stub that throws `not implemented: X2`. A stub ally brain returns a still intent, so a second hero can stand in the world before step 6.
   - Files. `actor.ts`, `moves.ts`, `resolve.ts`, `world.ts`, `time.ts`, `squad.ts`, `lens.ts`, `controls.ts`, `src/sim/stage.ts`, `foe.ts` (the `ward` cases), `render/encounter.ts` (the `ward` case), `src/sim/input.ts`, `src/shell/layout.ts`, `src/shell/view.ts`. Migrate `WorldSetup.hero` to `heroes` and `StageDef.hero` to `heroes` in one wave, in `game.ts`, `main.ts`, every stage, `test/hero-fixture.ts`, and the fixtures in `test/p1/` and `test/f1/`.
   - Gate. Every existing test passes, with only those fixtures migrated, and the game plays exactly as before with one hero.
2. **Laxman's kit and his file.** Move `kit.draft.ts` to `src/heroes/laxman-combat.ts` on the real seam, and add `src/heroes/laxman.ts` (`defineHero({ file: 'laxman', kit })`). Copy `assets/chars/laxman.glb` and `laxman.json`, his fifteen clips as they are, to `public/chars/`. Change `test/seam.test.ts` to load `laxman` with Laxman's needs instead of Ram's, as F1 did for the `rk_*` models. Without that change the seam test fails on Ram's required `bow_draw`.
   - Tests, `test/x2/kit.test.ts` and `test/x2/cancels.test.ts`. The first is `check.ts`'s checks, ported. The second reads this page's cancel table and runs every cell through `stepAct`.
3. **The guard.** Add `ActOut.guard`, `ActCtx.guarded` and `Incoming.sure` to `stepAct`, then `guardClassOf`, the block, parry and break, and the last-stand parry in `land`.
   - Test, `test/x2/guard.test.ts`, on Laxman's real kit from step 2. A defender guards against each of the twenty demon attacks at the tick its hit goes live. Each outcome matches section 1's table. A parry staggers the attacker and starts `deflect`. A block deals 20% and starts `guardHit`. An attack of class `none` lands.
   - The same attack with Aim pressed 0.25 s early gives a block, not a parry.
   - The same attack from directly behind him lands.
   - Three blocked brute slams inside 1.0 s, his poise regen delay, break the guard.
   - A parry and a stagger from behind on one tick start `deflect`.
   - A controlled Laxman in his last stand who parries is `up` at 35% on that tick and in `deflect` on the next.
4. **His player brain**, `combat/hero-laxman.ts`. Add section 1's input table, `meleeTarget`, `lungeTarget`, the finisher condition, `parried`, the labels and `reset()`.
   - Test, `test/x2/brain.test.ts`, one case per input row. A Fire tap asks for `strike1`. Fire held 0.2 s through `strike1`'s recovery asks for `charge`. Fire up in `full` asks for `heavyFull`, and on the next tick again if it has not started. An Aim press inside `guard`'s cooldown asks for `block`. Fire in `deflect` asks for `riposte`, with the parried demon as target. A broken demon at 1.8 m gives "Finish" and becomes the target. Dodge with the stick centred sets `move.dir` away from the target.
5. **Two heroes in the world and the swap.**
   - Change every place `world.ts` keys on the one hero, at main 8253f7b. Section 2's line numbers move with G1 and A1, so X2 finds them again by name.
     - The input reaches only the controlled brain (`decide`, line 439).
     - `dtOf` keys on `controlled` and `Kit.fast` (line 446).
     - `focusFrom` and the hero's focus predictions read the controlled brother (lines 443 and 249 to 258).
     - `heroDown` and `lastStandUsed` are per brother (lines 530 and 414).
     - `heroKit` applies to every brother (line 265).
     - Death, respawn and `heroDied` follow section 5 (lines 275 to 292 and 399 to 405).
     - The lens follows the controlled brother (line 589).
     - Physics is precise for every brother (line 476).
     - Neither brother is posed coarsely (line 488).
     - Mechanics' strikes test every brother (line 451).
     - Props are struck by every brother's arcs (line 555).
     - The hero cues and the probe read the controlled brother (lines 568 and 623).
     - The HUD reads the controlled brother and adds his brother (line 834).
     - Mechanic ids start after the highest hero id (line 215).
   - Then add the swap press, its cooldown, refusals, shield, slow motion and camera glide, and the relabel. Draw both brothers in the renderer as two hero views, and draw every `ayodhya` arrow as a hero arrow.
   - Test, `test/x2/swap.test.ts`, a headless world on the gym with both brothers. The input moves only the controlled brother. A second swap inside 2.0 s is ignored. The incoming brother takes no damage for 0.3 s, and the meter does not rise from it. A held Fire starts nothing after a swap, and a held Aim blocks. The lens subject is the new brother on the tick the glide ends. No pose is NaN over 10 swaps.
6. **The brothers' AI.** Add `FoeView`, `combat/ally-ram.ts`, `combat/ally-laxman.ts` and `BROTHERS` in `combat/brothers.ts`. Then add the director's targets, per-brother caps, wards and aggro (`squad.ts`), `decideFoe`'s read of `orders.target` (`foe-brain.ts`), and `DirectIn.heroes` with the encounter's triggers and spawn facing (`foe-systems.ts`, `encounter.ts`).
   - Tests, `test/x2/ally.test.ts` and `test/x2/director.test.ts`.
     - A sword demon that runs at a still Ram meets Laxman between them within 2.5 s, and its target turns to Laxman.
     - Ram's AI holds 9 to 15 m from a demon that walks at him.
     - Over 100 seeded guardable attacks, Laxman's AI parries 0.6 of them, within 0.1 either way.
     - At no tick do more than 2 melee leases target one brother, more than 2 ranged leases the controlled brother, or more than 1 ranged lease the other.
     - With one hero, F1's gates pass unchanged.
7. **Health, down and death.** Add section 5 in `resolve.ts` and the world's respawn.
   - Test, `test/x2/health.test.ts`.
     - The AI Laxman at zero goes `down`, and no demon targets him.
     - Ram standing within 1.6 m for 2.5 s revives him at 40%. Ram walking away at 1.0 s leaves the progress draining.
     - Both down respawns both at the checkpoint.
     - A controlled Laxman in his last stand is saved by Ram killing the demon that downed him.
     - With `OWNER_CALLS.lastStand` off, the controlled brother at zero goes down while his brother is up.
8. **The powers and the finisher.** Add the lunge and `lungeTarget`'s use, the ward in `resolve.ts` and its drawing in the renderer, `execute` and `sure`, the finisher, the last-demon rule, `killcamMelee`, the `finisher` lens mode and the hit-stop.
   - Test, `test/x2/powers.test.ts`.
     - The lunge strikes the first demon on its line and stops at it.
     - The rekha strikes a sword demon inside it, at most once in 0.8 s, and lets a charging brute and a volley through. It burns an aimed shot. Cast by Laxman, it rings Ram.
     - On a stage whose last demon is a sword demon, a scripted controlled Laxman ends it with the finisher. The frame shows `killcamMelee` with the finisher's instance, and the hold at the cut.
     - An AI Laxman's lethal hit on the last demon leaves it at 1 health, staggered.
9. **His motion.** Generalise `attacks.py`'s `Attack` to a move's own phase list, and check that the four soldiers rebake byte-identical. Then bake section 7's set and replace `public/chars/laxman.glb` and `laxman.json`.
   - Gate, `test/x2/motion.test.ts` on M1's harness. Feet slide at most 2 cm while planted, the pose-jump ratio stays at most 1.5, and no sole sits more than 1 cm under the ground. That holds over his strafes, starts, stops, evades and every strike variant. The posture table's lean figures must hold, measured as DESIGN_MOTION measured Ram's.
10. **The headless gates**, in `test/x2/gates.test.ts`, on the real world in Node with F1's driver.
    - **The driver.** Change it first. `demonsOf` in `test/f1/driver.ts` counts every actor but the hero as a demon. It becomes every `rakshasa` actor. The driver also gains a swap thumb.
    - **Every move.** On the horde stage, a scripted player plays Laxman for 90 s, on a 6 s loop.
      - It taps Fire four times, then holds Fire 1.2 s and lets go.
      - It presses Aim when the frame shows a guardable attack aimed at him with `liveIn` of at most 0.16 s, then taps Fire.
      - It presses Dodge then Fire.
      - It sprints, then presses Dodge then Fire.
      - It presses Special 1, then Special 2.
      - It taps Fire whenever "Finish" shows.
      - Every Laxman move with hits starts at least once, and every hit lands at least once, read from the frame's events.
    - **The protector.** A scripted player plays Ram, standing and shooting, for 60 s. On the same seed, melee hits on Ram with Laxman's AI beside him are at most 40% of the count without Laxman. Laxman parries at least 40% of the guardable melee attacks aimed at him.
    - **The swap.** Ten swaps in a 60 s horde run, with no NaN, and every swap honoured or refused by its rule.
    - **The cost of the second hero.** The probe counts, per tick, animator steps and precise capsule moves. With two brothers and eight demons there is exactly one more of each than with one hero and eight demons. X2 also times `world.tick` both ways, as the median of five interleaved runs, and reports it without gating on it. A wall-clock gate in Node is noise, and the owner asked to stop long browser runs this wave.

## Budget

These are estimates from the files, and X2 measures them.

- **Download.** Laxman's glb is 1.12 MB with 15 clips today. Ram's is 2.21 MB with 71, about 19 KB a clip beyond the model. At 73 clips Laxman's comes to about 2.3 MB, which takes the horde stage's first play from 6.70 MB to about 9.0 MB. That is over the 8 MB combat budget, and the owner decides it below.
- **GPU memory.** About 12 MB more, for three 1024 px textures.
- **Triangles.** About 33k more, his 16.3k and his ink hull.
- **Draw calls.** Two or three more.
- **Main-thread work a frame.** One more full pose stack and precise capsule, which step 10 counts.

## Alternatives considered

- **Shared health.** It is simpler, and there is no down state. It also takes away the reason to protect Ram. Rejected.
- **Laxman always as a companion, never played.** The owner chose the swap.
- **The heavy on its own button.** It is clearer, but every button on the right arc is taken, and the notes ask that "holding gives a heavy". A press starts `strike1` at once and a hold turns into the charge, so no tap ever waits.
- **The parry on its own button or a swipe.** It would free Aim for a lock-on. The notes put block and parry on Aim, and a lock-on is not needed, because `meleeTarget` picks by the stick and the camera.
- **Laxman's body at the world's speed in slow motion, as Ram's.** It keeps the encounter's distances. But Laxman's whole kit is body moves, so a faster upper track would give him nothing, and the notes ask for rapid combos in slow motion.
- **A real shield.** The bash and a wider guard would follow. The film's Laxman has none, and C1 would have to model one. If the owner wants one, the guard's arc widens from 140 to 180 degrees, a `bash` row joins the kit, and nothing else in this design changes.
- **The sweep as Special 2.** The owner listed it. It would be a third circle round him, after the combo's spin and the slide sweep, and the rekha does a job no other tool does.
- **Demons choosing their own target in `decideFoe`.** Each demon would score both brothers. The director's per-brother caps then could not hold, because two writers would decide who attacks whom.
- **The AI brothers on perception.** It is fairer in stealth, which the game does not have yet. It costs rays and hides demons the player can see on screen. `FoeView` reads the world.
- **A lunge that passes through demons.** A move-level window in which physics ignores other actors' capsules would let the lunge fly through a line of them. It is a change to `physics.ts` for one power, so the lunge stops at the first demon instead.
- **Two hits in one finisher move.** That needs per-hit `struck` bookkeeping in `moves.ts` and `resolve.ts`. Two moves need nothing new. By my reading of `isStruck` and `withStruck`, not run, the sword demon's two-hit `slash` has the same limit. Its second hit cannot land on a victim its first hit struck. X2 confirms it with a test and raises it with the coordinator, and does not fix it here. Section 1's block rule reads the same struck list.

## Risks

- **The parry window is unplayed.** 0.18 s on a phone over Wi-Fi is a guess from games with gamepads. X2 tunes it in the gym, and the doc's number is a starting value.
- **Fallback clips have no phase events.** `slash`, `backslash` and `spin` carry only `hit`, so until the bake lands the source plays them by share, and a strike's blow may not line up with its active phase.
- **The finisher's pair is not aligned.** The demon plays its own `grabbed` move, which falls back to `hurt`, wherever it stands. The two bodies are not posed together. It reads as a held demon cut down, not as a choreographed pair.
- **A1's dodge and Laxman's lunge.** The lunge's answer is a demon's dodge. If A1's demons dodge only arrows, the lunge's answer is its 0.4 s recovery and the distance it carries him from Ram.
- **The lunge stops at the first body.** Capsules collide, so the lunge reads as a charge into one demon, not a blade through a line of them.
- **Demons round the rekha.** A demon's brain does not see the rekha, so a melee demon walks into it, is thrown back, and its director reassigns it to Laxman. That should read as "they cannot cross", but it may read as demons bouncing.
- **Download.** The budget above.

## Decisions for the owner

Each has a default this design uses, so X2 is never blocked. The owner can change any of them in their own words.

1. **Sword alone, or sword and shield?** The default is sword alone, as the film's Laxman. The parry takes the bash's job. A shield needs C1 to model one, and then the guard's arc widens and a bash joins the kit.
2. **The Lakshman Rekha in place of the sweep on Special 2?** The default is the rekha. The sweep stays in his combo and his slide. The owner could keep the sweep as a power instead.
3. **How the finisher ends a demon.** The default is an implied decapitation, with a disarming cut, a killing cut at the neck under the kill cam, and the body bursting into ash, with no severed head and no blood. A literal head cut or a weapon flying away needs new demon art from C1, and a call on the game's age rating.
4. **Separate health with down and revive?** The default is yes. Each brother has his own health, goes down instead of dying while the other stands, and gets up when his brother stands beside him for 2.5 s. The alternative is one shared health bar.
5. **The last demon falls only to the player?** The default is yes. The AI brother's killing blow on the last demon leaves it at 1 health, so every fight ends on the player's arrow or finisher under the kill cam.
6. **Laxman twice the world's speed in slow motion?** The default is yes. In Divya Drishti and the parry slow, his body runs at 0.6 against the world's 0.3. The alternative is his body at the world's speed, as Ram's is.
7. **The AI brother weaker than the player?** The default is that an AI Ram deals 0.7, an AI Laxman 0.8, and either takes 0.5 of the damage dealt to him. The alternative is both at full strength.
8. **The download budget.** Laxman takes first play to about 9.0 MB against the 8 MB budget. The default is to raise the combat budget to 10 MB for high-end phones. The alternative is to load Laxman after the first wave starts.
9. **The swap button at the old Crouch slot, bottom left?** The default is yes. The alternative is the right arc, which already holds seven controls.

## What is unproven

X2 built this page (DESIGN_COMBAT's X2 reconciliation records each step and each place it differs). What is still unproven:

- **Nobody has played it on a phone.** Every feel number (the 0.18 s parry window, the chain windows, the hit-stop lengths, the AI's chances) has run only in Node and in headless Chrome at 844x390, driven by scripts.
- **The parry over Wi-Fi.** The headless drive parries by reading a demon's `liveIn` from the page and pressing Aim; a thumb reading a telegraph is untested.
- **The finisher's pair is not aligned.** The demon plays its own `grabbed` move where it stands, as the Risks say.
- **The AI brothers on Panchavati's later waves.** The gates run the horde, the pack and duels; the warband and the horde wave with both brothers have only run in the drive's short Panchavati still.
- **The leap's motion.** `laxman.leap` is a need in `motion-needs.json` and plays his `jump` clip; `bake/check_events.py` will name it until M1 bakes one.
- **Ram's `downed`** plays his knockdown clip; it has no clip of its own.
- **The budget.** The download, GPU memory and triangle figures are still the estimates above; nothing measured them on a phone.
