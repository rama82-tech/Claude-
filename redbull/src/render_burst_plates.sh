#!/bin/bash
# Plates for the 15 s burst spot: Cycles 256 spp + Albedo/Normal passes, denoised with OpenImageDenoise.
# Resumable (skips finished plates). Run detached:  setsid nohup bash src/render_burst_plates.sh &
#   main   2160x3840  full scene
#   clean  2160x3840  same frame without the can, rendered only in the can's region (CLEAN_BORDER in compose)
#   macro  1440x2560  bull mark + condensation close-up
cd "$(dirname "$0")/.."
P=build/plates
SPP=${SPP:-256}
mkdir -p $P
plate () {  # name env W H
  local n=$1 e=$2 w=$3 h=$4
  [ -f $P/$n.png ] && return
  env $e BURST_PASSES=$PWD/$P/$n xvfb-run -a blender -b -P src/blender_can_splash_burst.py -- \
      render 11 $P/${n}_raw.png $w $h $SPP 160 > build/log_plate_$n.txt 2>&1 &&
    python3 src/denoise_plate.py $P/${n}_raw.png $P/$n $P/$n.png >> build/log_plate_$n.txt 2>&1
  echo "$n $(date +%T)" >> $P/progress.txt
}
plate main "X=1" 2160 3840
plate clean "BURST_NOCAN=1 BURST_BORDER=0.34,0.66,0.0,0.67" 2160 3840
plate macro "BURST_VIEW=macro" 1440 2560
touch $P/DONE
