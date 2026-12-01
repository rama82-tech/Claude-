import torch
from qexp.models import build, n_params

def test_shapes():
    for kind in ["classical", "hybrid"]:
        m = build(kind)
        assert m(torch.zeros(5, 8)).shape == (5, 4)
        assert n_params(m) > 0

def test_hybrid_gradients_reach_circuit():
    m = build("hybrid")
    m(torch.randn(3, 8)).sum().backward()
    assert m.weights.grad is not None and m.weights.grad.abs().sum() > 0
