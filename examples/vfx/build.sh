#!/bin/sh
# Builds the VFX demo: renders the green-screen plate, tracks a camera lens into
# vfx.json (as the null layer "track1"), then renders the result.
set -e
cd "$(dirname "$0")"
STRATA="node ../../src/cli.js"
$STRATA render plate.json -o plate.mp4
$STRATA track vfx.json --layer plate --at 305,163 --name track1
$STRATA render vfx.json -o vfx.mp4
