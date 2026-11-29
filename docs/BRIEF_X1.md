# Brief X1: Laxman's design

## Goal

The owner is building a 3D Ramayana action game for high-end phones held sideways. It plays with PUBG's third-person shooting and Max Payne's cinematic combat, with Ram as an archer. They asked: "i would like you to work on laxman powers".

Asked how Laxman should appear, they chose to switch between Ram and Laxman. You play either brother and swap with a button mid-fight, and the other fights beside you as an AI. Laxman's powers are yours when you play him.

Your unit designs Laxman. It writes no game code. The design must be precise enough for the next unit, X2, to build from without guessing.

Read these first:
- `docs/owner/2026-11-29-notes.md`, all of it. It has the owner's ideas for Laxman: the aggressive melee protector, combos that move him, parry into counter, mobility, his finisher, his personality in locomotion, and his controls.
- `docs/owner/2026-11-29-evening.md`, and the last section of `docs/FRAME_COMBAT.md`. Crouch and cover are leaving the game (unit G1). Ram's arrows will fly at the nearest demon. Demons will dodge sometimes (unit A1).
- `docs/DESIGN_COMBAT.md`: the actor schema (Kit, MoveDef, phases, cancels, iframes, armour, hits, motion needs), the two tracks, time and slow motion, the resolve step, controls, the squad director and its attack tokens.
- `docs/DESIGN_MOTION.md`: how motion is made from MotionBricks and retargeted onto the film's rigs.
- `src/heroes/ram-combat.ts`, Ram's kit, as your template. `src/foes/*.ts` shows how attacks are written as data.
- `assets/chars/laxman.json` and `assets/chars/laxman.glb`, his rig and the clips he has today.

## What to design

Write `docs/DESIGN_LAXMAN.md`, and anything else you need under `docs/laxman/`.

1. **His kit, as data on the seam.** Give every move its phases in seconds, cancels, iframes, armour, hits with reach and shape, and its motion need.
   - **Light combo:** three or four strikes, each moving him (step, lunge or spin), with the stick steering the next.
   - **Heavy:** a held or charged strike.
   - **Block and parry:** on Aim. A perfect parry flows into a counter with no recovery, and is where his slow motion comes from.
   - **Dodge attack:** a dodge that cancels into a strike.
   - **Two powers:** on S1 and S2, chosen from sweep, lunge and shield bash, or a case for something better.
   - **His finisher:** disarm or decapitation, and how the kill cam frames it.
   - **What he does with Divya Drishti and the last stand.**

   Each power must differ from the others in reach and shape, purpose and counter, the way `checkCategory` holds the demons' attacks apart.
2. **The swap.**
   - Which button, and where it sits in the full-screen overlay. The Crouch slot is being freed.
   - Its cooldown, its iframes, and what the camera does.
   - What happens to an attack in progress, and how the controls relabel for him: Fire to Strike, Aim to Block, and so on.
3. **Both brothers as AI.** Whichever brother you are not playing fights on his own.
   - **Ram's AI** shoots the nearest demon and keeps his distance.
   - **Laxman's AI** protects. He intercepts melee demons heading for Ram, takes their attention, and parries.
   - Say how the squad director's attack tokens and the demons' target choice change with two heroes.
4. **Health, down and death.** Shared or separate health, and what the last stand means with two brothers.
5. **Motion needs.** For every move, give its key poses in words tied to Laxman's rig and the phase each belongs to, precise enough for the MotionBricks bake to author. Give his locomotion's personality as well: forward-leaning and aggressive, against Ram's measured steps. Check which of his current clips can be reused.
6. **The build sequence for X2.** List the files it creates and changes, the ownership rows it needs, the tests that prove each piece, and its headless gates.

## Checks

- The design names every number: seconds, metres, degrees, damage and cooldowns.
- `node tools/owners.mjs X1 main` exits 0. You change only `docs/DESIGN_LAXMAN.md` and `docs/laxman/**`.
- Before you finish, have one Sonnet delegate read the design cold. Fix whatever it could not build from.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Never use the Fable model.** The owner has a usage limit: at most two delegates at a time, and Sonnet for routine work.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b laxman-design ../aranya-x1 main`. Commit in small steps, and do not merge anywhere.
- **No browser, no GPU and no servers.** Read the rig and clips with scripts if you need to, and keep any outputs under your worktree.
- **Report.** Open with the owner's goal in your own words. Then give:
  - his kit in a table;
  - the swap;
  - the AI for both brothers;
  - health;
  - the motion needs and the clips he can reuse;
  - X2's build sequence;
  - the decisions only the owner can make, each with your default.
