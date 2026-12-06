# Quantum surrogate: neural net vs. exact Schrodinger solver

1D time-dependent Schrodinger equation (hbar=m=1, periodic box). `solver.py` is the exact
split-step Fourier reference; `model.py` is a Fourier Neural Operator that learns to advance
psi by T=0.25 for a random potential V(x). `train.py` generates data, trains (CPU, ~minutes)
and evaluates autoregressive rollouts on unseen systems -> `results.png`.

Run: `pip install torch numpy matplotlib && python train.py`

Results (held-out systems): rel-L2 error 2.3% after 1 step, 7.4% after 8, 18% after 16;
norm drifts to 1.07 (the net is not unitary). At N=128 the exact solver is already as fast
as the net, so there is no speedup yet.
