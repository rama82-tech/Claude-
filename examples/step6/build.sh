#!/bin/sh
# Step 6 demo: the programme of a small cinema night, made with 16-bit colour, batch rendering and an editor handoff.
# Needs the step 5 footage (../cleanup/build.sh makes plate.mp4 and plate-clean.mp4).
set -e
cd "$(dirname "$0")"
S=../../src/cli.js
node make-parts.mjs                                    # sky.json, sky16.json, card.json, programme.csv, edit.json
node $S render sky.json -o sky8.mov                    # the cover sky, its exposure lifted, composited at 8 bits...
node $S render sky16.json -o sky16.mov                 # ...and at 16 ("bitDepth": 16); 10-bit ProRes keeps the steps
node $S batch card.json --data programme.csv -o "cards/{{no}}.mp4"   # one film card per row
node $S export-timeline edit.json -o edit.otio         # tracks + edit-graphics.mov (ProRes 4444, alpha)
node $S export-timeline edit.json -o edit.fcpxml --no-graphics
node $S export-timeline edit.json -o edit.xml --no-graphics
node $S render edit.json -o edit.mp4                   # the cut itself, to play above its tracks
node $S run make.mjs                                   # the reel scene, its tracks drawn from edit.otio
node $S render step6.json -o step6.mp4 "$@"            # a 16-bit scene too, so the sky stays smooth in the MP4
