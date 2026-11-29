#!/usr/bin/env bash
# Recreate .motion/ (git-ignored): the Python venv, NVIDIA's SOMA checkpoint from Hugging Face (SafeTensors, checked against its
# SHA256SUMS), NVlabs' exporter, and the FP32 ONNX export that bake/motion/mb.py runs.  About 3 GB on disk.
#     bash bake/motion/setup.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; M="$ROOT/.motion"; mkdir -p "$M/dl/ckpt/MotionBricks" "$M/onnx" "$M/dl/lfs"
FILMPY="$HOME/Projects/Movies/ramayana/.mm/env/bin/python"          # Python 3.12, as the exporter requires; nothing is installed into it
REV=54fc563aeaaf819a753d72cc9fdc6713989cdd43                       # NVlabs/motionbricks, the commit read on 2026-11-29
[ -x "$M/venv/bin/python" ] || "$FILMPY" -m venv "$M/venv"
"$M/venv/bin/pip" install -q numpy==1.26.4 onnx==1.23.2 safetensors==0.8.0 protobuf==7.36.1 onnxruntime==1.32.0
"$M/venv/bin/pip" install -q --index-url https://download.pytorch.org/whl/cpu torch==2.14.0+cpu
[ -d "$M/dl/mb_repo" ] || GIT_LFS_SKIP_SMUDGE=1 git clone -q https://github.com/NVlabs/motionbricks.git "$M/dl/mb_repo"
git -C "$M/dl/mb_repo" checkout -q "$REV"
RIG="$M/dl/lfs/soma_model_rig.npz"                                   # the exporter's one Git LFS asset, fetched alone (the clone skips LFS)
[ -f "$RIG" ] || curl -sfL -o "$RIG" "https://media.githubusercontent.com/media/NVlabs/motionbricks/$REV/tools/onnx/assets/soma_model_rig.npz"
echo "a3a349e4dd10b13731528c8613bd564629df9b8444201bd9278a5c414ffd2b40  $RIG" | sha256sum -c -
"$M/venv/bin/pip" install -q --no-deps "$M/dl/mb_repo/tools/onnx"
cp "$RIG" "$("$M/venv/bin/python" -c 'import motionbricks_onnx,os;print(os.path.dirname(motionbricks_onnx.__file__))')/assets/soma_model_rig.npz"
cd "$M/dl/ckpt/MotionBricks"
mkdir -p soma; curl -sfL -o soma/SHA256SUMS https://huggingface.co/nvidia/MotionBricks/resolve/main/soma/SHA256SUMS
for f in README.md manifest.json $(awk '{print $2}' soma/SHA256SUMS | sed "s/^'//;s/'$//"); do
  [ -f "soma/$f" ] || { mkdir -p "soma/$(dirname "$f")"; curl -sfL -o "soma/$f" "https://huggingface.co/nvidia/MotionBricks/resolve/main/soma/$f"; }
done
(cd soma && sha256sum -c --quiet SHA256SUMS)
P=soma/soma-v6-nova-4n8g-ea43dd8-fp32-v1/mmm-v6-soma-pose-nova-4n8g-ea43dd8-fp32-v1/version_0/skeleton/joints.npy
cp "$P" "$M/soma_joints.npy"; cp "$RIG" "$M/soma_model_rig.npz"
cd "$M/onnx"; [ -f mmm_v6_soma_fp32.onnx ] || "$M/venv/bin/motionbricks-onnx" --model soma --checkpoints "$M/dl/ckpt/MotionBricks/soma" --output mmm_v6_soma_fp32.onnx
echo "856419dc72aeb14e591eebf4dd0ea05734a2506ddb00bcd39dd6dac2ad60f4fb  mmm_v6_soma_fp32.onnx" | sha256sum -c -
