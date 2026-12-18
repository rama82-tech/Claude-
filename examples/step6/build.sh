#!/bin/sh
# Step 6 demo: launch ads for a water bottle in six colours, made with batch rendering, 16-bit colour and an editor handoff.
# Needs the step 5 footage (../cleanup/build.sh makes plate-clean.mp4).
set -e
cd "$(dirname "$0")"
S=../../src/cli.js
node make-parts.mjs                                    # ad.json, colours.csv, grade.json, grade16.json, edit.json, lineup.json
node $S batch ad.json --data colours.csv -o "ads/{{colour}}.mp4"   # one ad per colourway
node $S render grade.json -o grade8.mov                # the Slate ad graded, composited at 8 bits...
node $S render grade16.json -o grade16.mov             # ...and at 16 ("bitDepth": 16); 10-bit ProRes keeps the steps
node $S export-timeline edit.json -o edit.otio         # tracks + edit-graphics.mov (ProRes 4444, alpha)
node $S export-timeline edit.json -o edit.fcpxml --no-graphics
node $S export-timeline edit.json -o edit.xml --no-graphics
node $S render edit.json -o edit.mp4                   # the cut itself, to play above its tracks
node $S render lineup.json -o lineup.mov               # all six bottles
node $S run make.mjs                                   # the case-study scene, its tracks drawn from edit.otio
node $S render step6.json -o step6.mp4 "$@"            # a 16-bit scene too, so the graded backdrop stays smooth
