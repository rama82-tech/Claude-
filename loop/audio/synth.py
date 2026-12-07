#!/usr/bin/env python3
"""LOOP — every sound is synthesised here. No samples, no stock files.
Each effect is dropped on the exact sample of the 60 fps frame it belongs to
(48 000 Hz / 60 fps = 800 samples per frame), read from ../cues.json, the same file the page reads."""
import json, math, sys, os
import numpy as np

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
cues = json.load(open(os.path.join(HERE, "..", "cues.json")))
C, META = cues["C"], cues["meta"]
FPS, BPM, DUR = META["FPS"], META["BPM"], META["DUR"]
BEAT = 60.0 / BPM
LAND = META["land"]
N = int(DUR * SR)
L = np.zeros(N); R = np.zeros(N)
rng = np.random.default_rng(1969)


# ------------------------------------------------------------------ helpers
def fr(t):  # time -> exact sample of its frame
    return int(round(round(t * FPS) / FPS * SR))

def mix(sig, t, gain=1.0, pan=0.0, at_sample=None):
    """add mono `sig` at time t (a frame time). pan -1..1 equal-power."""
    s = fr(t) if at_sample is None else at_sample
    if s >= N: return
    a = (pan + 1) * math.pi / 4
    gl, gr = math.cos(a) * gain, math.sin(a) * gain
    e = min(N, s + len(sig))
    L[s:e] += sig[: e - s] * gl
    R[s:e] += sig[: e - s] * gr

def mix_st(sl, sr_, t, gain=1.0):
    s = fr(t); e = min(N, s + len(sl))
    L[s:e] += sl[: e - s] * gain; R[s:e] += sr_[: e - s] * gain

def tt(d): return np.arange(int(d * SR)) / SR
def midi(n): return 440.0 * 2 ** ((n - 69) / 12)
def expo(t, tau): return np.exp(-t / tau)
def fade(sig, a=0.002, r=0.01):
    sig = sig.copy(); na, nr = int(a * SR), int(r * SR)
    if na: sig[:na] *= np.linspace(0, 1, na)
    if nr: sig[-nr:] *= np.linspace(1, 0, nr)
    return sig

def lp(x, fc):
    """one-pole low-pass; fc scalar or array"""
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    a = 1 - np.exp(-2 * math.pi * fc / SR)
    y = np.empty_like(x); s = 0.0
    for i in range(len(x)):
        s += a[i] * (x[i] - s); y[i] = s
    return y
def hp(x, fc): return x - lp(x, fc)
def bp(x, lo, hi): return lp(lp(hp(hp(x, lo), lo), hi), hi)
def noise(d): return rng.standard_normal(int(d * SR))
def ease_out(u, p=3): return 1 - (1 - np.clip(u, 0, 1)) ** p
def smooth(u): u = np.clip(u, 0, 1); return u * u * (3 - 2 * u)


# ------------------------------------------------------------------ instrument voices
def kick(gain=1.0, f0=118, f1=46, d=0.34):
    t = tt(d); f = f1 + (f0 - f1) * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return fade(np.sin(ph) * expo(t, 0.11) * gain, 0.001, 0.02)

def thump(f=70, d=0.6, gain=1.0):
    t = tt(d); f_ = f * (1 + 0.8 * np.exp(-t / 0.05))
    ph = 2 * np.pi * np.cumsum(f_) / SR
    return fade(np.sin(ph) * expo(t, 0.22) * gain, 0.001, 0.05)

def pluck(freq, d=0.55, bright=1.0, gain=1.0):
    """felt-piano / kalimba-ish: a few partials, fast decay of the upper ones"""
    t = tt(d); y = np.zeros_like(t)
    for k, (m, a, tau) in enumerate([(1, 1.0, 0.30), (2, 0.34, 0.16), (3, 0.14, 0.09), (4.01, 0.06, 0.05), (5.02, 0.03, 0.03)]):
        y += a * (bright if k else 1) * np.sin(2 * np.pi * freq * m * t + 0.3 * k) * expo(t, tau * (d / 0.55) ** 0.3)
    y *= 1 - np.exp(-t / 0.0018)  # 2 ms attack: transient on the frame
    return fade(y * gain, 0, 0.03)

def bell(freq, d=2.8, gain=1.0):
    t = tt(d); y = np.zeros_like(t)
    for m, a, tau in [(1, 1.0, 1.4), (2.0, 0.5, 1.0), (2.76, 0.28, 0.6), (4.07, 0.18, 0.4), (5.4, 0.08, 0.25)]:
        y += a * np.sin(2 * np.pi * freq * m * t) * expo(t, tau)
    y *= 1 - np.exp(-t / 0.002)
    return fade(y * gain, 0, 0.1)

def tick(freq=2600, d=0.05, gain=1.0, body=0.0):
    t = tt(d); n = bp(noise(d), 1500, 6500) * expo(t, 0.008)
    y = n * 0.9 + np.sin(2 * np.pi * freq * 0.5 * t) * expo(t, 0.010) * 0.5 * (1 + body)
    return fade(y * gain, 0, 0.01)

def key_click(variant, space=False, ret=False):
    d = 0.09
    t = tt(d)
    base = [210, 245, 190, 230][variant % 4] * (0.62 if space else 1) * (0.7 if ret else 1)
    click = bp(noise(d), 1800, 7000) * expo(t, 0.0035)
    body = np.sin(2 * np.pi * base * t) * expo(t, 0.022 if not ret else 0.045)
    lowthud = np.sin(2 * np.pi * (base * 0.5) * t) * expo(t, 0.03)
    y = click * 0.55 + body * 0.55 + lowthud * (0.5 if (space or ret) else 0.15)
    return fade(y * (1.35 if ret else 1.0), 0, 0.01)

def paper_thud(gain=1.0, f=150, d=0.32):
    t = tt(d)
    n = lp(noise(d), 900) * expo(t, 0.05)
    s = np.sin(2 * np.pi * f * (1 + 0.6 * np.exp(-t / 0.03)) * t) * expo(t, 0.07)
    return fade((n * 0.9 + s * 0.8) * gain, 0.0008, 0.03)

def whoosh(d, f0, f1, gain=1.0, shape="swell", q=1):
    """filtered-noise sweep. shape: swell (builds to the end), fall (bursts then fades), bell"""
    t = tt(d); u = t / d
    fc = f0 * (f1 / f0) ** u
    n = noise(d)
    y = lp(lp(hp(n, fc * 0.35), fc * 1.4), fc * 1.4)
    if shape == "swell": env = u ** 2.2 * (1 - np.exp(-(1 - u) / 0.02))
    elif shape == "fall": env = (1 - u) ** 1.8 * (1 - np.exp(-u / 0.01))
    else: env = np.sin(np.pi * u) ** 1.6
    y = y * env
    pk = np.max(np.abs(y)) + 1e-9
    return y / pk * gain

def scribe(d, shape, gain=1.0, f=3200):
    """pen-on-paper whisper under a drawn line; amplitude follows the line's speed"""
    t = tt(d); u = t / d
    n = bp(noise(d), f * 0.6, f * 1.6)
    env = shape(u)
    y = n * env; pk = np.max(np.abs(y)) + 1e-9
    return fade(y / pk * gain, 0.004, 0.02)


# ------------------------------------------------------------------ MUSIC (100 BPM, warm, minimal)
def pad_chord(notes, d, gain=1.0, attack=0.9, release=1.4):
    n = int((d + release) * SR); t = np.arange(n) / SR
    env = np.clip(t / attack, 0, 1) ** 1.6
    rel = np.clip((d + release - t) / release, 0, 1) ** 1.4
    env = env * np.minimum(1, rel)
    sl = np.zeros(n); sr_ = np.zeros(n)
    for i, m in enumerate(notes):
        f = midi(m)
        for det, side in [(-3, 0.35), (+3, 0.65)]:
            ff = f * 2 ** (det / 1200)
            v = np.sin(2 * np.pi * ff * t) + 0.30 * np.sin(2 * np.pi * 2 * ff * t + 1) + 0.10 * np.sin(2 * np.pi * 3 * ff * t + 2)
            sl += v * (1 - side); sr_ += v * side
    return sl * env * gain / len(notes), sr_ * env * gain / len(notes)

CH = {  # name: (bass midi, pad midi list, pluck pool)
    "C": (36, [52, 55, 59, 62], [64, 67, 71, 74, 76, 79]),
    "Am": (33, [48, 52, 55, 59], [60, 64, 67, 71, 72, 76]),
    "F": (29, [57, 60, 64, 67], [65, 69, 72, 76, 77, 81]),
    "Dm": (38, [53, 57, 60, 64], [62, 65, 69, 72, 74, 77]),
}
SECTIONS = [("C", 0.0, 4.8), ("Am", 4.8, 9.6), ("F", 9.6, 14.4), ("Dm", 14.4, LAND["logo"]), ("C", LAND["logo"], 20.0)]

def build_music():
    # pads
    for name, a, b in SECTIONS:
        sl, sr_ = pad_chord(CH[name][1], b - a, gain=0.20 if a < LAND["logo"] else 0.26)
        mix_st(sl, sr_, a)
    # bass: root on bar downbeats, answer on the "and" of 3
    for name, a, b in SECTIONS:
        root = CH[name][0]
        bar = 4 * BEAT
        n_bars = int(round((b - a) / bar))
        for k in range(max(1, n_bars)):
            t0 = a + k * bar
            if t0 < 3.6 - 1e-6 and t0 > 0: pass
            g = 0.30
            mix(fade(np.sin(2 * np.pi * midi(root) * tt(0.9)) * expo(tt(0.9), 0.35) * (1 - np.exp(-tt(0.9) / 0.004)), 0, 0.05), t0, g, 0.0)
            if t0 >= 3.5:
                mix(fade(np.sin(2 * np.pi * midi(root + 7) * tt(0.5)) * expo(tt(0.5), 0.18) * (1 - np.exp(-tt(0.5) / 0.004)), 0, 0.04), t0 + 2.5 * BEAT, 0.17, 0.0)
    # soft heartbeat kick: every beat is felt, 1 and 3 are stronger
    t = 0.0; i = 0
    while t < LAND["logo"] - 0.01:
        strong = (i % 2 == 0)
        g = (0.50 if strong else 0.20) * (0.55 if t < 3.6 else 1.0)
        mix(kick(g), t, 1.0, 0.0)
        t = round((i + 1) * BEAT * FPS) / FPS; i += 1
    # logo bar: one low heart on the landing, then a gentle 1-3 pulse
    t = LAND["logo"] + BEAT * 2; i = 0
    while t < 19.3:
        mix(kick(0.30), t, 1.0, 0.0); t += BEAT * 2
    # brushed off-beats (very quiet)
    t0 = 3.6 + BEAT * 0.5
    k = 0
    while t0 < LAND["logo"] - 0.05:
        mix(tick(7000, 0.04, 0.10), t0, 1.0, (-0.25 if k % 2 else 0.25)); t0 += BEAT; k += 1
    # plucked arpeggio on the 8th-note grid (enters with the Capture scene)
    steps = [0, 1, 3, 4, 6]  # which 8ths in a bar
    order = [0, 2, 1, 3, 2]
    for name, a, b in SECTIONS[:4]:
        pool = CH[name][2]
        a0 = max(a, 3.6)
        bar = 4 * BEAT
        # bars aligned to the global bar grid
        k0 = int(math.ceil((a0 - 1e-6) / bar)); k1 = int((b - 1e-6) / bar)
        for kb in range(k0 - 1, k1 + 1):
            tb = kb * bar
            for j, st in enumerate(steps):
                tn = round((tb + st * BEAT / 2) * FPS) / FPS
                if tn < max(a, 3.6) - 1e-6 or tn >= b - 1e-6: continue
                note = pool[(order[j] + (1 if st >= 4 else 0)) % len(pool)]
                g = 0.20 if st == 0 else 0.13
                mix(pluck(midi(note), 0.7, 1.0, g), tn, 1.0, (-0.35 if j % 2 else 0.35))
    # hook: only a few distant single notes so the opening is almost bare
    for tn, note in [(1.2, 76), (2.4, 71)]:
        mix(pluck(midi(note), 0.9, 0.7, 0.07), tn, 1.0, 0.2)


# ------------------------------------------------------------------ SOUND EFFECTS (each tied to a cue)
def build_sfx():
    # --- hook: line draws across, words tick in, counter clicks
    d = C["hookDraw"][1] - C["hookDraw"][0]
    mix(scribe(d + 0.15, lambda u: (1 - u) ** 1.5 * 0.9 + 0.1 * (u < 0.8), 0.20), C["hookDraw"][0], 1.0, 0.0)
    for k, t in enumerate(C["hookA"]):
        mix(tick(2200 + 130 * k, 0.05, 0.30), t, 1.0, -0.3 + 0.15 * k)
    for k, t in enumerate(C["hookB"]):
        mix(tick(1900 + 110 * k, 0.05, 0.34), t, 1.0, -0.2 + 0.15 * k)
    ct = C["countTicks"]
    for k, t in enumerate(ct):
        mix(tick(3000 + 90 * k, 0.03, 0.17), t, 1.0, 0.0)

    # --- T1: the line opens into the app
    u0, u1 = C["unfold"]
    mix(whoosh(u1 - u0, 260, 3200, 0.42, "swell"), u0, 1.0, 0.0)
    mix(paper_thud(0.55, 120, 0.5), u1, 1.0, 0.0)
    mix(thump(58, 0.9, 0.80), u1, 1.0, 0.0)
    mix(bell(midi(79), 2.0, 0.10), u1, 1.0, 0.0)
    # headline
    mix(tick(1500, 0.05, 0.18), C["capLabel"], 1.0, 0.0)
    for k, t in enumerate(C["capWords"]):
        mix(tick(2100 + 160 * k, 0.05, 0.30), t, 1.0, -0.3 + 0.15 * k)
    # line reels into the caret
    m0, m1 = C["caretMorph"]
    mix(whoosh(m1 - m0, 3800, 700, 0.20, "fall"), m0, 1.0, 0.0)
    mix(pluck(midi(84), 0.4, 0.8, 0.10), m1, 1.0, 0.0)

    # --- typing
    for k in C["keys"]:
        v = int(rng.integers(0, 4))
        g = 0.50 * (0.85 + 0.3 * rng.random())
        mix(key_click(v, space=(k["kind"] == "space")), k["t"], g, float(-0.1 + 0.2 * rng.random()))
    mix(key_click(1, ret=True), C["returnKey"], 0.85, 0.0)
    # saved: two small notes
    mix(pluck(midi(79), 0.5, 1.0, 0.20), C["saved"], 1.0, 0.1)
    mix(pluck(midi(84), 0.8, 1.0, 0.22), C["saved"] + 4 / FPS, 1.0, 0.1)
    # note drops into the list
    mix(whoosh(0.3, 900, 300, 0.12, "fall"), C["rowInsert"][0], 1.0, -0.4)
    mix(paper_thud(0.22, 190, 0.2), C["rowInsert"][1] - 0.1, 1.0, -0.4)

    # --- T2: window lets go of its notes
    t2a, t2b = C["t2"]
    mix(whoosh(t2b - t2a, 300, 4200, 0.50, "swell"), t2a, 1.0, 0.0)
    pans = {"A": -0.55, "B": 0.55, "D": 0.45, "C": -0.45}
    for key, t in C["cardLand"].items():
        if key == "hero": continue
        mix(paper_thud(0.52, 130 + 20 * (key == "B"), 0.34), t, 1.0, pans[key])
    mix(thump(62, 0.8, 0.78), C["cardLand"]["hero"], 1.0, 0.0)
    mix(paper_thud(0.40, 110, 0.4), C["cardLand"]["hero"], 1.0, 0.0)
    mix(bell(midi(76), 1.8, 0.09), C["cardLand"]["hero"], 1.0, 0.0)

    # --- connect
    for k, t in enumerate(C["connWords"]):
        mix(tick(2100 + 150 * k, 0.05, 0.30), t, 1.0, -0.25 + 0.17 * k)
    mix(tick(1500, 0.05, 0.18), C["connLabel"], 1.0, 0.0)
    H = C["hops"]
    hop_t = [C["hopStart"], H["A"], H["B"], H["D"], H["C"]]
    notes = [67, 72, 74, 79, 81]  # rising pentatonic ping on each link
    npan = [0.0, -0.5, 0.5, 0.45, -0.45]
    mix(whoosh(0.3, 2000, 6000, 0.14, "bell"), hop_t[0] - 0.1, 1.0, 0.0)
    for k in range(1, len(hop_t)):
        dd = hop_t[k] - hop_t[k - 1]
        mix(scribe(dd, lambda u: np.sin(np.pi * u) ** 0.8, 0.18, 3400 - 150 * k), hop_t[k - 1], 1.0, npan[k - 1] * 0.5 + npan[k] * 0.5)
    for k, t in enumerate(hop_t):
        mix(pluck(midi(notes[k]), 0.9 + (0.4 if k == 4 else 0), 1.0, 0.22 if k else 0.12), t, 1.0, npan[k])

    # --- T3: everything recedes, the line becomes a loop
    t3a, t3b = C["t3"]
    mix(whoosh(t3b - t3a, 2600, 240, 0.40, "fall"), t3a, 1.0, 0.0)
    mix(scribe(C["ringForm"][1] - C["ringForm"][0], lambda u: np.sin(np.pi * u) ** 1.2, 0.20, 2400), C["ringForm"][0], 1.0, 0.0)
    mix(thump(54, 1.1, 0.62), t3b, 1.0, 0.0)
    for k, t in enumerate(C["resWords"]):
        mix(tick(2000 + 140 * k, 0.05, 0.28), t, 1.0, -0.3 + 0.1 * k)
    # note flies back through the air and lands
    f0, f1 = C["cardFly"]
    mix(whoosh(f1 - f0, 400, 5200, 0.46, "swell"), f0, 1.0, 0.0)
    tg = tt(f1 - f0); gl = 220 * (4 ** (tg / (f1 - f0)))
    glide = np.sin(2 * np.pi * np.cumsum(gl) / SR) * (tg / (f1 - f0)) ** 2.5 * 0.08
    mix(fade(glide, 0.01, 0.01), f0, 1.0, 0.0)
    mix(paper_thud(0.62, 120, 0.4), f1, 1.0, 0.0)
    mix(thump(58, 0.9, 0.74), f1, 1.0, 0.0)
    mix(bell(midi(84), 2.2, 0.10), f1, 1.0, 0.0)
    mix(pluck(midi(88), 0.6, 1.0, 0.12), C["resChip"], 1.0, -0.25)
    mix(pluck(midi(91), 0.9, 1.0, 0.14), C["resPill"], 1.0, 0.25)

    # --- flood into the night and the logo
    fa, fb = C["flood"]
    mix(whoosh(fb - fa, 160, 900, 0.50, "swell"), fa, 1.0, 0.0)
    tg = tt(fb - fa); sw = np.sin(2 * np.pi * np.cumsum(46 + 70 * (tg / (fb - fa)) ** 2) / SR) * (tg / (fb - fa)) ** 2 * 0.40
    mix(fade(sw, 0.01, 0.01), fa, 1.0, 0.0)
    mix(thump(46, 2.0, 1.0), LAND["logo"], 1.0, 0.0)
    mix(paper_thud(0.25, 90, 0.5), LAND["logo"], 1.0, 0.0)
    # the loop draws itself small: circular swirl
    la, lb = C["logoLoop"]
    mix(scribe(lb - la, lambda u: np.sin(np.pi * u) ** 1.0, 0.24, 2600), la, 1.0, 0.0)
    mix(whoosh(lb - la, 600, 4000, 0.22, "bell"), la, 1.0, 0.0)
    for k, (key, t) in enumerate(C["logoLetters"].items()):
        mix(tick(900 - 80 * k, 0.07, 0.34, body=1.0), t, 1.0, -0.2 + 0.2 * k)
        mix(thump(150 - 15 * k, 0.18, 0.18), t, 1.0, -0.2 + 0.2 * k)
    mix(bell(midi(72), 3.2, 0.26), C["ringLock"], 1.0, 0.0)
    mix(bell(midi(79), 3.0, 0.14), C["ringLock"], 1.0, 0.0)
    mix(bell(midi(84), 2.6, 0.10), C["ringLock"], 1.0, 0.0)
    for k, t in enumerate(C["tagWords"]):
        mix(tick(1800 + 120 * k, 0.05, 0.22), t, 1.0, -0.15 + 0.1 * k)
    mix(tick(1200, 0.06, 0.26, body=1.0), C["avail"], 1.0, 0.0)
    mix(pluck(midi(96), 1.2, 1.0, 0.10), C["avail"] + 2 / FPS, 1.0, 0.0)


# ------------------------------------------------------------------ master
def master():
    global L, R
    # gentle stereo air: tiny Haas on the right to widen the music bed (does not move anything off its frame: effects are mono-centred)
    # soft limiter
    pk = max(np.max(np.abs(L)), np.max(np.abs(R)))
    drive = 1.15
    L = np.tanh(L * drive) / np.tanh(drive); R = np.tanh(R * drive) / np.tanh(drive)
    # fade the tail to silence by the last frame (the final label lands at 18.7; hold, then let it go)
    n = N; t = np.arange(n) / SR
    env = np.clip((DUR - t) / 1.0, 0, 1) ** 1.2
    env[: int(0.004 * SR)] *= np.linspace(0, 1, int(0.004 * SR))
    L *= env; R *= env
    return pk


if __name__ == "__main__":
    build_music(); build_sfx()
    pk0 = master()
    target = float(sys.argv[2]) if len(sys.argv) > 2 else 0.89
    pk = max(np.max(np.abs(L)), np.max(np.abs(R)))
    g = target / pk
    L *= g; R *= g
    out = np.stack([L, R], 1)
    import wave
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "loop_audio.wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(out, -1, 1) * 32767).astype("<i2").tobytes())
    print("wrote", path, "peak before", round(float(pk0), 3), "gain", round(float(g), 3))
