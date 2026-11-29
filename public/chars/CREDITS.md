# Characters

`rama.glb` and `rama.json` are Ram from the owner's film, converted by unit C1's bake (`~/Projects/Games/aranya-chars`, `bake/make.py`), copied here unchanged. Swapping in a newer Ram is copying C1's two files over these and running `npm run seam`.

The placeholder that stood in before C1 delivered is rebuilt by `blender -b --factory-startup -P tools/placeholder/bake.py -- <dir>`. It was made for this repo and uses no third-party assets.

## Motion sources

Unit M1 read these terms on 2026-11-29 to choose where Ram's movement comes from. `docs/DESIGN_MOTION.md` says which sources the game uses. Each entry below says what the terms require of us and whether they allow a commercial game.

### NVIDIA MotionBricks model (MotionBricks-SOMA-RP-v1)

- **Source.** Weights from `huggingface.co/nvidia/MotionBricks` (`soma/`, SafeTensors only), code from `github.com/NVlabs/motionbricks` (commit `54fc563`).
- **Terms.** The weights are under the NVIDIA Open Model Agreement (release date April 2, 2026, terms version March 9, 2026). The code is under Apache 2.0.
- **Commercial game.** Allowed. The agreement says "Works are commercially usable" and "NVIDIA does not claim ownership to any outputs generated using the Works or Derivative Works." The SOMA model card says the model "is intended for commercial and non-commercial motion-generation applications."
- **What it requires of us.**
  - The game ships generated clips, which are outputs. It does not ship the weights or an ONNX export of them. If a build ever does, it must carry a copy of the agreement, keep NVIDIA's notices, and include a Notice file with the statement "Licensed by NVIDIA Corporation under the NVIDIA Open Model Agreement."
  - We indemnify NVIDIA against third-party claims arising from our use or distribution of the outputs.
  - NVIDIA's names and marks may be used only to describe where the work came from.
  - Suing anyone for patent or copyright infringement over the model or its outputs ends our licence.
  - Export and sanctions law applies.
- **Code we adapted.** `bake/motion/mb.py` re-implements the encode and decode steps of `motionbricks/model/soma/kernels.py` in NumPy. That file is Apache 2.0, Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES, and keeps that notice.

### NVIDIA sample motions bundled with the MotionBricks code

- **Terms.** The NVIDIA Sample Data Evaluation License, for the 38 BVH and 37 CSV files listed in `assets/motions/README.md` of the code repository.
- **Commercial game.** Forbidden. The licence allows internal use "solely to evaluate and test NVIDIA technologies" and forbids distributing the samples or anything derived from them.
- **What we did.** Nothing in this repository uses them. They were never downloaded: the clone skipped Git LFS, so only pointer files exist. The Smart Primitive documents in that repository take their target poses from these samples, so none of them is used either. Every target pose the bake gives the model is authored on the film's rig.

### Bones RigPlay 1 (RP1)

The SOMA model was trained on RP1, which Bones supplied to NVIDIA under a negotiated data licence. We never receive or use RP1 itself, so its terms bind NVIDIA, not us. Our use of the model is governed by the Open Model Agreement above.

### BONES-SEED dataset (`huggingface.co/datasets/bones-studio/seed`)

- **Terms.** The BONES-SEED Dataset License Agreement, with Aidvisory sp. z o.o. as licensor. Access is gated: the requester gives a name, a professional email and a use, and accepts the agreement.
- **Commercial game.** Not usable for this game.
  - It grants rights only to an Academic User or a Qualifying Startup, a commercial entity with annual gross revenue under 1,000,000 USD.
  - The licence ends 30 days after revenue passes that line or control changes. Keeping any Results after that needs Bones' paid commercial licence. On termination the Results must be withdrawn from products.
  - A motion-matching database built from it would ship its frames. The agreement forbids redistributing the raw data. It also grants ownership of Results only while "the raw Dataset itself cannot be extracted, reverse-engineered, or re-obtained from such Results".
  - It also requires the credit "Motion Data by Bones Studio" with a link to https://bones.studio/, confidentiality, and Polish law and courts.
- **What we did.** We did not accept the agreement or download any of the data. Accepting it is a legal act for the owner, and the game cannot meet its terms. Motion matching was compared on MotionBricks output instead.

### CMU Graphics Lab Motion Capture Database (`mocap.cs.cmu.edu`)

- **Terms.** The site says: "This dataset of motions is free for all uses." It also says: "You may include this data in commercially-sold products, but you may not resell this data directly, even in converted form."
- **Commercial game.** Allowed, as baked clips inside the game.
- **What it requires of us.**
  - Never sell the data as data.
  - Do not crawl the site.
  - The site asks publications to acknowledge it: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217."

### LAFAN1 (Ubisoft La Forge)

Its licence is CC BY-NC-ND 4.0, which is non-commercial, so it was not used.
