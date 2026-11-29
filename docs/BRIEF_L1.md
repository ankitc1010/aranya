# Brief L1: full-screen play with overlaid controls

## Goal

The owner played the combat build on their phone and wrote: "you can make the gamplay screen full with the controls overlaying on the screen, like it is there in pubg".

The game view stops being the centre 60% of the width. It fills the whole screen, edge to edge, and the controls float over it as in PUBG Mobile:
- a floating stick on the left;
- the combat buttons in the right thumb's arc;
- drag to look anywhere else on the right;
- the HUD small and out of the way.

This replaces the 60/40 layout. It is not an option beside it.

Read these first:
- `docs/FRAME_COMBAT.md`, where conflict reading 3 is now superseded.
- `docs/owner/2026-11-29-notes.md`, note 3 on mobile controls. It describes exactly this kind of overlay: thumb zones, nothing important at the top centre, a left-handed mirror, button opacity, ready and cooldown states, and light haptics.
- `docs/DESIGN_COMBAT.md` section 6 on input and controls, plus P1's reconciliation notes.
- `src/shell/` (`layout.ts`, `main.ts`, `style.css`, `settings.ts`, `devices.ts`, `view.ts`), `src/sim/combat/controls.ts` (`COMBAT_BUTTONS` and its slot table), and the renderer's canvas sizing and dynamic resolution in `src/render/`.

## What to do

1. **The canvas fills the viewport.** It draws edge to edge, under the notch and the home bar. Controls and the HUD sit inside the safe-area insets. Portrait still shows the prompt to turn the phone.
2. **Slots become screen positions.** A slot is placed in a corner zone of the whole screen, measured from the safe-area edges. It is no longer a share of a 20% column.
   - **Left half.** It is the stick zone. The stick floats where the thumb lands in the lower-left area. Crouch and Pause sit where the thumb does not rest.
   - **Right side.** Fire, Aim, Dodge, Jump, Divya Drishti and the two Specials follow the right thumb's arc, as DESIGN_COMBAT section 6 reasons it.
   - **Everything else on the right** of the screen not under a control is the look-drag zone.

   Touch ownership stays as designed. A touch belongs to what it started on, and a touch starting on Aim or Fire also drags the look.
3. **The look on the controls.** They are semi-transparent over the scene, as in PUBG: about 0.35 to 0.5 at rest and brighter when pressed. The ready sweep, the cooldown sweep, the Divya Drishti meter ring and contextual labels (Fire, Quick, Staff; Jump, Vault; Dodge, Roll, Slide) stay readable over a bright sky and over dark grass. Add a button opacity setting next to sensitivity, aim assist and the left-handed mirror.
4. **The camera.** With the view about 1.7 times wider, re-tune the follow and shoulder framing:
   - The crosshair stays at the screen's centre.
   - Ram sits where an over-the-shoulder shooter puts him.
   - Nothing important hides under the right-hand buttons.

   Keep the slice's and P1's aim gates.
5. **Frame rate.** Full screen draws about 1.7 times the pixels. Dynamic resolution is already on, so re-measure:
   - the gym's frame interval and our work at 4x;
   - the horde gate with `test/f1/perf.mjs`.

   Report the scale dynamic resolution settles at, with a still at that scale.
6. **Delete what the 60/40 layout needed.** That includes the columns, the column-relative slot maths and its tests. Do it in the same wave, per `principle-migrate-callers-then-delete-legacy-apis`.

## Checks

- `npm run check` and `npx vitest run` pass. Tests cover:
  - the new layout rule: every control inside the safe area, hit rects at least 44 CSS px, no two overlapping;
  - touch ownership;
  - the left-handed mirror.
- `node tools/owners.mjs P1 main` exits 0. P1 is finished, so you work under P1's ownership.
- **The headless driver** `test/browser/drive.mjs` presses only the on-screen controls at their new rects, on the gym at 844x390. All its state checks and gates are recorded before and after.
- **Screenshots of the gym and Panchavati** at 844x390, 932x430, 667x375 and portrait 390x844. Add stills of:
  - aiming with the shoulder camera;
  - the controls over a bright sky and over dark ground;
  - the left-handed mirror.

  Give full paths in your report, and look at every still yourself.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first.
- **Never use the Fable model.** The owner has a usage limit: at most two delegates at a time, Sonnet for routine work.
- **Where you work.** Create your worktree with `git -C ~/Projects/Games/aranya worktree add -b overlay ../aranya-overlay main`. Symlink node_modules to ../aranya-slice/node_modules. Commit in small verified steps, and do not merge anywhere.
- **Ports.** Use 5260 and 4260.
- **The GPU.** Run timed work as `flock -o ~/Projects/Games/.gpu.lock <command>`. The `-o` means no child process can inherit the lock. No process may hold the lock longer than its own measured run.
- **Disk.** Keep large outputs under your worktree, never in `/tmp`.
- **Chrome and processes.** Close every Chrome and server you start, by PID. Never kill by name. Leave port 5190 alone: it is the owner's live build.
- **Report.** Open with the owner's goal in your own words. Then give:
  - the layout and its reasoning;
  - the numbers before and after;
  - the stills, with full paths;
  - the commits;
  - what is still unproven.
