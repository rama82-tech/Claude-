"""Lay out the narration on the timeline and estimate word timings from the audio (pauses + phrase length).
Writes timeline.json: [{id, t0, dur, text, words:[{w,t0,t1}]}] with absolute times."""
import json, re, numpy as np, soundfile as sf
L = json.load(open('lines.json')); D = json.load(open('vo/dur.json'))
START, GAP, TAIL = 0.9, 0.45, 2.4
out, t = [], START
for l in L:
    a, sr = sf.read(f"vo/{l['id']}.wav"); a = a if a.ndim == 1 else a.mean(1)
    hop = int(sr * .01); rms = np.array([np.sqrt((a[i:i+hop]**2).mean()) for i in range(0, len(a)-hop, hop)])
    voiced = rms > rms.max() * .06
    # speech segments split by pauses >= 140 ms
    segs, s, quiet = [], None, 0
    for i, v in enumerate(voiced):
        if v:
            if s is None: s = i
            quiet = 0
        elif s is not None:
            quiet += 1
            if quiet >= 14: segs.append((s, i - quiet + 1)); s = None; quiet = 0
    if s is not None: segs.append((s, len(voiced)))
    phrases = [p.strip() for p in re.split(r'(?<=[.,?!])\s+', l['text']) if p.strip()]
    # merge segments down / phrases down until counts match
    segs = [(a_ * .01, b_ * .01) for a_, b_ in segs]
    while len(segs) > len(phrases):
        gaps = [segs[i+1][0] - segs[i][1] for i in range(len(segs)-1)]; k = int(np.argmin(gaps))
        segs[k:k+2] = [(segs[k][0], segs[k+1][1])]
    while len(phrases) > len(segs):
        k = int(np.argmin([len(phrases[i]) + len(phrases[i+1]) for i in range(len(phrases)-1)]))
        phrases[k:k+2] = [phrases[k] + ' ' + phrases[k+1]]
    words = []
    for (s0, s1), ph in zip(segs, phrases):
        ws = ph.split(); w8 = np.array([len(re.sub(r'\W', '', w)) + 1.5 for w in ws]); cum = np.concatenate([[0], np.cumsum(w8)]) / w8.sum()
        for i, w in enumerate(ws): words.append({'w': w, 't0': round(t + s0 + (s1 - s0) * cum[i], 3), 't1': round(t + s0 + (s1 - s0) * cum[i+1], 3)})
    out.append({'id': l['id'], 't0': round(t, 3), 'dur': D[l['id']], 'text': l['text'], 'words': words})
    t += D[l['id']] + GAP
json.dump({'lines': out, 'dur': round(t - GAP + TAIL, 2)}, open('timeline.json', 'w'), indent=1)
print('film', round(t - GAP + TAIL, 2), 's'); [print(o['id'], o['t0'], len(o['words'])) for o in out]
