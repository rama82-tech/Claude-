#!/bin/sh
# The motion-design course poster in Strata, chapter by chapter.
set -e
cd "$(dirname "$0")"
node make.mjs
node ../../src/cli.js render poster.json -o poster.mp4 "$@"
