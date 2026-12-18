#!/bin/sh
# A seamless 8-second loop of geometric tiles.
set -e
cd "$(dirname "$0")"
node make.mjs
node ../../src/cli.js render grid.json -o grid.mp4
