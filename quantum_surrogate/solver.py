"""Exact reference solver: 1D time-dependent Schrodinger equation (hbar=m=1),
periodic box, Strang split-step Fourier. Batched in torch."""
import math, torch

N, L = 128, 10.0
x = torch.arange(N) * (L / N)
k = 2 * math.pi * torch.fft.fftfreq(N, d=L / N)


def random_potential(B, g):
    """Smooth random potential: a few Fourier modes + a gaussian well/barrier."""
    V = torch.zeros(B, N)
    for m in range(1, 4):
        a = (torch.rand(B, 1, generator=g) - .5) * 4 / m
        ph = torch.rand(B, 1, generator=g) * 2 * math.pi
        V += a * torch.cos(2 * math.pi * m * x / L + ph)
    c = torch.rand(B, 1, generator=g) * L
    w = 0.5 + torch.rand(B, 1, generator=g)
    h = (torch.rand(B, 1, generator=g) - .5) * 10
    d = (x - c + L / 2) % L - L / 2
    return V + h * torch.exp(-d ** 2 / (2 * w ** 2))


def random_psi0(B, g):
    c = torch.rand(B, 1, generator=g) * L
    s = 0.4 + 0.6 * torch.rand(B, 1, generator=g)
    p = (torch.rand(B, 1, generator=g) - .5) * 6
    d = (x - c + L / 2) % L - L / 2
    psi = torch.exp(-d ** 2 / (4 * s ** 2)) * torch.exp(1j * p * x)
    return psi / (psi.abs() ** 2).sum(1, keepdim=True).mul(L / N).sqrt()


def evolve(psi, V, T, dt=0.005):
    """Advance psi by time T with Strang splitting (unitary, 2nd order)."""
    n = round(T / dt); dt = T / n
    half = torch.exp(-0.5j * V * dt)
    kin = torch.exp(-0.5j * k ** 2 * dt)
    for _ in range(n):
        psi = half * psi
        psi = torch.fft.ifft(kin * torch.fft.fft(psi))
        psi = half * psi
    return psi


def norm(psi):
    return (psi.abs() ** 2).sum(-1) * (L / N)
