"""Q-networks: a classical MLP and a hybrid quantum-classical network.

The hybrid is *simulated* on a classical CPU (PennyLane default.qubit).
It contains no physics beyond the math of qubits.
"""
import math
import torch
import torch.nn as nn


class MLP(nn.Module):
    def __init__(self, obs_dim=8, n_actions=4, hidden=16):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(obs_dim, hidden), nn.ReLU(),
            nn.Linear(hidden, hidden), nn.ReLU(),
            nn.Linear(hidden, n_actions),
        )

    def forward(self, x):
        return self.net(x)


class HybridQNet(nn.Module):
    """Linear -> angle-encode into n qubits -> variational layers -> <Z> -> Linear."""

    def __init__(self, obs_dim=8, n_actions=4, n_qubits=4, n_layers=2):
        super().__init__()
        import pennylane as qml

        self.pre = nn.Linear(obs_dim, n_qubits)
        dev = qml.device("default.qubit", wires=n_qubits)

        @qml.qnode(dev, interface="torch", diff_method="backprop")
        def circuit(inputs, weights):
            qml.AngleEmbedding(inputs, wires=range(n_qubits))
            qml.StronglyEntanglingLayers(weights, wires=range(n_qubits))
            return [qml.expval(qml.PauliZ(w)) for w in range(n_qubits)]

        shape = qml.StronglyEntanglingLayers.shape(n_layers=n_layers, n_wires=n_qubits)
        self.weights = nn.Parameter(0.1 * torch.randn(*shape))
        self.circuit = circuit
        self.post = nn.Linear(n_qubits, n_actions)

    def forward(self, x):
        z = math.pi * torch.tanh(self.pre(x))
        q = self.circuit(z, self.weights)
        q = torch.stack(q, dim=-1) if isinstance(q, (list, tuple)) else q
        return self.post(q.to(x.dtype))


def n_params(model):
    return sum(p.numel() for p in model.parameters())


def build(kind, **kw):
    if kind == "classical":
        return MLP(**kw)
    if kind == "hybrid":
        return HybridQNet(**kw)
    raise ValueError(kind)
