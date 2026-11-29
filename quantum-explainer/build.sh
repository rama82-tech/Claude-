#!/bin/sh
# One-command rebuild: voice, timing, picture, mix, final MP4. Needs the Lemo-Opuscar library and ffmpeg.
set -e
LIB=${LIB:-$HOME/lemo-opuscar}
HERE=$(cd "$(dirname "$0")" && pwd)
PY="$LIB/.venv/bin/python"
cd "$LIB"
"$PY" core/tts/tts.py "$HERE/lines.json" "$HERE/vo"
cd "$HERE" && "$PY" timing.py && cd "$LIB"
node core/render/events.mjs "$HERE" --size 1080x1920
node core/render/video.mjs "$HERE" --size 1080x1920 --fps 30 --workers 5 --out "$HERE/out/video.mp4"
cd "$HERE"
LIB="$LIB" "$PY" mix.py
M=$(ffmpeg -hide_banner -i mix.wav -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
g(){ echo "$M" | python3 -c "import json,sys;print(json.load(sys.stdin)['$1'])"; }
ffmpeg -hide_banner -loglevel error -y -i out/video.mp4 -i mix.wav -map 0:v -map 1:a -c:v copy \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,aresample=48000" \
  -c:a aac -b:a 256k -shortest -movflags +faststart quantum-explainer.mp4
ffmpeg -loglevel error -y -ss 64 -i quantum-explainer.mp4 -frames:v 1 -q:v 2 poster.jpg
echo "done: $HERE/quantum-explainer.mp4"
