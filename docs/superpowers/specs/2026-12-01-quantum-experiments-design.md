# Quantum ML Experiment Framework — Design

Date: 2026-12-01 · Status: draft, awaiting approval

## Intent and why

The user wants a place to run **experiments** with models that use "quantum data",
starting from the Lunar Lander DQN repo (`siddharth-movaliya/Lunar-Lander-AI`:
a classical Keras DQN on Gym LunarLander, 8-number state, 4 actions).
"Quantum data" was left open in conversation; the user chose a **framework with
swappable pieces** (environment/dataset, encoder, model) so more than one
interpretation can be tried. Success = they can change one config value and
compare classical vs quantum runs on the same task.

## Goals

- One experiment runner driven by a config file: task + encoder + model + seed.
- Task 1 (first experiment): LunarLander DQN, classical baseline vs hybrid
  quantum-classical Q-network (small variational circuit, simulated on CPU).
- Task 2 (second, small): a simulated quantum dataset (random-circuit measurement
  outcomes / small spin-system states) with a supervised classifier, classical vs hybrid.
- Every run logs metrics (reward curve or accuracy) to a results folder, reproducibly
  seeded, so runs can be compared with one plot script.

## Non-goals

- No real quantum hardware; simulation only.
- No claim of quantum advantage; no guarantee LunarLander reaches the "solved" score of 200.
- No notebook-first workflow, no GUI, no hyperparameter-search system.

## Anti-goals

- A framework so general that Task 1 doesn't run end to end quickly.
- Quantum code that can't be turned off: the classical baseline must always work.

## Constraints

- CPU only; quantum circuits are slow, so defaults are small (4–8 qubits, few layers)
  and episode counts are configurable.
- Build in `rama82-tech/claude-` (the source repo is read-only to this session);
  reuse its ideas (replay buffer, epsilon-greedy, target network) but don't copy files wholesale.
- The source repo pins old versions (gym 0.25.2, numpy 1.21, TF 2.12); the new project
  uses its own current, compatible dependencies.

## Approaches considered

- **A. Hybrid quantum DQN only** — closest to the repo, fastest to a result, but
  drops the "other kind of quantum data" interpretation.
- **B. Quantum dataset + supervised model only** — fast to iterate, but drops Lunar Lander.
- **C. Small framework covering both (chosen by the user)** — most flexible; costs
  some setup, controlled by building Task 1 first and keeping the interfaces thin.

## Design (decided)

Layout (proposed):

```
qexp/
  envs/        lunar_lander.py, quantum_dataset.py   # tasks
  encoders/    classical.py, angle.py                # state -> model input
  models/      mlp.py, hybrid.py                     # Q-net / classifier
  train/       dqn.py, supervised.py
  run.py       # python run.py configs/lander_hybrid.yaml
  plot.py      # compare result folders
configs/  results/  tests/
```

- Config selects task, encoder, model, seed, episodes/epochs, qubit count, layers.
- Hybrid model: small classical layer -> angle-encoded variational circuit -> measurement
  expectation values -> output head (4 Q-values, or class logits).
- Classical baseline uses the same training loop, so only the model differs.

## My calls (not discussed with the user — please check)

- **PyTorch + PennyLane** instead of the repo's TensorFlow/Keras (PennyLane's Torch
  integration is more reliable than its Keras one).
- **YAML configs**, results saved as CSV + a PNG plot per run.
- Defaults: 4 qubits, 2 variational layers.
- Tests: a few fast smoke tests (one training step runs, shapes correct, seeds reproduce).
- Task 2 data is generated in simulation, not downloaded.

## More calls from the builder check (also mine, please check)

- **Task 1 done when:** classical and hybrid each run 3 seeds for a fixed, small episode
  budget (default 300, configurable) and `plot.py` shows mean ± spread. Models are roughly
  matched on parameter count, and the config reports both counts. Hybrid circuit weights
  train by backprop through PennyLane (default.qubit + torch interface, batched);
  fallback if too slow: smaller replay batch / fewer updates per episode.
- **Encoders and models are independent axes** (e.g. angle encoding feeding an MLP is allowed).
  The hybrid's classical pre-layer belongs to the model, not the encoder.
- **One runner, one results format:** `metrics.csv` with `step, metric_name, value, seed`;
  `plot.py` handles both tasks by metric name.
- **Gymnasium** (`LunarLander-v3`, needs Box2D) instead of old gym; check install early.
- **Reproducibility is statistical**, not bit-exact; the test checks a tolerance.
- **Task 2 default** (pending the user's answer below): classify which of two simulated
  circuit families produced a set of measurement bitstring counts.

## Open question for the user

What should "quantum data" mean for Task 2? My default is the circuit-family classification
above; alternatives are a phase label for a small spin system, or your own dataset if you have one.

## Left to the builder

Exact module names, replay-buffer details, circuit template choice, plotting style,
dependency pins, and the number of episodes used for the first demo run.
