#!/bin/bash
# 3 seeds x 2 models in parallel, 1 thread each. Usage: ./launch.sh EPISODES
EP=${1:-200}
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
for k in classical hybrid; do
  for s in 0 1 2; do
    python3 run.py --kind $k --seeds $s --episodes $EP --eval-episodes 5 --out results/${k}_s$s > results/${k}_s$s.log 2>&1 &
  done
done
wait
