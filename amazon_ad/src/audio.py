"""Original music + synthesized SFX + Kokoro voice -> mixed, mastered stereo WAV and stems.

Music: warm, optimistic, 100 BPM (bar = 2.4 s), F major. Every visible move gets a sound.
Mix: voice ~ -16 LUFS, music >= 12 dB under every word, master -14 LUFS / -1.25 dBTP.
"""
import json
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly

ROOT = Path(__file__).resolve().parents[1]
SR = 48000
DUR = 21.2
N = int(DUR * SR)
BPM = 100
BEAT = 60 / BPM
BAR = 4 * BEAT
rng = np.random.default_rng(1)


def tt(n):
    return np.arange(n) / SR


def midi_hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def lp(x, fc, order=2):
    return sosfilt(butter(order, min(fc, SR / 2 - 100) / (SR / 2), "low", output="sos"), x)


def hp(x, fc, order=2):
    return sosfilt(butter(order, fc / (SR / 2), "high", output="sos"), x)


def bp(x, f0, f1, order=2):
    return sosfilt(butter(order, [f0 / (SR / 2), min(f1, SR / 2 - 100) / (SR / 2)], "band", output="sos"), x)


def add(buf, sig, t0, gain=1.0, pan=0.0):
    """Add mono sig at time t0 to stereo buf with constant-power pan (-1..1)."""
    i = int(round(t0 * SR))
    if i >= len(buf):
        return
    if i < 0:
        sig = sig[-i:]
        i = 0
    n = min(len(sig), len(buf) - i)
    a = (pan + 1) * np.pi / 4
    buf[i:i + n, 0] += sig[:n] * gain * np.cos(a)
    buf[i:i + n, 1] += sig[:n] * gain * np.sin(a)


def env(n, a=0.005, d=0.3, curve=1.0):
    t = tt(n)
    e = np.minimum(t / max(a, 1e-4), 1.0) * np.exp(-np.maximum(t - a, 0) / d * curve)
    return e


def reverb_ir(sec=2.2, decay=3.0, seed=0):
    r = np.random.default_rng(seed)
    n = int(sec * SR)
    t = tt(n)
    ir = r.standard_normal((n, 2)) * np.exp(-t * decay)[:, None]
    ir[:, 0] = lp(ir[:, 0], 7000)
    ir[:, 1] = lp(ir[:, 1], 7000)
    return ir / np.sqrt((ir ** 2).sum(0))


IR = reverb_ir()


def verb(st, wet=0.25):
    out = np.zeros_like(st)
    for c in range(2):
        out[:, c] = fftconvolve(st[:, c], IR[:, c])[:len(st)]
    return st * (1 - wet) + out * wet


# ------------------------------------------------------------------ instruments
def felt_key(f, dur=1.6, vel=1.0):
    n = int((dur + 0.6) * SR)
    t = tt(n)
    x = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t * 3)
         + 0.12 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t * 6))
    e = env(n, 0.012, 0.9) * np.where(t > dur, np.exp(-(t - dur) * 8), 1)
    thump = lp(rng.standard_normal(n), 400) * np.exp(-t * 60) * 0.25
    return lp(x * e + thump, 2600) * vel * 0.32


def pluck(f, dur=0.5, vel=1.0):
    """Karplus-Strong pluck."""
    n = int(dur * SR)
    p = max(2, int(SR / f))
    buf = rng.uniform(-1, 1, p)
    buf = lp(buf, 5000)
    out = np.zeros(n)
    for i in range(n):
        out[i] = buf[i % p]
        buf[i % p] = 0.5 * (buf[i % p] + buf[(i + 1) % p]) * 0.996
    return out * env(n, 0.002, dur * 0.5) * vel * 0.35


def pad(freqs, dur, vel=1.0):
    n = int(dur * SR)
    t = tt(n)
    st = np.zeros((n, 2))
    for f in freqs:
        for c, det in enumerate((-0.11, 0.11)):
            ff = f * 2 ** (det / 12)
            ph = (ff * t) % 1.0
            saw = 2 * ph - 1
            st[:, c] += saw
    for c in range(2):
        st[:, c] = lp(st[:, c], 1100, 2)
    a = np.minimum(t / 0.6, 1) * np.minimum((dur - t) / 0.5, 1).clip(0, 1)
    return st * a[:, None] * vel * 0.035


def sub(f, dur, vel=1.0):
    n = int(dur * SR)
    t = tt(n)
    x = np.sin(2 * np.pi * f * t) + 0.15 * np.sin(2 * np.pi * 2 * f * t)
    a = np.minimum(t / 0.03, 1) * np.minimum((dur - t) / 0.08, 1).clip(0, 1)
    return x * a * vel * 0.32


def kick(vel=1.0):
    n = int(0.45 * SR)
    t = tt(n)
    f = 45 + 95 * np.exp(-t * 30)
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * np.exp(-t * 7) + lp(rng.standard_normal(n), 3000) * np.exp(-t * 120) * 0.3
    return x * vel * 0.85


def clap(vel=1.0):
    n = int(0.35 * SR)
    t = tt(n)
    x = np.zeros(n)
    for d in (0, 0.009, 0.018, 0.026):
        i = int(d * SR)
        x[i:] += rng.standard_normal(n - i) * np.exp(-t[:n - i] * 45)
    x += rng.standard_normal(n) * np.exp(-t * 9) * 0.25
    return bp(x, 900, 5000) * vel * 0.35


def hat(vel=1.0, open_=False):
    n = int((0.25 if open_ else 0.06) * SR)
    t = tt(n)
    x = hp(rng.standard_normal(n), 7500) * np.exp(-t * (14 if open_ else 70))
    return x * vel * 0.18


# ------------------------------------------------------------------ SFX (synthesized foley/UI)
def whoosh(dur, f0=300, f1=4000, vel=1.0, rise=True):
    n = int(dur * SR)
    t = tt(n)
    x = rng.standard_normal(n)
    out = np.zeros(n)
    k = 16
    for j in range(k):
        s, e = j * n // k, (j + 1) * n // k
        u = j / (k - 1)
        fc = f0 * (f1 / f0) ** (u if rise else 1 - u)
        out[s:e] = bp(x, fc * 0.6, fc * 1.6)[s:e]
    shape = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** (1.5 if rise else 0.8)
    if rise:
        shape *= (t / dur) ** 0.7
    return out * shape * vel * 0.6


def tick(vel=1.0, f=3200):
    n = int(0.035 * SR)
    t = tt(n)
    x = hp(rng.standard_normal(n), 2500) * np.exp(-t * 400) + np.sin(2 * np.pi * f * t) * np.exp(-t * 300) * 0.4
    return x * vel * 0.35


def click(vel=1.0):
    n = int(0.08 * SR)
    t = tt(n)
    x = np.sin(2 * np.pi * 1800 * t) * np.exp(-t * 180) + lp(rng.standard_normal(n), 6000) * np.exp(-t * 500)
    x += np.sin(2 * np.pi * 140 * t) * np.exp(-t * 60) * 0.7
    return x * vel * 0.5


def chime(notes=(84, 89), vel=1.0, gap=0.085):
    out = np.zeros(int(1.6 * SR))
    for i, m in enumerate(notes):
        f = midi_hz(m)
        n = int(1.4 * SR)
        t = tt(n)
        x = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t * 8)) * np.exp(-t * 3.2)
        x *= np.minimum(t / 0.003, 1)
        s = int(i * gap * SR)
        out[s:s + n] += x[:len(out) - s]
    return out * vel * 0.22


def pop(vel=1.0, f=900):
    n = int(0.16 * SR)
    t = tt(n)
    fr = f * (1 + 0.6 * np.exp(-t * 60))
    x = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t * 28)
    return x * np.minimum(t / 0.002, 1) * vel * 0.4


def thump(vel=1.0, f=70):
    n = int(0.6 * SR)
    t = tt(n)
    fr = f + 60 * np.exp(-t * 25)
    x = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t * 9)
    return x * vel * 0.7


def cardboard_thud(vel=1.0):
    n = int(0.7 * SR)
    t = tt(n)
    body = np.pad(thump(1.0, 85), (0, n))[:n] * 0.9
    paper = bp(rng.standard_normal(n), 250, 2200) * np.exp(-t * 22) * 0.55
    rattle = bp(rng.standard_normal(n), 1500, 6000) * np.exp(-t * 35) * 0.15
    return (body + paper + rattle) * vel


def slam(vel=1.0):
    n = int(1.6 * SR)
    t = tt(n)
    boom = np.sin(2 * np.pi * np.cumsum(38 + 80 * np.exp(-t * 14)) / SR) * np.exp(-t * 2.8)
    crack = hp(rng.standard_normal(n), 1200) * np.exp(-t * 30) * 0.6
    shimmer = np.zeros(n)
    for m in (96, 100, 103, 108):
        shimmer += np.sin(2 * np.pi * midi_hz(m) * t + rng.uniform(0, 6)) * np.exp(-t * 4)
    return (boom * 1.0 + crack + shimmer * 0.05) * vel


def shimmer(dur, vel=1.0):
    n = int(dur * SR)
    t = tt(n)
    x = np.zeros(n)
    for m in (89, 93, 96, 100, 101, 105):
        x += np.sin(2 * np.pi * midi_hz(m) * t + rng.uniform(0, 6)) * (0.5 + 0.5 * np.sin(t * rng.uniform(8, 20)))
    sh = np.sin(np.pi * np.clip(t / dur, 0, 1))
    return x * sh * vel * 0.03


def rumble(dur, vel=1.0):
    n = int(dur * SR)
    t = tt(n)
    x = lp(rng.standard_normal(n), 140) * 3
    return x * np.sin(np.pi * t / dur) * vel * 0.5


def reverse_swell(chord, dur=0.75):
    n = int((dur + 1.5) * SR)
    x = np.zeros(n)
    for m in chord:
        x[:len(felt_key(midi_hz(m), 1.2))] += felt_key(midi_hz(m), 1.2)[:n]
    x = fftconvolve(x, IR[:, 0])[:n]
    x = x[::-1][-int(dur * SR):]
    return x / (np.abs(x).max() + 1e-9) * 0.5


# ------------------------------------------------------------------ music
F = 53  # F3
CHORDS = [  # (bar start index, root midi, chord tones)
    ("F", 41, [65, 69, 72, 76]),        # Fmaj7
    ("Dm", 38, [62, 65, 69, 72]),       # Dm7
    ("Bb", 46, [62, 65, 69, 70]),       # Bbmaj7
    ("F", 41, [65, 69, 72, 77]),        # drop 7.2
    ("Am", 45, [64, 67, 69, 72]),       # Am7
    ("Bb", 46, [62, 65, 69, 74]),       # lift 12.0
    ("C", 48, [64, 67, 70, 72]),        # C7sus -> resolves on the hero
    ("F", 41, [60, 65, 67, 69, 72, 76]),  # hero: Fadd9 rings under the end card
]


def music():
    M = np.zeros((N, 2))
    for b, (name, root, tones) in enumerate(CHORDS):
        t0 = b * BAR
        if t0 >= DUR:
            break
        hero = b == 7
        bar_end = DUR if hero else t0 + BAR
        if b == 6:
            bar_end = 16.5  # the breath: music out
        span = bar_end - t0
        # pad + sub
        add(M, pad([midi_hz(m) for m in tones], span + (0 if not hero else 0), 1.2 if hero else 1.0)[:, 0], t0, 1.0, -0.3)
        add(M, pad([midi_hz(m) for m in tones], span, 1.2 if hero else 1.0)[:, 1], t0, 1.0, 0.3)
        add(M, sub(midi_hz(root), span, 1.0 if not hero else 1.3), t0, 1.0)
        if hero:
            # full warm chord + low hit on 16.80
            for i, m in enumerate(tones + [53, 48]):
                add(M, felt_key(midi_hz(m), 4.0, 0.9), t0 + i * 0.012, 1.0, (i % 3 - 1) * 0.4)
            continue
        # felt keys: chord on beat 1, inner voice on beat 3
        for i, m in enumerate(tones[:3]):
            add(M, felt_key(midi_hz(m), 1.1, 0.8), t0 + i * 0.01, 1.0, -0.2 + i * 0.2)
        if t0 + 2 * BEAT < bar_end:
            add(M, felt_key(midi_hz(tones[-1]), 0.9, 0.6), t0 + 2 * BEAT, 1.0, 0.3)
        # plucks: 8th-note pattern
        pat = [0, 2, 1, 3, 2, 1, 3, 2]
        for k in range(8):
            tk = t0 + k * BEAT / 2
            if tk >= bar_end - 0.05:
                break
            m = tones[pat[k] % len(tones)] + 12
            v = 0.55 if k % 2 == 0 else 0.4
            if b >= 5:
                v *= 1.15
            add(M, pluck(midi_hz(m), 0.45, v), tk, 1.0, 0.35 if k % 2 else -0.35)
        # drums from the drop
        if b >= 3:
            for k in range(4):
                tk = t0 + k * BEAT
                if tk >= bar_end - 0.02:
                    break
                if k in (0, 2):
                    add(M, kick(1.0), tk)
                if k in (1, 3):
                    add(M, clap(0.9), tk, 1.0, 0.05)
            sub_div = 4 if b >= 5 else 2  # the lift: 16th hats after the box lands
            for k in range(4 * sub_div):
                tk = t0 + k * BEAT / sub_div
                if tk >= bar_end - 0.02:
                    break
                add(M, hat(0.8 if k % 2 == 0 else 0.5), tk, 1.0, 0.25)
    # sidechain-ish pump from the kick (after drop)
    t = tt(N)
    beat_pos = ((t - 7.2) % (BEAT * 2)) / (BEAT * 2)
    pump = np.where((t >= 7.2) & (t < 16.5), 0.75 + 0.25 * np.clip(beat_pos * 6, 0, 1), 1.0)
    M *= pump[:, None]
    # the breath before the hero: only a reversed swell
    sw = reverse_swell([65, 69, 72, 76], 0.32)
    add(M, sw, 16.80 - len(sw) / SR, 0.9)
    # low hit on 16.80
    add(M, thump(1.6, 48), 16.80, 1.0)
    add(M, slam(0.5), 16.80, 0.6)
    M = verb(M, 0.22)
    # rings under the end card, gentle fade at the very end
    fade = np.clip((DUR - t) / 0.6, 0, 1)
    return M * fade[:, None]


# ------------------------------------------------------------------ SFX cues (time, sound, gain, pan)
def sfx():
    S = np.zeros((N, 2))
    cues = []

    def c(t, s, g=1.0, p=0.0):
        cues.append((t, s, g, p))

    # S1 slam
    c(0.0, whoosh(0.17, 600, 7000, 1.0), 0.9)
    c(0.17, slam(1.0), 1.0)
    c(0.17, shimmer(0.6, 1.2), 1.0, 0.2)
    for k in range(8):
        c(0.18 + k * 0.035, tick(0.4, 4200 + k * 300), 0.5, rng.uniform(-0.7, 0.7))
    c(0.23, whoosh(0.44, 1500, 6000, 0.5), 0.6, 0.3)       # light runs a -> z
    c(0.30, shimmer(0.5, 0.8), 0.8, 0.4)
    # S2 search
    c(1.62, whoosh(0.5, 300, 2000, 0.6, rise=False), 0.6, -0.2)  # logo rises away
    c(1.75, whoosh(0.6, 200, 2500, 0.7), 0.7)               # phone rises
    c(2.40, thump(0.7, 90), 0.7)                            # lands on the beat
    c(2.40, tick(0.8, 2600), 0.8)                           # focus line slots in
    q = "wireless headphones"
    for i in range(len(q)):
        c(2.50 + i * 0.8 / len(q), tick(0.55 + 0.15 * rng.random(), 2800 + rng.uniform(-300, 300)), 0.7,
          0.1)
    for i in range(5):
        c(2.62 + i * 0.12, tick(0.25, 1800), 0.4, -0.2)     # autocomplete rows
    c(3.30, click(0.6), 0.6)                                # search
    for i in range(6):
        c(3.40 + 0.065 * i, whoosh(0.45, 400, 3000, 0.45), 0.55, [0.6, -0.6, -0.7, -0.5, 0.6, 0.7][i])
    c(3.46, shimmer(0.85, 0.7), 0.7, 0.5)                   # line traces card 1
    c(4.37, whoosh(0.45, 200, 1800, 0.7), 0.7, 0.4)         # camera push
    # S3 one tap
    c(4.85, whoosh(0.35, 300, 2400, 0.6, rise=False), 0.6)  # page lands
    c(5.12, whoosh(0.38, 800, 4000, 0.4), 0.5, -0.3)        # comet to Buy Now
    c(5.50, whoosh(0.47, 400, 3600, 0.55), 0.6)             # fill
    c(6.03, click(1.0), 1.0)                                # TAP
    c(6.15, chime((84, 89), 1.0), 0.9)                      # success
    c(6.50, whoosh(0.35, 500, 6000, 0.6), 0.6, 0.2)         # line shoots out
    c(6.62, whoosh(0.58, 150, 5000, 1.0), 1.0)              # fly through
    # S4 route
    c(7.20, rumble(0.8, 1.0), 0.8)                          # blocks rise
    c(7.25, whoosh(1.1, 200, 1500, 0.6, rise=False), 0.6, -0.3)  # swoop
    c(7.75, whoosh(1.85, 600, 3500, 0.45), 0.5, 0.2)        # route draws
    c(7.80, shimmer(1.8, 0.6), 0.6)
    c(8.00, whoosh(0.4, 1200, 5000, 0.35), 0.45, 0.6)       # glass card
    for i, tk in enumerate((8.2, 8.65, 9.1)):
        c(tk, tick(0.5, 2400 + i * 200), 0.6, 0.6)           # tracker steps
    c(9.60, pop(1.0, 700), 0.9, 0.3)                        # home pin
    c(9.62, chime((89,), 0.5), 0.5, 0.3)
    c(9.60, whoosh(0.42, 2000, 200, 0.8, rise=False), 0.8)  # dive into defocus
    # S5 the door
    c(10.0, whoosh(0.45, 300, 2500, 0.5), 0.6, -0.4)        # line along the boards
    c(10.40, whoosh(0.45, 500, 3000, 0.5), 0.6, 0.4)        # wraps the box
    c(10.83, shimmer(0.6, 1.0), 0.9)                        # lands as the smile
    c(10.83, tick(0.6, 3600), 0.6)
    c(11.70, whoosh(0.3, 1500, 300, 0.5, rise=False), 0.5)  # drop
    c(12.00, cardboard_thud(1.0), 1.0)                      # "door"
    c(12.25, pop(0.8, 1300), 0.7, 0.0)                      # notification
    c(12.31, pop(0.6, 1750), 0.6, 0.0)
    c(12.98, whoosh(0.4, 400, 3000, 0.5), 0.6)              # rise out
    # S6 A to Z
    c(13.25, whoosh(0.4, 800, 4000, 0.4), 0.5)              # type in
    for i in range(6):
        c(13.85 + i * 0.12, tick(0.25, 3000 + i * 150), 0.35, rng.uniform(-0.5, 0.5))
    c(14.85, whoosh(0.35, 600, 3500, 0.45), 0.55)           # re-form
    c(15.20, whoosh(0.72, 500, 5000, 0.6), 0.7, -0.2)       # the A -> Z swipe
    c(15.88, tick(0.6, 3800), 0.6, 0.4)                     # hook
    # S7 hero (nothing within 60 ms of 16.80 except the hit)
    c(16.55, whoosh(0.18, 1500, 6000, 0.5), 0.5)           # ends 16.73
    c(17.3, shimmer(1.5, 0.5), 0.5)                         # slow light beneath
    c(18.6, whoosh(0.6, 3000, 600, 0.3, rise=False), 0.4)   # defocus
    c(19.25, chime((96,), 0.35), 0.5, 0.3)                  # dot travels
    c(19.40, whoosh(0.5, 800, 3000, 0.25), 0.35)            # signature
    for (t, s, g, p) in cues:
        add(S, s, t, g, p)
    S = verb(S, 0.15)
    return S, len(cues)


def voice():
    v, sr = sf.read(ROOT / "build/voice.wav")
    if v.ndim > 1:
        v = v.mean(1)
    v = v[:N]
    v = np.pad(v, (0, N - len(v)))
    st = np.stack([v, v], 1)
    return verb(st, 0.06)


def lufs(x):
    return pyln.Meter(SR).integrated_loudness(x)


def true_peak_db(x):
    up = resample_poly(x, 4, 1, axis=0)
    return 20 * np.log10(np.abs(up).max() + 1e-12)


def limiter(x, ceiling_db=-1.25, look=0.004, rel=0.08):
    c = 10 ** (ceiling_db / 20)
    up = np.abs(resample_poly(x, 4, 1, axis=0))[:len(x) * 4]
    up = np.pad(up, ((0, len(x) * 4 - len(up)), (0, 0)))
    peak = up.reshape(len(x), 4, 2).max(axis=(1, 2))
    need = np.minimum(1.0, c / np.maximum(peak, 1e-9))
    la = int(look * SR)
    # lookahead min filter
    from scipy.ndimage import minimum_filter1d
    g = minimum_filter1d(need, size=2 * la + 1)
    out_g = np.empty_like(g)
    cur = 1.0
    a_rel = np.exp(-1 / (rel * SR))
    for i in range(len(g)):
        cur = g[i] if g[i] < cur else a_rel * cur + (1 - a_rel) * g[i]
        out_g[i] = cur
    return x * out_g[:, None]


def main():
    out = ROOT / "build/audio"
    out.mkdir(parents=True, exist_ok=True)
    V = voice()
    M = music()
    S, ncues = sfx()
    # voice -> -16 LUFS
    V *= 10 ** ((-16 - lufs(V)) / 20)
    # duck music so it sits >= 12 dB under every word (envelope follower on the voice)
    venv = np.abs(V[:, 0])
    from scipy.ndimage import maximum_filter1d, uniform_filter1d
    venv = uniform_filter1d(maximum_filter1d(venv, int(0.12 * SR)), int(0.08 * SR))
    active = np.clip(venv / (venv.max() * 0.08), 0, 1)
    duck_db = -9.0 * active
    M_level = lufs(M)
    M *= 10 ** ((-26 - M_level) / 20)   # music bed ~10 dB under the voice before ducking
    M *= (10 ** (duck_db / 20))[:, None]
    S *= 10 ** ((-24 - lufs(S)) / 20)
    mix = V + M + S
    # master: -14 LUFS, -1.25 dBTP
    target = -14.0
    for _ in range(4):
        mix *= 10 ** ((target - lufs(mix)) / 20)
        mix = limiter(mix, -1.45)
        target += -14.0 - lufs(mix)
        target = -14.0 + (target + 14.0)
    g = -14.0 - lufs(mix)
    if g < 0 or true_peak_db(mix) + g < -1.25:
        mix *= 10 ** (g / 20)
    rep = dict(master_lufs=round(lufs(mix), 2), master_tp_db=round(true_peak_db(mix), 2),
               voice_lufs=round(lufs(V), 2), sfx_cues=ncues)
    # music-under-voice check (per spoken line, short-term)
    info = json.load(open(ROOT / "build/voice.json"))
    gaps = []
    for ln in info:
        a, b = int(ln["t"] * SR), int((ln["t"] + ln["dur"]) * SR)
        vr = 20 * np.log10(np.sqrt((V[a:b] ** 2).mean()) + 1e-9)
        mr = 20 * np.log10(np.sqrt((M[a:b] ** 2).mean()) + 1e-9)
        gaps.append(round(vr - mr, 1))
    rep["voice_over_music_db_per_line"] = gaps
    sf.write(out / "master.wav", mix.astype(np.float32), SR, subtype="PCM_24")
    sf.write(out / "stem_voice.wav", V.astype(np.float32), SR, subtype="PCM_24")
    sf.write(out / "stem_music.wav", M.astype(np.float32), SR, subtype="PCM_24")
    sf.write(out / "stem_sfx.wav", S.astype(np.float32), SR, subtype="PCM_24")
    json.dump(rep, open(out / "report.json", "w"), indent=1)
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
