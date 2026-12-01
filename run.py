"""python run.py --kind hybrid --seeds 0 1 2 --episodes 300 --out results/hybrid"""
import argparse, csv, json, os
from qexp.dqn import train, evaluate
from qexp.models import n_params

GRAVITIES = [-4.0, -7.0, -10.0, -12.0]

p = argparse.ArgumentParser()
p.add_argument("--kind", choices=["classical", "hybrid"], required=True)
p.add_argument("--seeds", type=int, nargs="+", default=[0])
p.add_argument("--episodes", type=int, default=300)
p.add_argument("--hidden", type=int, default=16)
p.add_argument("--qubits", type=int, default=4)
p.add_argument("--layers", type=int, default=2)
p.add_argument("--eval-episodes", type=int, default=5)
p.add_argument("--out", required=True)
a = p.parse_args()
kw = {"hidden": a.hidden} if a.kind == "classical" else {"n_qubits": a.qubits, "n_layers": a.layers}
os.makedirs(a.out, exist_ok=True)
rows, summary = [], {"kind": a.kind, "model_kw": kw, "episodes": a.episodes, "runs": []}
for seed in a.seeds:
    model, hist = train(a.kind, a.episodes, seed, model_kw=kw)
    rows += [(seed, i, r) for i, r in enumerate(hist)]
    ev = {g: evaluate(model, g, a.eval_episodes) for g in GRAVITIES}
    summary["params"] = n_params(model)
    summary["runs"].append({"seed": seed, "eval_by_gravity": ev})
    print("eval", seed, ev, flush=True)
with open(os.path.join(a.out, "metrics.csv"), "w", newline="") as f:
    w = csv.writer(f); w.writerow(["seed", "episode", "reward"]); w.writerows(rows)
json.dump(summary, open(os.path.join(a.out, "summary.json"), "w"), indent=2)
