"""Subtitles from timeline.json: one cue per sentence, at most ~38 characters. Writes subtitles_en.srt in the cwd."""
import json, re

def ts(v): return f"{int(v // 3600):02}:{int(v % 3600 // 60):02}:{v % 60:06.3f}".replace('.', ',')

tl = json.load(open('timeline.json'))
cues = []
for L in tl['lines']:
    cur = []
    for w in L['words']:
        cur.append(w)
        if re.search(r'[.?!]$', w['w']) or len(' '.join(x['w'] for x in cur)) > 38:
            cues.append([cur[0]['t0'], max(cur[-1]['t1'] + .3, cur[0]['t0'] + 1.2), ' '.join(x['w'] for x in cur)])
            cur = []
    if cur:
        cues.append([cur[0]['t0'], max(cur[-1]['t1'] + .3, cur[0]['t0'] + 1.2), ' '.join(x['w'] for x in cur)])
for i in range(len(cues) - 1):
    cues[i][1] = min(cues[i][1], cues[i + 1][0] - .04)
open('subtitles_en.srt', 'w').write('\n'.join(f"{i + 1}\n{ts(a)} --> {ts(b)}\n{t}\n" for i, (a, b, t) in enumerate(cues)))
print(len(cues), 'cues')
