#!/bin/sh
# Build one short: sh build.sh <folder> <output-name>
# Needs the Lemo-Opuscar library (LIB, default /root/lemo-opuscar) and ffmpeg 6 or newer.
set -e
LIB=${LIB:-/root/lemo-opuscar}
HERE=$(cd "$(dirname "$0")/.." && pwd)
ENG="$HERE/engine"
PY="$LIB/.venv/bin/python"
S="$HERE/$1"; OUT="$2"
mkdir -p "$S/fonts" "$S/vo" "$S/out"
cp "$ENG/index.html" "$ENG/mix.py" "$ENG/timing.py" "$ENG/srt.py" "$S/"
cp "$ENG/fonts/"* "$S/fonts/"
"$PY" -c "import json,sys;S=json.load(open(sys.argv[1]));json.dump([{'id':f'l{i+1:02}','text':l['text'],'voice':'af_heart','speed':1.02} for i,l in enumerate(S['lines'])],open(sys.argv[2],'w'),indent=1)" "$S/script.json" "$S/lines.json"
cd "$LIB" && "$PY" core/tts/tts.py "$S/lines.json" "$S/vo" > "$S/vo/tts.log" 2>&1
cd "$S" && "$PY" timing.py > timing.log && "$PY" srt.py
cd "$LIB" && node core/render/events.mjs "$S" > /dev/null
node core/render/video.mjs "$S" --size 1080x1920 --fps 30 --workers 4 --out "$S/out/video.mp4" > /dev/null
cd "$S" && LIB="$LIB" "$PY" mix.py > /dev/null
M=$(ffmpeg -hide_banner -i mix.wav -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
g(){ echo "$M" | python3 -c "import json,sys;print(json.load(sys.stdin)['$1'])"; }
ffmpeg -hide_banner -loglevel error -y -i out/video.mp4 -i mix.wav -map 0:v -map 1:a -c:v copy \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=$(g input_i):measured_TP=$(g input_tp):measured_LRA=$(g input_lra):measured_thresh=$(g input_thresh):offset=$(g target_offset):linear=true,aresample=48000" \
  -c:a aac -b:a 192k -shortest -movflags +faststart "$OUT.mp4"
ffmpeg -loglevel error -y -ss 1.5 -i "$OUT.mp4" -frames:v 1 -q:v 2 poster.jpg
cp "$OUT.mp4" "$HERE/finals/$OUT.mp4"
echo "done: $OUT"
