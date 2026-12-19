#!/bin/sh
# The Strata launch film. Render its sources first: ../course-poster (sh build.sh, sh build.sh comic),
# ../weather and ../step6. capture.mjs refreshes the Studio screenshots.
set -e
cd "$(dirname "$0")"
node make.mjs
node ../../src/cli.js render launch.json -o launch.mp4 "$@"
