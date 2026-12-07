# Realism pass for build_villa.py (exec'd inside its namespace). Palette and forms follow the villa renders:
# terracotta tile hip roofs, white lime plaster, timber columns / ceilings, dark stone floors, green kitchen,
# cane + teak furniture, coconut palms and a lush planted boundary.
import random as _rnd

K = 51.2
Q = lambda x, y: (x / K, -y / K)  # plan px -> Blender xy

# ------------------------------------------------------------------ materials
def _tex_noise(nt, scale, detail=6, coord='Object'):
    tc = nt.nodes.new('ShaderNodeTexCoord'); n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail
    nt.links.new(tc.outputs[coord], n.inputs['Vector']); return n

def _mat(name, base, rough, fn, **kw):
    return principled(name, base, rough, nodes_fn=fn, **kw)

def upgrade_materials():
    def plaster(nt, b):
        n1 = _tex_noise(nt, 2.5, 5); r = nt.nodes.new('ShaderNodeValToRGB')
        r.color_ramp.elements[0].color = (0.74, 0.70, 0.62, 1); r.color_ramp.elements[1].color = (0.88, 0.85, 0.77, 1)
        tc2 = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc2.outputs['Object'], sep.inputs[0])
        gr = nt.nodes.new('ShaderNodeMapRange'); gr.inputs[1].default_value = 0.76; gr.inputs[2].default_value = 1.9; gr.inputs[3].default_value = 0.35; gr.inputs[4].default_value = 1.0
        nt.links.new(sep.outputs['Z'], gr.inputs[0])
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 0.8
        nt.links.new(n1.outputs['Fac'], r.inputs['Fac']); nt.links.new(r.outputs['Color'], mx.inputs[6])
        gc = nt.nodes.new('ShaderNodeCombineColor'); [nt.links.new(gr.outputs[0], gc.inputs[i]) for i in range(3)]
        nt.links.new(gc.outputs[0], mx.inputs[7]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
        n2 = _tex_noise(nt, 160, 4); bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.25; bp.inputs['Distance'].default_value = 0.004
        nt.links.new(n2.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])
    MAT['plaster'].node_tree.nodes.clear() if False else None
    MAT['plaster'] = _mat('Plaster', (0.8, 0.76, 0.68), 0.9, plaster)

    def brick_tex(nt, b, w, h, off, c1, c2, mortar, msize, scale=1.0, bump=0.0, coord='Object', vec=None):
        tc = nt.nodes.new('ShaderNodeTexCoord'); br = nt.nodes.new('ShaderNodeTexBrick')
        br.offset = off; br.inputs['Scale'].default_value = scale
        br.inputs['Brick Width'].default_value = w; br.inputs['Row Height'].default_value = h; br.inputs['Mortar Size'].default_value = msize
        br.inputs['Color1'].default_value = (*c1, 1); br.inputs['Color2'].default_value = (*c2, 1); br.inputs['Mortar'].default_value = (*mortar, 1)
        nt.links.new(tc.outputs[coord], br.inputs['Vector']); nt.links.new(br.outputs['Color'], b.inputs['Base Color'])
        if bump:
            bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.01
            nt.links.new(br.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])
        return br
    MAT['floorstone'] = _mat('FloorStone', (0.08, 0.08, 0.08), 0.22,
        lambda nt, b: brick_tex(nt, b, 0.8, 0.8, 0.0, (0.055, 0.055, 0.058), (0.13, 0.125, 0.12), (0.015, 0.015, 0.015), 0.012, bump=0.3), specular_ior_level=0.6)
    MAT['stone'] = MAT['floorstone']
    MAT['plank'] = _mat('PlankCeiling', (0.35, 0.22, 0.11), 0.5,
        lambda nt, b: brick_tex(nt, b, 1.6, 0.14, 0.5, (0.30, 0.18, 0.085), (0.40, 0.25, 0.12), (0.06, 0.03, 0.015), 0.006, bump=0.4))
    MAT['ceil'] = MAT['plank']
    MAT['beam'] = _mat('Beam', (0.16, 0.085, 0.04), 0.45, lambda nt, b: None)
    def roof(nt, b):
        br = brick_tex(nt, b, 0.22, 0.17, 0.5, (0.46, 0.15, 0.07), (0.68, 0.27, 0.12), (0.10, 0.035, 0.02), 0.012, bump=1.2, coord='UV')
        n = _tex_noise(nt, 1.5, 5); mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 0.55
        nt.links.new(n.outputs['Color'], mix.inputs[7])
        nt.links.new(br.outputs['Color'], mix.inputs[6]); nt.links.new(mix.outputs[2], b.inputs['Base Color'])
    MAT['tile'] = _mat('RoofTile', (0.5, 0.18, 0.08), 0.55, roof)
    MAT['tilecap'] = principled('TileCap', (0.5, 0.17, 0.07), 0.55)
    def wood(nt, b):
        tc = nt.nodes.new('ShaderNodeTexCoord'); w = nt.nodes.new('ShaderNodeTexWave'); w.inputs['Scale'].default_value = 3.5
        w.inputs['Distortion'].default_value = 3; w.inputs['Detail'].default_value = 3
        ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color = (0.16, 0.08, 0.035, 1); ramp.color_ramp.elements[1].color = (0.30, 0.16, 0.07, 1)
        nt.links.new(tc.outputs['Object'], w.inputs['Vector']); nt.links.new(w.outputs['Fac'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    MAT['wood'] = _mat('Teak', (0.25, 0.13, 0.06), 0.4, wood)
    MAT['frame'] = MAT['wood']
    MAT['doorleaf'] = _mat('DoorLeaf', (0.22, 0.11, 0.05), 0.4, wood)
    MAT['iron'] = principled('Iron', (0.03, 0.03, 0.03), 0.4, metallic=0.8)
    def lawn(nt, b):
        n1 = _tex_noise(nt, 6, 6); r = nt.nodes.new('ShaderNodeValToRGB')
        r.color_ramp.elements[0].color = (0.05, 0.17, 0.035, 1); r.color_ramp.elements[1].color = (0.20, 0.36, 0.09, 1)
        nt.links.new(n1.outputs['Fac'], r.inputs['Fac']); nt.links.new(r.outputs['Color'], b.inputs['Base Color'])
        n2 = _tex_noise(nt, 350, 3); bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.6; bp.inputs['Distance'].default_value = 0.03
        nt.links.new(n2.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])
    MAT['lawn'] = _mat('Lawn', (0.1, 0.25, 0.06), 0.95, lawn)
    def leaf(nt, b):
        n1 = _tex_noise(nt, 4, 4, 'Generated'); r = nt.nodes.new('ShaderNodeValToRGB')
        r.color_ramp.elements[0].color = (0.04, 0.14, 0.03, 1); r.color_ramp.elements[1].color = (0.16, 0.34, 0.07, 1)
        nt.links.new(n1.outputs['Fac'], r.inputs['Fac']); nt.links.new(r.outputs['Color'], b.inputs['Base Color'])
    MAT['leaf'] = _mat('Leaf', (0.08, 0.25, 0.06), 0.55, leaf)
    MAT['paving'] = _mat('Paving', (0.4, 0.4, 0.38), 0.8,
        lambda nt, b: brick_tex(nt, b, 0.6, 0.3, 0.5, (0.34, 0.33, 0.31), (0.50, 0.48, 0.44), (0.08, 0.08, 0.07), 0.015, bump=0.3))
    MAT['trunk'] = principled('Trunk', (0.22, 0.17, 0.12), 0.9)
    MAT['greencab'] = principled('GreenCab', (0.20, 0.31, 0.25), 0.4)
    MAT['whitestone'] = principled('WhiteStone', (0.85, 0.84, 0.80), 0.25)
    MAT['fabric'] = principled('FabricDark', (0.11, 0.08, 0.06), 0.95)
    MAT['linen'] = principled('Linen', (0.88, 0.86, 0.80), 0.95)
    MAT['linen2'] = principled('Linen2', (0.62, 0.50, 0.36), 0.95)
    MAT['runner'] = principled('Runner', (0.30, 0.16, 0.10), 0.95)
    MAT['cane'] = principled('Cane', (0.62, 0.45, 0.25), 0.7)
    MAT['tv'] = principled('TV', (0.01, 0.01, 0.012), 0.15)
    MAT['wallpaper'] = principled('Wallpaper', (0.62, 0.66, 0.50), 0.8)
    MAT['rug'] = principled('Rug', (0.12, 0.11, 0.10), 1.0)
    MAT['headboard'] = principled('Headboard', (0.50, 0.58, 0.46), 0.8)
    MAT['pot'] = principled('Pot', (0.35, 0.16, 0.08), 0.8)
    MAT['gold'] = principled('Brass', (0.8, 0.55, 0.2), 0.3, metallic=0.9)
    MAT['stonegrey'] = principled('StoneGrey', (0.22, 0.22, 0.22), 0.6)

    # ---- Poly Haven PBR image textures (CC0), 1k, triplanar so merged box meshes need no UVs
    TEX = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tex')
    def pbr(name, key, size, uv=False, tint=(1, 1, 1), nstr=1.0, rmul=1.0, **kw):
        m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
        for k, v in kw.items():
            if k in b.inputs: b.inputs[k].default_value = v
        tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (1 / size,) * 3
        nt.links.new(tc.outputs['UV' if uv else 'Object'], mp.inputs['Vector'])
        def img(kind, cs):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(TEX, f'{key}_{kind}.jpg'), check_existing=True)
            t.image.colorspace_settings.name = cs; t.interpolation = 'Smart' if False else 'Linear'
            if not uv: t.projection = 'BOX'; t.projection_blend = 0.25
            nt.links.new(mp.outputs[0], t.inputs['Vector']); return t
        d = img('Diffuse', 'sRGB'); ro = img('Rough', 'Non-Color'); n = img('nor_gl', 'Non-Color')
        if tint != (1, 1, 1):
            mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1.0
            mx.inputs[7].default_value = (*tint, 1); nt.links.new(d.outputs['Color'], mx.inputs[6]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
        else: nt.links.new(d.outputs['Color'], b.inputs['Base Color'])
        if rmul != 1.0:
            mt = nt.nodes.new('ShaderNodeMath'); mt.operation = 'MULTIPLY'; mt.inputs[1].default_value = rmul
            nt.links.new(ro.outputs['Color'], mt.inputs[0]); nt.links.new(mt.outputs[0], b.inputs['Roughness'])
        else: nt.links.new(ro.outputs['Color'], b.inputs['Roughness'])
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstr
        nt.links.new(n.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
        return m
    MAT['plaster'] = pbr('PlasterPBR', 'plaster', 2.0, tint=(3.4, 3.8, 5.2), nstr=0.7)
    MAT['floorstone'] = pbr('SlateFloor', 'floor', 1.6, tint=(4.0, 4.0, 4.0), rmul=1.6, specular_ior_level=0.4)
    MAT['stone'] = MAT['floorstone']
    MAT['plank'] = pbr('CeilPlank', 'ceil', 1.5, tint=(0.9, 0.75, 0.6)); MAT['ceil'] = MAT['plank']
    MAT['wood'] = pbr('TeakPBR', 'teak', 1.0, tint=(1.0, 0.85, 0.7)); MAT['frame'] = MAT['wood']; MAT['doorleaf'] = MAT['wood']; MAT['beam'] = MAT['wood']
    MAT['tile'] = pbr('RoofPBR', 'roof', 0.9, uv=True, nstr=1.2)
    MAT['lawn'] = pbr('LawnPBR', 'grass', 3.0, tint=(0.35, 0.95, 0.45), nstr=0.8)
    MAT['trunk'] = pbr('PalmBark', 'bark', 1.5)
    MAT['road'] = pbr('AsphaltPBR', 'road', 3.0, tint=(0.9, 0.9, 0.9))
    MAT['paving'] = pbr('PavingPBR', 'paving', 2.0)

for _k in ('Furniture', 'Props'):
    if _k not in COLL: COLL[_k] = new_coll(_k)

# ------------------------------------------------------------------ small builders
def add_cyl(coll, mat, cx, cy, z0, z1, r0, r1=None, n=16):
    v, f = ACC.setdefault((coll, mat), ([], [])); o = len(v); r1 = r0 if r1 is None else r1
    for k in range(n):
        a = 2 * math.pi * k / n; v.append((cx + r0 * math.cos(a), cy + r0 * math.sin(a), z0))
    for k in range(n):
        a = 2 * math.pi * k / n; v.append((cx + r1 * math.cos(a), cy + r1 * math.sin(a), z1))
    for k in range(n):
        k2 = (k + 1) % n; f.append((o + k, o + k2, o + n + k2, o + n + k))
    f.append(tuple(o + n - 1 - k for k in range(n))); f.append(tuple(o + n + k for k in range(n)))

def column(coll, px, py, z0, z1):
    cx, cy = Q(px, py)
    add_box(coll, 'beam', cx, cy, z0 + 0.12, 0.34, 0.34, 0.24)
    add_cyl(coll, 'wood', cx, cy, z0 + 0.24, z1 - 0.14, 0.15, 0.115)
    add_box(coll, 'beam', cx, cy, z1 - 0.07, 0.36, 0.36, 0.14)
    add_box(coll, 'beam', cx, cy, z1 - 0.2, 0.26, 0.26, 0.12)

def roof_extras(coll, E, Rg, ey, top, along_x):
    # E: eave corners [(x,z)...] plan metres; Rg: ridge ends [(x,z)...]
    ex0, ez0 = E[0]; ex1, ez1 = E[2]
    add_box(coll, 'wood', (ex0 + ex1) / 2, -(ez0 + ez1) / 2, ey - 0.03, ex1 - ex0, ez1 - ez0, 0.04)  # timber soffit
    for (a, b) in ((E[0], E[1]), (E[1], E[2]), (E[2], E[3]), (E[3], E[0])):  # fascia
        L = math.hypot(b[0] - a[0], b[1] - a[1]); ang = math.atan2(-(b[1] - a[1]), b[0] - a[0])
        add_box(coll, 'beam', (a[0] + b[0]) / 2, -(a[1] + b[1]) / 2, ey, L + 0.04, 0.045, 0.2, ang)
    cu = bpy.data.curves.new('Ridge', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.055; cu.bevel_resolution = 2
    lines = [(Rg[0], Rg[1], top, top)]
    if along_x: lines += [(E[0], Rg[0], ey, top), (E[3], Rg[0], ey, top), (E[1], Rg[1], ey, top), (E[2], Rg[1], ey, top)]
    else: lines += [(E[0], Rg[0], ey, top), (E[1], Rg[0], ey, top), (E[3], Rg[1], ey, top), (E[2], Rg[1], ey, top)]
    for a, b, za, zb in lines:
        sp = cu.splines.new('POLY'); sp.points.add(1)
        sp.points[0].co = (a[0], -a[1], za + 0.04, 1); sp.points[1].co = (b[0], -b[1], zb + 0.04, 1)
    ob = bpy.data.objects.new('RidgeCaps', cu); ob.data.materials.append(MAT['tilecap']); COLL[coll].objects.link(ob)

def door_leaf(coll, mx, my, ca, sa, ang, base, L, o, T, wi):
    lo, hi, w, h = o['d'] - o['w'] / 2, o['d'] + o['w'] / 2, o['w'], o['h']
    def leaf(hinge_d, length, direction_sign, swing):
        px = mx + (hinge_d - L / 2) * ca; py = my + (hinge_d - L / 2) * sa
        th = ang + direction_sign * swing  # leaf direction angle
        d = (math.cos(th), math.sin(th))
        add_box(coll, 'doorleaf', px + d[0] * length / 2, py + d[1] * length / 2, base + (h - 0.02) / 2 + 0.01, length, 0.045, h - 0.02, th)
    s = 1 if (wi % 2 == 0) else -1
    if o['w'] > 1.1 and h >= 2.3:  # main double door, swings into the house
        leaf(lo, w / 2 - 0.01, 1, math.radians(100)); leaf(hi, w / 2 - 0.01, 1, math.radians(80) + math.pi * 0 + 0)
        # second leaf hinged at hi must point back toward lo side swing: mirror direction
    else:
        leaf(lo, w - 0.02, s, math.radians(100))

def beams_and_ceilings():
    lv = levels[0]; zb = lv['elev'] + lv['wallH']
    for s in lv['slabs']:
        x0, y0, x1, y1 = s
        if (x1 - x0) >= (y1 - y0):
            n = max(2, int((x1 - x0) / 0.9)); step = (x1 - x0) / n
            for i in range(n + 1):
                x = x0 + i * step; add_box('L0_Slabs', 'beam', x, -(y0 + y1) / 2, zb - 0.07, 0.1, y1 - y0, 0.14)
        else:
            n = max(2, int((y1 - y0) / 0.9)); step = (y1 - y0) / n
            for i in range(n + 1):
                y = y0 + i * step; add_box('L0_Slabs', 'beam', (x0 + x1) / 2, -y, zb - 0.07, x1 - x0, 0.1, 0.14)

def columns_all():
    for (px, py) in [(955, 878), (1088, 878)]: column('L0_Walls', px, py, 0.76, 4.27)
    for (px, py) in [(925, 490), (1078, 490), (925, 590), (1078, 590)]: column('L0_Walls', px, py, 0.76, 4.27)
    # tulsi pedestal in the courtyard
    cx, cy = Q(1002, 540); add_box('Props', 'stonegrey', cx, cy, 0.76 + 0.25, 0.7, 0.7, 0.5); add_cyl('Props', 'stonegrey', cx, cy, 1.26, 1.7, 0.2, 0.12)
    add_box('Props', 'gold', cx, cy, 1.72, 0.1, 0.1, 0.06)

# ------------------------------------------------------------------ furniture
def furn(px, py, z0, face):
    right, fwd, th = {'N': ((1, 0), (0, 1), 0), 'E': ((0, -1), (1, 0), -math.pi / 2),
                      'S': ((-1, 0), (0, -1), math.pi), 'W': ((0, 1), (-1, 0), math.pi / 2)}[face]
    ox, oy = Q(px, py)
    def part(mat, lx, ly, sx, sy, sz, zb=0.0, coll='Furniture'):
        cx = ox + right[0] * lx + fwd[0] * ly; cy = oy + right[1] * lx + fwd[1] * ly
        add_box(coll, mat, cx, cy, z0 + zb + sz / 2, sx, sy, sz, th)
    return part

def sofa(p, w=2.1):
    p('wood', 0, 0, w, .9, .12, .12); p('fabric', 0, .05, w - .3, .72, .17, .24); p('fabric', 0, -.33, w - .3, .22, .5, .30)
    p('wood', 0, -.43, w, .08, .62, .12)
    for s in (-1, 1): p('wood', s * (w / 2 - .08), 0, .16, .9, .44, .12)
    p('linen2', -w / 2 + .38, -.2, .38, .12, .36, .42); p('linen2', w / 2 - .38, -.2, .38, .12, .36, .42)

def chair(p, wood='wood'):
    p('cane', 0, 0, .46, .46, .04, .44); p('wood', 0, -.21, .46, .04, .46, .44)
    for sx in (-1, 1):
        for sy in (-1, 1): p('wood', sx * .2, sy * .2, .04, .04, .44)

def bed(p):
    p('wood', 0, 0, 1.7, 2.05, .3); p('linen', 0, .02, 1.62, 1.95, .22, .3); p('headboard', 0, -1.04, 1.9, .1, 1.05)
    p('linen', -.4, -.72, .62, .36, .14, .52); p('linen', .4, -.72, .62, .36, .14, .52); p('runner', 0, .6, 1.64, .5, .025, .52)
    for s in (-1, 1): p('wood', s * 1.08, -.86, .46, .42, .5)

def furniture():
    G = levels[0]['elev']
    # living (TV on east wall)
    r = furn(1242, 560, G, 'E'); sofa(r);
    r = furn(1275, 560, G, 'E')
    r('rug', 0, 0, 2.3, 3.0, .012, 0)
    r('wood', 0, 0, .6, 1.1, .04, .40); r('whitestone', 0, 0, .52, 1.02, .02, .44)
    for sx in (-1, 1):
        for sy in (-1, 1): r('wood', sx * .26, sy * .5, .05, .05, .40)
    r = furn(1333, 560, G, 'W')
    r('wood', 0, 0, 1.9, .42, .45, 0); r('wallpaper', 0, -.19, 2.6, .03, 2.1, .1); r('tv', 0, -.17, 1.3, .05, .76, 1.0)
    r = furn(1275, 495, G, 'S'); sofa(r, .85)
    # dining
    r = furn(735, 560, G, 'N'); r('wood', 0, 0, 2.0, .95, .05, .72)
    for sx in (-1, 1):
        for sy in (-1, 1): r('wood', sx * .9, sy * .4, .07, .07, .72)
    for i, x in enumerate((-.6, 0, .6)):
        chair(furn(735 + x * K, 560 - .85 * K, G, 'S')); chair(furn(735 + x * K, 560 + .85 * K, G, 'N'))
    # master bedroom (headboard on west wall)
    bed(furn(622, 335, G, 'E'))
    r = furn(842, 290, G, 'W'); r('wood', 0, 0, 2.0, .6, 2.2)
    # bedroom 2 (headboard on east wall)
    bed(furn(1215, 330, G, 'W'))
    r = furn(1060, 250, G, 'E'); r('wood', 0, 0, 1.4, .6, 2.2)
    # kitchen: L-run, green cabinets + stone top
    for (x0, y0, x1, y1) in [(600, 690, 632, 852), (632, 822, 770, 854)]:
        cx, cy = (x0 + x1) / 2 / K, -(y0 + y1) / 2 / K
        add_box('Furniture', 'greencab', cx, cy, G + .45, (x1 - x0) / K, (y1 - y0) / K, .9)
        add_box('Furniture', 'whitestone', cx, cy, G + .92, (x1 - x0) / K + .03, (y1 - y0) / K + .03, .04)
    # home theatre
    r = furn(1215, 850, G, 'N'); r('tv', 0, -.05, 2.2, .05, 1.2, 1.0)
    for x in (-1.1, 0, 1.1): sofa(furn(1215 + x * K, 745, G, 'S'), .95)

# ------------------------------------------------------------------ nature
def palm(x, y, h, seed):
    rnd = _rnd.Random(seed); lean = (rnd.uniform(-.5, .5), rnd.uniform(-.5, .5))
    bm = bmesh.new(); rings = 10; n = 10; centers = []
    for i in range(rings):
        t = i / (rings - 1); cx = x + lean[0] * h * 0.12 * t * t; cy = -y + lean[1] * h * 0.12 * t * t; z = h * t * 0.92
        r = 0.26 - 0.13 * t + (0.04 if i % 2 == 0 else 0)
        centers.append((cx, cy, z)); ring = [bm.verts.new((cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n), z)) for k in range(n)]
        if i:
            for k in range(n): bm.faces.new((prev[k], prev[(k + 1) % n], ring[(k + 1) % n], ring[k]))
        prev = ring
    me = bpy.data.meshes.new('PalmTrunk'); bm.to_mesh(me); bm.free(); [setattr(p,'use_smooth',True) for p in me.polygons]
    ob = bpy.data.objects.new('PalmTrunk', me); ob.data.materials.append(MAT['trunk']); COLL['Trees'].objects.link(ob)
    top = centers[-1]; bm = bmesh.new(); nf = 15
    for fi in range(nf):
        yaw = 2 * math.pi * fi / nf + rnd.uniform(-.2, .2); pit = rnd.uniform(.25, .7); L = rnd.uniform(3.0, 3.8) * (h / 10) ** 0.5
        seg = 9; prevp = None
        for s in range(seg + 1):
            t = s / seg; r = L * t * math.cos(pit); z = L * (t * math.sin(pit) * 1.5 - 1.1 * t * t)
            wd = 0.62 * math.sin(math.pi * min(1, t * 0.9 + .05)) ** 0.8 * (L / 3.3)
            c = Vector((top[0] + r * math.cos(yaw), top[1] + r * math.sin(yaw), top[2] + z))
            side = Vector((-math.sin(yaw), math.cos(yaw), 0)) * wd * 0.5
            a, b = bm.verts.new(c - side + Vector((0, 0, -wd * 0.12))), bm.verts.new(c + side + Vector((0, 0, -wd * 0.12)))
            mid = bm.verts.new(c + Vector((0, 0, wd * 0.07)))
            if prevp:
                bm.faces.new((prevp[0], prevp[2], mid, a)); bm.faces.new((prevp[2], prevp[1], b, mid))
            prevp = (a, b, mid)
    me = bpy.data.meshes.new('PalmFronds'); bm.to_mesh(me); bm.free(); [setattr(p,'use_smooth',True) for p in me.polygons]
    ob = bpy.data.objects.new('PalmFronds', me); ob.data.materials.append(MAT['leaf']); COLL['Trees'].objects.link(ob)

def bush(x, y, r, seed):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=r, subdivisions=4, location=(x, -y, r * 0.55))
    b = bpy.context.object; b.scale.z = 0.7; b.data.materials.append(MAT['leaf'])
    tx = bpy.data.textures.new('bushclouds', 'CLOUDS'); tx.noise_scale = 0.35
    d = b.modifiers.new('bumpy', 'DISPLACE'); d.texture = tx; d.strength = r * 0.45; d.mid_level = 0.45
    bpy.ops.object.shade_smooth()
    for c in b.users_collection: c.objects.unlink(b)
    COLL['Trees'].objects.link(b)

def broadleaf(x, y, h, seed):
    rnd = _rnd.Random(seed)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=h * 0.5, location=(x, -y, h * 0.25)); t = bpy.context.object
    t.data.materials.append(MAT['trunk']); [c.objects.unlink(t) for c in t.users_collection]; COLL['Trees'].objects.link(t)
    for k in range(6):
        r = h * rnd.uniform(.2, .3); off = (rnd.uniform(-h * .22, h * .22), rnd.uniform(-h * .22, h * .22), h * rnd.uniform(.58, .85))
        bpy.ops.mesh.primitive_ico_sphere_add(radius=r, subdivisions=4, location=(x + off[0], -y + off[1], off[2]))
        b = bpy.context.object; b.data.materials.append(MAT['leaf']); b.scale.z = .8
        tx = bpy.data.textures.new('treeclouds', 'CLOUDS'); tx.noise_scale = .5
        d = b.modifiers.new('lumpy', 'DISPLACE'); d.texture = tx; d.strength = r * .5; d.mid_level = .45
        bpy.ops.object.shade_smooth()
        [c.objects.unlink(b) for c in b.users_collection]; COLL['Trees'].objects.link(b)

def nature():
    rnd = _rnd.Random(11)
    # boundary planting just inside the compound wall + a few trees (positions in plan px)
    for x in range(380, 1900, 135): bush(x / K, 150 / K, rnd.uniform(.7, 1.1), x)
    for y in range(230, 900, 150): bush((315 + (y - 112) * -0.299 + 70) / K, y / K, rnd.uniform(.7, 1.0), y)
    for y in range(230, 900, 150): bush((1945 - (y - 112) * 0.299 - 70) / K, y / K, rnd.uniform(.7, 1.0), y + 1)
    for x in list(range(190, 900, 130)) + list(range(1130, 1620, 130)): bush(x / K, 915 / K, rnd.uniform(.6, .9), x)
    for x in (520, 560, 1370, 1420): bush(x / K, 870 / K, rnd.uniform(.5, .7), x)  # house-front beds
    for (px, py, h) in [(1640, 330, 6.5), (1760, 700, 7.0), (260, 700, 6.0), (1500, 880, 5.5)]: broadleaf(px / K, py / K, h, px)
    for (px, py, h) in [(1560, 250, 9), (1830, 480, 10.5), (140, 520, 9.5), (420, 250, 8.5), (1240, 140, 9)]: palm(px / K, py / K, h, px)
    # tall backdrop palms outside the plot
    for i in range(46):
        a = rnd.uniform(0, 2 * math.pi); d = rnd.uniform(14, 30)
        x = cx + math.cos(a) * (d + 14); y = cy + math.sin(a) * (d * 0.7 + 7)
        if 3.5 < x < 41 and 0 < y < 21: continue
        palm(x, y, rnd.uniform(9, 14), i)

def finish_objects():
    for ob in bpy.data.objects:
        if ob.name.startswith('Furniture_'):
            m = ob.modifiers.new('Bevel', 'BEVEL'); m.width = 0.012; m.segments = 2; m.limit_method = 'NONE'
