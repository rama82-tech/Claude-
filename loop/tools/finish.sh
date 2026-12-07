#!/bin/bash
# usage: finish.sh in240.mp4 audio.wav out.mp4
# 4 sub-frames (240 fps) are blended into every 60 fps frame = real film-style motion blur,
# then the synthesised audio is muxed in.
set -e
IN=$1; WAV=$2; OUT=$3
ffmpeg -v error -y -i "$IN" -i "$WAV" \
 -vf "tmix=frames=4:weights='1 2 2 1',select='eq(mod(n\,4)\,3)',setpts=N/(60*TB),format=yuv420p" \
 -r 60 -c:v libx264 -preset slow -crf 13 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
 -c:a aac -b:a 256k -ar 48000 -ac 2 -movflags +faststart -t 20 "$OUT"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,duration -of default=nw=1 "$OUT"
