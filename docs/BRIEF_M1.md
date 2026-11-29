# Brief M1: the motion source

## Goal

The owner is building a 3D Ramayana action game for phones, played sideways. They played the slice and asked for movement that is "more dynamic", with PUBG's shooter feel and Max Payne's cinematic combat. That means:
- momentum that carries from sprint into slides, rolls and leaps;
- vaults;
- strafing in any direction;
- a torso that aims on its own while the legs keep running.

They pointed to NVIDIA's MotionBricks, "or inspire something from an open source library regarding movement".

Your unit finds the best motion source by measurement and puts it on the film's Ram. Then it builds Ram's movement set, then the demons' attacks.

Read these first:
- `docs/FRAME.md` and `docs/FRAME_COMBAT.md`. The movement set and its gates are item 1 of the second milestone.
- `docs/owner/2026-11-29-notes.md`, note 2.
- `docs/DESIGN_RUNTIME.md`, for how the runtime plays clips today: the six layers, stride and distance matching, inertialization and foot locks.
- `docs/DESIGN_CHARS.md` and the bake in `~/Projects/Games/aranya-chars/bake/` (`make.py`, `anim.py`, `cast.py`), for how the film's rig and Ram's clips were made.

## What to do

1. **Ground MotionBricks from official sources only.** These are the model card at https://huggingface.co/nvidia/motionbricks, the project page at https://nvlabs.github.io/motionbricks/, the paper (arXiv 2604.24833) and NVlabs' own code repository.
   - Write down what it takes and what it gives: the SOMA skeleton, its inputs and outputs, and its speed. Find out whether its "smart primitives" cover the moves we need.
   - Read the NVIDIA Open Model Agreement and the licence of the BONES-SEED dataset. Write what each one requires of us, such as attribution or notices, in `public/chars/CREDITS.md`, and say whether each allows a commercial game.
   - Never use third-party re-uploads, for example the OxBee, sekkit or suvadityamuk copies.
   - Load weights only from safetensors, never from pickle checkpoints.
   - Install Python packages from PyPI into a virtual environment inside your worktree. Never install into the film's environment.
2. **Prototype before you build.** Compare these on Ram, and let the numbers decide:
   - **MotionBricks offline.** Generate the moves as clips, retarget them onto the film's rig, and bake them into Ram's glTF. The runtime keeps playing clips.
   - **Motion matching at runtime.** Search a pose and trajectory database built from MotionBricks output, or from BONES-SEED if its licence allows. This is the AAA standard and fits the runtime's inertialization.
   - **MotionBricks running in the browser,** through ONNX on WebGPU or WASM. Measure the model's size and its cost per frame under 4x CPU throttle, and kill this option fast if a phone cannot carry it.
   - **Another open source,** if MotionBricks fails. CMU's motion capture is free to use. LAFAN1 is non-commercial, so it is out.

   **Measure for each option:**
   - Foot slide while planted.
   - The largest pose jump.
   - Cost per character per tick under 4x CPU throttle.
   - Download size per character.
   - Whether the retargeted motion keeps the film's proportions and Ram's measured archer's posture. Show stills beside the film's own poses.

   Motion capture is realistic and the film is stylized, so say how the film's look survives.
3. **Write `docs/DESIGN_MOTION.md`.**
   - The choice and the losers, with numbers.
   - How each move of the movement set is produced.
   - The seam to the runtime: what feeds layer 1, the source layer, of `src/sim/anim/animator.ts`; the sidecar keys; and the clip names or the database format.

   Unit D1 is writing the combat design in parallel, on branch `combat-seam`, with a `MotionSource` interface for the runtime. Read its `docs/DESIGN_COMBAT.md` there when it appears (`git -C ~/Projects/Games/aranya-seam log`), and fit your seam to it, or say exactly why not.
4. **Build Ram's movement set,** FRAME_COMBAT item 1. Include:
   - an upper-body set that works over any legs: aim poses across at least -60° to +60° of pitch, plus draw, hold, release and quick-draw;
   - the bow swung as a staff;
   - directional hit reactions;
   - a knockdown for the last stand;
   - a death.

   **Prove the seam end to end in the runtime on your branch.** You own the source layer and its new files in `src/sim/anim/`, and `bake/`. Keep edits to `animator.ts` small, because unit P1 will add an aim layer there.
5. **Then the demons.** Unit F1 will write an attack table for the four rakshasa categories (`rk_brute`, `rk_archer`, `rk_spear`, `rk_sword`), at least five attacks each. Until it arrives, build and prove the pipeline that makes one attack from a short description plus key poses authored on the film's rig. One example is a brute's overhead club slam with a long windup.

## Checks

- Every glTF you write passes the Khronos glTF validator with no errors.
- Type checks and unit tests pass.
- The slice's gates still hold on the new source, and so do FRAME_COMBAT item 1's gates. Each is measured by a headless Chrome run at 844x390 that presses only the on-screen controls, or by a test harness, and you say which.

## Rules

- Read `~/.claude/plugins/cache/pstack-claude/pstack/0.9.138/skills/poteto-mode/SKILL.md` in full first. Its principles apply. Use its Prototype playbook for step 2.
- **Never use the Fable model,** for any subagent or panel. Use Opus or Sonnet.
- **Where you work.** Work in `~/Projects/Games/aranya-motion`, on branch `motion`. Commit in small verified steps. Keep generated models in commits of their own. Do not merge anywhere.
- **Ports.** Use 5210 for dev and 4210 for preview.
- **Disk.** The disk has about 17 GB free. Your unit may use at most 8 GB in all, under your worktree and ignored by git, never in `/tmp`. Before any single download over 3 GB, stop and report its name, source and size instead.
- **The GPU** is an RTX 2060 SUPER with 8 GB. Wrap all GPU work in `flock ~/Projects/Games/.gpu.lock <command>`. Python EGL needs `__EGL_VENDOR_LIBRARY_DIRS=/usr/share/glvnd/egl_vendor.d`, and Chrome needs it unset.
- **The film repo** (`~/Projects/Movies/ramayana`) is read only. Its Python is `.mm/env/bin/python`.
- **Chrome and processes.** Prefer headless Chrome. Close every Chrome you start, by PID. Never kill any process by name. Leave the Wi-Fi server on port 5190 alone.
- **Report.** Open with the owner's goal in your own words. Then give:
  - the licence findings;
  - the options and their numbers;
  - the choice;
  - the seam;
  - the moves built, with their gates before and after;
  - stills and full paths;
  - the commits;
  - what is still unproven.
