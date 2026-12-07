#!/bin/bash
PY=${PY:-python3}; cd "$(dirname "$0")"; mkdir -p villa_out
for n in ${STAGES:-0 1 2 3 4 5 6 7}; do
  s=$(date +%s)
  $PY villa.py --stage $n --out villa_out/stage-$n.png --samples 256 > villa_out/stage-$n.log 2>&1
  echo "stage $n: $(( $(date +%s) - s )) s" >> villa_out/times.txt
done
echo ALLDONE >> villa_out/times.txt
