# Results (200 episodes, 3 seeds, CPU simulation)

| model | params | mean reward, last 50 train eps | eval @ g=-10 |
|---|---|---|---|
| classical MLP | 484 | 45 | -28 ± 35 |
| hybrid (4 qubits, 2 layers) | 80 | -232 | -487 ± 250 |

The hybrid did worse and was ~4x slower. Models are NOT parameter-matched (80 vs 484), and 200
episodes is short, so this is not a fair verdict on quantum models. Nothing here says
anything about quantum gravity: the circuit is a classical simulation.
