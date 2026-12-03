"""Original soundtrack + SFX for the Red Bull spec video (all synthesised in numpy).

Timeline (24 fps): A hero open 0-4 s (tab crack 1.875 s), B pour 4-8 s, D golden splash 8-11 s,
E five drinks 11-14 s, C finale 14-19 s (crown launch 14.83 s, peak 15.6 s, end card 17.6 s).
python3 src/audio_rb.py  ->  build/audio_rb.wav  (48 kHz stereo, ~-14 LUFS, true peak < -1 dBTP)
"""
import os

import numpy as np
import soundfile as sf

SR = 48000
DUR = 19.0
N = int(SR * DUR)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rng = np.random.default_rng(3)
BPM = 120.0
BEAT = 60.0 / BPM
T_CRACK, T_B, T_D, T_E, T_C, T_LAUNCH, T_PEAK, T_END = 1.875, 4.0, 8.0, 11.0, 14.0, 14.83, 15.6, 17.6


def t_axis(d):
    return np.arange(int(d * SR)) / SR


def place(buf, sig, t, gain=1.0, pan=0.0):
    i = int(t * SR)
    if i >= len(buf):
        return
    sig = sig[: len(buf) - i]
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    buf[i:i + len(sig), 0] += sig * gain * l * 1.414
    buf[i:i + len(sig), 1] += sig * gain * r * 1.414


def onepole_lp(x, fc):
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x)
    acc = 0.0
    for i in range(len(x)):
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def svf_bp(x, fc, q=2.0):
    """state-variable band-pass; fc may be an array (sweeps)"""
    fc = np.broadcast_to(np.asarray(fc, np.float64), x.shape)
    low = band = 0.0
    y = np.empty_like(x)
    for i in range(len(x)):
        f = 2 * np.sin(np.pi * min(fc[i], SR / 6) / SR)
        high = x[i] - low - band / q
        band += f * high
        low += f * band
        y[i] = band
    return y


def env(n, a, d):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)


# ------------------------------------------------------------------ instruments
def kick(g=1.0):
    t = t_axis(0.45)
    f = 45 + 110 * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-t / 0.20) + 0.25 * np.tanh(3 * np.sin(ph)) * np.exp(-t / 0.05)
    click = rng.normal(0, 1, len(t)) * np.exp(-t / 0.002) * 0.3
    return g * (s + click)


def clap():
    t = t_axis(0.3)
    n = rng.normal(0, 1, len(t))
    e = sum(np.exp(-np.maximum(t - k * 0.011, 0) / 0.006) * (t >= k * 0.011) for k in range(3))
    e += np.exp(-t / 0.08) * 0.6
    return svf_bp(n * e, 1500, 1.2) * 0.9


def hat(open_=False):
    t = t_axis(0.25 if open_ else 0.06)
    n = rng.normal(0, 1, len(t))
    n = n - onepole_lp(n, 7000)
    return n * np.exp(-t / (0.07 if open_ else 0.015)) * 0.35


def saw(f, d, detune=0.006, voices=5):
    t = t_axis(d)
    out = np.zeros_like(t)
    for v in range(voices):
        fv = f * (1 + detune * (v - voices // 2))
        ph = (fv * t + rng.random()) % 1.0
        out += 2 * ph - 1
    return out / voices


def note(m):
    return 440.0 * 2 ** ((m - 69) / 12)


# E minor: Em - C - G - D (i - VI - III - VII), 2 s per chord (one bar at 120 BPM)
CHORDS = [[52, 55, 59, 64], [48, 52, 55, 60], [55, 59, 62, 67], [50, 54, 57, 62]]
BASS = [40, 36, 43, 38]


def music():
    mus = np.zeros((N, 2))
    # intro 0 - crack: filtered pad + rising noise
    for bar in range(10):
        t0 = bar * 2.0
        ch = CHORDS[bar % 4]
        pad = sum(saw(note(m), 2.05) for m in ch) / 4
        cut = 600 if t0 < T_CRACK else (2600 if t0 < T_C else 4200)
        pad = onepole_lp(onepole_lp(pad, cut), cut)
        e = np.minimum(1, t_axis(2.05) / 0.25) * np.minimum(1, (2.05 - t_axis(2.05)) / 0.25)
        g = 0.10 if t0 < T_CRACK else 0.16
        place(mus, pad * e, t0, g, -0.35)
        place(mus, np.roll(pad, 240) * e, t0, g, 0.35)
    # riser into the crack
    t = t_axis(T_CRACK)
    rs = rng.normal(0, 1, len(t))
    rs = svf_bp(rs, 300 + 5000 * (t / T_CRACK) ** 2, 3) * (t / T_CRACK) ** 2
    place(mus, rs, 0, 0.35)
    # groove from the crack: kick 4-on-floor, claps on 2 & 4, hats on off-beats, sub bass
    t = T_CRACK
    k = 0
    while t < T_END + 1.2:
        bar = int((t - T_CRACK) // 2.0)
        in_break = T_C - 0.25 <= t < T_LAUNCH   # short breath before the splash
        if not in_break:
            place(mus, kick(), t, 0.8 if t < T_C else 0.95)
            if k % 2 == 1:
                place(mus, clap(), t, 0.45, 0.1)
            place(mus, hat(k % 4 == 2), t + BEAT / 2, 0.5, -0.25)
            # sub bass, sidechain-shaped
            f = note(BASS[(bar + 0) % 4])
            tb = t_axis(BEAT)
            b = np.sin(2 * np.pi * f * tb) + 0.3 * np.sin(4 * np.pi * f * tb)
            b *= np.minimum(1, tb / 0.06) * np.exp(-tb / 0.6)
            place(mus, b, t, 0.42)
        t += BEAT
        k += 1
    # pluck arp over the pour and finale
    t = T_B
    k = 0
    while t < T_END + 1.0:
        bar = int((t - T_CRACK) // 2.0)
        ch = CHORDS[bar % 4]
        m = ch[[0, 2, 3, 1, 2, 3, 0, 2][k % 8]] + 12
        d = BEAT / 2
        s = saw(note(m), d * 1.6, voices=3)
        s = onepole_lp(s, 3500) * env(len(s), 0.004, 0.12)
        place(mus, s, t, 0.12, 0.4 if k % 2 else -0.4)
        t += d
        k += 1
    # final chord swell + tail under the end card
    ch = CHORDS[0]
    tail = sum(saw(note(m + 12), 2.0) for m in ch) / 4
    tail = onepole_lp(tail, 2400) * np.exp(-t_axis(2.0) / 0.9)
    place(mus, tail, T_END, 0.22)
    # fade out
    fo = np.ones(N)
    i0 = int(18.2 * SR)
    fo[i0:] = np.linspace(1, 0, N - i0) ** 1.5
    return mus * fo[:, None]


# ------------------------------------------------------------------ sound effects
def sfx():
    fx = np.zeros((N, 2))
    # tab crack: sharp metallic click + pressure release + ring
    t = t_axis(0.5)
    click = rng.normal(0, 1, len(t)) * np.exp(-t / 0.0015)
    ring = sum(np.sin(2 * np.pi * f * t) * np.exp(-t / dd) for f, dd in ((3150, 0.05), (4720, 0.035), (6900, 0.02)))
    pop = svf_bp(rng.normal(0, 1, len(t)), 900, 1.0) * np.exp(-t / 0.03)
    place(fx, click * 0.9 + ring * 0.12 + pop * 0.8, T_CRACK, 0.9)
    # fizz hiss after the crack, and under the pour
    for t0, d, g in ((T_CRACK + 0.02, 2.4, 0.22), (T_B, 4.0, 0.12)):
        t = t_axis(d)
        n = rng.normal(0, 1, len(t))
        n = n - onepole_lp(n, 4000)
        crackle = (rng.random(len(t)) < 0.004) * rng.normal(0, 3, len(t))
        e = np.exp(-t / (0.9 if d < 3 else 8)) * np.minimum(1, t / 0.01)
        place(fx, (n * 0.5 + svf_bp(crackle, 6000, 2)) * e, t0, g, 0.15)
    # pour: stream noise with glug modulation, pitch rising as the glass fills
    t = t_axis(4.0)
    n = rng.normal(0, 1, len(t))
    fc = 500 + 900 * (t / 4.0)
    glug = 0.6 + 0.4 * np.sin(2 * np.pi * (7 + 2 * t / 4.0) * t) ** 2
    st = svf_bp(n, fc, 1.5) * glug
    e = np.minimum(1, t / 0.15) * np.minimum(1, (4.0 - t) / 0.25)
    place(fx, st * e, T_B, 0.55, 0.2)
    # ice clinks
    for tc, f in ((4.55, 2650), (5.4, 3120), (6.7, 2890)):
        t = t_axis(0.35)
        c = (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 2.76 * t)) * np.exp(-t / 0.06)
        place(fx, c, tc, 0.18, 0.3)
    # whoosh into the crown launch
    t = t_axis(1.0)
    n = rng.normal(0, 1, len(t))
    w = svf_bp(n, 250 + 3200 * (t / 1.0) ** 2, 2.5) * (t / 1.0) ** 1.5
    place(fx, w, T_LAUNCH - 1.0, 0.5)
    # splash: low impact + broadband spray, droplet patter falling back
    t = t_axis(2.5)
    thump = np.sin(2 * np.pi * (70 + 60 * np.exp(-t / 0.05)) * t) * np.exp(-t / 0.18)
    spray = svf_bp(rng.normal(0, 1, len(t)), 2200, 0.8) * np.exp(-t / 0.5) * np.minimum(1, t / 0.02)
    place(fx, thump * 0.8 + spray * 0.9, T_LAUNCH, 0.8, -0.1)
    place(fx, spray * 0.6, T_LAUNCH + 0.01, 0.5, 0.4)
    drops = np.zeros(int(3.0 * SR))
    for k in range(70):
        i = int(rng.uniform(0.5, 3.0) * SR * rng.uniform(0.5, 1.0))
        f = rng.uniform(900, 2600)
        td = t_axis(0.05)
        d = np.sin(2 * np.pi * (f * (1 + 2 * td)) * td) * np.exp(-td / 0.012)
        drops[i:i + len(d)] += d[: len(drops) - i] * rng.uniform(0.2, 1)
    place(fx, drops, T_PEAK, 0.12, 0.0)
    # golden splash: big liquid swooshes as the sheets sweep through, a glossy slosh, droplet ticks
    for t0, g, pan in ((T_D - 0.35, 0.55, -0.5), (T_D + 0.35, 0.45, 0.5), (T_D + 0.8, 0.35, 0.0)):
        t = t_axis(1.4)
        n = rng.normal(0, 1, len(t))
        sw = svf_bp(n, 180 + 2200 * np.sin(np.pi * np.minimum(t / 1.4, 1)) ** 2, 1.8)
        sw *= np.sin(np.pi * np.minimum(t / 1.4, 1)) ** 1.5
        place(fx, sw, t0, g, pan)
    t = t_axis(1.2)
    slosh = svf_bp(rng.normal(0, 1, len(t)), 420 + 140 * np.sin(2 * np.pi * 5 * t), 4) * np.exp(-t / 0.5)
    place(fx, slosh, T_D + 0.5, 0.5)
    for k in range(18):
        td = t_axis(0.06)
        f = rng.uniform(1200, 3000)
        d = np.sin(2 * np.pi * f * (1 + 2 * td) * td) * np.exp(-td / 0.012)
        place(fx, d, T_D + rng.uniform(0.6, 2.8), 0.09, rng.uniform(-0.8, 0.8))
    # five drinks: soft glass "tink" per glass left to right, a bed of fizz
    for k, f in enumerate((2350, 2640, 2960, 3330, 3720)):
        t = t_axis(0.6)
        c = (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * f * 2.71 * t)) * np.exp(-t / 0.18)
        place(fx, c, T_E + 0.25 + k * 0.32, 0.10, -0.7 + 0.35 * k)
    t = t_axis(3.0)
    n = rng.normal(0, 1, len(t))
    n = n - onepole_lp(n, 5000)
    crackle = (rng.random(len(t)) < 0.006) * rng.normal(0, 3, len(t))
    place(fx, (n * 0.35 + svf_bp(crackle, 7000, 2)) * np.minimum(1, t / 0.2) * np.minimum(1, (3 - t) / 0.3), T_E, 0.12)
    return fx


def lufs(x):
    try:
        import pyloudnorm as pyln
        return pyln.Meter(SR).integrated_loudness(x)
    except Exception:
        return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9) - 0.7


def limit(x, ceiling_db=-1.2):
    from scipy.signal import resample_poly
    c = 10 ** (ceiling_db / 20)
    up = resample_poly(x, 4, 1, axis=0)
    peak = np.abs(up).max()
    if peak <= c:
        return x
    # soft-knee gain riding on 4x-oversampled peaks
    env_ = np.abs(up).max(axis=1)
    g = np.minimum(1.0, c / np.maximum(env_, 1e-9))
    win = 4 * int(0.003 * SR)
    from scipy.ndimage import minimum_filter1d, uniform_filter1d
    g = uniform_filter1d(minimum_filter1d(g, win), win)
    up = up * g[:, None]
    return resample_poly(up, 1, 4, axis=0) * 0.995


def main():
    mus, fx = music(), sfx()
    mix = mus * 0.85 + fx
    mix = np.tanh(mix * 0.9) / 0.9
    gain = 10 ** ((-14.0 - lufs(mix)) / 20)
    mix = limit(mix * gain)
    for _ in range(3):
        g = 10 ** ((-14.0 - lufs(mix)) / 20)
        mix = limit(mix * g)
    os.makedirs(os.path.join(ROOT, "build"), exist_ok=True)
    sf.write(os.path.join(ROOT, "build", "audio_rb.wav"), mix.astype(np.float32), SR, subtype="PCM_24")
    sf.write(os.path.join(ROOT, "build", "audio_rb_music.wav"), mus.astype(np.float32), SR, subtype="PCM_24")
    sf.write(os.path.join(ROOT, "build", "audio_rb_sfx.wav"), fx.astype(np.float32), SR, subtype="PCM_24")
    print("audio LUFS %.1f  sample peak %.2f dBFS" % (lufs(mix), 20 * np.log10(np.abs(mix).max())))


if __name__ == "__main__":
    main()
