#!/bin/sh
# The photo-looks reel. For one photo: node ../../src/cli.js restyle photo.jpg --look film
set -e
cd "$(dirname "$0")"
node make.mjs
node ../../src/cli.js render looks.json -o looks.mp4
