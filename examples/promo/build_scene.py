#!/usr/bin/env python3
"""Writes promo.json: a ~24 s promo for Strata, made entirely of Strata layers.

Run:  python3 build_scene.py && strata render promo.json -o promo.mp4
"""
import json
import random

W, H, FPS = 1920, 1080, 30
INK = '#2a1650'        # deep violet text
VIOLET = '#8b5cf6'
PINK = '#ff2e74'
SOFT_PINK = '#ff7eb0'
LILAC = '#dccbf7'
CREAM = '#fbf5f8'
SHADOW = '#4b1d7a38'

DISPLAY = 'Inter Display'
MONO = 'JetBrains Mono'


def K(*keys):
    """K((t, v), (t, v, ease), ...) -> keyframes object."""
    out = []
    for k in keys:
        kf = {'t': k[0], 'v': k[1]}
        if len(k) > 2:
            kf['ease'] = k[2]
        out.append(kf)
    return {'keyframes': out}


OVERSHOOT = [0.34, 1.56, 0.64, 1]
SNAP = [0.16, 1, 0.3, 1]          # fast out, long settle


def text(id, s, size, color=INK, weight=900, **kw):
    t = {'id': id, 'type': 'text', 'text': s, 'fontFamily': DISPLAY if weight != 'mono' else MONO,
         'fontWeight': 500 if weight == 'mono' else weight, 'fontSize': size, 'color': color}
    t.update(kw)
    return t


def shape(id, kind, size=None, fill=None, **kw):
    s = {'id': id, 'type': 'shape', 'shape': {'kind': kind}}
    if size is not None:
        s['shape']['size'] = size
    if fill is not None:
        s['fill'] = fill
    for k in ('radius', 'd'):
        if k in kw:
            s['shape'][k] = kw.pop(k)
    s.update(kw)
    return s


def tf(**kw):
    return {'transform': kw}


def drop(offset=(18, 28), blur=40, color=SHADOW):
    return {'type': 'dropShadow', 'offset': list(offset), 'blur': blur, 'color': color}


def comp(duration, layers, background=None, w=W, h=H):
    c = {'width': w, 'height': h, 'fps': FPS, 'duration': duration, 'layers': layers}
    if background:
        c['background'] = background
    return c


comps = {}

# ---------------------------------------------------------------- shared pieces

# Soft lilac backdrop: drifting blurred colour blobs + halftone corner.
comps['bg'] = comp(720, [
    {'id': 'halftone', 'type': 'image', 'asset': 'halftone', 'blendMode': 'softLight',
     **tf(anchor=[0, 0], position=K((0, [-20, -20]), (719, [-120, -60])), opacity=70)},
    shape('glow', 'ellipse', [900, 700], '#ffffff', effects=[{'type': 'blur', 'radius': 160}],
          **tf(position=K((0, [380, 180]), (719, [520, 240])), opacity=80)),
    shape('pinkBlob', 'ellipse', [1100, 800], '#f9b6d6', effects=[{'type': 'blur', 'radius': 180}],
          **tf(position=K((0, [1500, 900]), (719, [1300, 820])))),
    shape('violetBlob', 'ellipse', [1000, 900], '#b9a2f2', effects=[{'type': 'blur', 'radius': 200}],
          **tf(position=K((0, [300, 1000]), (719, [460, 940])))),
], background=LILAC)

# The Strata mark: three stacked rounded bars.
comps['mark'] = comp(720, [
    shape('top', 'rect', [200, 50], PINK, radius=25,
          **tf(position=[150, 90], rotation=K((0, -14, 'easeOut'), (24, 0)))),
    shape('mid', 'rect', [200, 50], SOFT_PINK, radius=25, **tf(position=[150, 150])),
    shape('bot', 'rect', [200, 50], VIOLET, radius=25,
          **tf(position=[150, 210], rotation=K((0, 14, 'easeOut'), (24, 0)))),
], w=300, h=300)


def notif_card(cid, title, line):
    comps[cid] = comp(720, [
        text('line', line, 24, '#7a6b93', weight=500, align='left', **tf(position=[150, 112])),
        text('title', title, 32, INK, weight='mono', align='left', **tf(position=[150, 68])),
        {'id': 'icon', 'type': 'precomp', 'composition': 'mark', **tf(position=[78, 90], scale=[36, 36])},
        shape('iconBg', 'rect', [96, 96], '#ffe3ee', radius=26, **tf(position=[78, 90])),
        shape('card', 'rect', [560, 170], '#ffffff', radius=34, effects=[drop((10, 22), 36)],
              **tf(position=[290, 90])),
    ], w=580, h=190)


notif_card('notifRender', 'render_video', 'promo.mp4 · 720 frames · done')
notif_card('notifPreview', 'preview_frames', '6 frames → sheet.png')

# Little looping animation shown inside the "preview" window and thumbnails.
comps['mini'] = comp(720, [
    text('word', 'strata', 120, '#ffffff', weight=900, align='left',
         tracking=K((10, 30, 'easeOut'), (40, -2)),
         **tf(position=[300, 290], opacity=K((10, 0), (22, 100)))),
    {'id': 'mark', 'type': 'precomp', 'composition': 'mark',
     **tf(position=K((0, [480, 290], 'easeInOut'), (26, [200, 290])),
          scale=K((0, [0, 0], OVERSHOOT), (18, [100, 100])),
          rotation=K((0, -40, 'easeOut'), (26, 0)))},
    shape('ring', 'ellipse', [420, 420], stroke={'color': '#ffffff40', 'width': 4,
          'trimEnd': K((0, 0, 'easeOut'), (40, 100))}, **tf(position=[480, 290], rotation=K((0, -90), (90, 90)))),
    shape('glow', 'ellipse', [700, 500], '#ff2e7466', effects=[{'type': 'blur', 'radius': 120}],
          **tf(position=[640, 360])),
], background='#2b1655', w=1280, h=720)

# ---------------------------------------------------------------- scene 1: the desk (0-150)

S1 = 150
cam1 = {'id': 'cam', 'type': 'null',
        **tf(position=K((0, [960, 560], 'easeOut'), (150, [960, 520])),  # cam origin sits at comp center
             scale=K((0, [100, 100], 'easeInOut'), (150, [114, 114])),
             rotation=K((0, -2, 'easeInOut'), (150, 1.5)))}


def prop(id, layer, depth, start, end, rot=(0, 0), delay=0):
    """Floating prop with parallax: far props are smaller, blurrier and slower."""
    blur = abs(depth - 1) * 16
    layer.update({'id': id, 'parent': 'cam'})
    layer.setdefault('effects', [])
    if blur > 0.5:
        layer['effects'].append({'type': 'blur', 'radius': blur})
    s = 100 * depth
    rel = lambda p: [p[0] - 960, p[1] - 540]
    layer['transform'] = {
        'position': K((delay, rel(start), 'easeOut'), (S1, rel(end))),
        'scale': K((delay, [s * 0.6, s * 0.6], OVERSHOOT), (delay + 22, [s, s])),
        'rotation': K((0, rot[0], 'easeInOut'), (S1, rot[1])),
        'opacity': K((delay, 0), (delay + 8, 100)),
    }
    return layer


def obj3d(id, geometry, material, pos, delay, spin=(0, 0, 0), size=1.0, bob=0.25):
    """A floating 3D prop: pops in with overshoot, spins slowly and bobs."""
    x, y, z = pos
    return {
        'id': id, 'geometry': geometry, 'material': material,
        # one continuous move: a quick rise that settles into a slow drift (no stop mid-way)
        'position': K((delay, [x, y - 0.6, z], SNAP), (S1, [x, y + bob, z])),
        'rotation': K((0, [spin[0] * -0.5, spin[1] * -0.5, spin[2] * -0.5]), (S1, list(spin))),
        'scale': K((delay, [0, 0, 0], OVERSHOOT), (delay + 22, [size, size, size])),
    }


GLOSS = {'roughness': 0.25, 'clearcoat': 0.8}
props3d = {
    'id': 'props3d', 'type': 'scene3d',
    'camera': {'position': K((0, [0, 0, 12], 'easeInOut'), (S1, [0.7, -0.3, 10.2])), 'target': [0, 0, 0], 'fov': 30,
               'roll': K((0, -2, 'easeInOut'), (S1, 1.5)),
               'dof': {'focus': K((0, 12, 'easeInOut'), (S1, 10.2)), 'blur': 16}},
    'environment': {'preset': 'studio', 'intensity': 0.9},
    'lights': [
        {'type': 'directional', 'position': [4, 6, 8], 'intensity': 2.2},
        {'type': 'point', 'position': [-5, -2, 4], 'color': PINK, 'intensity': 45},
        {'type': 'point', 'position': [5, 3, 3], 'color': VIOLET, 'intensity': 45},
    ],
    'objects': [
        # near: big and out of focus
        obj3d('nearBall', {'type': 'sphere', 'radius': 1.2}, {'color': '#a98bff', **GLOSS}, (3.5, 1.9, 4), 4, (0, 40, 0)),
        obj3d('nearCone', {'type': 'cylinder', 'radiusTop': 0, 'radiusBottom': 0.9, 'height': 1.5}, {'color': VIOLET, **GLOSS},
              (-3.3, -1.9, 4), 10, (-20, 30, 25)),
        # mid: in focus
        obj3d('cube', {'type': 'box', 'size': [1.3, 1.3, 1.3], 'radius': 0.22}, {'color': '#ffb36b', **GLOSS}, (-4.6, -0.9, 0), 20, (25, 60, 10)),
        obj3d('pill', {'type': 'capsule', 'radius': 0.33, 'length': 1.1}, {'color': '#ffffff', 'roughness': 0.3}, (4.3, -1.0, 0.5), 30, (10, 20, 60)),
        obj3d('ring', {'type': 'torus', 'radius': 0.6, 'tube': 0.22}, {'color': SOFT_PINK, **GLOSS}, (3.0, -2.6, 0), 14, (70, 30, 120)),
        obj3d('chrome', {'type': 'sphere', 'radius': 0.45}, {'color': '#e9e0ff', 'metalness': 1, 'roughness': 0.12}, (-1.9, -2.5, 1), 18),
        # far: small and soft
        obj3d('farBall', {'type': 'sphere', 'radius': 0.7}, {'color': '#ffc09a', **GLOSS}, (-1.6, 3.4, -7), 0),
        obj3d('farCone', {'type': 'cylinder', 'radiusTop': 0, 'radiusBottom': 0.6, 'height': 1.0}, {'color': '#ff9ec4', **GLOSS},
              (3.4, 3.9, -7), 6, (10, 0, -30)),
    ],
}


comps['s1'] = comp(S1, [
    text('caption', 'scene.json  ·  1920×1080  ·  30 fps', 22, '#5b4a7a', weight='mono', align='left',
         reveal=K((6, 0), (40, 100)), **tf(position=[120, 90], opacity=80)),
    # Headline: rises out from behind an invisible edge (alpha matte).
    text('l1', 'Motion graphics', 120, INK, weight=700,
         **tf(position=K((18, [960, 610], SNAP), (40, [960, 440])),
              opacity=K((130, 100), (149, 0))),
         effects=[{'type': 'blur', 'radius': K((130, 0), (149, 24))}],
         matte={'layer': 'edge1', 'mode': 'alpha'}),
    shape('edge1', 'rect', [1600, 170], '#000', **tf(position=[960, 440])),
    text('l2', 'made by agents.', 150, PINK, weight=900,
         **tf(position=K((34, [960, 800], SNAP), (58, [960, 620])),
              scale=K((130, [100, 100], 'easeIn'), (149, [118, 118])),
              opacity=K((130, 100), (149, 0))),
         effects=[{'type': 'glow', 'radius': 24, 'intensity': 0.15}],
         matte={'layer': 'edge2', 'mode': 'alpha'}),
    shape('edge2', 'rect', [1600, 200], '#000', **tf(position=[960, 620])),
    # Real 3D props: glossy objects floating around the headline (see props3d below).
    prop('notif1', {'type': 'precomp', 'composition': 'notifRender'}, 1.0, [1450, 330], [1420, 300], (6, 3), 26),
    prop('notif2', {'type': 'precomp', 'composition': 'notifPreview'}, 0.9, [420, 260], [460, 230], (-5, -2), 38),
    props3d,
    cam1,
    {'id': 'bg', 'type': 'precomp', 'composition': 'bg',
     **tf(scale=K((0, [100, 100]), (150, [106, 106])))},
])

# ---------------------------------------------------------------- scene 2: "Just JSON." (150-240)

S2 = 90


def punch(id, s, size, color, t0, t1, y=540, weight=900):
    return text(id, s, size, color, weight=weight, **tf(
        position=[960, y],
        scale=K((t0, [140, 140], SNAP), (t0 + 10, [100, 100]), (t1 - 6, [100, 100], 'easeIn'), (t1, [92, 92])),
        opacity=K((t0, 0), (t0 + 4, 100), (t1 - 4, 100), (t1, 0))),
        effects=[{'type': 'blur', 'radius': K((t0, 18, 'easeOut'), (t0 + 8, 0))}])


comps['s2'] = comp(S2, [
    punch('w1', 'No timeline.', 170, INK, 2, 28),
    punch('w2', 'No mouse.', 170, INK, 26, 50),
    text('just', 'Just', 150, INK, weight=700,
         **tf(position=K((48, [960, 380], SNAP), (60, [960, 400])), opacity=K((48, 0), (54, 100)))),
    text('json', 'JSON.', 300, PINK, weight=900,
         effects=[{'type': 'glow', 'radius': 40, 'intensity': 0.4}],
         **tf(position=[960, 620], scale=K((54, [0, 0], OVERSHOOT), (70, [100, 100]))),
         tracking=K((54, 40, 'easeOut'), (89, 0))),
    text('lb', '{', 520, VIOLET, weight=500,
         **tf(position=K((54, [-200, 560], SNAP), (72, [330, 560])), rotation=K((54, -40, 'easeOut'), (76, -6)))),
    text('rb', '}', 520, VIOLET, weight=500,
         **tf(position=K((54, [2120, 560], SNAP), (72, [1590, 560])), rotation=K((54, 40, 'easeOut'), (76, 6)))),
    {'id': 'halftone', 'type': 'image', 'asset': 'halftone',
     'effects': [{'type': 'fill', 'color': '#ffc2da'}], **tf(anchor=[0, 0], position=[0, 0])},
], background=CREAM)

# ---------------------------------------------------------------- scene 3: write a scene (240-390)

S3 = 165  # runs past its cut so the iris into scene 4 has something underneath
CODE = [
    ('{', INK), ('  "layers": [', INK), ('    { "type": "text",', VIOLET), ('      "text": "strata",', PINK),
    ('      "tracking": { "keyframes": [', VIOLET), ('        { "t": 10, "v": 30, "ease": "easeOut" },', '#6b5a86'),
    ('        { "t": 40, "v": -2 } ] } },', '#6b5a86'), ('    { "type": "precomp",', VIOLET),
    ('      "composition": "mark",', PINK), ('      "effects": [{ "type": "glow" }] }', '#6b5a86'),
    ('  ]', INK), ('}', INK),
]
code_layers = []
for i, (line, color) in enumerate(CODE):
    t0 = 14 + i * 5
    code_layers.append(text(f'code{i}', line, 25, color, weight='mono', align='left', parent='editor',
                            reveal=K((t0, 0), (t0 + 6, 100)),
                            **tf(position=[-370, -205 + i * 38])))

comps['s3'] = comp(S3, [
    text('cap', 'Write a scene.', 72, INK, weight=900, align='left',
         **tf(position=K((70, [150, 900], SNAP), (86, [150, 840])), opacity=K((70, 0), (78, 100)))),
    text('cap2', 'Agents describe layers, keyframes and effects as data.', 30, '#5b4a7a', weight=500, align='left',
         **tf(position=[152, 900], opacity=K((80, 0), (92, 100)))),
    shape('arrow', 'path', d='M-60,0 H60 M30,-26 L60,0 L30,26',
          stroke={'color': PINK, 'width': 8, 'cap': 'round', 'join': 'round', 'trimEnd': K((60, 0, 'easeOut'), (76, 100))},
          parent='group', **tf(position=[905, 0])),
    text('pvLabel', 'preview_frames', 24, '#ffffff', weight='mono', parent='preview',
         **tf(position=[0, -240], opacity=K((66, 0), (74, 100)))),
    shape('pvPill', 'rect', [270, 46], PINK, radius=23, parent='preview',
          **tf(position=[0, -240], scale=K((62, [0, 0], OVERSHOOT), (74, [100, 100])))),
    {'id': 'pvContent', 'type': 'precomp', 'composition': 'mini', 'startOffset': 56, 'parent': 'preview',
     'matte': {'layer': 'pvClip', 'mode': 'alpha'}, **tf(position=[0, 0], scale=[56, 56])},
    shape('pvClip', 'rect', [717, 403], '#000', radius=24, parent='preview', **tf(position=[0, 0])),
    shape('pvFrame', 'rect', [737, 423], '#ffffff', radius=32, parent='preview', effects=[drop((20, 36), 60)]),
    {'id': 'preview', 'type': 'null', 'parent': 'group',
     **tf(position=K((56, [1300, 140], SNAP), (80, [1340, 40])),
          rotation=K((56, 8, SNAP), (80, 3)), scale=K((56, [0, 0], OVERSHOOT), (76, [100, 100])))},
    *code_layers,
    text('fname', 'promo.json', 22, '#8b7aa6', weight='mono', parent='editor', **tf(position=[0, -276])),
    *[shape(f'dot{i}', 'ellipse', [16, 16], c, parent='editor', **tf(position=[-362 + i * 28, -276]))
      for i, c in enumerate(['#ff6b8b', '#ffc46b', '#7fd88f'])],
    shape('editorBar', 'path', d='M-410,-246 H410', stroke={'color': '#ecdff7', 'width': 2}, parent='editor'),
    shape('editorCard', 'rect', [840, 620], '#ffffff', radius=34, parent='editor', effects=[drop((24, 40), 70)]),
    {'id': 'editor', 'type': 'null', 'parent': 'group',
     **tf(position=K((0, [400, 120], SNAP), (24, [470, 20])), rotation=K((0, -6, SNAP), (24, -2)),
          scale=K((0, [80, 80], SNAP), (24, [100, 100])))},
    {'id': 'group', 'type': 'null',
     **tf(position=K((0, [80, 450], 'easeInOut'), (150, [40, 430])),
          scale=K((0, [92, 92], 'easeInOut'), (150, [100, 100])),
          rotation=K((0, 1.5, 'easeInOut'), (150, -1)))},
    {'id': 'bg', 'type': 'precomp', 'composition': 'bg', 'startOffset': -200,
     **tf(scale=K((200, [108, 108]), (350, [100, 100])))},  # layer time = frame + 200
])

# ---------------------------------------------------------------- scene 4: preview, look, fix (390-480)

S4 = 90
thumbs = []
for i in range(6):
    col, row = i % 3, i // 3
    x, y = 600 + col * 400, 560 + row * 250
    t0 = 4 + i * 4
    tid = f't{i}'
    thumbs += [
        text(f'{tid}lab', f'f{i * 24}', 20, '#ffffff', weight='mono', parent=tid, align='left',
             **tf(position=[-160, -80])),
        {'id': f'{tid}img', 'type': 'precomp', 'composition': 'mini', 'startOffset': -i * 24, 'parent': tid,
         'matte': {'layer': f'{tid}clip', 'mode': 'alpha'}, **tf(position=[0, 0], scale=[28, 28])},
        shape(f'{tid}clip', 'rect', [358, 201], '#000', radius=14, parent=tid),
        shape(f'{tid}card', 'rect', [370, 213], '#ffffff', radius=18, parent=tid, effects=[drop((10, 20), 30)]),
        {'id': tid, 'type': 'null', 'parent': 'grid',
         **tf(position=[x - 960, y - 560], scale=K((t0, [0, 0], OVERSHOOT), (t0 + 14, [100, 100])),
              rotation=K((t0, (-1) ** i * 10, 'easeOut'), (t0 + 16, (-1) ** i * 1.5)))},
    ]

comps['s4'] = comp(S4, [
    text('look', 'Preview.', 96, INK, weight=900, align='left',
         **tf(position=[160, 200], opacity=K((6, 0), (10, 100), (60, 100), (70, 0)), scale=K((6, [120, 120], SNAP), (14, [100, 100])))),
    text('look2', 'Look.', 96, VIOLET, weight=900, align='left',
         **tf(position=[640, 200], opacity=K((20, 0), (24, 100), (62, 100), (72, 0)), scale=K((20, [120, 120], SNAP), (28, [100, 100])))),
    text('look3', 'Fix.', 96, PINK, weight=900, align='left',
         **tf(position=[960, 200], opacity=K((34, 0), (38, 100), (64, 100), (74, 0)), scale=K((34, [120, 120], SNAP), (42, [100, 100])))),
    *thumbs,
    # The grid pushes in on the middle thumbnail to hand over to the next shot.
    {'id': 'grid', 'type': 'null',
     **tf(anchor=K((62, [0, 125], 'easeIn'), (89, [0, 250])),
          position=K((62, [960, 765], 'easeIn'), (89, [960, 540])),
          scale=K((62, [100, 100], 'easeIn'), (89, [420, 420])))},
    {'id': 'halftone', 'type': 'image', 'asset': 'halftone',
     'effects': [{'type': 'fill', 'color': '#e7d9fb'}], **tf(anchor=[0, 0], position=[0, 0], scale=[160, 160])},
], background=CREAM)

# ---------------------------------------------------------------- scene 5: features on a sky (480-600)

S5 = 120


def feature(id, word, sub, t0, t1, extra=None):
    """A big white word that holds for (t0, t1) with a pink subtitle."""
    w = text(id, word, 230, '#ffffff', weight=900,
             effects=[drop((0, 14), 40, '#5b7fbf40')],
             **tf(position=K((t0, [960, 560], SNAP), (t1, [960, 540])),
                  opacity=K((t0, 0), (t0 + 4, 100), (t1 - 4, 100), (t1, 0))))
    if extra:
        extra(w, t0, t1)
    s = text(id + 'Sub', sub, 44, PINK, weight=700,
             **tf(position=[960, 700], opacity=K((t0 + 6, 0), (t0 + 10, 100), (t1 - 4, 100), (t1, 0))),
             tracking=K((t0 + 6, 20, 'easeOut'), (t1, 2)))
    return [w, s]


def kf_extra(w, t0, t1):
    w['transform']['position'] = K((t0, [1500, 540], SNAP), (t0 + 10, [960, 540]), (t1 - 6, [930, 540], 'easeIn'), (t1, [300, 540]))
    w['effects'].append({'type': 'blur', 'radius': K((t0, 30, 'easeOut'), (t0 + 8, 0), (t1 - 6, 0, 'easeIn'), (t1, 30))})


def mask_extra(w, t0, t1):
    w['masks'] = [{'path': {'kind': 'ellipse', 'position': [0, 0],
                            'size': K((t0, [0, 0], 'easeOut'), (t0 + 14, [1600, 1600]))}, 'feather': 20}]


def matte_extra(w, t0, t1):
    w['matte'] = {'layer': 'stripe', 'mode': 'alpha'}


def glow_extra(w, t0, t1):
    w['effects'].append({'type': 'glow', 'radius': 50, 'color': '#ffd1e4',
                         'intensity': K((t0, 0), (t0 + 10, 1.6, 'easeOut'), (t1, 0.6))})


comps['s5'] = comp(S5, [
    *feature('f1', 'Keyframes', 'easing · overshoot · hold', 0, 28, kf_extra),
    *feature('f2', 'Masks', 'add · subtract · feather', 26, 52, mask_extra),
    *feature('f3', 'Mattes', 'alpha · luma · inverted', 50, 76, matte_extra),
    shape('stripe', 'rect', [1700, 300], '#000', **tf(position=[960, 540],
          scale=K((50, [100, 0], SNAP), (62, [100, 100])))),
    *feature('f4', 'Glow', 'blur · shadow · adjust', 74, 98, glow_extra),
    text('render', 'Render.', 260, PINK, weight=900, effects=[drop((0, 18), 50, '#ff2e7440')],
         **tf(position=[960, 520], scale=K((96, [40, 40], OVERSHOOT), (110, [100, 100])),
              opacity=K((96, 0), (100, 100)))),
    text('formats', 'mp4  ·  webm  ·  mov  ·  gif', 46, '#ffffff', weight=700,
         **tf(position=[960, 700], opacity=K((104, 0), (112, 100)))),
    # Sun and clouds.
    shape('sun', 'ellipse', [260, 260], '#ffffff', effects=[{'type': 'glow', 'radius': 90, 'intensity': 1.4}],
          **tf(position=[260, 140], opacity=90)),
    *[shape(f'cloud{i}', 'ellipse', [w_, h_], '#ffffff', effects=[{'type': 'blur', 'radius': 70}],
            **tf(position=K((0, [x0, y0]), (119, [x0 - 160, y0])), opacity=op))
      for i, (w_, h_, x0, y0, op) in enumerate([
          (900, 300, 1500, 880, 90), (700, 260, 500, 960, 85), (800, 240, 1100, 1020, 95), (600, 200, 1700, 300, 60)])],
], background='#aed6f8')

# ---------------------------------------------------------------- scene 6: end card (600-720)

S6 = 120
comps['s6'] = comp(S6, [
    *[text(f'pillT{i}', s, 28, INK, weight='mono', parent='pills',
           **tf(position=[x, 0], opacity=K((46 + i * 5, 0), (52 + i * 5, 100))))
      for i, (s, x) in enumerate([('CLI', -330), ('MCP server', -110), ('mp4 · webm · gif', 245)])],
    *[shape(f'pill{i}', 'rect', [w_, 64], '#ffffff', radius=32,
            stroke={'color': '#e6d8f7', 'width': 2}, parent='pills',
            **tf(position=[x, 0], scale=K((40 + i * 5, [0, 0], OVERSHOOT), (52 + i * 5, [100, 100]))))
      for i, (w_, x) in enumerate([(130, -330), (250, -110), (420, 245)])],
    {'id': 'pills', 'type': 'null', **tf(position=[960, 790])},
    text('tag', 'motion graphics, written by AI agents', 44, '#6b5a86', weight=500,
         **tf(position=K((30, [960, 700], SNAP), (44, [960, 670])), opacity=K((30, 0), (38, 100)))),
    text('word', 'strata', 230, PINK, weight=900, align='left',
         tracking=K((14, 40, 'easeOut'), (50, -4)),
         matte={'layer': 'wipe', 'mode': 'alpha'}, **tf(position=[790, 470])),
    shape('wipe', 'rect', [1000, 320], '#000', **tf(anchor=[-500, 0], position=[760, 470],
          scale=K((12, [0, 100], 'easeInOut'), (34, [100, 100])))),
    {'id': 'logo', 'type': 'scene3d', 'size': [600, 600],
     'camera': {'position': [0, 0.3, 9], 'target': [0, 0, 0], 'fov': 30},
     'environment': {'preset': 'studio', 'intensity': 1},
     'lights': [{'type': 'directional', 'position': [3, 5, 6], 'intensity': 2},
                {'type': 'point', 'position': [-3, -1, 3], 'color': VIOLET, 'intensity': 25}],
     'objects': [
         {'id': 'mark', 'rotation': K((0, [0, -200, 0], SNAP), (S6, [0, 12, 0]))},
         *[{'id': f'bar{i}', 'parent': 'mark', 'geometry': {'type': 'box', 'size': [2.0, 0.5, 0.5], 'radius': 0.25},
            'material': {'color': c, 'roughness': 0.28, 'clearcoat': 0.9},
            'position': [0, y, 0], 'rotation': K((0, [0, 0, rz], 'easeOut'), (24, [0, 0, 0]))}
           for i, (c, y, rz) in enumerate([(PINK, 0.6, -14), (SOFT_PINK, 0, 0), (VIOLET, -0.6, 14)])],
     ],
     'effects': [{'type': 'dropShadow', 'offset': [0, 24], 'blur': 30, 'color': '#4b1d7a40'}],
     **tf(position=K((0, [960, 470], 'easeInOut'), (20, [640, 470])),
          scale=K((0, [0, 0], OVERSHOOT), (14, [100, 100])))},
    # Pink swooshes framing the card, like stage curtains.
    shape('arcL', 'ellipse', [900, 1500], stroke={'color': PINK, 'width': 120, 'cap': 'round',
          'trimStart': 55, 'trimEnd': K((0, 55, SNAP), (24, 95))}, **tf(position=K((0, [-500, 540], SNAP), (24, [-180, 540])))),
    shape('arcR', 'ellipse', [900, 1500], stroke={'color': SOFT_PINK, 'width': 90, 'cap': 'round',
          'trimStart': 5, 'trimEnd': K((4, 5, SNAP), (28, 45))}, **tf(position=K((4, [2420, 540], SNAP), (28, [2100, 540])))),
    {'id': 'halftone', 'type': 'image', 'asset': 'halftone',
     'effects': [{'type': 'fill', 'color': '#ffd9e8'}], **tf(anchor=[1200, 900], position=[1920, 1080], rotation=180)},
], background=CREAM)

# ---------------------------------------------------------------- main edit

TOTAL = 720
random.seed(7)
grain_keys = [(t, [random.randint(-400, 0), random.randint(-300, 0)], 'hold') for t in range(0, TOTAL, 2)]


def scene(id, cid, start, end, **extra):
    """A shot in the edit. Keyframes in `extra` use the shot's own time (frame - start)."""
    l = {'id': id, 'type': 'precomp', 'composition': cid, 'startOffset': start, 'in': start, 'out': end}
    l.update(extra)
    return l


def swoosh(id, t0, color, color2, direction=1):
    """Two giant discs sweeping across the frame; the cut hides under them."""
    x0, x1 = (-1500, 3420) if direction > 0 else (3420, -1500)
    lag = 160 * direction
    return [
        shape(id + 'a', 'ellipse', [2700, 2700], color,
              **tf(position=K((t0, [x0, 540], 'easeInOut'), (t0 + 24, [x1, 540]))))
        , shape(id + 'b', 'ellipse', [2700, 2700], color2,
                **tf(position=K((t0 + 2, [x0 - lag, 540], 'easeInOut'), (t0 + 27, [x1 - lag, 540]))))
    ]


main_layers = [
    {'id': 'grain', 'type': 'image', 'asset': 'grain', 'blendMode': 'overlay', 'motionBlur': False,  # keep grain crisp
     **tf(anchor=[0, 0], position={'keyframes': [{'t': t, 'v': v, 'ease': e} for t, v, e in grain_keys]},
          scale=[200, 200], opacity=22)},
    # Letterbox for the "editor" shot.
    {'id': 'lbTop', 'type': 'solid', 'color': '#140b22', 'size': [W, 130], **tf(anchor=[960, 0], position=K((240, [960, -130], SNAP), (256, [960, 0]),
                                                                                (378, [960, 0], 'easeIn'), (390, [960, -130])))},
    {'id': 'lbBot', 'type': 'solid', 'color': '#140b22', 'size': [W, 130], **tf(anchor=[960, 130], position=K((240, [960, 1210], SNAP), (256, [960, 1080]),
                                                                                  (378, [960, 1080], 'easeIn'), (390, [960, 1210])))},
    *swoosh('sw1', 139, PINK, SOFT_PINK, 1),
    *swoosh('sw2', 589, VIOLET, PINK, -1),
    scene('s6', 's6', 600, 720),
    scene('s5', 's5', 480, 600,
          **tf(opacity=K((0, 0), (8, 100))),
          effects=[{'type': 'blur', 'radius': K((0, 30, 'easeOut'), (10, 0))}]),
    scene('s4', 's4', 390, 488,
          masks=[{'path': {'kind': 'ellipse', 'position': [960, 540],
                           'size': K((0, [0, 0], 'easeIn'), (14, [2400, 2400]))}}]),
    scene('s3', 's3', 240, 404),
    scene('s2', 's2', 150, 246,
          effects=[{'type': 'blur', 'radius': K((84, 0, 'easeIn'), (96, 40))}],
          **tf(scale=K((84, [100, 100], 'easeIn'), (96, [130, 130])), opacity=K((88, 100), (96, 0)))),
    scene('s1', 's1', 0, 151),
]

scene_json = {
    'version': 1,
    'main': 'main',
    'assets': {
        'grain': {'type': 'image', 'src': 'textures/grain.png'},
        'halftone': {'type': 'image', 'src': 'textures/halftone.png'},
        'display900': {'type': 'font', 'src': 'fonts/InterDisplay-Black.otf', 'family': DISPLAY, 'weight': 900},
        'display700': {'type': 'font', 'src': 'fonts/InterDisplay-Bold.otf', 'family': DISPLAY, 'weight': 700},
        'display500': {'type': 'font', 'src': 'fonts/InterDisplay-Medium.otf', 'family': DISPLAY, 'weight': 500},
        'mono': {'type': 'font', 'src': 'fonts/JetBrainsMono-Medium.ttf', 'family': MONO, 'weight': 500},
    },
    'compositions': {'main': {**comp(TOTAL, main_layers, background='#000000'), 'motionBlur': {'samples': 8, 'shutter': 180}}, **comps},
}

with open('promo.json', 'w') as f:
    json.dump(scene_json, f, indent=1)
print('wrote promo.json')
