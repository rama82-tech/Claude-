"""Wooden Christmas market stall in the snow - built entirely from this script.

    blender -b -P stall.py -- --stage N --out stage-N.png [--samples S] [--pct P] [--lit K]
    (or, with the bpy module:  python stall.py --stage N --out stage-N.png ...)

Stages: 0 toy | 1 clay | 2 flat colour | 3 materials | 4 blue-hour light | 5 snow | 6 falling snow + haze | 7 DOF + glow + grade
No external files are read; every mesh, material, light and compositor node is made here.
"""
import bpy, bmesh, math, random, sys, time, argparse
from mathutils import Vector, Matrix, noise

# ---------------------------------------------------------------- arguments
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('--stage', type=int, default=7)
ap.add_argument('--out', default='stage.png')
ap.add_argument('--samples', type=int, default=256)
ap.add_argument('--pct', type=int, default=100, help='resolution percentage')
ap.add_argument('--lit', type=int, default=6, help='light groups on, in order (0..6)')
A = ap.parse_args(argv)
S = A.stage
LIT = max(0, min(6, A.lit))

SEED = 20241
random.seed(SEED); noise.seed_set(SEED)
rnd = random.Random(SEED)
rl = random.Random(SEED + 1)   # light-selection only, so geometry is identical in every stage

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
COL = bpy.data.collections.new('Stall'); scene.collection.children.link(COL)

# ---------------------------------------------------------------- camera constants (locked)
CAM_POS = Vector((-1.3, -3.6, 1.55)); CAM_TGT = Vector((0.2, -0.2, 1.5))
CAM_F = (CAM_TGT - CAM_POS).normalized()
CAM_R = CAM_F.cross(Vector((0, 0, 1))).normalized()
CAM_U = CAM_R.cross(CAM_F).normalized()
FOCUS_PT = Vector((0.0, -0.55, 1.03))
FENCE_A = (0.7, -2.4); FENCE_B = (1.4, -1.2)   # low rail fence, diagonal across the lower right of the frame
FOREST_K = 0.58

# ---------------------------------------------------------------- small node helpers
def nd(nt, typ, props=None, **inputs):
    n = nt.nodes.new(typ)
    for k, v in (props or {}).items(): setattr(n, k, v)
    for k, v in inputs.items(): n.inputs[k.replace('_', ' ')].default_value = v
    return n

def lk(nt, src, dst, out=0):
    if hasattr(src, 'outputs'): src = src.outputs[out]
    nt.links.new(src, dst)

def ramp(nt, fac, stops, interp='LINEAR'):
    r = nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.interpolation = interp
    while len(r.color_ramp.elements) > 1: r.color_ramp.elements.remove(r.color_ramp.elements[-1])
    r.color_ramp.elements[0].position = stops[0][0]; r.color_ramp.elements[0].color = stops[0][1]
    for p, c in stops[1:]:
        e = r.color_ramp.elements.new(p); e.color = c
    if fac is not None: lk(nt, fac, r.inputs['Fac'])
    return r

def mix(nt, fac, a, b, blend='MIX'):
    m = nt.nodes.new('ShaderNodeMix'); m.data_type = 'RGBA'; m.blend_type = blend
    if isinstance(fac, (int, float)): m.inputs[0].default_value = fac
    else: lk(nt, fac, m.inputs[0])
    for i, v in ((6, a), (7, b)):
        if isinstance(v, tuple): m.inputs[i].default_value = (*v, 1) if len(v) == 3 else v
        else: lk(nt, v, m.inputs[i])
    return m.outputs[2]

def math_(nt, op, a, b=None, clamp=False):
    m = nt.nodes.new('ShaderNodeMath'); m.operation = op; m.use_clamp = clamp
    for i, v in ((0, a), (1, b)):
        if v is None: continue
        if isinstance(v, (int, float)): m.inputs[i].default_value = v
        else: lk(nt, v, m.inputs[i])
    return m.outputs[0]

def tcoord(nt, kind='Object', scale=(1, 1, 1), loc=None):
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nd(nt, 'ShaderNodeMapping', Scale=scale)
    lk(nt, tc.outputs[kind], mp.inputs['Vector'])
    if loc is not None:
        if isinstance(loc, tuple): mp.inputs['Location'].default_value = loc
        else: lk(nt, loc, mp.inputs['Location'])
    return mp.outputs[0]

def island_rand(nt):
    g = nt.nodes.new('ShaderNodeNewGeometry'); return g.outputs['Random Per Island']

def newmat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes):
        if n.type != 'OUTPUT_MATERIAL': nt.nodes.remove(n)
    return m, nt, nt.nodes['Material Output']

def principled(nt, **kw):
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    for k, v in kw.items(): b.inputs[k.replace('_', ' ')].default_value = v
    return b

def finish(nt, out, shader, disp=None):
    lk(nt, shader, out.inputs['Surface'])


# ---------------------------------------------------------------- materials
MATS = {}
CLAY = None
def _clay():
    global CLAY
    if CLAY is None:
        m, nt, out = newmat('Clay'); b = principled(nt, Base_Color=(0.62, 0.61, 0.60, 1), Roughness=0.9)
        lk(nt, b, out.inputs['Surface']); CLAY = m
    return CLAY

TOY = {  # candy-bright flat colours for stage 0
    'toy_post': (0.85, 0.45, 0.10), 'toy_roof': (0.90, 0.08, 0.12), 'toy_counter': (1.0, 0.78, 0.05), 'toy_wall': (0.98, 0.55, 0.65),
    'toy_g1': (0.10, 0.45, 0.95), 'toy_g2': (0.10, 0.75, 0.25), 'toy_g3': (0.65, 0.20, 0.85), 'toy_g4': (0.0, 0.8, 0.85),
    'toy_pole': (0.55, 0.15, 0.80), 'toy_tree': (0.05, 0.55, 0.20), 'toy_fence': (1.0, 1.0, 1.0), 'toy_forest': (0.10, 0.50, 0.35),
    'toy_forest2': (0.20, 0.65, 0.20), 'toy_ground': (0.80, 0.93, 1.0), 'toy_shelf': (0.95, 0.35, 0.10),
}
FLAT = {  # one colour per object kind for stage 2
    'wood_post': (0.40, 0.24, 0.12), 'wood_plank': (0.55, 0.38, 0.20), 'wood_roof': (0.33, 0.19, 0.10), 'wood_top': (0.50, 0.32, 0.16),
    'wood_shelf': (0.50, 0.33, 0.17), 'wood_pole': (0.35, 0.22, 0.12), 'paint_white': (0.90, 0.90, 0.88), 'planter': (0.42, 0.27, 0.14),
    'paper_red': (0.75, 0.08, 0.10), 'paper_green': (0.10, 0.45, 0.20), 'paper_kraft': (0.62, 0.45, 0.28), 'paper_white': (0.88, 0.88, 0.86),
    'paper_blue': (0.15, 0.25, 0.60), 'ribbon_red': (0.70, 0.03, 0.05), 'ribbon_gold': (0.80, 0.60, 0.15), 'ribbon_white': (0.92, 0.92, 0.90),
    'jar_glass': (0.70, 0.78, 0.80), 'jam_red': (0.45, 0.02, 0.05), 'jam_purple': (0.20, 0.03, 0.18), 'cloth_red': (0.75, 0.10, 0.12),
    'cloth_green': (0.12, 0.45, 0.22), 'twine': (0.60, 0.50, 0.30), 'mug_red': (0.70, 0.07, 0.08), 'mug_green': (0.10, 0.40, 0.20),
    'mug_white': (0.90, 0.90, 0.88), 'ginger': (0.50, 0.28, 0.12), 'icing': (0.95, 0.95, 0.92), 'wire': (0.05, 0.05, 0.05),
    'brass': (0.70, 0.50, 0.20), 'iron': (0.06, 0.06, 0.07), 'lantern_glass': (0.80, 0.75, 0.55), 'fir': (0.06, 0.22, 0.10),
    'trunk': (0.25, 0.15, 0.08), 'bauble_red': (0.75, 0.05, 0.07), 'bauble_gold': (0.80, 0.60, 0.15), 'cobble': (0.40, 0.40, 0.40),
    'earth': (0.18, 0.13, 0.09), 'earth_far': (0.12, 0.10, 0.07), 'snow': (0.95, 0.96, 0.98), 'ice': (0.75, 0.85, 0.95), 'flake': (1, 1, 1),
    'soil': (0.12, 0.08, 0.05),
}
for g in range(6):
    FLAT[f'bulb_g{g}'] = (1.0, 0.82, 0.45); FLAT[f'fairy_g{g}'] = (1.0, 0.82, 0.45)
FLAT['flame_g5'] = (1.0, 0.7, 0.3)

def _wood(name, dark, light, axis, rough=0.42, varnish=0.35, tone=0.12, streak=(3, 48), ring=5.0):
    m, nt, out = newmat(name)
    r = island_rand(nt)
    off = nd(nt, 'ShaderNodeCombineXYZ'); lk(nt, math_(nt, 'MULTIPLY', r, 37.0), off.inputs['X'])
    lk(nt, math_(nt, 'MULTIPLY', r, 91.0), off.inputs['Y']); lk(nt, math_(nt, 'MULTIPLY', r, 53.0), off.inputs['Z'])
    ax = {'X': 0, 'Y': 1, 'Z': 2}[axis]
    sc = [streak[1]] * 3; sc[ax] = streak[0]
    vec_s = tcoord(nt, 'Object', tuple(sc), off.outputs[0])
    n1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=5.0, Roughness=0.55, Distortion=0.25)
    lk(nt, vec_s, n1.inputs['Vector'])
    vec_r = tcoord(nt, 'Object', (ring,) * 3, off.outputs[0])
    wv = nd(nt, 'ShaderNodeTexWave', {'wave_type': 'RINGS', 'rings_direction': axis, 'wave_profile': 'SIN'}, Scale=1.0, Distortion=3.5,
            Detail=3.0, Detail_Scale=2.0, Detail_Roughness=0.6)
    lk(nt, vec_r, wv.inputs['Vector'])
    v = math_(nt, 'ADD', math_(nt, 'MULTIPLY', n1.outputs['Fac'], 0.65), math_(nt, 'MULTIPLY', wv.outputs['Fac'], 0.35))
    col = ramp(nt, v, [(0.25, (*dark, 1)), (0.55, (*[(a + b) / 2 for a, b in zip(dark, light)], 1)), (0.8, (*light, 1))])
    pt = math_(nt, 'ADD', 1.0 - tone, math_(nt, 'MULTIPLY', r, 2 * tone))
    c = mix(nt, 1.0, col.outputs[0], (1, 1, 1), 'MULTIPLY')
    tint = nd(nt, 'ShaderNodeCombineXYZ'); [lk(nt, pt, tint.inputs[i]) for i in range(3)]
    c = mix(nt, 1.0, col.outputs[0], tint.outputs[0], 'MULTIPLY')
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 0.025
    c = mix(nt, 0.6, c, mix(nt, 1.0, c, ao.outputs['Color'], 'MULTIPLY'))
    b = principled(nt, Roughness=rough, Coat_Weight=varnish, Coat_Roughness=0.12, Specular_IOR_Level=0.5)
    lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.35, Distance=0.004); lk(nt, n1.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, math_(nt, 'ADD', rough - 0.06, math_(nt, 'MULTIPLY', n1.outputs['Fac'], 0.14)), b.inputs['Roughness'])
    lk(nt, b, out.inputs['Surface']); return m

def _paper(name, kind, c1, c2, sc=1.0):
    m, nt, out = newmat(name)
    p = tcoord(nt, 'Object', (1, 1, 1))
    if kind == 'stripe':
        sp = tcoord(nt, 'Object', (sc * 38, sc * 38, sc * 38))
        w = nd(nt, 'ShaderNodeTexWave', {'wave_type': 'BANDS', 'bands_direction': 'DIAGONAL', 'wave_profile': 'SAW'}, Scale=1.0, Distortion=0.0)
        lk(nt, sp, w.inputs['Vector'])
        r = ramp(nt, w.outputs['Fac'], [(0.0, (*c1, 1)), (0.49, (*c1, 1)), (0.5, (*c2, 1)), (1.0, (*c2, 1))], 'CONSTANT')
        col = r.outputs[0]
    elif kind == 'dots':
        sp = tcoord(nt, 'Object', (sc * 42, sc * 42, sc * 42))
        fr = nd(nt, 'ShaderNodeVectorMath', {'operation': 'FRACTION'}); lk(nt, sp, fr.inputs[0])
        sb = nd(nt, 'ShaderNodeVectorMath', {'operation': 'SUBTRACT'}); lk(nt, fr, sb.inputs[0]); sb.inputs[1].default_value = (0.5, 0.5, 0.5)
        ln = nd(nt, 'ShaderNodeVectorMath', {'operation': 'LENGTH'}); lk(nt, sb, ln.inputs[0])
        r = ramp(nt, ln.outputs['Value'], [(0.0, (*c2, 1)), (0.27, (*c2, 1)), (0.30, (*c1, 1)), (1.0, (*c1, 1))], 'LINEAR')
        col = r.outputs[0]
    else:
        col = (*c1, 1)
    fib = nd(nt, 'ShaderNodeTexNoise', Scale=420.0, Detail=2.0)
    lk(nt, tcoord(nt, 'Object'), fib.inputs['Vector'])
    b = principled(nt, Roughness=0.38, Specular_IOR_Level=0.5)
    if isinstance(col, tuple): b.inputs['Base Color'].default_value = col
    else: lk(nt, mix(nt, 0.07, col, fib.outputs['Color'], 'MULTIPLY'), b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.08, Distance=0.002); lk(nt, fib.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _ribbon(name, c):
    m, nt, out = newmat(name)
    b = principled(nt, Base_Color=(*c, 1), Roughness=0.28, Sheen_Weight=1.0, Sheen_Roughness=0.3, Anisotropic=0.7, Specular_IOR_Level=0.6)
    wv = nd(nt, 'ShaderNodeTexWave', {'wave_type': 'BANDS', 'bands_direction': 'X'}, Scale=900.0, Distortion=0.0)
    lk(nt, tcoord(nt, 'Object'), wv.inputs['Vector'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.05, Distance=0.001); lk(nt, wv.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _gingham(name, c):
    m, nt, out = newmat(name)
    def stripes(axis):
        w = nd(nt, 'ShaderNodeTexWave', {'wave_type': 'BANDS', 'bands_direction': axis, 'wave_profile': 'SAW'}, Scale=1.0, Distortion=0.0)
        lk(nt, tcoord(nt, 'Object', (130, 130, 130)), w.inputs['Vector'])
        return ramp(nt, w.outputs['Fac'], [(0.0, (1, 1, 1, 1)), (0.49, (1, 1, 1, 1)), (0.5, (0, 0, 0, 1)), (1.0, (0, 0, 0, 1))], 'CONSTANT').outputs[0]
    sx, sy = stripes('X'), stripes('Y')
    s = math_(nt, 'ADD', math_(nt, 'MULTIPLY', sx, 0.5), math_(nt, 'MULTIPLY', sy, 0.5))
    col = ramp(nt, s, [(0.0, (0.92, 0.9, 0.86, 1)), (0.5, (*[0.5 + 0.5 * x for x in c], 1)), (1.0, (*c, 1))])
    wv = nd(nt, 'ShaderNodeTexNoise', Scale=500.0, Detail=1.0)
    lk(nt, tcoord(nt, 'Object'), wv.inputs['Vector'])
    b = principled(nt, Roughness=0.95, Sheen_Weight=0.6, Sheen_Roughness=0.5)
    lk(nt, col, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.3, Distance=0.002); lk(nt, wv.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _ceramic(name, c):
    m, nt, out = newmat(name)
    n = nd(nt, 'ShaderNodeTexNoise', Scale=40.0, Detail=3.0)
    lk(nt, tcoord(nt, 'Object'), n.inputs['Vector'])
    col = mix(nt, 0.12, (*c, 1), n.outputs['Color'], 'MULTIPLY')
    b = principled(nt, Roughness=0.35, Coat_Weight=1.0, Coat_Roughness=0.04, Specular_IOR_Level=0.6)
    lk(nt, col, b.inputs['Base Color']); lk(nt, b, out.inputs['Surface']); return m

def _glass(name, tint=(0.95, 1.0, 1.0), rough=0.02):
    m, nt, out = newmat(name); g = nd(nt, 'ShaderNodeBsdfGlass', Color=(*tint, 1), Roughness=rough, IOR=1.45)
    lk(nt, g, out.inputs['Surface']); return m

def _jam(name, c):
    m, nt, out = newmat(name)
    b = principled(nt, Base_Color=(*c, 1), Roughness=0.12, Coat_Weight=0.6, Coat_Roughness=0.05, Subsurface_Weight=0.5, Subsurface_Scale=0.01)
    b.inputs['Subsurface Radius'].default_value = (0.9, 0.1, 0.05)
    lk(nt, b, out.inputs['Surface']); return m

def _emissive(name, g, strength, on):
    m, nt, out = newmat(name)
    if on:
        bb = nd(nt, 'ShaderNodeBlackbody', Temperature=2700.0)
        e = nd(nt, 'ShaderNodeEmission', Strength=strength); lk(nt, bb, e.inputs['Color'])
        gl = principled(nt, Base_Color=(1, 0.75, 0.45, 1), Roughness=0.1, Transmission_Weight=0.6, Alpha=1.0)
        lk(nt, mix_shader(nt, 0.85, gl, e), out.inputs['Surface'])
    else:
        gl = principled(nt, Base_Color=(0.95, 0.9, 0.8, 1), Roughness=0.15, Transmission_Weight=0.7, Coat_Weight=0.6, Specular_IOR_Level=0.6)
        lk(nt, gl, out.inputs['Surface'])
    return m

def mix_shader(nt, fac, a, b):
    m = nt.nodes.new('ShaderNodeMixShader')
    if isinstance(fac, (int, float)): m.inputs[0].default_value = fac
    else: lk(nt, fac, m.inputs[0])
    lk(nt, a, m.inputs[1]); lk(nt, b, m.inputs[2]); return m

# trodden-patch mask in world XY: 1 = snow, 0 = trodden ground (used by snow sheet, cobbles and earth)
PATCH_C = Vector((0.05, -1.55)); PATCH_R = (1.25, 0.62)
def patch_mask(nt):
    pos = nt.nodes.new('ShaderNodeNewGeometry').outputs['Position']
    sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, pos, sp.inputs[0])
    dx = math_(nt, 'DIVIDE', math_(nt, 'SUBTRACT', sp.outputs['X'], PATCH_C.x), PATCH_R[0])
    dy = math_(nt, 'DIVIDE', math_(nt, 'SUBTRACT', sp.outputs['Y'], PATCH_C.y), PATCH_R[1])
    d = math_(nt, 'POWER', math_(nt, 'ADD', math_(nt, 'MULTIPLY', dx, dx), math_(nt, 'MULTIPLY', dy, dy)), 0.5)
    w1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0, Roughness=0.6, Distortion=0.4)
    lk(nt, tcoord(nt, 'Generated' if False else 'Object', (2.6, 2.6, 2.6)), w1.inputs['Vector'])
    w2 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0, Roughness=0.7)
    lk(nt, tcoord(nt, 'Object', (13, 13, 13)), w2.inputs['Vector'])
    w3 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=3.0, Roughness=0.7)
    lk(nt, tcoord(nt, 'Object', (7, 7, 7), (5, 3, 0)), w3.inputs['Vector'])
    dd = math_(nt, 'ADD', d, math_(nt, 'MULTIPLY', math_(nt, 'SUBTRACT', w1.outputs['Fac'], 0.5), 0.9))
    dd = math_(nt, 'ADD', dd, math_(nt, 'MULTIPLY', math_(nt, 'SUBTRACT', w2.outputs['Fac'], 0.5), 0.34))
    base = nd(nt, 'ShaderNodeMapRange', {'clamp': True}); lk(nt, dd, base.inputs['Value'])
    base.inputs['From Min'].default_value = 0.86; base.inputs['From Max'].default_value = 1.06
    # remnants of snow inside the trodden patch
    rem = nd(nt, 'ShaderNodeMapRange', {'clamp': True}); lk(nt, w3.outputs['Fac'], rem.inputs['Value'])
    rem.inputs['From Min'].default_value = 0.60; rem.inputs['From Max'].default_value = 0.66
    inside = nd(nt, 'ShaderNodeMapRange', {'clamp': True}); lk(nt, dd, inside.inputs['Value'])
    inside.inputs['From Min'].default_value = 1.0; inside.inputs['From Max'].default_value = 0.55
    rem_v = math_(nt, 'MULTIPLY', rem.outputs[0], math_(nt, 'MULTIPLY', inside.outputs[0], 0.95))
    return math_(nt, 'MAXIMUM', base.outputs[0], rem_v)

def _snow(name, sheet=False):
    m, nt, out = newmat(name)
    n1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=2.0, Roughness=0.6)
    lk(nt, tcoord(nt, 'Object', (300, 300, 300)), n1.inputs['Vector'])
    n2 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0, Roughness=0.55)
    lk(nt, tcoord(nt, 'Object', (7, 7, 7)), n2.inputs['Vector'])
    vs = nd(nt, 'ShaderNodeTexVoronoi', {'feature': 'F1'}, Scale=1.0, Randomness=1.0)
    lk(nt, tcoord(nt, 'Object', (900, 900, 900)), vs.inputs['Vector'])
    spark = math_(nt, 'MULTIPLY', ramp(nt, vs.outputs['Distance'], [(0.0, (1, 1, 1, 1)), (0.06, (0, 0, 0, 0)), (1.0, (0, 0, 0, 0))]).outputs[0], 1.0)
    col = mix(nt, 0.08, (0.93, 0.96, 1.0, 1), (0.78, 0.86, 1.0, 1), 'MIX')
    col = mix(nt, math_(nt, 'MULTIPLY', n2.outputs['Fac'], 0.25), col, (0.82, 0.88, 1.0, 1))
    b = principled(nt, Roughness=0.62, Subsurface_Weight=1.0, Subsurface_Scale=0.04, Specular_IOR_Level=0.35)
    b.inputs['Subsurface Radius'].default_value = (1.0, 0.42, 0.22)
    lk(nt, col, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.18, Distance=0.002); lk(nt, n1.outputs['Fac'], bp.inputs['Height'])
    bp2 = nd(nt, 'ShaderNodeBump', Strength=0.35, Distance=0.02); lk(nt, n2.outputs['Fac'], bp2.inputs['Height']); lk(nt, bp, bp2.inputs['Normal'])
    lk(nt, bp2, b.inputs['Normal'])
    lk(nt, math_(nt, 'SUBTRACT', 0.68, math_(nt, 'MULTIPLY', spark, 0.3)), b.inputs['Roughness'])
    if sheet:
        mask = patch_mask(nt)
        tr = nt.nodes.new('ShaderNodeBsdfTransparent')
        lk(nt, mix_shader(nt, mask, tr, b), out.inputs['Surface'])
    else:
        lk(nt, b, out.inputs['Surface'])
    return m

def _cobble():
    m, nt, out = newmat('Cobble')
    r = island_rand(nt)
    pos = nt.nodes.new('ShaderNodeNewGeometry').outputs['Position']
    n1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0, Roughness=0.6)
    lk(nt, tcoord(nt, 'Object', (22, 22, 22)), n1.inputs['Vector'])
    n2 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=5.0, Roughness=0.65)
    lk(nt, tcoord(nt, 'Object', (120, 120, 120)), n2.inputs['Vector'])
    base = ramp(nt, r, [(0.0, (0.20, 0.20, 0.21, 1)), (0.35, (0.30, 0.29, 0.28, 1)), (0.7, (0.38, 0.36, 0.33, 1)), (1.0, (0.24, 0.23, 0.25, 1))])
    col = mix(nt, 0.55, base.outputs[0], ramp(nt, n1.outputs['Fac'], [(0.3, (0.55, 0.55, 0.55, 1)), (0.7, (1.1, 1.1, 1.1, 1))]).outputs[0], 'MULTIPLY')
    mask = patch_mask(nt)
    wet = math_(nt, 'SUBTRACT', 1.0, mask)
    col = mix(nt, math_(nt, 'MULTIPLY', wet, 0.45), col, (0.6, 0.62, 0.68, 1), 'MULTIPLY')
    b = principled(nt, Roughness=0.78, Specular_IOR_Level=0.4)
    lk(nt, col, b.inputs['Base Color'])
    lk(nt, math_(nt, 'SUBTRACT', 0.8, math_(nt, 'MULTIPLY', wet, 0.58)), b.inputs['Roughness'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.6, Distance=0.01); lk(nt, n2.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _earth(name, far=False):
    m, nt, out = newmat(name)
    n1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0)
    lk(nt, tcoord(nt, 'Object', (30, 30, 30)), n1.inputs['Vector'])
    col = ramp(nt, n1.outputs['Fac'], [(0.3, (0.035, 0.026, 0.02, 1)), (0.7, (0.10, 0.075, 0.055, 1))])
    c = col.outputs[0]
    b = principled(nt, Roughness=0.9)
    if not far:
        wet = math_(nt, 'SUBTRACT', 1.0, patch_mask(nt))
        c = mix(nt, math_(nt, 'MULTIPLY', wet, 0.7), c, (0.45, 0.45, 0.5, 1), 'MULTIPLY')
        lk(nt, math_(nt, 'SUBTRACT', 0.9, math_(nt, 'MULTIPLY', wet, 0.6)), b.inputs['Roughness'])
    lk(nt, c, b.inputs['Base Color']); lk(nt, b, out.inputs['Surface']); return m

def _fir(name='Fir'):
    m, nt, out = newmat(name)
    r = island_rand(nt)
    n1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0)
    lk(nt, tcoord(nt, 'Object', (14, 14, 14)), n1.inputs['Vector'])
    vs = nd(nt, 'ShaderNodeTexVoronoi', {'feature': 'F1'}, Scale=1.0)
    lk(nt, tcoord(nt, 'Object', (160, 160, 160)), vs.inputs['Vector'])
    col = ramp(nt, n1.outputs['Fac'], [(0.25, (0.012, 0.055, 0.025, 1)), (0.75, (0.04, 0.14, 0.06, 1))])
    c = mix(nt, 0.35, col.outputs[0], ramp(nt, vs.outputs['Distance'], [(0.0, (0.5, 0.5, 0.5, 1)), (0.4, (1, 1, 1, 1))]).outputs[0], 'MULTIPLY')
    b = principled(nt, Roughness=0.7, Subsurface_Weight=0.15, Subsurface_Scale=0.01, Specular_IOR_Level=0.3)
    lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.5, Distance=0.01); lk(nt, vs.outputs['Distance'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _simple(name, c, rough=0.5, metal=0.0, **kw):
    m, nt, out = newmat(name); b = principled(nt, Base_Color=(*c, 1), Roughness=rough, Metallic=metal, **kw)
    lk(nt, b, out.inputs['Surface']); return m

def _paint_white():
    m, nt, out = newmat('PaintWhite')
    r = island_rand(nt)
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=5.0)
    lk(nt, tcoord(nt, 'Object', (6, 6, 25)), n.inputs['Vector'])
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 0.03
    c = mix(nt, 0.3, ramp(nt, n.outputs['Fac'], [(0.3, (0.80, 0.80, 0.78, 1)), (0.7, (0.93, 0.93, 0.91, 1))]).outputs[0], ao.outputs['Color'], 'MULTIPLY')
    b = principled(nt, Roughness=0.45, Specular_IOR_Level=0.5, Coat_Weight=0.2)
    lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.25, Distance=0.003); lk(nt, n.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _flake():
    m, nt, out = newmat('Flake')
    lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.5
    fade = math_(nt, 'POWER', math_(nt, 'SUBTRACT', 1.0, lw.outputs['Facing'], True), 0.9)
    e = nd(nt, 'ShaderNodeEmission', Color=(0.8, 0.88, 1.0, 1), Strength=2.2)
    d = principled(nt, Base_Color=(0.9, 0.93, 1.0, 1), Roughness=0.9)
    sh = mix_shader(nt, 0.55, d, e)
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    lk(nt, mix_shader(nt, fade, tr, sh), out.inputs['Surface']); return m

def proc(kind):
    P = {
        'wood_post': lambda: _wood('WoodPost', (0.14, 0.07, 0.03), (0.42, 0.24, 0.11), 'Z'),
        'wood_plank': lambda: _wood('WoodPlank', (0.20, 0.11, 0.05), (0.55, 0.36, 0.18), 'Z', tone=0.2),
        'wood_roof': lambda: _wood('WoodRoof', (0.10, 0.06, 0.03), (0.30, 0.19, 0.10), 'Y', rough=0.55, varnish=0.1, tone=0.18),
        'wood_top': lambda: _wood('WoodTop', (0.17, 0.09, 0.04), (0.50, 0.30, 0.14), 'X', rough=0.36, varnish=0.5),
        'wood_shelf': lambda: _wood('WoodShelf', (0.20, 0.11, 0.05), (0.52, 0.33, 0.16), 'X'),
        'wood_pole': lambda: _wood('WoodPole', (0.12, 0.07, 0.04), (0.34, 0.21, 0.11), 'Z', rough=0.6, varnish=0.05),
        'planter': lambda: _wood('Planter', (0.15, 0.08, 0.04), (0.45, 0.28, 0.13), 'X', tone=0.2),
        'paint_white': _paint_white,
        'paper_red': lambda: _paper('PaperRed', 'stripe', (0.68, 0.04, 0.06), (0.93, 0.92, 0.90)),
        'paper_green': lambda: _paper('PaperGreen', 'dots', (0.05, 0.30, 0.14), (0.93, 0.92, 0.88)),
        'paper_kraft': lambda: _paper('PaperKraft', 'plain', (0.45, 0.30, 0.16), (0, 0, 0)),
        'paper_white': lambda: _paper('PaperWhite', 'plain', (0.85, 0.84, 0.80), (0, 0, 0)),
        'paper_blue': lambda: _paper('PaperBlue', 'stripe', (0.04, 0.10, 0.35), (0.85, 0.87, 0.9)),
        'ribbon_red': lambda: _ribbon('RibbonRed', (0.60, 0.02, 0.04)),
        'ribbon_gold': lambda: _ribbon('RibbonGold', (0.75, 0.50, 0.10)),
        'ribbon_white': lambda: _ribbon('RibbonWhite', (0.85, 0.84, 0.80)),
        'jar_glass': lambda: _glass('JarGlass'),
        'jam_red': lambda: _jam('JamRed', (0.35, 0.01, 0.03)),
        'jam_purple': lambda: _jam('JamPurple', (0.12, 0.01, 0.10)),
        'cloth_red': lambda: _gingham('GinghamRed', (0.65, 0.04, 0.06)),
        'cloth_green': lambda: _gingham('GinghamGreen', (0.06, 0.35, 0.14)),
        'twine': lambda: _simple('Twine', (0.40, 0.30, 0.15), 0.9),
        'mug_red': lambda: _ceramic('MugRed', (0.60, 0.03, 0.05)),
        'mug_green': lambda: _ceramic('MugGreen', (0.04, 0.30, 0.14)),
        'mug_white': lambda: _ceramic('MugWhite', (0.85, 0.84, 0.80)),
        'ginger': lambda: _simple('Ginger', (0.30, 0.14, 0.05), 0.75),
        'icing': lambda: _simple('Icing', (0.9, 0.9, 0.87), 0.4),
        'wire': lambda: _simple('Wire', (0.02, 0.02, 0.02), 0.5, 0.6),
        'brass': lambda: _simple('Brass', (0.75, 0.50, 0.15), 0.3, 1.0),
        'iron': lambda: _simple('Iron', (0.03, 0.03, 0.035), 0.45, 0.9),
        'lantern_glass': lambda: _glass('LanternGlass', (1.0, 0.95, 0.85), 0.05),
        'fir': _fir,
        'trunk': lambda: _simple('Trunk', (0.12, 0.07, 0.04), 0.9),
        'bauble_red': lambda: _simple('BaubleRed', (0.65, 0.02, 0.04), 0.12, 0.2, Coat_Weight=1.0),
        'bauble_gold': lambda: _simple('BaubleGold', (0.85, 0.60, 0.20), 0.15, 1.0),
        'cobble': _cobble,
        'earth': lambda: _earth('Earth'),
        'earth_far': lambda: _earth('EarthFar', True),
        'snow': lambda: _snow('Snow'),
        'snow_sheet': lambda: _snow('SnowSheet', True),
        'ice': lambda: _glass('Ice', (0.85, 0.95, 1.0), 0.12),
        'flake': _flake,
        'soil': lambda: _simple('Soil', (0.05, 0.03, 0.02), 0.95),
        'haze': _haze,
    }
    for g in range(6):
        on = (S >= 4) and (g < LIT)
        P[f'bulb_g{g}'] = (lambda g=g, on=on: _emissive(f'Bulb{g}', g, 22.0, on))
        P[f'fairy_g{g}'] = (lambda g=g, on=on: _emissive(f'Fairy{g}', g, 60.0, on))
    P['flame_g5'] = lambda: _emissive('Flame', 5, 40.0, S >= 4 and 5 < LIT)
    return P[kind]()

def M(kind):
    if kind in MATS: return MATS[kind]
    if S == 0:
        c = TOY[kind]; mm, nt, out = newmat(kind); b = principled(nt, Base_Color=(*c, 1), Roughness=0.8, Specular_IOR_Level=0.2)
        lk(nt, b, out.inputs['Surface']); m = mm
    elif S == 1: m = _clay()
    elif S == 2:
        c = FLAT.get(kind, (0.5, 0.5, 0.5)); mm, nt, out = newmat(kind); b = principled(nt, Base_Color=(*c, 1), Roughness=1.0, Specular_IOR_Level=0.0)
        lk(nt, b, out.inputs['Surface']); m = mm
    else: m = proc(kind)
    MATS[kind] = m; return m

# ---------------------------------------------------------------- geometry bag
def basis(x, y, z): return Matrix((Vector(x), Vector(y), Vector(z))).transposed()
def dir_basis(d):
    d = Vector(d).normalized(); up = Vector((0, 0, 1)) if abs(d.z) < 0.99 else Vector((1, 0, 0))
    x = up.cross(d).normalized(); y = d.cross(x); return basis(x, y, d)
def rotz(a): return Matrix.Rotation(a, 3, 'Z')
def rotx(a): return Matrix.Rotation(a, 3, 'X')
def roty(a): return Matrix.Rotation(a, 3, 'Y')
I3 = Matrix.Identity(3)

class Bag:
    def __init__(s): s.d = {}
    def _add(s, kind, vs, fs):
        v, f = s.d.setdefault(kind, ([], [])); o = len(v)
        v.extend(tuple(p) for p in vs); f.extend(tuple(o + i for i in q) for q in fs)
    def box(s, kind, c, sz, M=None):
        M = M or I3; c = Vector(c); h = [sz[0] / 2, sz[1] / 2, sz[2] / 2]
        vs = [c + M @ Vector((sx * h[0], sy * h[1], sz_ * h[2])) for sz_ in (-1, 1) for (sx, sy) in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        s._add(kind, vs, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    def lathe(s, kind, prof, c=(0, 0, 0), M=None, seg=18, scale=(1, 1, 1), jitter=0.0, rot0=0.0):
        M = M or I3; c = Vector(c); rings = []; vs = []
        for (r, z) in prof:
            if r < 1e-9:
                vs.append(c + M @ Vector((0, 0, z * scale[2]))); rings.append([len(vs) - 1] * seg)
            else:
                idx = []
                for k in range(seg):
                    a = rot0 + 2 * math.pi * k / seg; rr = r * (1 + jitter * (rnd.random() * 2 - 1)) if jitter else r
                    vs.append(c + M @ Vector((rr * math.cos(a) * scale[0], rr * math.sin(a) * scale[1], z * scale[2]))); idx.append(len(vs) - 1)
                rings.append(idx)
        fs = []
        for i in range(len(rings) - 1):
            for k in range(seg):
                q = [rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]]
                u = []
                for x in q:
                    if x not in u: u.append(x)
                if len(u) >= 3: fs.append(tuple(u))
        s._add(kind, vs, fs)
    def sphere(s, kind, c, r, seg=12, ring=7, scale=(1, 1, 1), M=None, jitter=0.0):
        prof = [(r * math.sin(math.pi * i / ring), -r * math.cos(math.pi * i / ring)) for i in range(ring + 1)]
        prof[0] = (0, prof[0][1]); prof[-1] = (0, prof[-1][1])
        s.lathe(kind, prof, c, M, seg, scale, jitter)
    def cone(s, kind, c, r, h, seg=10, M=None):
        s.lathe(kind, [(0, 0), (r, 0), (0, h)], c, M, seg)
    def cyl(s, kind, p0, p1, r, seg=8, cap=True):
        p0 = Vector(p0); p1 = Vector(p1); d = p1 - p0; L = d.length
        if L < 1e-6: return
        s.lathe(kind, ([(0, 0)] if cap else []) + [(r, 0), (r, L)] + ([(0, L)] if cap else []), p0, dir_basis(d), seg)
    def tube(s, kind, pts, r, seg=6, rfun=None):
        pts = [Vector(p) for p in pts]; n = len(pts); rings = []; vs = []
        T0 = (pts[1] - pts[0]).normalized(); N = T0.cross(Vector((0, 0, 1)) if abs(T0.z) < 0.9 else Vector((1, 0, 0))).normalized()
        for i, p in enumerate(pts):
            T = ((pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])).normalized()
            N = (N - T * N.dot(T)).normalized(); B = T.cross(N)
            rr = rfun(i / (n - 1)) if rfun else r; idx = []
            for k in range(seg):
                a = 2 * math.pi * k / seg; vs.append(p + (N * math.cos(a) + B * math.sin(a)) * rr); idx.append(len(vs) - 1)
            rings.append(idx)
        fs = [(rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]) for i in range(n - 1) for k in range(seg)]
        s._add(kind, vs, fs)
    def poly(s, kind, pts2, thick, c, M=None):
        M = M or I3; c = Vector(c); n = len(pts2)
        vs = [c + M @ Vector((x, y, -thick / 2)) for x, y in pts2] + [c + M @ Vector((x, y, thick / 2)) for x, y in pts2]
        fs = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        s._add(kind, vs, fs)
    def raw(s, kind, vs, fs): s._add(kind, vs, fs)
    def build(s, name, smooth=False, bevel=0.0, loc=(0, 0, 0), M=None, collection=None):
        me = bpy.data.meshes.new(name); verts = []; faces = []; mats = []; polymat = []
        for mi, (kind, (v, f)) in enumerate(s.d.items()):
            o = len(verts); verts.extend(v); faces.extend(tuple(o + i for i in q) for q in f); polymat.extend([mi] * len(f)); mats.append(M_(kind))
        me.from_pydata(verts, [], faces); me.update()
        for m in mats: me.materials.append(m)
        for p, mi in zip(me.polygons, polymat): p.material_index = mi; p.use_smooth = smooth
        ob = bpy.data.objects.new(name, me); ob.location = loc
        if M is not None: ob.rotation_euler = M.to_euler()
        (collection or COL).objects.link(ob)
        if bevel > 0:
            bv = ob.modifiers.new('Bevel', 'BEVEL'); bv.width = bevel; bv.segments = 2; bv.limit_method = 'ANGLE'; bv.angle_limit = math.radians(35)
        return ob
M_ = M

def catenary(A, B, sag, n=24):
    """Points of a hanging chain from A to B whose lowest point is about `sag` below the chord."""
    A = Vector(A); B = Vector(B); h = math.hypot(B.x - A.x, B.y - A.y); v = B.z - A.z
    if h < 1e-6: return [A.lerp(B, i / (n - 1)) for i in range(n)]
    chord = math.hypot(h, v); Ltot = chord + 8.0 * sag * sag / (3.0 * max(h, 1e-3)) + 0.0
    lo, hi = 0.02, 1e3
    def arc(a):
        xv = h / 2 - a * math.asinh(v / (2 * a * math.sinh(h / (2 * a))))
        return a * (math.sinh((h - xv) / a) + math.sinh(xv / a)), xv
    for _ in range(80):
        mid = math.sqrt(lo * hi)
        if arc(mid)[0] > Ltot: lo = mid
        else: hi = mid
    a = math.sqrt(lo * hi); xv = arc(a)[1]; pts = []
    y0 = a * math.cosh(-xv / a)
    for i in range(n):
        x = h * i / (n - 1); z = A.z + (a * math.cosh((x - xv) / a) - y0)
        pts.append(Vector((A.x + (B.x - A.x) * x / h, A.y + (B.y - A.y) * x / h, z)))
    return pts

def resample(pts, step):
    out = [pts[0]]; need = step
    for a, b in zip(pts[:-1], pts[1:]):
        seg = (b - a).length; pos = 0.0
        while seg - pos >= need:
            pos += need; out.append(a.lerp(b, pos / seg)); need = step
        need -= (seg - pos)
    return out

def hash01(*a):
    return (noise.noise(Vector((a[0] * 1.37 + 11.1, a[1] * 1.91 + 5.3, (a[2] if len(a) > 2 else 0.5) * 1.13 + 2.2))) + 1) * 0.5

# ================================================================= STAGE 0: TOY
def build_toy():
    b = Bag()
    for x in (-1.2, 1.2):
        for y in (-0.55, 0.55): b.box('toy_post', (x, y, 1.2), (0.14, 0.14, 2.4))
    b.box('toy_counter', (0, -0.58, 0.515), (2.6, 0.4, 1.03)); b.box('toy_wall', (0, 0.55, 1.2), (2.4, 0.06, 2.4))
    b.box('toy_shelf', (0, 0.40, 1.62), (2.2, 0.25, 0.05)); b.box('toy_shelf', (0, 0.40, 2.07), (2.2, 0.25, 0.05))
    ang = math.atan2(0.65, 0.95); L = math.hypot(0.95, 0.65)
    for sg in (-1, 1):
        Mx, u, n = roof_basis(sg); cmid = Vector((0, sg * 0.475, 2.475)) - n * 0.03
        b.box('toy_roof', cmid, (2.84, L + 0.04, 0.06), Mx)
    for (x, y, w, d, h, k) in [(-0.9, -0.6, 0.30, 0.30, 0.26, 'toy_g1'), (-0.4, -0.6, 0.22, 0.22, 0.18, 'toy_g2'), (0.35, -0.58, 0.30, 0.24, 0.22, 'toy_g3'),
                               (0.85, -0.6, 0.24, 0.24, 0.30, 'toy_g4')]:
        b.box(k, (x, y, 1.03 + h / 2), (w, d, h))
    b.box('toy_g2', (-0.5, 0.4, 1.645 + 0.1), (0.3, 0.2, 0.2)); b.box('toy_g1', (0.5, 0.4, 2.095 + 0.1), (0.3, 0.2, 0.2))
    b.box('toy_pole', (1.75, -0.75, 1.525), (0.14, 0.14, 3.05))
    b.cone('toy_tree', (-1.8, -1.0, 0.0), 0.55, 1.8, 4, rotz(math.pi / 4))
    p0 = Vector(FENCE_A); p1 = Vector(FENCE_B); d = (p1 - p0); L = d.length; d.normalize(); ang = math.atan2(d.y, d.x)
    for i in range(int(L) + 1):
        c = p0 + d * i; b.box('toy_fence', (c.x, c.y, 0.45), (0.14, 0.14, 0.9))
    for z in (0.35, 0.7):
        c = (p0 + p1) / 2; b.box('toy_fence', (c.x, c.y, z), (L, 0.09, 0.09), rotz(ang))
    b.build('Toy', collection=COL)
    ground = Bag(); ground.box('toy_ground', (0, 10, -0.5), (140, 140, 1.0)); ground.build('Ground')
    fb = Bag(); r = random.Random(5)
    f3 = Vector((CAM_F.x, CAM_F.y, 0)).normalized(); r3 = Vector((CAM_R.x, CAM_R.y, 0)).normalized()
    D = 7.5; k = 0
    while D < 40:
        n = int(2 * 0.7 * D / 2.2) + 1
        for i in range(n):
            u = (i / max(1, n - 1) * 2 - 1) * 0.7 * D + r.uniform(-0.5, 0.5); p = Vector((CAM_POS.x, CAM_POS.y, 0)) + f3 * D + r3 * u
            top = 1.55 + FOREST_K * D - r.uniform(0, 3.2); h = max(2.0, top - terrain_z(p.x, p.y)); w = max(0.9, h * 0.28)
            fb.box('toy_forest' if k % 2 else 'toy_forest2', (p.x, p.y, terrain_z(p.x, p.y) + h / 2), (w, w, h)); k += 1
        D += 1.5
    fb.build('ForestBoxes')
    # lighting: bright daylight
    sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 3.0; sun.angle = math.radians(3)
    so = bpy.data.objects.new('Sun', sun); so.rotation_euler = (math.radians(50), 0, math.radians(-35)); COL.objects.link(so)
    world_sky((0.55, 0.78, 1.0), (0.85, 0.93, 1.0), 1.0)

def terrain_z(x, y): return 0.27 * max(0.0, y - 3.2) + (0.0 if y < 3.2 else 0.25 * noise.noise(Vector((x * 0.08, y * 0.08, 1.0))))

def world_sky(zen, hor, strength):
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True; nt = w.node_tree
    for n in list(nt.nodes):
        if n.type != 'OUTPUT_WORLD': nt.nodes.remove(n)
    out = nt.nodes['World Output']; bg = nd(nt, 'ShaderNodeBackground', Strength=strength)
    tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, tc.outputs['Generated'], sp.inputs[0])
    z = math_(nt, 'ABSOLUTE', sp.outputs['Z']) if False else sp.outputs['Z']
    r = ramp(nt, math_(nt, 'MULTIPLY', math_(nt, 'ADD', z, 0.15), 0.9, True), [(0.0, (*hor, 1)), (0.7, (*zen, 1)), (1.0, (*zen, 1))])
    lk(nt, r, bg.inputs['Color']); lk(nt, bg, out.inputs['Surface']); return nt, out

# ================================================================= STAGES 1+: REAL MODEL
HARD = Bag(); SOFT = Bag(); SNOWSOFT = Bag()
GROUPS = {g: [] for g in range(6)}   # g -> list of (position, energy) real lights
ROOF_A = math.atan2(0.65, 0.95)

def roof_basis(sg):
    u = Vector((0, sg * 0.825, -0.565)).normalized(); n = Vector((0, sg * 0.565, 0.825)).normalized()
    return basis((sg, 0, 0), u, n), u, n

def bulb(c, g, r=0.032, hang=True):
    """Round bulb with a small metal cap; returns nothing, adds to bags."""
    c = Vector(c)
    SOFT.sphere(f'bulb_g{g}', c + Vector((0, 0, -r * 1.05)), r, 12, 7, (1, 1, 1.12))
    SOFT.lathe('brass', [(0.0, 0), (r * 0.55, 0), (r * 0.55, r * 0.7), (r * 0.42, r * 0.9), (0, r * 0.9)], c + Vector((0, 0, -r * 0.2)), seg=10)

def fairy(c, g, r=0.0075):
    SOFT.sphere(f'fairy_g{g}', c, r, 6, 4)

def string_lights(path, g, spacing, r, wire=True, light_every=0, fair=False):
    pts = resample(path, spacing);
    if wire: SOFT.tube('wire', path, 0.0035, 5)
    k = 0
    for p in pts[1:-1] if len(pts) > 2 else pts:
        (fairy(p, g, r) if fair else bulb(p, g, r)); k += 1
        if light_every and S >= 4 and k % light_every == 0: GROUPS[g].append((Vector(p) + Vector((0, 0, -r)), 6.0))

def fir_garland(path, g, radius=0.055, light_step=0.13, baubles=0.0, sgn_groups=True, snow=False):
    """Fir garland along a path: tapered needle sprays around a core, fairy lights tucked in, a few baubles."""
    SOFT.tube('fir', path, radius * 0.55, 6)
    pts = resample(path, 0.028)
    for i, p in enumerate(pts):
        T = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        M = dir_basis(T)
        for k in range(5):
            a = rnd.random() * 2 * math.pi; rr = radius * rnd.uniform(0.7, 1.3)
            d = M @ Vector((math.cos(a), math.sin(a), rnd.uniform(-0.5, 0.9))); d.normalize()
            SOFT.cone('fir', p, 0.011, rr * 2.4, 5, dir_basis(d))
    lp = resample(path, light_step)
    for p in lp[1:-1]:
        gg = (0 if False else (2 if p.x < 0 else 3)) if sgn_groups else g
        fairy(p + Vector((0, -radius * 0.9 if False else -radius * 0.75, radius * 0.2)), gg)
    if baubles:
        bp = resample(path, baubles)
        for i, p in enumerate(bp[1:-1]):
            SOFT.sphere('bauble_gold' if i % 3 == 1 else 'bauble_red', p + Vector((0, -radius * 0.7, -radius * 0.2)), 0.026, 10, 6)
    if snow and S >= 5:
        for p in resample(path, 0.22)[1:-1]:
            snow_blob(p + Vector((0, 0, radius * 0.85)), (0.09, 0.05, 0.03))

def snow_blob(c, size, M=None, amp=0.25, seg=12, ring=5):
    """Lumpy flattened mound of snow, lower part buried in whatever it sits on."""
    c = Vector(c); M = M or I3; v = []; f = []
    for i in range(ring + 1):
        th = math.pi / 2 * i / ring; r = math.cos(th) if i < ring else 0.0; z = math.sin(th)
        for k in range(1 if i == ring else seg):
            a = 2 * math.pi * k / seg
            n = 1 + amp * noise.noise(Vector((c.x * 9 + math.cos(a) * 1.3, c.y * 9 + math.sin(a) * 1.3, c.z * 9 + z)))
            v.append(c + M @ Vector((r * math.cos(a) * size[0] * n, r * math.sin(a) * size[1] * n, (z - 0.25) * size[2] * (1 + 0.5 * amp * n))))
    def idx(i, k): return (i * seg + (k % seg)) if i < ring else ring * seg
    for i in range(ring):
        for k in range(seg):
            q = [idx(i, k), idx(i, k + 1), idx(i + 1, k + 1), idx(i + 1, k)]; u = []
            for x in q:
                if x not in u: u.append(x)
            if len(u) >= 3: f.append(tuple(u))
    SNOWSOFT.raw('snow', v, f)

def snow_run(a, b, width, height, step=0.2):
    a = Vector(a); b = Vector(b); d = b - a; L = d.length; n = max(1, int(L / step)); ang = math.atan2(d.y, d.x)
    for i in range(n):
        p = a + d * ((i + 0.5) / n); w = L / n * 0.75 * rnd.uniform(0.9, 1.35)
        snow_blob(p, (w, width * rnd.uniform(0.8, 1.2), height * rnd.uniform(0.8, 1.25)), rotz(ang), 0.2)

def gift(pos, size, paper, ribbon, bow=True, name='gift'):
    w, d, h = size; g = Bag()
    g.box(paper, (0, 0, h / 2), (w, d, h))
    t = 0.022
    g.box(ribbon, (0, 0, h / 2), (t, d + 0.004, h + 0.004)); g.box(ribbon, (0, 0, h / 2), (w + 0.004, t, h + 0.004 - 0.001))
    if bow:
        for sgn in (-1, 1):
            g.lathe(ribbon, [(0.0, 0), (0.0, 0)], (0, 0, 0)) if False else None
            loop = Matrix.Rotation(math.radians(sgn * 38), 3, 'Y') @ I3
            for q in range(16):
                a0 = 2 * math.pi * q / 16
            g.sphere(ribbon, (sgn * 0.028 * (w / 0.2) ** 0.5, 0, h + 0.016), 0.028, 10, 6, (1.0, 0.45, 0.55))
            g.sphere(ribbon, (sgn * 0.022, 0.0, h + 0.012), 0.014, 8, 5, (1.0, 0.4, 0.6))
        g.sphere(ribbon, (0, 0, h + 0.012), 0.013, 8, 5)
        g.cyl(ribbon, (0.0, 0, h + 0.005), (0.04, 0.0, h - 0.02), 0.006, 5); g.cyl(ribbon, (0.0, 0, h + 0.005), (-0.04, 0.02, h - 0.02), 0.006, 5)
    ob = g.build(name, bevel=0.002, loc=pos, M=rotz(rnd.uniform(-0.3, 0.3)))
    return ob

def jar(pos, jam, cloth):
    g = Bag(); R = 0.04; H = 0.095
    g.lathe('jar_glass', [(0, 0.002), (R * 0.85, 0.002), (R, 0.012), (R, H - 0.012), (R * 0.9, H), (R * 0.9, H + 0.004), (R * 0.84, H + 0.004), (R * 0.84, H - 0.002),
                         (R - 0.0025, H - 0.014), (R - 0.0025, 0.014), (R * 0.82, 0.006), (0, 0.006)], seg=20)
    g.lathe(jam, [(0, 0.007), (R - 0.004, 0.014), (R - 0.004, H - 0.02), (0, H - 0.02)], seg=20)
    g.lathe(cloth, [(0, H + 0.008), (R * 0.9, H + 0.004), (R * 1.18, H - 0.006), (R * 1.3, H - 0.026), (R * 1.4, H - 0.030), (R * 1.25, H - 0.010),
                   (R * 0.95, H + 0.010), (0.0, H + 0.014)], seg=22)
    g.lathe('twine', [(R * 0.93, H - 0.004), (R * 0.96, H - 0.004), (R * 0.96, H - 0.0), (R * 0.93, H - 0.0)], seg=20)
    g.build('jar', smooth=True, loc=pos, M=rotz(rnd.uniform(0, 6.28)))

def mug(pos, kind):
    g = Bag(); R = 0.037; H = 0.09; r = R - 0.004
    g.lathe(kind, [(0, 0), (R * 0.8, 0), (R, 0.006), (R * 1.02, H * 0.6), (R * 1.04, H), (r + 0.0005, H + 0.001), (r - 0.001, H - 0.002), (r - 0.003, 0.012), (0, 0.012)], seg=26)
    hp = [Vector((R * 1.0 + 0.036 * math.sin(t * math.pi), 0, H * 0.8 - t * H * 0.58 - 0.0 + 0.012 * math.sin(t * math.pi))) for t in [i / 8 for i in range(9)]]
    g.tube(kind, hp, 0.0058, 7)
    g.build('mug', smooth=True, loc=pos, M=rotz(rnd.uniform(-0.4, 0.4)))

def heart(c, size):
    pts = []
    for i in range(40):
        t = 2 * math.pi * i / 40
        x = 16 * math.sin(t) ** 3; y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x * size / 34, (y + 2) * size / 34))
    g = Bag(); M = basis((1, 0, 0), (0, 0, 1), (0, -1, 0))
    g.poly('ginger', pts, 0.013, (0, 0, 0), M)
    inn = [(x * 0.72, y * 0.72 + 0.0) for x, y in pts]
    g.poly('icing', [(x * 0.78, (y * 0.78 - 0.0)) for x, y in pts][::1], 0.0001, (0, -0.0071, 0), M) if False else None
    # icing outline as a thin tube
    ring = [Vector((x * 0.78, -0.0075, y * 0.78 + 0.0)) for x, y in pts] + [Vector((pts[0][0] * 0.78, -0.0075, pts[0][1] * 0.78))]
    g.tube('icing', ring, 0.0016, 4)
    for i in range(3): g.sphere('icing', (0, -0.0078, size * (0.08 + 0.07 * i)), 0.0035, 6, 4)
    g.build('heart', bevel=0.002, loc=c)
    top = Vector(c) + Vector((0, 0, size * 0.75))
    HARD.cyl('twine', top, top + Vector((0, 0.06, 0.18)), 0.0014, 4, False)
    SOFT.sphere('ribbon_red', top + Vector((0, 0, 0.0)), 0.007, 6, 4)

def fir_tier_verts(c, R, h, droop, seg=14, tilt=0.0, lump=0.18, seed=0):
    r = random.Random(seed); v = []; f = []
    # apex, mid ring, edge ring (star-like outline)
    v.append(Vector((0, 0, h)))
    mid = []; edge = []
    for k in range(seg * 2):
        a = math.pi * k / seg; star = 1 + lump * (1 if k % 2 else -0.6) * (0.7 + 0.6 * r.random())
        mid.append(len(v)); v.append(Vector((math.cos(a) * R * 0.55 * star, math.sin(a) * R * 0.55 * star, h * 0.55)))
    for k in range(seg * 2):
        a = math.pi * k / seg; star = 1 + lump * (1 if k % 2 else -0.7) * (0.6 + 0.8 * r.random())
        edge.append(len(v)); v.append(Vector((math.cos(a) * R * star, math.sin(a) * R * star, -droop * (0.5 + 0.5 * r.random()))))
    ctr = len(v); v.append(Vector((0, 0, h * 0.05)))
    n = seg * 2
    for k in range(n):
        k2 = (k + 1) % n
        f.append((0, mid[k], mid[k2]))
        f.append((mid[k], edge[k], edge[k2], mid[k2]))
        f.append((ctr, edge[k2], edge[k]))
    return [c + p for p in v], f

def fir_tree(bag, snowbag, base, height, R, tiers, seed, snow=False):
    r = random.Random(seed); base = Vector(base)
    bag.cyl('trunk', base, base + Vector((0, 0, height * 0.35)), R * 0.06, 6)
    for i in range(tiers):
        t = i / (tiers - 1); z0 = height * (0.12 + 0.78 * t * 0.9) if tiers > 1 else 0
        Ri = R * (1.0 - 0.9 * t) + 0.04; hi = height * 0.32 * (1.0 - 0.45 * t) + 0.12
        v, f = fir_tier_verts(base + Vector((0, 0, z0)), Ri, hi, hi * 0.15, 10, seed=seed * 31 + i)
        bag._add('fir', v, f)
        if snow and snowbag is not None:
            for q in range(4):
                a = r.uniform(0, 6.28); d = Ri * r.uniform(0.35, 0.75); zz = z0 + hi * (0.55 - 0.45 * d / max(Ri, 1e-3)) + 0.0
                snowbag.snow_blob_forest(base + Vector((math.cos(a) * d, math.sin(a) * d, zz)), (Ri * 0.30, Ri * 0.22, hi * 0.10), r)
    # top spike
    bag.cone('fir', base + Vector((0, 0, height * 0.9)), R * 0.06, height * 0.14, 6)

class ForestSnow:
    def __init__(s): s.b = Bag()
    def snow_blob_forest(s, c, size, r):
        s.b.sphere('snow', c, 1.0, 8, 4, size, jitter=0.08)

# ---------------------------------------------------------------- the stall
def build_stall():
    # posts, beams
    for x in (-1.2, 1.2):
        for y in (-0.55, 0.55): HARD.box('wood_post', (x, y, 1.19), (0.10, 0.10, 2.38))
    for y in (-0.55, 0.55): HARD.box('wood_post', (0, y, 2.33), (2.5, 0.08, 0.10))
    for x in (-1.2, 1.2): HARD.box('wood_post', (x, 0, 2.33), (0.08, 1.14, 0.10))
    for sx in (-1, 1):   # corner braces front
        c = Vector((sx * 1.02, -0.55, 2.12)); HARD.box('wood_post', c, (0.34, 0.045, 0.05), roty(-sx * math.radians(45)))
    # plank back wall
    n = 20; wdt = 2.4 / n
    for i in range(n):
        x = -1.2 + wdt * (i + 0.5); h = 2.37 - 0.01 * rnd.random()
        HARD.box('wood_plank', (x, 0.545, h / 2), (wdt - 0.007, 0.024, h - 0.0))
    # front plank skirt under the counter
    n = 22; wdt = 2.42 / n
    for i in range(n):
        x = -1.21 + wdt * (i + 0.5); h = 0.97 - 0.006 * rnd.random()
        HARD.box('wood_plank', (x, -0.585, 0.03 + h / 2), (wdt - 0.008, 0.026, h))
    HARD.box('wood_post', (0, -0.585, 0.06), (2.46, 0.05, 0.06)); HARD.box('wood_post', (0, -0.575, 0.96), (2.46, 0.05, 0.06))
    # side skirts under counter
    for sx in (-1, 1):
        for i in range(6):
            y = -0.50 + i * 0.165; HARD.box('wood_plank', (sx * 1.205, y, 0.5), (0.02, 0.15, 0.96))
    # counter board and trim
    HARD.box('wood_top', (0, -0.60, 1.005), (2.62, 0.46, 0.05))
    HARD.box('wood_top', (0, -0.835, 1.02), (2.62, 0.025, 0.07))
    # shelves + brackets
    for z in (1.62, 2.07):
        HARD.box('wood_shelf', (0, 0.40, z), (2.3, 0.25, 0.03))
        for x in (-1.0, -0.35, 0.35, 1.0):
            HARD.box('wood_post', (x, 0.50, z - 0.07), (0.035, 0.04, 0.12)); HARD.box('wood_post', (x, 0.40, z - 0.03), (0.035, 0.2, 0.03))
    # roof boards, ridge, fascia, barge boards
    nb = 14; bw = 2.84 / nb; Ls = math.hypot(0.95, 0.65) + 0.02
    for sg in (-1, 1):
        Mx, u, nrm = roof_basis(sg)
        top_pt = Vector((0, 0, 2.8))
        rb = Bag()
        for i in range(nb):
            x = -1.42 + bw * (i + 0.5); thick = 0.05 + 0.003 * rnd.random()
            rb.box('wood_roof', (x, 0.0, -thick / 2), (bw - 0.004, Ls, thick))
        mid = Vector((0, sg * 0.475, 2.475))
        ob = rb.build('RoofBoards', M=None, loc=(0, 0, 0)); ob.location = mid + nrm * 0.0 + Vector((0, 0, 0)) - Vector((0, 0, 0)); ob.rotation_euler = Mx.to_euler()
        ob.location = Vector((0, sg * 0.475, 2.475)) + nrm * 0.0 - Vector((0, 0, 0.0))
        # underside beams (rafters)
        for x in (-1.3, -0.65, 0, 0.65, 1.3):
            HARD.box('wood_post', Vector((x, sg * 0.46, 2.43)) - nrm * 0.07 if False else Vector((x, sg * 0.46, 2.475)) - nrm * 0.08, (0.05, Ls - 0.1, 0.06), Mx)
        # eave fascia & barge boards
        HARD.box('wood_post', Vector((0, sg * 0.945, 2.15)) - nrm * 0.0 + Vector((0, 0, -0.05)), (2.88, 0.025, 0.14))
        for sx in (-1, 1):
            HARD.box('wood_post', Vector((sx * 1.42, sg * 0.475, 2.475)) - nrm * 0.06, (0.025, Ls, 0.12), Mx)
    # ridge cap
    HARD.box('wood_roof', (0, 0, 2.805), (2.9, 0.09, 0.07), rotx(math.radians(0)))
    HARD.box('wood_roof', (0, 0, 2.84), (2.9, 0.12, 0.025))
    # pole
    SOFT.lathe('wood_pole', [(0, 0), (0.05, 0), (0.048, 3.0), (0.052, 3.02), (0.03, 3.05), (0, 3.06)], (1.75, -0.75, 0), seg=12)
    SOFT.lathe('iron', [(0.0, 3.05), (0.07, 3.04), (0.07, 3.08), (0.0, 3.14)], (1.75, -0.75, 0), seg=12) if False else None
    # goods
    top = 1.03
    gift((-1.02, -0.58, top), (0.24, 0.24, 0.17), 'paper_red', 'ribbon_gold')
    gift((-0.72, -0.62, top), (0.17, 0.17, 0.14), 'paper_green', 'ribbon_white')
    gift((-0.52, -0.52, top), (0.12, 0.12, 0.10), 'paper_kraft', 'ribbon_red')
    gift((0.66, -0.60, top), (0.21, 0.19, 0.13), 'paper_blue', 'ribbon_white')
    gift((0.98, -0.57, top), (0.26, 0.20, 0.20), 'paper_white', 'ribbon_red')
    for i, (x, y, j, c) in enumerate([(-0.30, -0.60, 'jam_red', 'cloth_red'), (-0.18, -0.52, 'jam_purple', 'cloth_green'), (-0.06, -0.62, 'jam_red', 'cloth_green'),
                                      (-0.20, -0.72, 'jam_purple', 'cloth_red')]):
        jar((x, y, top), j, c)
    for (x, y, k) in [(0.15, -0.62, 'mug_red'), (0.29, -0.54, 'mug_green'), (0.42, -0.64, 'mug_white'), (0.14, -0.50, 'mug_white')]:
        mug((x, y, top), k)
    # shelf goods
    s1 = 1.635
    gift((-0.95, 0.40, s1), (0.22, 0.18, 0.16), 'paper_kraft', 'ribbon_red'); gift((-0.62, 0.38, s1), (0.14, 0.14, 0.12), 'paper_red', 'ribbon_white')
    for (x, y, j, c) in [(-0.25, 0.36, 'jam_red', 'cloth_red'), (-0.12, 0.42, 'jam_purple', 'cloth_green'), (0.02, 0.36, 'jam_red', 'cloth_green'), (0.16, 0.42, 'jam_purple', 'cloth_red')]:
        jar((x, y, s1), j, c)
    for (x, y, k) in [(0.45, 0.38, 'mug_green'), (0.60, 0.44, 'mug_red'), (0.76, 0.38, 'mug_white')]: mug((x, y, s1), k)
    gift((1.00, 0.40, s1), (0.2, 0.18, 0.18), 'paper_green', 'ribbon_gold')
    s2 = 2.085
    for (x, y, k) in [(-0.95, 0.40, 'mug_red'), (-0.80, 0.34, 'mug_white'), (-0.66, 0.42, 'mug_green'), (-0.50, 0.36, 'mug_red')]: mug((x, y, s2), k)
    gift((-0.15, 0.40, s2), (0.22, 0.20, 0.15), 'paper_blue', 'ribbon_gold'); gift((0.25, 0.38, s2), (0.16, 0.16, 0.18), 'paper_white', 'ribbon_red')
    for (x, y, j, c) in [(0.60, 0.40, 'jam_red', 'cloth_green'), (0.74, 0.36, 'jam_purple', 'cloth_red'), (0.88, 0.42, 'jam_red', 'cloth_red')]: jar((x, y, s2), j, c)
    # gingerbread hearts under the front eave
    for i, x in enumerate((-1.05, -0.55, -0.05, 0.50, 1.00)):
        heart((x, -0.88, 1.84 + 0.04 * ((i * 7) % 3) * 0.5), 0.10)

def build_eave_and_lights():
    # ---- bulb string along the front eave (three scallops) and on to the pole
    hooks = [Vector((-1.42, -1.01, 2.12)), Vector((-0.47, -1.01, 2.12)), Vector((0.47, -1.01, 2.12)), Vector((1.42, -1.01, 2.12))]
    for a, b in zip(hooks[:-1], hooks[1:]):
        path = catenary(a, b, 0.13, 30); SOFT.tube('wire', path, 0.0035, 5)
        for p in resample(path, 0.155)[1:-1]:
            g = 2 if p.x < 0 else 3; bulb(p, g, 0.03)
            if rl.random() < 0.34 and S >= 4: GROUPS[g].append((p + Vector((0, -0.04, -0.05)), 5.0))
    for h_ in hooks: SOFT.cyl('iron', h_ + Vector((0, 0.05, 0.03)), h_ + Vector((0, -0.01, -0.003)), 0.004, 5, False)
    # to the pole, then out of frame
    a = hooks[-1]; pole_a = Vector((1.75, -0.75, 2.93)); far = Vector((4.6, 0.6, 2.35))
    p1 = catenary(a, pole_a, 0.14, 26); p2 = catenary(pole_a, far, 0.34, 40)
    for pth in (p1, p2):
        SOFT.tube('wire', pth, 0.0035, 5)
        for p in resample(pth, 0.17)[1:-1]:
            bulb(p, 4, 0.03)
            if rl.random() < 0.3 and S >= 4: GROUPS[4].append((p + Vector((0, 0, -0.06)), 5.0))
    HARD.cyl('iron', pole_a + Vector((-0.02, 0, 0)), pole_a + Vector((0.06, 0.0, 0.0)), 0.006, 5)
    # ---- garlands
    gtop = [Vector((-1.2, -0.62, 2.28)), Vector((-0.4, -0.62, 2.28)), Vector((0.4, -0.62, 2.28)), Vector((1.2, -0.62, 2.28))]
    for a, b in zip(gtop[:-1], gtop[1:]):
        fir_garland(catenary(a, b, 0.14, 24), 3, 0.055, 0.13, 0.55, True, True)
    eh = [Vector((-1.40, -0.965, 2.10)), Vector((-0.70, -0.965, 2.10)), Vector((0.0, -0.965, 2.10)), Vector((0.70, -0.965, 2.10)), Vector((1.40, -0.965, 2.10))]
    for a, b in zip(eh[:-1], eh[1:]):
        fir_garland(catenary(a, b, 0.09, 22), 3, 0.05, 0.12, 0.6, True, True)
    for sx in (-1, 1):   # helix round the front posts
        pts = [Vector((sx * 1.2 + 0.075 * math.cos(t * 4 * math.pi), -0.55 + 0.075 * math.sin(t * 4 * math.pi) - 0.0, 1.15 + 1.1 * t)) for t in [i / 40 for i in range(41)]]
        fir_garland(pts, 3, 0.04, 0.1, 0.5, True, True)
    # ---- fairy swag under the counter edge
    sw = [Vector((-1.25, -0.84, 0.985)), Vector((-0.42, -0.84, 0.985)), Vector((0.42, -0.84, 0.985)), Vector((1.25, -0.84, 0.985))]
    for a, b in zip(sw[:-1], sw[1:]):
        path = catenary(a, b, 0.07, 24); SOFT.tube('wire', path, 0.0025, 4)
        for p in resample(path, 0.075)[1:-1]: fairy(p, 5, 0.0075)
        if S >= 4: GROUPS[5].append(((a + b) / 2 + Vector((0, -0.05, -0.09)), 3.0))
    # ---- lanterns
    for (x, y, zt) in [(-0.62, -0.18, 2.34), (0.02, -0.30, 2.36), (0.66, -0.10, 2.32)]:
        c = Vector((x, y, zt)); SOFT.cyl('iron', Vector((x, y, 2.55)), c, 0.002, 4, False)
        H = 0.20; w = 0.055
        HARD.box('iron', c + Vector((0, 0, -0.01)), (w * 2.2, w * 2.2, 0.02)); SOFT.cone('iron', c + Vector((0, 0, 0)), w * 1.5, 0.06, 4, rotz(math.pi / 4))
        HARD.box('iron', c + Vector((0, 0, -H - 0.01)), (w * 2.3, w * 2.3, 0.02))
        for sx in (-1, 1):
            for sy in (-1, 1): HARD.box('iron', c + Vector((sx * w, sy * w, -H / 2 - 0.01)), (0.008, 0.008, H))
        HARD.box('lantern_glass', c + Vector((0, 0, -H / 2 - 0.01)), (w * 2 - 0.004, w * 2 - 0.004, H - 0.02))
        SOFT.sphere('flame_g5', c + Vector((0, 0, -H * 0.72)), 0.016, 8, 5, (0.8, 0.8, 1.7))
        HARD.box('wax' if False else 'icing', c + Vector((0, 0, -H + 0.02)), (0.03, 0.03, 0.05))
        if S >= 4: GROUPS[5].append((c + Vector((0, 0, -H * 0.7)), 14.0))
    if S >= 4: GROUPS[5].append((Vector((0.0, 0.0, 2.45)), 0.0))   # marker: interior area light
    # ---- little fir tree in a planter
    tc = Vector((-1.8, -1.0, 0.0))
    HARD.box('planter', tc + Vector((0, 0, 0.19)), (0.52, 0.52, 0.34)); HARD.box('soil', tc + Vector((0, 0, 0.345)), (0.46, 0.46, 0.03))
    for sx in (-1, 1):
        for sy in (-1, 1): HARD.box('wood_post', tc + Vector((sx * 0.26, sy * 0.26, 0.19)), (0.05, 0.05, 0.36))
    fir_tree(SOFT, None, tc + Vector((0, 0, 0.33)), 1.55, 0.50, 7, 3)
    # fairy lights spiralling up the little tree
    for i in range(70):
        t = i / 69; ang = t * 14; rr = 0.5 * (1 - t) * 0.92 + 0.03; z = 0.45 + 1.35 * t
        fairy(tc + Vector((math.cos(ang) * rr, math.sin(ang) * rr, z)), 1, 0.0085)
    for i in range(70 - 1):
        pass
    for i, (t, k) in enumerate([(0.2, 'bauble_red'), (0.34, 'bauble_gold'), (0.5, 'bauble_red'), (0.62, 'bauble_gold'), (0.28, 'bauble_gold'), (0.72, 'bauble_red')]):
        ang = 1.7 * i + 0.5; rr = 0.5 * (1 - t) * 0.8 + 0.03
        SOFT.sphere(k, tc + Vector((math.cos(ang) * rr, math.sin(ang) * rr, 0.45 + 1.35 * t)), 0.03, 10, 6)
    SOFT.sphere('bauble_gold', tc + Vector((0, 0, 1.92)), 0.03, 8, 5)
    if S >= 4: GROUPS[1].append((tc + Vector((0, -0.2, 1.0)), 5.0)); GROUPS[1].append((tc + Vector((0.1, 0.1, 1.6)), 3.0))
    # ---- fence with a string of small lights
    p0 = Vector((*FENCE_A, 0)); p1 = Vector((*FENCE_B, 0)); d = p1 - p0; L = d.length; d.normalize(); ang = math.atan2(d.y, d.x)
    nfp = max(3, int(L / 0.75) + 1); posts = [p0 + d * (L * i / (nfp - 1)) for i in range(nfp)]
    FENCE = Bag()
    for p in posts:
        FENCE.box('paint_white', (p.x, p.y, 0.45), (0.08, 0.08, 0.9)); FENCE.lathe('paint_white', [(0, 0.93), (0.055, 0.9), (0.058, 0.9 - 0.0), (0.0, 0.9)], p, seg=4, rot0=math.pi / 4) if False else None
        FENCE.box('paint_white', (p.x, p.y, 0.92), (0.095, 0.095, 0.03))
        FENCE.box('paint_white', (p.x, p.y, 0.945), (0.07, 0.07, 0.03), rotz(0.0))
    for a, b in zip(posts[:-1], posts[1:]):
        c = (a + b) / 2; Lb = (b - a).length
        for z in (0.40, 0.72): FENCE.box('paint_white', (c.x, c.y, z), (Lb, 0.05, 0.05), rotz(ang))
    FENCE.build('Fence', bevel=0.004)
    for a, b in zip(posts[:-1], posts[1:]):
        aa = a + Vector((0, 0, 0.99)); bb = b + Vector((0, 0, 0.99))
        path = catenary(aa, bb, 0.11, 20); SOFT.tube('wire', path, 0.0022, 4)
        for p in resample(path, 0.12)[1:-1]: fairy(p, 0, 0.011)
        if S >= 4: GROUPS[0].append(((aa + bb) / 2 + Vector((0, 0, -0.12)), 2.5))
    return posts, ang

def build_snow_details(posts, fang):
    # roof snow slabs with rounded edges
    for sg in (-1, 1):
        Mx, u, nrm = roof_basis(sg); b = bmesh.new()
        bmesh.ops.create_cube(b, size=1.0)
        bmesh.ops.subdivide_edges(b, edges=b.edges[:], cuts=26, use_grid_fill=True)
        W, Ln, T = 2.80, math.hypot(0.95, 0.65) + 0.02 + 0.04, 0.05
        for v in b.verts:
            x = v.co.x * W; yy = v.co.y * Ln; zz = v.co.z * T
            if v.co.z > 0:
                zz += 0.012 * noise.noise(Vector((x * 2.1 + sg * 7, yy * 2.1, 3.3))) + 0.006 * noise.noise(Vector((x * 7, yy * 7, 1.1)))
                lipf = max(0.0, (yy - Ln * 0.38) / (Ln * 0.12)); zz += 0.012 * min(1.0, lipf)  # thicker rounded lip toward the eave edge
            v.co = Vector((x, yy, zz))
        me = bpy.data.meshes.new('RoofSnow'); b.to_mesh(me); b.free()
        for p in me.polygons: p.use_smooth = True
        me.materials.append(M_('snow'))
        ob = bpy.data.objects.new('RoofSnow', me)
        # +y of local points down-slope (u)
        ob.rotation_euler = Mx.to_euler()
        ob.location = Vector((0, sg * 0.475 + sg * 0.012, 2.475)) + nrm * (T / 2 + 0.003) + u * 0.0
        bv = ob.modifiers.new('Round', 'BEVEL'); bv.width = 0.018; bv.segments = 4; bv.limit_method = 'ANGLE'; bv.angle_limit = math.radians(40)
        COL.objects.link(ob)
    # ridge cap snow
    snow_run((-1.4, 0, 2.87), (1.4, 0, 2.87), 0.09, 0.05, 0.3)
    # counter edge dusting
    snow_run((-1.28, -0.80, 1.045), (1.28, -0.80, 1.045), 0.035, 0.012, 0.15)
    # pole cap
    snow_blob((1.75, -0.75, 3.06), (0.085, 0.085, 0.05), None, 0.15)
    # fence rails + post caps
    for a, b in zip(posts[:-1], posts[1:]):
        snow_run(a + Vector((0, 0, 0.745)), b + Vector((0, 0, 0.745)), 0.035, 0.02, 0.12)
        snow_run(a + Vector((0, 0, 0.425)), b + Vector((0, 0, 0.425)), 0.032, 0.012, 0.14)
    for p in posts: snow_blob(p + Vector((0, 0, 0.962)), (0.065, 0.065, 0.035), None, 0.15)
    # tree
    tc = Vector((-1.8, -1.0, 0.33)); R = 0.50; ht = 1.55
    for i in range(7):
        t = i / 6; z0 = ht * (0.12 + 0.78 * t * 0.9); Ri = R * (1.0 - 0.9 * t) + 0.04; hi = ht * 0.32 * (1.0 - 0.45 * t) + 0.12
        for q in range(5):
            a = rnd.uniform(0, 6.28); dd = Ri * rnd.uniform(0.35, 0.8)
            snow_blob(tc + Vector((math.cos(a) * dd, math.sin(a) * dd, z0 + hi * (0.58 - 0.5 * dd / max(Ri, 0.05)))), (Ri * 0.24, Ri * 0.2, 0.035), None, 0.3)
    snow_blob(tc + Vector((0, 0, 1.55 * 0.97)), (0.05, 0.05, 0.04), None, 0.2)
    # icicles under the front eave
    ic = Bag()
    for i in range(22):
        x = -1.36 + 2.72 * (i + rnd.random() * 0.7) / 22; L_ = rnd.uniform(0.05, 0.19)
        ic.lathe('ice', [(0, -L_), (0.004, -L_ * 0.6), (0.011 * rnd.uniform(0.8, 1.3), -L_ * 0.12), (0.014, 0.0), (0, 0.0)], (x, -0.935, 2.115), seg=7)
    ic.build('Icicles', smooth=True)
    # garland dusting is done inside fir_garland (snow=True)

# ---------------------------------------------------------------- site: ground, snow, forest
def build_ground():
    # terrain
    b = bmesh.new(); xs = [(-70 + i * 2.0) for i in range(71)]; ys = [(-34 + j * 2.0) for j in range(63)]
    grid = {}
    for j, y in enumerate(ys):
        for i, x in enumerate(xs): grid[(i, j)] = b.verts.new((x, y, terrain_z(x, y)))
    b.verts.ensure_lookup_table()
    me = bpy.data.meshes.new('Terrain')
    faces = []
    inside = lambda x, y: -4.9 <= x <= 4.9 and -4.5 <= y <= 3.0
    # finer inner patch handled separately: coarse terrain everywhere, dark under-plane
    for j in range(len(ys) - 1):
        for i in range(len(xs) - 1):
            faces.append((grid[(i, j)], grid[(i + 1, j)], grid[(i + 1, j + 1)], grid[(i, j + 1)]))
    for f in faces: b.faces.new(f)
    b.to_mesh(me); b.free()
    far = 'snow' if S >= 5 else 'earth_far'
    me.materials.append(M_(far))
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new('Terrain', me); COL.objects.link(ob)
    # joint / mud plane just under the cobbles (earth), only where cobbles lie
    gp = Bag(); gp.box('earth', (0, -0.55, -0.026), (9.0, 6.2, 0.06)); gp.build('CobbleBed')
    # cobbles
    cb = Bag(); r = random.Random(77)
    y = -3.15; row = 0
    while y < 2.3:
        x = -4.0 + (0.061 if row % 2 else 0.0)
        while x < 4.0:
            a = r.uniform(0.050, 0.066); bb = r.uniform(0.046, 0.062); h = r.uniform(0.040, 0.062)
            cx = x + r.uniform(-0.01, 0.01); cy = y + r.uniform(-0.01, 0.01)
            prof = [(0.0, -0.3), (1.0, -0.3), (1.0, 0.22), (0.93, 0.62), (0.7, 0.9), (0.38, 1.0), (0.0, 1.0)]
            cb.lathe('cobble', [(p[0], p[1] * 1.0) for p in prof], (cx, cy, 0.0), rotz(r.uniform(0, 6.28)), seg=9, scale=(a, bb, h), jitter=0.07)
            x += 0.122
        y += 0.112; row += 1
    cb.build('Cobbles', smooth=True)
    if S >= 5:
        # thin snow sheet clearly above the stones (stones top out at ~0.07)
        nx, ny = 150, 100; x0, x1, y0, y1 = -6.0, 6.0, -4.6, 3.6
        bm = bmesh.new(); vg = {}
        for j in range(ny + 1):
            for i in range(nx + 1):
                x = x0 + (x1 - x0) * i / nx; yv = y0 + (y1 - y0) * j / ny
                ex = max(0.0, abs(x) - 4.3) / 1.5; ey = max(0.0, max(-3.55 - yv, yv - 2.45)) / 1.0
                fall = 1.0 - min(1.0, max(ex, ey)); fall = fall * fall * (3 - 2 * fall)
                z = (0.092 + 0.010 * noise.noise(Vector((x * 1.7, yv * 1.7, 0.5))) + 0.004 * noise.noise(Vector((x * 6, yv * 6, 2.0)))) * fall + 0.002
                vg[(i, j)] = bm.verts.new((x, yv, z))
        for j in range(ny):
            for i in range(nx):
                bm.faces.new((vg[(i, j)], vg[(i + 1, j)], vg[(i + 1, j + 1)], vg[(i, j + 1)]))
        me2 = bpy.data.meshes.new('SnowSheet'); bm.to_mesh(me2); bm.free()
        me2.materials.append(M_('snow_sheet'))
        for p in me2.polygons: p.use_smooth = True
        COL.objects.link(bpy.data.objects.new('SnowSheet', me2))

def build_forest():
    variants = []
    for vi in range(4):
        bg = Bag(); fs = ForestSnow()
        fir_tree(bg, fs, (0, 0, 0), 6.0 + vi * 0.3, 1.45 + 0.1 * vi, 8 + vi % 2, 100 + vi, S >= 5)
        if S >= 5:
            for k, (kind, (v, f)) in enumerate(fs.b.d.items()): bg._add(kind, v, f)
        o = bg.build(f'TreeVariant{vi}', smooth=True)
        o.hide_render = True; o.hide_viewport = True; variants.append(o)
    r = random.Random(41); f3 = Vector((CAM_F.x, CAM_F.y, 0)).normalized(); r3 = Vector((CAM_R.x, CAM_R.y, 0)).normalized()
    D = 7.5; n_inst = 0; col = bpy.data.collections.new('Forest'); scene.collection.children.link(col)
    while D < 41:
        n = int(2 * 0.72 * D / 2.0) + 1
        for i in range(n):
            u = (i / max(1, n - 1) * 2 - 1) * 0.72 * D + r.uniform(-0.7, 0.7); dd = D + r.uniform(-0.5, 0.5)
            p = Vector((CAM_POS.x, CAM_POS.y)) + Vector((f3.x, f3.y)) * dd + Vector((r3.x, r3.y)) * u
            z = terrain_z(p.x, p.y); top = 1.55 + FOREST_K * dd - r.uniform(0.0, 3.4); h = max(2.4, top - z)
            if abs(p.x) < 1.9 and -1.6 < p.y < 1.0: continue
            v = variants[r.randrange(4)]; ob = bpy.data.objects.new(f'Tree{n_inst}', v.data)
            s = h / 6.3; ob.location = (p.x, p.y, z - 0.1); ob.rotation_euler = (0, 0, r.uniform(0, 6.28)); ob.scale = (s * r.uniform(0.75, 1.0), s * r.uniform(0.75, 1.0), s)
            col.objects.link(ob); n_inst += 1
        D += 1.45
    return n_inst

def build_flakes():
    r = random.Random(909); bag = Bag(); n = 0
    def add(c, rad, seg, ring): bag.sphere('flake', c, rad, seg, ring)
    for i in range(3800):
        t = r.random(); d = 1.3 + 22.0 * t * t
        u = r.uniform(-1.12, 1.12) * 0.6 * d; vv = r.uniform(-1.1, 1.1) * 1.067 * d
        c = CAM_POS + CAM_F * d + CAM_R * u + CAM_U * vv
        if c.z < 0.12: continue
        rad = (0.0035 + 0.0035 * r.random()) * (1.0 + 0.5 * max(0.0, 1.0 - d / 6.0)) * (1.0 + d * 0.035)
        add(c, rad, 6, 4); n += 1
    for i in range(70):    # big, soft flakes near the lens
        d = r.uniform(0.7, 2.6); u = r.uniform(-1.0, 1.0) * 0.6 * d; vv = r.uniform(-1.0, 1.0) * 1.067 * d
        c = CAM_POS + CAM_F * d + CAM_R * u + CAM_U * vv
        if c.z < 0.2: continue
        add(c, r.uniform(0.008, 0.022), 8, 5); n += 1
    bag.build('Snowfall', smooth=True)
    return n

def _haze():
    m, nt, out = newmat('Haze')
    vs = nd(nt, 'ShaderNodeVolumeScatter', Color=(0.70, 0.78, 1.0, 1), Density=0.006, Anisotropy=0.25)
    lk(nt, vs, out.inputs['Volume']); return m

def add_volume():
    """A very thin haze (density 0.006 /m) in a big closed box around the whole scene, so ray marching stays bounded."""
    b = Bag(); b.box('haze', (0, 25, 18), (170, 150, 60)); ob = b.build('Haze')
    ob.visible_shadow = False
    return ob

def lights_and_world():
    if S in (1, 2, 3):   # soft overcast: no sun
        nt, out = world_sky((0.62, 0.66, 0.72), (0.72, 0.75, 0.80), 1.15)
        return
    # blue hour: deep blue sky that still gives a cool fill
    nt, out = world_sky((0.014, 0.04, 0.14), (0.20, 0.33, 0.58), 1.0)
    for ob in list(COL.objects): pass
    # a very soft cool sky fill from above on top of the world light
    fill = bpy.data.lights.new('SkyFill', 'AREA'); fill.shape = 'DISK'; fill.size = 30.0; fill.energy = 1400.0; fill.color = (0.35, 0.5, 1.0)
    fo = bpy.data.objects.new('SkyFill', fill); fo.location = (-4, -7, 16); fo.rotation_euler = (math.radians(15), 0, math.radians(-30)); COL.objects.link(fo)
    for g in range(6):
        if g >= LIT: continue
        for (p, e) in GROUPS[g]:
            if g == 5 and e == 0.0:
                al = bpy.data.lights.new('InsideWarm', 'AREA'); al.shape = 'RECTANGLE'; al.size = 2.0; al.size_y = 0.7; al.energy = 55.0; al.color = (1.0, 0.55, 0.2)
                ao = bpy.data.objects.new('InsideWarm', al); ao.location = (0, 0.05, 2.55); COL.objects.link(ao); continue
            l = bpy.data.lights.new(f'L{g}', 'POINT'); l.energy = e * (1.0 if g != 5 else 1.0); l.color = (1.0, 0.50, 0.17); l.shadow_soft_size = 0.04
            lo = bpy.data.objects.new(f'L{g}', l); lo.location = p; COL.objects.link(lo)

def finalize_render():
    sc = scene; sc.render.engine = 'CYCLES'; cy = sc.cycles
    sc.render.resolution_x = 1080; sc.render.resolution_y = 1920; sc.render.resolution_percentage = max(1, A.pct)
    cy.samples = A.samples; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.01; cy.adaptive_min_samples = 16
    cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    cy.max_bounces = 10; cy.diffuse_bounces = 4; cy.glossy_bounces = 4; cy.transmission_bounces = 8; cy.volume_bounces = 2
    cy.caustics_reflective = False; cy.caustics_refractive = False; cy.sample_clamp_indirect = 8.0
    cy.volume_step_rate = 1.0; cy.volume_max_steps = 256
    cy.device = 'CPU'
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        for t in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
            try:
                pr.compute_device_type = t; pr.get_devices()
                devs = [d for d in pr.devices if d.type != 'CPU']
                if devs:
                    for d in pr.devices: d.use = d.type != 'CPU'
                    cy.device = 'GPU'; break
            except Exception: pass
    except Exception: pass
    sc.view_settings.view_transform = 'Standard' if S == 0 else 'AgX'
    sc.view_settings.look = 'None'; sc.view_settings.exposure = 0.0
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_depth = '8'
    sc.render.filepath = A.out

def camera():
    cd = bpy.data.cameras.new('Cam'); cd.lens = 30; cd.sensor_width = 36; cd.sensor_fit = 'HORIZONTAL'; cd.clip_start = 0.05; cd.clip_end = 400
    co = bpy.data.objects.new('Cam', cd); co.location = CAM_POS; co.rotation_euler = (CAM_TGT - CAM_POS).to_track_quat('-Z', 'Y').to_euler()
    COL.objects.link(co); scene.camera = co
    if S >= 7:
        cd.dof.use_dof = True; cd.dof.focus_distance = (FOCUS_PT - CAM_POS).length; cd.dof.aperture_fstop = 0.8; cd.dof.aperture_blades = 0
    return co

def compositor():
    scene.render.compositor_device = 'CPU'
    ng = bpy.data.node_groups.new('Comp', 'CompositorNodeTree'); scene.compositing_node_group = ng
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    rl = ng.nodes.new('CompositorNodeRLayers'); go = ng.nodes.new('NodeGroupOutput')
    gl = ng.nodes.new('CompositorNodeGlare')
    for k, v in (('Type', 'Bloom'), ('Quality', 'High'), ('Threshold', 0.8), ('Strength', 0.55), ('Size', 0.55), ('Saturation', 1.0), ('Smoothness', 0.4)):
        try: gl.inputs[k].default_value = v
        except Exception as e: print('glare', k, e)
    gl2 = ng.nodes.new('CompositorNodeGlare')
    for k, v in (('Type', 'Fog Glow'), ('Quality', 'High'), ('Threshold', 1.2), ('Strength', 0.35), ('Size', 7)):
        try: gl2.inputs[k].default_value = v
        except Exception as e: print('glare2', k, e)
    cb = ng.nodes.new('CompositorNodeColorBalance')
    try:
        cb.inputs['Type'].default_value = 'Lift/Gamma/Gain'
    except Exception: pass
    try:
        cb.inputs[4].default_value = (0.97, 0.99, 1.04, 1); cb.inputs[6].default_value = (1.0, 1.0, 1.02, 1); cb.inputs[8].default_value = (1.04, 1.0, 0.96, 1)
    except Exception as e: print('cb', e)
    cu = ng.nodes.new('CompositorNodeBrightContrast')
    try: cu.inputs['Brightness'].default_value = 0.0; cu.inputs['Contrast'].default_value = 0.12
    except Exception as e: print('bc', e)
    ng.links.new(rl.outputs['Image'], gl.inputs['Image']); ng.links.new(gl.outputs[0], gl2.inputs['Image'])
    ng.links.new(gl2.outputs[0], cb.inputs['Image']); ng.links.new(cb.outputs[0], cu.inputs['Image']); ng.links.new(cu.outputs[0], go.inputs[0])

# ================================================================= main
t0 = time.time()
camera()
if S == 0:
    build_toy()
else:
    build_stall()
    posts, fang = build_eave_and_lights()
    if S >= 5: build_snow_details(posts, fang)
    build_ground()
    nt_ = build_forest()
    HARD.build('Stall', bevel=0.003); SOFT.build('StallSoft', smooth=True)
    if S >= 5:
        # fir tree + other soft snow (blobs) into one object
        SNOWSOFT.build('SnowBlobs', smooth=True)
    if S >= 6:
        nf = build_flakes()
    lights_and_world()
    if S >= 6: add_volume()
finalize_render()
if S >= 7: compositor()
print(f'[stall] stage {S}: built in {time.time() - t0:.1f}s, objects {len(bpy.data.objects)}', flush=True)
t1 = time.time()
bpy.ops.render.render(write_still=True)
print(f'[stall] stage {S}: render {time.time() - t1:.1f}s -> {A.out}', flush=True)
