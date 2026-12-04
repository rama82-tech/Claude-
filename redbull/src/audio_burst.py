"""Original 15 s soundtrack + SFX for the burst spot (numpy synthesis, instruments from audio_rb.py).

Timeline (120 BPM, beat 0.5 s): 0-2 hook (black, rising whoosh + droplet plinks), 2-6 desire (pad, ripple
plinks), 6-10 product hero (beat enters, shimmer on the highlight sweep), 10-12.5 payoff (surge hit on the beat
at 10.5 s), 12.5-15 end card (chord tail + soft sting).
python3 src/audio_burst.py  ->  build/audio_burst.wav  (48 kHz stereo, ~-14 LUFS, peak < -1 dBTP)
"""
import os
import sys

import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import audio_rb as A  # noqa: E402

SR = A.SR
DUR = 15.0
N = int(SR * DUR)
T_SURGE = 10.5
rng = np.random.default_rng(17)
CH = [[52, 55, 59, 64], [48, 52, 55, 60], [55, 59, 62, 67], [50, 54, 57, 62]]   # Em C G D
BASS = [40, 36, 43, 38]


def ta(d):
    return np.arange(int(d * SR)) / SR


def plink(f0=900.0, f1=1900.0, d=0.12):
    t = ta(d)
    f = f0 + (f1 - f0) * (1 - np.exp(-t / 0.02))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.045)


def whoosh(d, f0, f1, rev=False):
    t = ta(d)
    fc = f0 * (f1 / f0) ** (t / d)
    s = A.svf_bp(rng.normal(0, 1, len(t)), fc, 1.4)
    e = np.sin(np.pi * np.clip(t / d, 0, 1)) ** 2
    if rev:
        e = (t / d) ** 3
    return s * e


def boom():
    t = ta(1.6)
    f = 38 + 70 * np.exp(-t / 0.06)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.55)
    n = A.onepole_lp(rng.normal(0, 1, len(t)), 900) * np.exp(-t / 0.25) * 0.8
    return np.tanh(1.6 * (s + n))


def bell(m, d=2.2):
    t = ta(d)
    f = A.note(m)
    return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (0.9 / r ** 0.5))
               for a, r in ((1.0, 1.0), (0.45, 2.01), (0.25, 3.0), (0.12, 4.2))) * np.minimum(1, t / 0.004)


def main():
    buf = np.zeros((N, 2))
    # pad: dark until 2 s, opens over the product section, full on the payoff
    for bar in range(8):
        t0 = bar * 2.0
        if t0 >= 14.0:
            break
        d = 2.05 if t0 < 12.0 else 3.0
        pad = sum(A.saw(A.note(m), d) for m in CH[bar % 4]) / 4
        cut = 500 if t0 < 2 else (1400 if t0 < 6 else (2600 if t0 < 10 else 3800))
        pad = A.onepole_lp(A.onepole_lp(pad, cut), cut)
        e = np.minimum(1, ta(d) / 0.2) * np.minimum(1, (d - ta(d)) / (0.25 if t0 < 12 else 1.6))
        A.place(buf, pad * e, t0, 0.13 if t0 < 10 else 0.17, -0.3)
        A.place(buf, pad * e, t0 + 0.012, 0.13 if t0 < 10 else 0.17, 0.3)
        # bass from 2 s
        if t0 >= 2.0:
            t = ta(d)
            bs = np.sin(2 * np.pi * A.note(BASS[bar % 4]) * t) + 0.3 * np.sin(4 * np.pi * A.note(BASS[bar % 4]) * t)
            A.place(buf, A.onepole_lp(bs, 400) * e, t0, 0.22)
    # drums: hats 2-6, full beat 6-12.5
    for k in range(int(12.5 / 0.25)):
        t = k * 0.25
        if 2.0 <= t < 12.5:
            A.place(buf, A.hat(open_=(k % 4 == 2)), t, 0.35 if t < 6 else 0.5, 0.25)
        if 6.0 <= t < 12.5 and k % 2 == 0:
            if k % 4 == 0:
                A.place(buf, A.kick(), t, 0.9)
            if k % 8 == 4:
                A.place(buf, A.clap(), t, 0.45, -0.1)
    # hook: rising whoosh into the 2 s downbeat, droplet plinks
    A.place(buf, whoosh(1.9, 300, 5000, rev=True), 0.1, 0.35)
    for t in (0.35, 0.8, 1.15, 1.6, 2.6, 3.3, 4.1, 4.9, 5.5):
        A.place(buf, plink(700 + 600 * rng.random(), 1500 + 900 * rng.random()), t, 0.16, rng.uniform(-0.7, 0.7))
    A.place(buf, A.kick(0.8), 2.0, 0.8)
    # shimmer on the highlight sweep (7.4-8.8 s): high band-passed noise swell
    A.place(buf, whoosh(1.4, 4000, 9000) * 0.6, 7.4, 0.25, 0.4)
    # payoff: reverse whoosh into the surge, boom + crash on the beat
    A.place(buf, whoosh(0.9, 400, 6000, rev=True), T_SURGE - 0.9, 0.45)
    A.place(buf, boom(), T_SURGE, 0.95)
    A.place(buf, A.hat(open_=True) * 2.0, T_SURGE, 0.5, -0.3)
    A.place(buf, A.hat(open_=True) * 2.0, T_SURGE + 0.01, 0.5, 0.3)
    # end card sting
    for i, m in enumerate((76, 79, 83)):
        A.place(buf, bell(m), 12.75 + 0.06 * i, 0.10, (-0.4, 0.0, 0.4)[i])
    # master: gentle fade-out, loudness, limiter
    fade = np.ones(N)
    nf = int(1.2 * SR)
    fade[-nf:] = np.linspace(1, 0, nf) ** 1.5
    buf *= fade[:, None]
    g = 10 ** ((-14.0 - A.lufs(buf)) / 20)
    out = A.limit(buf * g, -1.2)
    path = os.path.join(A.ROOT, "build", "audio_burst.wav")
    sf.write(path, out.astype(np.float32), SR)
    print("wrote", path, "LUFS %.1f" % A.lufs(out), "peak %.2f dB" % (20 * np.log10(np.abs(out).max())))


if __name__ == "__main__":
    main()
