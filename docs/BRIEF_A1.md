# Brief A1: arrows that find the nearest demon, and demons that dodge

## Goal

The owner is building a 3D Ramayana action game for high-end phones held sideways. The game view fills the screen and PUBG-style controls float over it. Ram is an archer. Crouch and cover are gone, and Ram leaps over obstacles.

The owner wrote: "Ram ji's arrows always hit the nearest enemies, and we can see the arrows hitting the enemies ... the enemies can also dodge the attackes." Asked how the two fit, they chose this: every arrow flies straight at the nearest demon. A demon can dodge an arrow only now and then, with a cooldown and a visible flinch, so most arrows land and you see the misses whiz past.

Read these first:
- `docs/owner/2026-11-29-evening.md`, and the last section of `docs/FRAME_COMBAT.md`.
- `docs/DESIGN_COMBAT.md`: archery, aim, projectiles, resolve (hitboxes on bones, poise, iframes), the demons' kits and `checkCategory`, perception, the squad director, the kill cam, and the reconciliation sections, including G1's.
- `docs/DESIGN_LAXMAN.md`. Laxman comes next (unit X2), and his strikes must be dodgeable through the same path you build.
- The code: Ram's kit in `src/heroes/ram-combat.ts`, the hero brain, the aim layer, projectiles and resolve in `src/sim/combat/`, the demons in `src/foes/` and `src/sim/combat/foe*.ts`, and the arrow and effect drawing in `src/render/`.

## What to do

1. **Every arrow goes to the nearest demon.**
   - **The target.** The nearest living demon Ram can see. Walls, rocks and trees block sight and arrows.
     - If no demon is in sight, he shoots where the camera looks, as today.
     - A marker on the target shows the player who the next arrow is for, and it moves as the nearest demon changes.
   - **The flight.** The arrow flies a visible arc that ends on the target's body. It is guided, so a target that moves after the release is still hit. Only a dodge makes it miss.
   - **Quick-draw and full draw.**
     - Fire without Aim quick-draws and strikes the body.
     - A full draw with Aim held strikes the head, for the headshot damage.
     - You may propose something better. State what you chose.
   - **Remove what auto-targeting makes dead.** The aim assist setting goes, with its code and tests. Keep the shoulder camera that tightens on Aim.
2. **You see the arrows.**
   - **In flight:** a visible arrow with a short bright trail in the film's toon look, readable at 30 m on a phone screen.
   - **On impact:** a hit spark, the demon's hit reaction, and the arrow staying stuck in the body for a few seconds.
   - **A dodged arrow** keeps flying past and lands in the ground or a tree.
   - **The kill cam** on an encounter's last demon follows the final arrow onto him. Today it frames the victim through Ram's own bow; fix that.
3. **Demons dodge sometimes.** Give each demon category a dodge in its kit: a sidestep, hop or roll that suits it.
   - **When it fires.** It answers an incoming attack only when it is off cooldown and a deterministic, seeded roll passes. Give each category its own chance and cooldown: an agile sword demon dodges more than a brute.
   - **What it looks like.** It shows a short visible tell first, a flinch, and then moves out of the arrow's path.
   - **What it answers.** Build it as a reaction to any incoming hero attack, so Laxman's strikes can use it later. Arrows are the only attack today.
   - **Its counter.** State it: for example, a second arrow inside the cooldown lands.
   - **Uniqueness.** Each category's dodge must not break the uniqueness `checkCategory` enforces.
4. **A probable defect, from X1's reading of F1's code.** The sword demon's two-hit `slash` cannot land its second hit on someone its first hit already struck, because resolve lets one move strike a victim only once (`isStruck` and `withStruck`). Prove it with a failing test first, then fix it at the root.

## Checks

- `npm run check` and `npx vitest run` pass.
- `node tools/owners.mjs P1,F1 main` exits 0. Coordinator files (`actor.ts`, `space.ts`, `arena.ts`, `math.ts`) need my approval: list every line you change there, with its reason.
- **Headless gates,** in Node or the browser:
  - Over at least 60 arrows at demons in the gym and the horde, every arrow either strikes its target or was dodged. Report how many of each.
  - The dodge rate per category falls inside the band you set.
  - A test shows the target is always the nearest visible demon, and that a demon behind a wall is skipped.
- **The headless driver** `test/browser/drive.mjs` at 844x390 still passes its state checks. Update its archery steps.
- **Stills,** at 844x390:
  - an arrow mid-flight with its trail;
  - the moment of impact;
  - an arrow stuck in a demon;
  - a dodge with the arrow flying past;
  - the target marker;
  - the kill cam following the last arrow.

  Give full paths, and look at each one yourself.
- **Keep browser work short.** There is no frame-rate sweep in this wave.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Never use the Fable model.** The owner has a usage limit: at most two delegates at a time, and Sonnet for routine work.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b arrows ../aranya-a1 main`. Symlink `node_modules` to `../aranya-slice/node_modules`. Commit in small verified steps, and do not merge anywhere.
- **Ports.** Use 5280 and 4280.
- **The GPU lock.** It is held by an idle leftover process, PID 1605445. Do not touch it, and do not wait for it. Run browser checks without `flock`, one Chrome at a time. Unit M4 is baking motion on the CPU at the same time.
- **Disk.** It is 95% full. Keep outputs small and under your worktree, never in `/tmp`.
- **Chrome and processes.** Close everything you start, by PID. Never kill by name. Leave ports 5190 and 5191 alone.
- **Permissions.** If something is denied by a permission prompt, stop and report it. Do not route around it.
- **Report.** Open with the owner's goal in your own words. Then give:
  - how targeting, flight and the visuals work;
  - each category's dodge, with its chance, cooldown, tell and counter;
  - the gate numbers;
  - the slash fix;
  - the stills, with full paths;
  - the commits;
  - what is still unproven.
