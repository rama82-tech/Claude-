"""2D version: FNO surrogate for the 2D Schrodinger equation, vs exact split-step solver."""
import time, torch, matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
import solver2d as S; from model import FNO
torch.set_num_threads(4); torch.manual_seed(0); g = torch.Generator().manual_seed(0)
T, NTRAJ, NSTEP, EP, BS = 0.5, 200, 6, 40, 32

def make(B, steps):
    V, psi = S.random_potential(B, g), S.random_psi0(B, g); tr = [psi]
    for _ in range(steps): tr.append(S.evolve(tr[-1], V, T))
    return V, torch.stack(tr, 1)

t0 = time.time(); V, tr = make(NTRAJ, NSTEP); Vt, trt = make(50, 8); print(f"data {time.time()-t0:.0f}s", flush=True)
X0, X1 = tr[:, :-1].reshape(-1, S.N, S.N), tr[:, 1:].reshape(-1, S.N, S.N)
VV = V[:, None].expand(-1, NSTEP, -1, -1).reshape(-1, S.N, S.N)
rel = lambda a, b: ((a - b).abs() ** 2).sum((-2, -1)).sqrt() / (b.abs() ** 2).sum((-2, -1)).sqrt()

net = FNO(2, 24, 12, 4, unitary_norm=True, lowpass=True)
opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-5)
spe = (len(X0) + BS - 1) // BS; sch = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, total_steps=EP * spe)
t0 = time.time()
for ep in range(EP):
    p = torch.randperm(len(X0)); tot = 0
    for i in range(0, len(p), BS):
        j = p[i:i + BS]; loss = rel(net(X0[j], VV[j]), X1[j]).mean()
        opt.zero_grad(); loss.backward(); opt.step(); sch.step(); tot += loss.item() * len(j)
    if ep % 5 == 4 or ep == 0: print(f"epoch {ep+1:2d} train {tot/len(p):.4f}  ({time.time()-t0:.0f}s)", flush=True)

net.eval(); errs, norms = [], []
with torch.no_grad():
    psi = trt[:, 0]
    for s in range(1, 9):
        psi = net(psi, Vt); errs.append(rel(psi, trt[:, s]).mean().item()); norms.append(S.norm(psi).mean().item())
    ts, tn = [], []
    for _ in range(3):
        t0 = time.time(); net(trt[:, 0], Vt); tn.append(time.time() - t0)
        t0 = time.time(); S.evolve(trt[:, 0], Vt, T); ts.append(time.time() - t0)
tn, ts = min(tn), min(ts)
print("2D rollout rel-L2 @1,4,8:", [f"{errs[i]:.3f}" for i in (0, 3, 7)], f" norm@8 {norms[7]:.4f}")
print(f"one step (T={T}), 50 systems: net {tn*1e3:.0f} ms vs solver {ts*1e3:.0f} ms -> {ts/tn:.1f}x faster")
torch.save(net.state_dict(), "fno2d.pt")
fig, ax = plt.subplots(1, 4, figsize=(17, 4)); e = lambda a: ax.imshow
ex, pr = trt[0, 8].abs() ** 2, psi[0].abs() ** 2; vm = max(ex.max(), pr.max())
for a, im, t in [(ax[0], Vt[0], "potential V"), (ax[1], ex, "|ψ|² exact, t=4"), (ax[2], pr, "|ψ|² neural net"), (ax[3], (ex - pr).abs(), "abs difference")]:
    h = a.imshow(im.T, origin="lower", extent=[0, 10, 0, 10], vmax=None if t in ("potential V", "abs difference") else vm); a.set_title(t); plt.colorbar(h, ax=a)
plt.tight_layout(); plt.savefig("results_2d.png", dpi=110)
