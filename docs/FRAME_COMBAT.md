# Frame: the combat milestone

Read `docs/FRAME.md` first: the owner, the game, and the slice that has landed. This page adds the owner's direction of 2026-11-29. Their notes, with every idea kept, are in `docs/owner/2026-11-29-notes.md`.

## What the owner asked for

They played the slice: "it looks good but i have few pointers. the gameplay mechanics should be like pubg and the movements should be more dynamics". The game becomes a third-person action shooter:
- PUBG's over-the-shoulder shooting feel.
- Max Payne's cinematic combat: slow motion, shoot-dodge dives, cover, kill cams and a last stand.
- Fluid momentum movement: sprint, slide, vault, roll and jump, with the torso aiming on its own while the legs keep moving.
- Ram is a precision archer. Laxman is a melee brawler and protector.
- Movement comes from a data-driven motion source. The owner pointed to NVIDIA's MotionBricks, or an open-source library like it.
- Demons fall into categories. Each category has at least five unique attacks and fights smartly: it flanks and pressures cover.

## How the notes are read where they conflict

These are my readings. The owner can overrule any of them.

1. **"Like PUBG" means its third-person shooter mechanics, not battle royale.** That covers:
   - a shoulder camera that tightens when aiming;
   - drag to look;
   - a sprint lock when the stick is pushed past its ring;
   - crouch, vault and climb;
   - peeking from cover.

   Note 1 asks for linear, directed levels, so there is no shrinking zone and no open map.
2. **Slow motion is in, on its own button.** Note 1 makes Divya Drishti core. Note 3 asks for controls that work "without needing a slow-mo mechanic". So every move works without it, and it is a power on top.
3. **Superseded on 2026-11-29 by the owner:** "you can make the gamplay screen full with the controls overlaying on the screen, like it is there in pubg". The game view now fills the whole screen, and the controls float over it as in PUBG Mobile. See `docs/BRIEF_L1.md`. The earlier reading was that the 60/40 landscape layout stayed, as the owner asked on 2026-11-28.

## The second milestone: the combat slice, with Ram

The owner plays it on their phone over Wi-Fi and judges it. It is done when each item below is shown on the real build.

1. **Movement on Ram, from a data-driven motion source on the film's rig.** He reads as the film's Ram, with an archer's measured posture.
   - **Moves:**
     - strafing in any direction at walk and run;
     - sprint with a sprint lock;
     - a slide from a sprint;
     - a vault over low cover;
     - a roll or dive in any direction;
     - a jump;
     - a crouch walk;
     - entering cover, peeking from it and leaving it;
     - hit reactions with weight, and a knockdown for the last stand.
   - **Gates:**
     - Input to motion is at most one tick.
     - Feet slide at most 2 cm while planted.
     - The slice's pose-jump gate still holds.
     - With the legs running in any direction, the torso settles on a new aim within 3° inside 150 ms.
     - Slide distance grows with entry speed.
2. **Archery.**
   - He draws while moving at any speed and in any direction, under a shoulder camera that tightens when aiming.
   - Fire looses. A tap without aiming quick-draws.
   - Arrows fly with drop.
   - Hits land on bone hitboxes, and a headshot does more.
   - At close range the bow swings as a staff.
3. **The Max Payne layer.**
   - Divya Drishti, with a meter filled by hits and perfect dodges.
   - The shoot-dodge dive.
   - A kill cam on an encounter's last enemy.
   - The last stand.
4. **Demons in four categories, from the film's rakshasa models.** The models are `rk_brute`, `rk_archer`, `rk_spear` and `rk_sword`.
   - **Attacks.** Each category has at least five attacks. Each attack differs from the category's others in its telegraph, its reach and shape, and the counter that beats it, and a table in the design says so.
   - **As a squad:**
     - ranged demons use cover;
     - one suppresses the player's cover;
     - others flank once the player has stayed in cover for a while;
     - attack tokens keep the number of melee attackers at once readable.
   - **Gates:**
     - A headless run per category shows every attack fire at least once, with its hit or miss logged.
     - A headless run shows a flank happen.
5. **One forest encounter** near Panchavati.
   - Cover from trees, rocks and a ruined ashram wall, plus low obstacles to vault.
   - At least three waves, with a checkpoint.
6. **Controls in the PUBG-mobile style inside the 60/40 layout.**
   - An aim assist toggle.
   - A left-handed mirror.
   - A camera sensitivity setting.
   - Keys and gamepad map to the same actions.
   - The headless driver presses only on-screen controls.
7. **Frame rate and size.**
   - It holds 60 fps at 844x390 under Chrome's 4x CPU throttle with eight demons active, measured in JS.
   - Draw calls, triangles, GPU memory and download stay within a budget the work states.

After this come Laxman's melee, the `shade` and `maricha` categories, the environment as a weapon, companions, and then the story stages.

## Units

| Unit | What | Agent | Branch, worktree |
| --- | --- | --- | --- |
| M1 | The motion source. MotionBricks against its alternatives, retargeted onto the film's rig, measured on Ram; then Ram's movement set, then the demons' attacks. Writes `docs/DESIGN_MOTION.md` and the seam to the runtime. | Opus | `motion`, `~/Projects/Games/aranya-motion` |
| D1 | The combat design and its seam. Writes `docs/DESIGN_COMBAT.md` and the type skeleton covering combat core, hero actions, aim, demons and their attacks, squad tactics, encounters, cover, controls and time scale. Short. | Opus | `combat-seam`, `~/Projects/Games/aranya-seam` |
| P1 | Ram's combat runtime on D1's seam: controls, camera, the aim layer, archery, the Max Payne layer and cover. Starts after D1 merges. | Opus | `hero2` |
| F1 | The demons on D1's seam: the four categories, their attacks, the squad AI and the encounter. Starts after D1 merges. | Opus | `foes` |

M1 and D1 run in parallel now, because their seam is only the list of moves above. P1 and F1 start when D1 lands on main. They take M1's motion when it lands, and until then they use the clips that exist.

## Rules for every unit

- **Never use the Fable model,** for any agent or panel.
- **Owned resources.** Each unit has its own worktree and branch, and never merges. I review each branch and merge it.
- **The GPU.** Wrap GPU work in `flock ~/Projects/Games/.gpu.lock <command>`.
- **Disk.** The disk has about 17 GB free. Each unit keeps its large outputs under its own worktree, ignored by git, and never in `/tmp`.
- **Chrome and processes.** Prefer headless Chrome. Close every Chrome you start, by PID, and never kill any process by name.
- **The live build.** The Wi-Fi server on port 5190 serves `~/.cache/aranya-wifi`. Leave it alone.
- **The film repo** is read only.
- **The owner's story words** never change without asking.

## The owner's direction of 2026-11-29, evening

Their words and choices are in `docs/owner/2026-11-29-evening.md`. They change the milestone above as follows. Where this section and the items above disagree, this section wins.

1. **Crouch and cover leave the game.** The player no longer crouches, enters cover, peeks or shuffles. The demons' tactics that answer the player's cover go with it. Trees, rocks and walls stay, as obstacles and as blockers of sight and arrows.
2. **Ram leaps over obstacles.** Jump near an obstacle carries him over it. This replaces the vault over low cover.
3. **Ram's arrows always fly at the nearest demon,** and you see each arrow fly and strike.
4. **Demons dodge sometimes.** A demon can dodge an incoming attack only now and then. Its dodge has a cooldown and a visible tell, so most arrows land, and a dodged arrow visibly flies past.
5. **Laxman joins now.** You play either brother and swap with a button mid-fight. The other fights beside you as an AI. Laxman's powers are his melee kit from the owner's notes: combos that move him, parry into counter, sweep, lunge, shield bash and his finisher.
6. **High-end phones are the target.** The game draws at the phone's full 3x density, with dynamic resolution as the safety net.

| Unit | What | Branch, worktree |
| --- | --- | --- |
| G1 | Remove crouch and cover; add the leap. | `nocover`, `~/Projects/Games/aranya-g1` |
| X1 | Laxman's design: his kit and powers, the swap, both brothers as AI, his motion needs. Design only. | `laxman-design`, `~/Projects/Games/aranya-x1` |
| A1 | Arrows to the nearest demon, seen in flight and on impact; demons that dodge sometimes. Starts when G1 lands. | later |
| X2 | Laxman built on X1's design. Starts when X1 and A1 land. | later |
