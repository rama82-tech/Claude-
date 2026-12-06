import time, torch, matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from solver import *; from model import FNO
torch.manual_seed(0); g = torch.Generator().manual_seed(0)
T = 0.25                               # macro time step the network learns
NTRAJ, NSTEP = 600, 8

def make(B, steps):
    V, psi = random_potential(B, g), random_psi0(B, g)
    traj = [psi]
    for _ in range(steps): traj.append(evolve(traj[-1], V, T))
    return V, torch.stack(traj, 1)      # (B, steps+1, N)

t0 = time.time(); V, tr = make(NTRAJ, NSTEP); print(f"data: {time.time()-t0:.0f}s")
Vt, trt = make(100, 16)                 # held-out, longer rollouts
X0 = tr[:, :-1].reshape(-1, N); X1 = tr[:, 1:].reshape(-1, N)
VV = V[:, None].expand(-1, NSTEP, -1).reshape(-1, N)

net = FNO(); opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-5)
EP = 60; sched = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, total_steps=EP * ((len(X0) + 127) // 128))
rel = lambda a, b: ((a - b).abs() ** 2).sum(-1).sqrt() / (b.abs() ** 2).sum(-1).sqrt()
for ep in range(EP):
    p = torch.randperm(len(X0)); tot = 0
    for i in range(0, len(p), 128):
        j = p[i:i + 128]
        loss = rel(net(X0[j], VV[j]), X1[j]).mean()
        opt.zero_grad(); loss.backward(); opt.step(); sched.step(); tot += loss.item() * len(j)
    if ep % 10 == 9 or ep == 0: print(f"epoch {ep+1:3d}  train rel-L2 {tot/len(p):.4f}", flush=True)

# --- evaluation: autoregressive rollout vs exact solver on unseen systems ---
net.eval()
with torch.no_grad():
    psi = trt[:, 0]; errs, norms = [], []
    for s in range(1, 17):
        psi = net(psi, Vt); errs.append(rel(psi, trt[:, s]).mean().item()); norms.append(norm(psi).mean().item())
    t0 = time.time(); net(trt[:, 0], Vt); tn = time.time() - t0
t0 = time.time(); evolve(trt[:, 0], Vt, T); ts = time.time() - t0
print("rollout rel-L2 error at steps 1,4,8,16:", [f"{errs[i]:.3f}" for i in (0, 3, 7, 15)])
print(f"norm after 16 steps (exact=1): {norms[-1]:.3f}")
print(f"one step, 100 systems: net {tn*1e3:.1f} ms vs solver {ts*1e3:.0f} ms ({ts/tn:.0f}x)")
torch.save(net.state_dict(), "fno.pt")

fig, ax = plt.subplots(1, 3, figsize=(15, 4))
ax[0].plot(range(1, 17), errs, "o-"); ax[0].set(xlabel="rollout step", ylabel="rel L2 error", title="Error vs exact solver (unseen systems)")
ax[1].plot(range(1, 17), norms, "o-"); ax[1].axhline(1, c="k", ls="--"); ax[1].set(xlabel="rollout step", ylabel="∫|ψ|²", title="Norm conservation")
with torch.no_grad():
    psi = trt[0:1, 0]
    for _ in range(8): psi = net(psi, Vt[0:1])
ax[2].plot(x, trt[0, 8].abs() ** 2, label="exact"); ax[2].plot(x, psi[0].abs() ** 2, "--", label="neural net")
ax[2].plot(x, Vt[0] / 20, c="gray", alpha=.5, label="V (scaled)"); ax[2].legend(); ax[2].set(title="|ψ|² after t=2.0", xlabel="x")
plt.tight_layout(); plt.savefig("results.png", dpi=110)
