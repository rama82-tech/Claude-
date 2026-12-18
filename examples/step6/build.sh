#!/bin/sh
# Step 6 demo: 16-bit colour, batch versions from a CSV, and handing an edit to an editing app.
# Needs the step 5 footage (../cleanup/build.sh makes plate.mp4 and plate-clean.mp4).
set -e
cd "$(dirname "$0")"
S=../../src/cli.js
node make-parts.mjs                                    # sky.json, sky16.json, card.json, people.csv, edit.json
node $S render sky.json -o sky8.mp4                    # the same dusk sky composited at 8 bits...
node $S render sky16.json -o sky16.mp4                 # ...and at 16 ("bitDepth": 16)
node $S batch card.json --data people.csv -o "cards/{{#}}.mp4"      # one name card per row
node $S export-timeline edit.json -o edit.otio         # tracks + edit-graphics.mov (ProRes 4444, alpha)
node $S export-timeline edit.json -o edit.fcpxml --no-graphics
node $S export-timeline edit.json -o edit.xml --no-graphics
node $S render edit.json -o edit.mp4                   # the cut itself, to play above its tracks
node $S run make.mjs                                   # the reel scene, drawn from edit.otio
node $S render step6.json -o step6.mp4 "$@"
