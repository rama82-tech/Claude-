"""Quantum Computing, Explained (5 min, 16:9): narration + a soft synth bed + tile foley -> mix.wav (48 kHz stereo).
Run from this folder with the library's Python: LIB=~/lemo-opuscar $LIB/.venv/bin/python mix.py
The bed is 100 BPM in D minor (Dm | Bb | F | C), kept about 12 dB under the voice."""
import json, os, sys
import numpy as np
LIB = os.environ.get('LIB', os.path.expanduser('~/lemo-opuscar'))
sys.path.insert(0, os.path.join(LIB, 'core', 'audio'))
import sfx
from sfx import SR, t_, env_exp, lp, hp, bp, noise, norm
import soundfile as sf
from scipy.signal import resample_poly

HERE = os.path.dirname(os.path.abspath(__file__))
tl = json.load(open(os.path.join(HERE, 'timeline.json')))
DUR = tl['dur']; N = int(DUR * SR)
rng = np.random.default_rng(5)
music = np.zeros((N, 2)); fx = np.zeros((N, 2)); voice = np.zeros(N)

def put(buf, sig, at, gain=1.0, pan=0.0):
    i = int(round(at * SR))
    if i >= N or i + len(sig) <= 0: return
    sig = sig[:N - i] * gain
    if buf.ndim == 1: buf[i:i + len(sig)] += sig; return
    buf[i:i + len(sig), 0] += sig * np.sqrt((1 - pan) / 2) * 1.414
    buf[i:i + len(sig), 1] += sig * np.sqrt((1 + pan) / 2) * 1.414

# ---------- voice ----------
for L in tl['lines']:
    a, sr = sf.read(os.path.join(HERE, 'vo', L['id'] + '.wav'))
    if a.ndim > 1: a = a.mean(1)
    if sr != SR: a = resample_poly(a, SR, sr)
    put(voice, a, L['t0'])
voice = hp(voice, 80)
voice = sfx.compress(voice / (np.abs(voice).max() + 1e-9), thr=.22, ratio=3.0)
vrms = np.sqrt(np.mean(voice[np.abs(voice) > 1e-3] ** 2))

# ---------- music bed ----------
BPM = 100; BEAT = 60 / BPM; BAR = 4 * BEAT
mtof = lambda m: 440 * 2 ** ((m - 69) / 12)
CH = [(38, [62, 65, 69]), (34, [58, 62, 65]), (41, [60, 65, 69]), (36, [60, 64, 67])]
def saw(f, d, det=0): ph = f * (1 + det) * t_(d) + rng.random(); return 2 * (ph % 1) - 1
def tri(f, d): ph = f * t_(d) % 1; return 4 * np.abs(ph - .5) - 1
nbars = int(DUR / BAR) + 1
for b in range(nbars):
    root, triad = CH[b % 4]; t0 = b * BAR; d = BAR + .4
    pad = sum(saw(mtof(m), d, det) for m in triad for det in (-.005, .006)) / 6
    env = np.minimum(1, t_(d) / .4) * np.minimum(1, (d - t_(d)) / .4)
    put(music, lp(pad, 1400) * env, t0, .5, -.2); put(music, lp(pad, 1400) * env, t0 + .011, .4, .25)
    for k in range(4):                       # sub bass on the beat
        dd = BEAT * .9; put(music, lp(tri(mtof(root - 12), dd), 300) * env_exp(dd, .35), t0 + k * BEAT, .45)
    for k in range(8):                       # soft plucked arpeggio on eighths
        m = triad[[0, 1, 2, 1, 2, 0, 1, 2][k]] + 12; dd = .3
        s = lp(tri(mtof(m), dd) + .3 * saw(mtof(m), dd), 3000) * env_exp(dd, .09)
        put(music, s, t0 + k * BEAT / 2, .12, .5 if k % 2 else -.5)
# light drums after the hook, out for the title
def kick(): d = .3; f = 48 + 90 * np.exp(-t_(d) / .025); return np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(d, .12)
K = norm(kick()); Hh = norm(hp(noise(.05), 7500) * env_exp(.05, .01))
end_drums = tl['lines'][-1]['t0'] - .5
b = 0
while b * BEAT < end_drums:
    t0 = b * BEAT
    if t0 >= tl['lines'][1]['t0'] - .5:
        if b % 4 in (0, 2): put(music, K, t0, .5)
        put(music, Hh, t0 + BEAT / 2, .12, .3)
        if b % 4 == 3: put(music, norm(bp(noise(.18), 1200, 4000) * env_exp(.18, .05)), t0, .16)
    b += 1
fade = np.ones(N); fn = int(1.5 * SR); fade[-fn:] = np.linspace(1, 0, fn); music *= fade[:, None]

# ---------- foley ----------
ev = json.load(open(os.path.join(HERE, 'events.json')))['ev']
for e in ev:
    if e['type'] == 'wave':
        put(fx, norm(sfx.whoosh(.55)), e['t'] - .05, .22)
        for k in range(6): put(fx, sfx.click(pitch=1.2 + rng.random() * .6), e['t'] + .05 + k * .07, .07, rng.uniform(-.7, .7))
    if e['type'] == 'chip': put(fx, sfx.click(pitch=2.0 + rng.random() * .4), e['t'], .035, rng.uniform(-.3, .3))

# ---------- balance: voice about 12 dB over the bed (by RMS) ----------
mrms = np.sqrt(np.mean(music ** 2)) + 1e-9
music *= (vrms / mrms) * 10 ** (-12 / 20)
# duck the bed a further 3 dB under speech
spk = np.convolve((np.abs(voice) > .02).astype(float), np.ones(int(.25 * SR)) / int(.25 * SR), 'same')
music *= (1 - .3 * np.clip(spk * 3, 0, 1))[:, None]
mix = music + fx * (vrms / .3) * .5 + voice[:, None]
mix = mix / np.abs(mix).max() * .89
sf.write(os.path.join(HERE, 'mix.wav'), mix.astype(np.float32), SR, subtype='PCM_24')
print('mix.wav', round(N / SR, 2), 's')
