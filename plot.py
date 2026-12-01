"""python plot.py results/classical results/hybrid -> results/compare.png"""
import sys, json
import numpy as np
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
import csv

fig, ax = plt.subplots(1, 2, figsize=(11, 4))
for d in sys.argv[1:]:
    by = {}
    for r in csv.DictReader(open(f"{d}/metrics.csv")):
        by.setdefault(int(r["seed"]), []).append(float(r["reward"]))
    arr = np.array(list(by.values()))
    k = 10
    sm = np.array([np.convolve(x, np.ones(k) / k, mode="valid") for x in arr])
    m, s = sm.mean(0), sm.std(0)
    name = json.load(open(f"{d}/summary.json"))
    label = f'{name["kind"]} ({name["params"]} params)'
    ax[0].plot(m, label=label); ax[0].fill_between(range(len(m)), m - s, m + s, alpha=0.2)
    ev = {}
    for run in name["runs"]:
        for g, v in run["eval_by_gravity"].items(): ev.setdefault(float(g), []).append(v)
    gs = sorted(ev); ax[1].errorbar(gs, [np.mean(ev[g]) for g in gs], [np.std(ev[g]) for g in gs], marker="o", label=label, capsize=3)
ax[0].set(title="Training reward (10-ep avg, mean±std over seeds)", xlabel="episode", ylabel="reward"); ax[0].legend()
ax[1].set(title="Eval reward at different gravity (trained at -10)", xlabel="gravity", ylabel="reward"); ax[1].legend()
plt.tight_layout(); plt.savefig("results/compare.png", dpi=120); print("saved results/compare.png")
