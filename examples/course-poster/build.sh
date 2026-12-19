#!/bin/sh
# The motion-design course poster in Strata, chapter by chapter, and its comic cut.
# sh build.sh          renders poster.mp4
# sh build.sh comic    renders poster-comic.mp4 (on twos, impact frames, halftone, misregistration, speed lines)
set -e
cd "$(dirname "$0")"
node make.mjs
if [ "$1" = comic ]; then shift; node ../../src/cli.js render poster-comic.json -o poster-comic.mp4 "$@"
else node ../../src/cli.js render poster.json -o poster.mp4 "$@"; fi
