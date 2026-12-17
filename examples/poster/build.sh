#!/bin/sh
# Step-4 demo: a layered Photoshop file in, an animated video and a Lottie file out.
#   1. make-poster.mjs writes poster.psd (a synthwave poster: sky, sun, a group of ridges, a grid, two text layers)
#   2. strata import-psd turns it into poster.json: one layer per Photoshop layer, text still editable
#   3. animate.mjs animates it the way an agent would, using two effect plugins from ../../plugins
#   4. render to video, and export a Lottie file (it lists what Lottie cannot carry, such as plugin effects)
set -e
cd "$(dirname "$0")"
STRATA="node ../../src/cli.js"
node make-poster.mjs
$STRATA import-psd poster.psd -o poster.json --duration 150
node animate.mjs
$STRATA render poster.json -o poster.mp4
$STRATA export-lottie poster.json -o poster.lottie.json
