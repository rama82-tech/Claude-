"""1D ablation: baseline vs (1) norm-preserving output vs (1+2) + physics-informed energy loss."""
import time, torch, matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from solver import *; from model import FNO
T, NTRAJ, NSTEP, EP = 0.25, 600, 8, 60
g = torch.Generator().manual_seed(0)

def make(B, steps):
    V, psi = random_potential(B, g), random_psi0(B, g); tr = [psi]
    for _ in range(steps): tr.append(evolve(tr[-1], V, T))
    return V, torch.stack(tr, 1)

def energy(psi, V):   # <psi|H|psi>, kinetic part spectral
    kin = 0.5 * (k ** 2 * torch.fft.fft(psi).abs() ** 2).sum(-1) / N * (L / N)
    return kin + (V * psi.abs() ** 2).sum(-1) * (L / N)

V, tr = make(NTRAJ, NSTEP); Vt, trt = make(100, 16)
X0, X1 = tr[:, :-1].reshape(-1, N), tr[:, 1:].reshape(-1, N)
VV = V[:, None].expand(-1, NSTEP, -1).reshape(-1, N)
# unlabeled states for the physics loss: NO solver needed, just random V and psi0
Vu, Pu = random_potential(3000, g), random_psi0(3000, g)
rel = lambda a, b: ((a - b).abs() ** 2).sum(-1).sqrt() / (b.abs() ** 2).sum(-1).sqrt()

def run(name, unitary, phys, lp=False, w=0.05):
    torch.manual_seed(0); net = FNO(1, 48, 24, 4, unitary, lp)
    opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-5)
    spe = (len(X0) + 127) // 128
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, total_steps=EP * spe)
    for ep in range(EP):
        p = torch.randperm(len(X0))
        for i in range(0, len(p), 128):
            j = p[i:i + 128]; out = net(X0[j], VV[j]); loss = rel(out, X1[j]).mean()
            if phys:
                u = torch.randint(0, len(Vu), (128,)); o = net(Pu[u], Vu[u])
                loss = loss + w * ((energy(o, Vu[u]) - energy(Pu[u], Vu[u])) ** 2).mean() \
                            + 0.5 * ((norm(o) - 1) ** 2).mean()
            opt.zero_grad(); loss.backward(); opt.step(); sch.step()
    net.eval(); errs, norms, es = [], [], []
    with torch.no_grad():
        psi = trt[:, 0]; E0 = energy(psi, Vt)
        for s in range(1, 17):
            psi = net(psi, Vt); errs.append(rel(psi, trt[:, s]).mean().item())
            norms.append(norm(psi).mean().item()); es.append((energy(psi, Vt) - E0).abs().mean().item())
    print(f"{name:28s} err@1 {errs[0]:.3f}  @8 {errs[7]:.3f}  @16 {errs[15]:.3f}  norm@16 {norms[15]:.4f}  |dE|@16 {es[15]:.3f}", flush=True)
    return errs, norms, es, net

res = {}
for name, *a in [("baseline", False, False), ("+ norm-preserving", True, False), ("+ norm + energy loss", True, True),
                 ("+ norm + low-pass", True, False, True), ("+ norm + low-pass + energy", True, True, True, 0.005)]:
    res[name] = run(name, *a)
torch.save(res["+ norm + low-pass + energy"][3].state_dict(), "fno1d.pt")
fig, ax = plt.subplots(1, 3, figsize=(15, 4))
for n, (e, nm, de, _) in res.items():
    ax[0].plot(range(1, 17), e, "o-", label=n); ax[1].plot(range(1, 17), nm, "o-"); ax[2].plot(range(1, 17), de, "o-")
ax[0].set(title="rel-L2 error vs exact", xlabel="rollout step"); ax[0].legend()
ax[1].set(title="total probability (exact = 1)", xlabel="rollout step")
ax[2].set(title="|energy drift| (exact ≈ 0)", xlabel="rollout step")
plt.tight_layout(); plt.savefig("results_1d.png", dpi=110)
