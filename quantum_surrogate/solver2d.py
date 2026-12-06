"""Exact 2D split-step Fourier solver (hbar=m=1, periodic box), batched."""
import math, torch
N, L = 64, 10.0
xs = torch.arange(N) * (L / N)
X, Y = torch.meshgrid(xs, xs, indexing="ij")
kk = 2 * math.pi * torch.fft.fftfreq(N, d=L / N)
K2 = kk[:, None] ** 2 + kk[None, :] ** 2
dA = (L / N) ** 2

def wrap(d): return (d + L / 2) % L - L / 2

def random_potential(B, g):
    V = torch.zeros(B, N, N)
    for _ in range(3):
        mx, my = torch.randint(0, 3, (2,), generator=g).tolist()
        if mx == my == 0: continue
        a = (torch.rand(B, 1, 1, generator=g) - .5) * 3; ph = torch.rand(B, 1, 1, generator=g) * 6.28
        V += a * torch.cos(2 * math.pi * (mx * X + my * Y) / L + ph)
    for _ in range(2):
        cx, cy = (torch.rand(B, 1, 1, generator=g) * L for _ in range(2))
        w = 0.6 + torch.rand(B, 1, 1, generator=g); h = (torch.rand(B, 1, 1, generator=g) - .5) * 8
        V += h * torch.exp(-(wrap(X - cx) ** 2 + wrap(Y - cy) ** 2) / (2 * w ** 2))
    return V

def random_psi0(B, g):
    cx, cy = (torch.rand(B, 1, 1, generator=g) * L for _ in range(2))
    s = 0.5 + 0.5 * torch.rand(B, 1, 1, generator=g)
    px, py = ((torch.rand(B, 1, 1, generator=g) - .5) * 4 for _ in range(2))
    psi = torch.exp(-(wrap(X - cx) ** 2 + wrap(Y - cy) ** 2) / (4 * s ** 2)) * torch.exp(1j * (px * X + py * Y))
    return psi / norm(psi)[:, None, None].sqrt()

def evolve(psi, V, T, dt=0.01):
    n = round(T / dt); dt = T / n
    half = torch.exp(-0.5j * V * dt); kin = torch.exp(-0.5j * K2 * dt)
    for _ in range(n):
        psi = half * psi; psi = torch.fft.ifft2(kin * torch.fft.fft2(psi)); psi = half * psi
    return psi

def norm(psi): return (psi.abs() ** 2).sum((-2, -1)) * dA
