import copy
import random
from collections import deque

import numpy as np
import torch
import torch.nn as nn

from .models import build, n_params


def make_env(gravity=-10.0):
    import gymnasium as gym
    return gym.make("LunarLander-v3", gravity=gravity)


def evaluate(model, gravity, episodes=5, seed=1000):
    env = make_env(gravity)
    rewards = []
    for i in range(episodes):
        s, _ = env.reset(seed=seed + i)
        done, total = False, 0.0
        while not done:
            with torch.no_grad():
                a = int(model(torch.as_tensor(s, dtype=torch.float32)[None]).argmax())
            s, r, term, trunc, _ = env.step(a)
            total += r
            done = term or trunc
        rewards.append(total)
    env.close()
    return float(np.mean(rewards))


def train(kind="classical", episodes=300, seed=0, gravity=-10.0, max_steps=400,
          batch=64, gamma=0.99, lr=1e-3, update_every=4, model_kw=None, log=print):
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
    model = build(kind, **(model_kw or {}))
    target = copy.deepcopy(model)
    opt = torch.optim.Adam(model.parameters(), lr=lr)
    buf = deque(maxlen=50_000)
    env = make_env(gravity)
    eps, history, step = 1.0, [], 0
    log(f"[{kind}] params={n_params(model)} seed={seed} gravity={gravity}")
    for ep in range(episodes):
        s, _ = env.reset(seed=seed * 10_000 + ep)
        total = 0.0
        for _ in range(max_steps):
            if random.random() < eps:
                a = env.action_space.sample()
            else:
                with torch.no_grad():
                    a = int(model(torch.as_tensor(s, dtype=torch.float32)[None]).argmax())
            s2, r, term, trunc, _ = env.step(a)
            buf.append((s, a, r, s2, float(term)))
            s, total, step = s2, total + r, step + 1
            if step % update_every == 0 and len(buf) >= batch:
                b = random.sample(buf, batch)
                S, A, R, S2, D = (torch.as_tensor(np.array(x), dtype=torch.float32) for x in zip(*b))
                q = model(S).gather(1, A.long()[:, None]).squeeze(1)
                with torch.no_grad():
                    y = R + gamma * (1 - D) * target(S2).max(1).values
                loss = nn.functional.smooth_l1_loss(q, y)
                opt.zero_grad(); loss.backward(); opt.step()
                for tp, p in zip(target.parameters(), model.parameters()):
                    tp.data.mul_(0.99).add_(0.01 * p.data)
            if term or trunc:
                break
        eps = max(0.05, eps * 0.99)
        history.append(total)
        if (ep + 1) % 10 == 0:
            log(f"[{kind}] ep {ep+1} avg10={np.mean(history[-10:]):.1f}")
    env.close()
    return model, history
