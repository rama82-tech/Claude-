#!/bin/bash
# usage: finish8.sh A_240.mp4 B_240.mp4 audio.wav out.mp4
# interleave the two passes into one 480 fps stream, blend 8 sub-frames per 60 fps frame, mux audio
set -e
A=$1; B=$2; WAV=$3; OUT=$4
ffmpeg -v error -y -i "$A" -i "$B" -i "$WAV" -filter_complex \
"[0:v]setpts=(2*N)/(480*TB)[a];[1:v]setpts=(2*N+1)/(480*TB)[b];[a][b]interleave,tmix=frames=8:weights='1 2 3 4 4 3 2 1',select='eq(mod(n\,8)\,7)',setpts=N/(60*TB),format=yuv420p[v]" \
 -map "[v]" -map 2:a -r 60 -c:v libx264 -preset slow -crf 13 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
 -c:a aac -b:a 256k -ar 48000 -ac 2 -movflags +faststart -t 20 "$OUT"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,duration -of default=nw=1 "$OUT"
