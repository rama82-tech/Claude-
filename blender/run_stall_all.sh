#!/bin/bash
# renders all eight stages at full size, one after another, logging wall time per stage
PY=${PY:-python3}; cd "$(dirname "$0")"
for n in ${STAGES:-0 1 2 3 4 5 6 7}; do
  s=$(date +%s)
  $PY stall.py --stage $n --out stall_out/stage-$n.png --samples 256 > stall_out/stage-$n.log 2>&1
  echo "stage $n: $(( $(date +%s) - s )) s" >> stall_out/times.txt
done
echo ALLDONE >> stall_out/times.txt
