#!/bin/sh
# Three print-style posters: writes the scenes, renders each to MP4.
set -e
cd "$(dirname "$0")"
node make.mjs
for f in overprint sticker rings; do node ../../src/cli.js render $f.json -o $f.mp4; done
