"""Fourier Neural Operators (1D and 2D) for psi(t) -> psi(t+T), given potential V.
unitary_norm=True rescales the output so total probability is exactly 1."""
import torch, torch.nn as nn


class SpecConv1d(nn.Module):
    def __init__(s, c, modes):
        super().__init__(); s.m = modes
        s.w = nn.Parameter(torch.randn(c, c, modes, dtype=torch.cfloat) / c)

    def forward(s, u):
        U = torch.fft.rfft(u); out = torch.zeros_like(U)
        out[..., :s.m] = torch.einsum("bix,iox->box", U[..., :s.m], s.w)
        return torch.fft.irfft(out, n=u.shape[-1])


class SpecConv2d(nn.Module):
    def __init__(s, c, modes):
        super().__init__(); s.m = modes
        s.w1 = nn.Parameter(torch.randn(c, c, modes, modes, dtype=torch.cfloat) / c)
        s.w2 = nn.Parameter(torch.randn(c, c, modes, modes, dtype=torch.cfloat) / c)

    def forward(s, u):
        m = s.m; U = torch.fft.rfft2(u); out = torch.zeros_like(U)
        out[:, :, :m, :m] = torch.einsum("bixy,ioxy->boxy", U[:, :, :m, :m], s.w1)
        out[:, :, -m:, :m] = torch.einsum("bixy,ioxy->boxy", U[:, :, -m:, :m], s.w2)
        return torch.fft.irfft2(out, s=u.shape[-2:])


class FNO(nn.Module):
    def __init__(s, dim=1, width=48, modes=24, depth=4, unitary_norm=False, lowpass=False):
        super().__init__()
        Conv, Spec = (nn.Conv1d, SpecConv1d) if dim == 1 else (nn.Conv2d, SpecConv2d)
        s.dim, s.unitary_norm, s.lowpass, s.modes = dim, unitary_norm, lowpass, modes
        s.lift = Conv(3 + dim, width, 1)          # Re psi, Im psi, V, coordinates
        s.spec = nn.ModuleList(Spec(width, modes) for _ in range(depth))
        s.skip = nn.ModuleList(Conv(width, width, 1) for _ in range(depth))
        s.proj = nn.Sequential(Conv(width, 96, 1), nn.GELU(), Conv(96, 2, 1))

    def coords(s, V):
        n = V.shape[-1]; g = torch.linspace(0, 1, n)
        if s.dim == 1: return g.expand_as(V)[:, None]
        gx, gy = torch.meshgrid(g, g, indexing="ij")
        return torch.stack([gx, gy]).expand(V.shape[0], -1, -1, -1)

    def forward(s, psi, V):
        h = torch.cat([psi.real[:, None], psi.imag[:, None], V[:, None], s.coords(V)], 1)
        h = s.lift(h)
        for sp, sk in zip(s.spec, s.skip): h = nn.functional.gelu(sp(h) + sk(h))
        o = s.proj(h); out = torch.complex(o[:, 0], o[:, 1])
        if s.lowpass:                              # smooth V => no physical content above the kept modes
            F = torch.fft.fftn(out, dim=tuple(range(1, out.ndim)))
            for d in range(1, out.ndim):
                f = torch.fft.fftfreq(out.shape[d]) * out.shape[d]
                sh = [1] * out.ndim; sh[d] = -1
                F = F * (f.abs() <= s.modes).reshape(sh)
            out = torch.fft.ifftn(F, dim=tuple(range(1, out.ndim)))
        if s.unitary_norm:                         # probability conserved by construction
            ax = tuple(range(1, out.ndim))
            out = out / (out.abs() ** 2).sum(ax, keepdim=True).sqrt() * (psi.abs() ** 2).sum(ax, keepdim=True).sqrt()
        return out
