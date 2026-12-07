#!/bin/bash
# usage: sheet.sh dir cols out.png [width]
d=$1; cols=$2; out=$3; w=${4:-640}
n=$(ls $d/*.png | wc -l); rows=$(( (n + cols - 1) / cols ))
ffmpeg -v error -y -pattern_type glob -i "$d/*.png" -vf "scale=$w:-1,drawtext=text='%{metadata\:lavf.image2dec.source_basename}':x=8:y=8:fontsize=22:fontcolor=red:box=1:boxcolor=white@0.8,tile=${cols}x${rows}:padding=4:color=gray" -frames:v 1 $out
