#!/usr/bin/env bash
# Authors every model and scene in headless Blender (the `bpy` Python module: Blender 5.3, Python 3.13).
#   python3.13 -m venv .venv-bpy && .venv-bpy/bin/pip install bpy==5.3.1     (once)
#   BPY_PYTHON=.venv-bpy/bin/python npm run blender [character vehicles props scenes]
# Then `npm run models` meshopt-compresses the output into public/models and builds the ozz files.
set -euo pipefail
cd "$(dirname "$0")/../.."
PY="${BPY_PYTHON:-python3}"
mkdir -p build/blender
node scripts/blender/dump-vehicle-types.mjs
STEPS=("$@")
[ ${#STEPS[@]} -eq 0 ] && STEPS=(character vehicles props scenes)
for s in "${STEPS[@]}"; do
  echo "== blender/$s.py"
  "$PY" -I "blender/$s.py"
done
