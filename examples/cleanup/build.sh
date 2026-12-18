#!/bin/sh
# Step 5 demo: AI matte + content-aware fill on a moving shot, shown in a template-driven reel.
set -e
cd "$(dirname "$0")"
S=../../src/cli.js
# 1. the footage (a stand-in for a phone clip)
node make-plate.mjs
node $S render plate.json -o plate.mp4
# 2. a scene that uses it
cat > shot.json <<'JSON'
{
  "version": 1,
  "main": "shot",
  "assets": { "plate": { "type": "video", "src": "plate.mp4" } },
  "compositions": {
    "shot": { "width": 960, "height": 540, "fps": 30, "duration": 90, "layers": [ { "id": "plate", "type": "video", "asset": "plate" } ] }
  }
}
JSON
# 3. one click on the ball, one on its shadow -> matte layer "ball" (plate-ball.mp4)
node $S matte shot.json --layer plate --at 110,280 --add 160,318 --name ball --choke=-3
# 4. remove it -> clean plate layer "plate-clean" (plate-clean.mp4)
node $S fill shot.json --layer plate --grow 6
# 5. the reel; it opens the matte section on the clip's first frame
ffmpeg -v error -y -i plate.mp4 -frames:v 1 plate-first.png
ffmpeg -v error -y -i plate-ball.mp4 -frames:v 1 plate-ball-first.png
#    (a template: try --set title="BYE BYE BALL" --set accent="#ff4f9a")
node make.mjs
node $S render cleanup.json -o cleanup.mp4 "$@"
