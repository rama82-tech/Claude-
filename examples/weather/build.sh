#!/bin/sh
# Weather cards: three glass cards (sun, a clear night, rain), drawn with shapes and gradients.
set -e
cd "$(dirname "$0")"
node make.mjs
node ../../src/cli.js render weather.json -o weather.mp4 "$@"
