"""Fourier Neural Operator: maps (Re psi, Im psi, V) at t -> (Re psi, Im psi) at t+T."""
import torch, torch.nn as nn


class SpectralConv(nn.Module):
    def __init__(s, c, modes):
        super().__init__(); s.modes = modes
        s.w = nn.Parameter(torch.randn(c, c, modes, dtype=torch.cfloat) / c)

    def forward(s, u):
        U = torch.fft.rfft(u)
        out = torch.zeros_like(U)
        out[..., :s.modes] = torch.einsum("bix,iox->box", U[..., :s.modes], s.w)
        return torch.fft.irfft(out, n=u.shape[-1])


class FNO(nn.Module):
    def __init__(s, width=48, modes=24, depth=4):
        super().__init__()
        s.lift = nn.Conv1d(4, width, 1)       # +1 channel for x coordinate
        s.spec = nn.ModuleList(SpectralConv(width, modes) for _ in range(depth))
        s.skip = nn.ModuleList(nn.Conv1d(width, width, 1) for _ in range(depth))
        s.proj = nn.Sequential(nn.Conv1d(width, 96, 1), nn.GELU(), nn.Conv1d(96, 2, 1))

    def forward(s, psi, V):
        xs = torch.linspace(0, 1, psi.shape[-1]).expand_as(V)
        h = s.lift(torch.stack([psi.real, psi.imag, V, xs], 1))
        for sp, sk in zip(s.spec, s.skip):
            h = nn.functional.gelu(sp(h) + sk(h))
        o = s.proj(h)
        return torch.complex(o[:, 0], o[:, 1]) + psi * 0  # predicts psi(t+T) directly
