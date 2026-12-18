#!/bin/sh
# Run summary: a running app's personal-best screen, built from the shape tools.
set -e
cd "$(dirname "$0")"
node make.mjs
node ../../src/cli.js render run-badge.json -o run-badge.mp4 "$@"
