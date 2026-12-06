# Quantum surrogate: neural nets vs. exact Schrodinger solvers

Fourier Neural Operators (`model.py`) learn to advance psi(t)->psi(t+T) for random potentials V.
Exact references: `solver.py` (1D), `solver2d.py` (2D), split-step Fourier, hbar=m=1, periodic box.
Run: `pip install torch numpy matplotlib && python train_1d.py` / `python train_2d.py` (CPU).

## 1D ablation (100 unseen systems, 16-step rollout) -> results_1d.png
| variant | err@1 | err@16 | norm@16 | energy drift |
|---|---|---|---|---|
| baseline | 2.3% | 18.1% | 1.071 | 10.0 |
| + norm-preserving output | 2.3% | 17.9% | 1.000 | 8.7 |
| + norm + energy loss | 6.0% | 28.2% | 1.000 | 13.2 |
| + norm + low-pass output | 3.8% | 6.7% | 1.000 | 1.5 |
| + norm + low-pass + small energy loss | 5.9% | 17.9% | 1.000 | 6.6 |

Low-pass filtering the output (removing high-k noise) was the only big win. The energy-conservation
loss hurt: kinetic energy weights modes by k^2, so it is dominated by high-k noise.

## 2D (64x64, T=0.5, 50 unseen systems, 8-step rollout) -> results_2d.png
rel-L2 error 11.1% / 14.4% / 17.8% at steps 1/4/8, norm exactly 1. Train error 7.9% (only 1200 pairs).
Speed: net 158 ms vs exact solver 13 ms per step on CPU, i.e. the net is ~12x SLOWER here.
