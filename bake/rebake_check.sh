#!/usr/bin/env bash
# Rebake every character and fail if any GLB or sidecar differs from the committed one (the bake is deterministic), then validate all.
#   bake/rebake_check.sh            # from the repo root
set -euo pipefail
cd "$(dirname "$0")/.."
PY=~/Projects/Movies/ramayana/.mm/env/bin/python
ids=$($PY -c "import sys; sys.path.insert(0, 'bake'); import make; print(' '.join(make.chars()))")
for id in $ids; do flock ~/Projects/Games/.gpu.lock $PY bake/make.py "$id" 2>&1 | grep -E "^$id |Error|Traceback" ; done
git diff --exit-code --stat -- assets/chars && echo "byte-identical: $ids"
python3 bake/check_events.py assets/chars/*.json
node bake/validate.mjs assets/chars/*.glb | grep -v NODE_SKINNED
