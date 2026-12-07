"""Kavini Villa (Madurai) - pool courtyard at blue hour, built entirely from this script.

    blender -b -P villa.py -- --stage N --out stage-N.png [--samples S] [--pct P] [--lit K]
    (or, with the bpy module:  python villa.py --stage N --out stage-N.png ...)

Stages: 0 toy | 1 clay | 2 flat colour | 3 materials | 4 dusk light | 5 water detail + wet sheen | 6 leaves, ripples, air glow
        7 depth of field + glare + grade.
No external files are read: every mesh, material, light, the world and the compositor are made here.
Light groups for --lit K, in order: boundary wall, palm uplights, deck downlights, brick niches, waterfall strip, interiors.
"""
import bpy, bmesh, math, random, sys, time, argparse
from mathutils import Vector, Matrix, noise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('--stage', type=int, default=7)
ap.add_argument('--out', default='stage.png')
ap.add_argument('--samples', type=int, default=256)
ap.add_argument('--pct', type=int, default=100)
ap.add_argument('--lit', type=int, default=6, help='light groups on, in order (0..6)')
A = ap.parse_args(argv)
S = A.stage
LIT = max(0, min(6, A.lit))

SEED = 7310
random.seed(SEED); noise.seed_set(SEED)
rnd = random.Random(SEED)   # only used by Bag.lathe jitter (never in stage-dependent code)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
COL = bpy.data.collections.new('Villa'); scene.collection.children.link(COL)

# ---------------------------------------------------------------- locked camera
CAM_POS = Vector((0.3, -0.55, 1.55)); CAM_TGT = Vector((0.0, 11.0, 0.95))
CAM_LENS = 26.0
FOCUS_PT = Vector((0.0, 10.6, 0.95))      # the lounge chairs in front of the niche wall

# ---------------------------------------------------------------- layout constants (metres)
POOL = (-2.4, 1.2, 2.4, 8.8)       # inner water rectangle x0, y0, x1, y1
WATER_Z = -0.10; POOL_FLOOR = -1.4; COPING = 0.40; COPING_Z = 0.045
DECK = (-3.2, 9.0, 3.2, 12.2); DECK_Z = 0.50
BRICK = (-3.6, 12.2, 3.6, 12.6); BRICK_TOP = 3.60
NICHES = [-2.25, -0.75, 0.75, 2.25]; NICHE_W = 0.30; NICHE_Z = (1.05, 2.65); NICHE_D = 0.17
BOUND_X = -6.5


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

def mix_shader(nt, fac, a, b):
    m = nt.nodes.new('ShaderNodeMixShader')
    if isinstance(fac, (int, float)): m.inputs[0].default_value = fac
    else: lk(nt, fac, m.inputs[0])
    lk(nt, a, m.inputs[1]); lk(nt, b, m.inputs[2]); return m

def _simple(name, c, rough=0.5, metal=0.0, **kw):
    m, nt, out = newmat(name); b = principled(nt, Base_Color=(*c, 1), Roughness=rough, Metallic=metal, **kw)
    lk(nt, b, out.inputs['Surface']); return m


# ---------------------------------------------------------------- villa materials
MATS = {}
CLAY = None

def planar_vec(nt, scale=1.0):
    """Object-space coordinates projected onto the face: (x, z) on faces looking along Y, (y, z) on faces looking along X,
    (x, y) on top faces. Lets a 2D pattern (bricks, tiles) run correctly on every side of a box without UVs."""
    tc = nt.nodes.new('ShaderNodeTexCoord'); g = nt.nodes.new('ShaderNodeNewGeometry')
    sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, tc.outputs['Object'], sp.inputs[0])
    nn = nd(nt, 'ShaderNodeVectorTransform', {'vector_type': 'NORMAL', 'convert_from': 'WORLD', 'convert_to': 'OBJECT'})
    lk(nt, g.outputs['Normal'], nn.inputs[0])
    ns = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, nn, ns.inputs[0])
    vy = nd(nt, 'ShaderNodeCombineXYZ'); lk(nt, sp.outputs['X'], vy.inputs[0]); lk(nt, sp.outputs['Z'], vy.inputs[1])
    vx = nd(nt, 'ShaderNodeCombineXYZ'); lk(nt, sp.outputs['Y'], vx.inputs[0]); lk(nt, sp.outputs['Z'], vx.inputs[1])
    vz = nd(nt, 'ShaderNodeCombineXYZ'); lk(nt, sp.outputs['X'], vz.inputs[0]); lk(nt, sp.outputs['Y'], vz.inputs[1])
    ax = math_(nt, 'GREATER_THAN', math_(nt, 'ABSOLUTE', ns.outputs['X']), 0.6)
    az = math_(nt, 'GREATER_THAN', math_(nt, 'ABSOLUTE', ns.outputs['Z']), 0.6)
    m1 = nt.nodes.new('ShaderNodeMix'); m1.data_type = 'VECTOR'; lk(nt, ax, m1.inputs[0]); lk(nt, vy, m1.inputs[4]); lk(nt, vx, m1.inputs[5])
    m2 = nt.nodes.new('ShaderNodeMix'); m2.data_type = 'VECTOR'; lk(nt, az, m2.inputs[0]); lk(nt, m1.outputs[1], m2.inputs[4]); lk(nt, vz, m2.inputs[5])
    if scale != 1.0:
        sc = nd(nt, 'ShaderNodeVectorMath', {'operation': 'SCALE'}); lk(nt, m2.outputs[1], sc.inputs[0]); sc.inputs['Scale'].default_value = scale
        return sc.outputs[0]
    return m2.outputs[1]

def wet_mask(nt):
    """1 on stone right beside the pool water, fading out over ~0.8 m (only used from stage 5)."""
    pos = nt.nodes.new('ShaderNodeNewGeometry').outputs['Position']
    sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, pos, sp.inputs[0])
    cx, cy = (POOL[0] + POOL[2]) / 2, (POOL[1] + POOL[3]) / 2; hx, hy = (POOL[2] - POOL[0]) / 2, (POOL[3] - POOL[1]) / 2
    dx = math_(nt, 'SUBTRACT', math_(nt, 'ABSOLUTE', math_(nt, 'SUBTRACT', sp.outputs['X'], cx)), hx)
    dy = math_(nt, 'SUBTRACT', math_(nt, 'ABSOLUTE', math_(nt, 'SUBTRACT', sp.outputs['Y'], cy)), hy)
    d = math_(nt, 'MAXIMUM', dx, dy)
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0); lk(nt, tcoord(nt, 'Object', (3, 3, 3)), n.inputs['Vector'])
    d = math_(nt, 'ADD', d, math_(nt, 'MULTIPLY', math_(nt, 'SUBTRACT', n.outputs['Fac'], 0.5), 0.5))
    mr = nd(nt, 'ShaderNodeMapRange', {'clamp': True}); lk(nt, d, mr.inputs['Value'])
    mr.inputs['From Min'].default_value = 0.85; mr.inputs['From Max'].default_value = 0.0
    return mr.outputs[0]

def _plaster(name='Plaster', base=(0.80, 0.78, 0.72)):
    m, nt, out = newmat(name)
    n1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0, Roughness=0.6); lk(nt, tcoord(nt, 'Object', (1.6, 1.6, 1.6)), n1.inputs['Vector'])
    n2 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=3.0); lk(nt, tcoord(nt, 'Object', (140, 140, 140)), n2.inputs['Vector'])
    c = ramp(nt, n1.outputs['Fac'], [(0.3, (*[v * 0.9 for v in base], 1)), (0.7, (*base, 1))]).outputs[0]
    pos = nt.nodes.new('ShaderNodeNewGeometry').outputs['Position']; sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, pos, sp.inputs[0])
    gr = nd(nt, 'ShaderNodeMapRange', {'clamp': True}); lk(nt, sp.outputs['Z'], gr.inputs['Value'])
    gr.inputs['From Min'].default_value = 0.0; gr.inputs['From Max'].default_value = 0.6; gr.inputs['To Min'].default_value = 0.78
    c = mix(nt, 1.0, c, nd(nt, 'ShaderNodeCombineXYZ').outputs[0], 'MIX') if False else c
    gc = nd(nt, 'ShaderNodeCombineColor'); [lk(nt, gr.outputs[0], gc.inputs[i]) for i in range(3)]
    c = mix(nt, 1.0, c, gc.outputs[0], 'MULTIPLY')
    b = principled(nt, Roughness=0.88, Specular_IOR_Level=0.35); lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.22, Distance=0.004); lk(nt, n2.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _brick():
    m, nt, out = newmat('Brick')
    v = planar_vec(nt)
    br = nd(nt, 'ShaderNodeTexBrick', {'offset': 0.5, 'squash': 1.0}, Scale=1.0, Mortar_Size=0.010, Mortar_Smooth=0.15, Bias=0.0,
            Brick_Width=0.23, Row_Height=0.075)
    br.inputs['Color1'].default_value = (0.42, 0.13, 0.06, 1); br.inputs['Color2'].default_value = (0.58, 0.22, 0.10, 1)
    br.inputs['Mortar'].default_value = (0.55, 0.50, 0.44, 1)
    lk(nt, v, br.inputs['Vector'])
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0); lk(nt, tcoord(nt, 'Object', (18, 18, 18)), n.inputs['Vector'])
    n2 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=3.0); lk(nt, tcoord(nt, 'Object', (90, 90, 90)), n2.inputs['Vector'])
    c = mix(nt, 0.35, br.outputs['Color'], ramp(nt, n.outputs['Fac'], [(0.3, (0.55, 0.55, 0.55, 1)), (0.7, (1.15, 1.1, 1.05, 1))]).outputs[0], 'MULTIPLY')
    b = principled(nt, Roughness=0.85, Specular_IOR_Level=0.3); lk(nt, c, b.inputs['Base Color'])
    h = math_(nt, 'ADD', math_(nt, 'MULTIPLY', math_(nt, 'SUBTRACT', 1.0, br.outputs['Fac']), 1.0), math_(nt, 'MULTIPLY', n2.outputs['Fac'], 0.25))
    bp = nd(nt, 'ShaderNodeBump', Strength=0.8, Distance=0.006); lk(nt, h, bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _roof_tile():
    """Mangalore-style clay tiles laid in rows; roof faces are separate objects whose local x runs along the eave
    and local y runs up the slope, so the pattern follows every face."""
    m, nt, out = newmat('RoofTile')
    tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, tc.outputs['Object'], sp.inputs[0])
    u = math_(nt, 'DIVIDE', sp.outputs['X'], 0.26); v = math_(nt, 'DIVIDE', sp.outputs['Y'], 0.34)
    fu = math_(nt, 'FRACT', u); fv = math_(nt, 'FRACT', v)
    cell = nd(nt, 'ShaderNodeCombineXYZ'); lk(nt, math_(nt, 'FLOOR', u), cell.inputs[0]); lk(nt, math_(nt, 'FLOOR', v), cell.inputs[1])
    wn = nd(nt, 'ShaderNodeTexWhiteNoise', {'noise_dimensions': '3D'}); lk(nt, cell, wn.inputs['Vector'])
    barrel = math_(nt, 'POWER', math_(nt, 'ABSOLUTE', math_(nt, 'SINE', math_(nt, 'MULTIPLY', fu, 2 * math.pi))), 0.6)
    lip = math_(nt, 'POWER', fv, 1.6)
    h = math_(nt, 'ADD', math_(nt, 'MULTIPLY', barrel, 0.45), math_(nt, 'MULTIPLY', lip, 0.8))
    col = ramp(nt, wn.outputs['Value'], [(0.0, (0.36, 0.10, 0.045, 1)), (0.5, (0.50, 0.16, 0.07, 1)), (1.0, (0.62, 0.24, 0.11, 1))]).outputs[0]
    shade = nd(nt, 'ShaderNodeMapRange', {'clamp': True}); lk(nt, fv, shade.inputs['Value'])
    shade.inputs['From Min'].default_value = 0.0; shade.inputs['From Max'].default_value = 0.25; shade.inputs['To Min'].default_value = 0.45
    sc = nd(nt, 'ShaderNodeCombineColor'); [lk(nt, shade.outputs[0], sc.inputs[i]) for i in range(3)]
    col = mix(nt, 1.0, col, sc.outputs[0], 'MULTIPLY')
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0); lk(nt, tcoord(nt, 'Object', (2.0, 2.0, 2.0)), n.inputs['Vector'])
    col = mix(nt, math_(nt, 'MULTIPLY', ramp(nt, n.outputs['Fac'], [(0.45, (0, 0, 0, 1)), (0.75, (1, 1, 1, 1))]).outputs[0], 0.5), col, (0.16, 0.12, 0.08, 1), 'MIX')
    b = principled(nt, Roughness=0.62, Specular_IOR_Level=0.45); lk(nt, col, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=1.0, Distance=0.025); lk(nt, h, bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _stone(name, c1, c2, slab=None, rough=0.7, wet=True):
    m, nt, out = newmat(name)
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=8.0, Roughness=0.65); lk(nt, tcoord(nt, 'Object', (6, 6, 6)), n.inputs['Vector'])
    sp = nd(nt, 'ShaderNodeTexVoronoi', {'feature': 'F1'}, Scale=1.0); lk(nt, tcoord(nt, 'Object', (220, 220, 220)), sp.inputs['Vector'])
    c = ramp(nt, n.outputs['Fac'], [(0.25, (*c1, 1)), (0.75, (*c2, 1))]).outputs[0]
    c = mix(nt, 0.25, c, ramp(nt, sp.outputs['Distance'], [(0.0, (0.4, 0.4, 0.4, 1)), (0.3, (1, 1, 1, 1))]).outputs[0], 'MULTIPLY')
    h = n.outputs['Fac']
    if slab:
        br = nd(nt, 'ShaderNodeTexBrick', {'offset': 0.5}, Scale=1.0, Mortar_Size=0.006, Brick_Width=slab[0], Row_Height=slab[1])
        br.inputs['Color1'].default_value = (1, 1, 1, 1); br.inputs['Color2'].default_value = (0.86, 0.86, 0.86, 1); br.inputs['Mortar'].default_value = (0.35, 0.35, 0.35, 1)
        lk(nt, planar_vec(nt), br.inputs['Vector']); c = mix(nt, 1.0, c, br.outputs['Color'], 'MULTIPLY')
        h = math_(nt, 'ADD', math_(nt, 'MULTIPLY', br.outputs['Fac'], -0.6), h)
    b = principled(nt, Roughness=rough, Specular_IOR_Level=0.45)
    r = rough
    if S >= 5 and wet:
        w = wet_mask(nt)
        c = mix(nt, math_(nt, 'MULTIPLY', w, 0.55), c, (0.45, 0.45, 0.47, 1), 'MULTIPLY')
        lk(nt, math_(nt, 'SUBTRACT', rough, math_(nt, 'MULTIPLY', w, rough - 0.08)), b.inputs['Roughness'])
        b.inputs['Coat Weight'].default_value = 0.0
        lk(nt, w, b.inputs['Coat Weight']); b.inputs['Coat Roughness'].default_value = 0.05
    lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.35, Distance=0.005); lk(nt, h, bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _pool_tile():
    m, nt, out = newmat('PoolTile')
    br = nd(nt, 'ShaderNodeTexBrick', {'offset': 0.0}, Scale=1.0, Mortar_Size=0.004, Brick_Width=0.05, Row_Height=0.05)
    br.inputs['Color1'].default_value = (0.22, 0.52, 0.68, 1); br.inputs['Color2'].default_value = (0.34, 0.64, 0.78, 1); br.inputs['Mortar'].default_value = (0.75, 0.80, 0.80, 1)
    lk(nt, planar_vec(nt), br.inputs['Vector'])
    b = principled(nt, Roughness=0.15, Specular_IOR_Level=0.5, Coat_Weight=0.5); lk(nt, br.outputs['Color'], b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.4, Distance=0.002); lk(nt, br.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _water(sheet=False):
    m, nt, out = newmat('WaterSheet' if sheet else 'Water')
    b = principled(nt, Base_Color=(1, 1, 1, 1), Roughness=0.0, IOR=1.333, Transmission_Weight=1.0, Specular_IOR_Level=0.5)
    if sheet:
        n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0)
        lk(nt, tcoord(nt, 'Object', (40, 2.5, 6) if S >= 5 else (8, 1, 2)), n.inputs['Vector'])
        bp = nd(nt, 'ShaderNodeBump', Strength=0.5 if S >= 5 else 0.2, Distance=0.01); lk(nt, n.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
        if S >= 5:   # aerated streaks: whiter where the noise peaks
            fo = ramp(nt, n.outputs['Fac'], [(0.55, (0, 0, 0, 1)), (0.75, (1, 1, 1, 1))]).outputs[0]
            wh = principled(nt, Base_Color=(0.9, 0.95, 0.95, 1), Roughness=0.3, Subsurface_Weight=0.5)
            lk(nt, mix_shader(nt, math_(nt, 'MULTIPLY', fo, 0.6), b, wh), out.inputs['Surface'])
        else:
            lk(nt, b, out.inputs['Surface'])
        return m
    n1 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=3.0, Roughness=0.5); lk(nt, tcoord(nt, 'Object', (2.2, 3.2, 2.2)), n1.inputs['Vector'])
    n2 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=2.0); lk(nt, tcoord(nt, 'Object', (14, 18, 14)), n2.inputs['Vector'])
    h = math_(nt, 'ADD', n1.outputs['Fac'], math_(nt, 'MULTIPLY', n2.outputs['Fac'], 0.25))
    if S >= 6:   # rings spreading from where the waterfall lands
        pos = nt.nodes.new('ShaderNodeNewGeometry').outputs['Position']; sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, pos, sp.inputs[0])
        dx = math_(nt, 'SUBTRACT', sp.outputs['X'], 0.0); dy = math_(nt, 'SUBTRACT', sp.outputs['Y'], 8.62)
        d = math_(nt, 'SQRT', math_(nt, 'ADD', math_(nt, 'MULTIPLY', dx, dx), math_(nt, 'MULTIPLY', math_(nt, 'MULTIPLY', dy, dy), 2.5)))
        ring = math_(nt, 'MULTIPLY', math_(nt, 'SINE', math_(nt, 'MULTIPLY', d, 22.0)), math_(nt, 'POWER', math_(nt, 'ADD', d, 0.4), -1.6))
        h = math_(nt, 'ADD', h, math_(nt, 'MULTIPLY', ring, 0.12))
    bp = nd(nt, 'ShaderNodeBump', Strength=0.18 if S < 6 else 0.24, Distance=0.02); lk(nt, h, bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    # shadow rays pass the surface (tinted), so sky and lamps still reach the tiled basin through the refractive water
    lp = nt.nodes.new('ShaderNodeLightPath'); tr = nd(nt, 'ShaderNodeBsdfTransparent', Color=(0.80, 0.95, 0.93, 1))
    lk(nt, mix_shader(nt, lp.outputs['Is Shadow Ray'], b, tr), out.inputs['Surface'])
    va = nd(nt, 'ShaderNodeVolumeAbsorption', Color=(0.42, 0.80, 0.95, 1), Density=0.45)
    lk(nt, va, out.inputs['Volume'])
    return m

def _rattan():
    """Woven cane: two diagonal strand directions, over-under switched by a checker, with strong relief."""
    m, nt, out = newmat('Rattan')
    def strands(sc):
        w = nd(nt, 'ShaderNodeTexWave', {'wave_type': 'BANDS', 'bands_direction': 'DIAGONAL', 'wave_profile': 'SIN'}, Scale=1.0, Distortion=0.4, Detail=1.0)
        lk(nt, tcoord(nt, 'Object', sc), w.inputs['Vector']); return w.outputs['Fac']
    a = strands((95, 95, 95)); bnd = strands((-95, 95, -95))
    ck = nd(nt, 'ShaderNodeTexChecker', Scale=1.0); ck.inputs['Color1'].default_value = (1, 1, 1, 1); ck.inputs['Color2'].default_value = (0, 0, 0, 1)
    lk(nt, tcoord(nt, 'Object', (21, 21, 21)), ck.inputs['Vector'])
    h = mix(nt, ck.outputs['Fac'], a, bnd)
    gaps = ramp(nt, h, [(0.0, (0.0, 0.0, 0.0, 1)), (0.18, (0.35, 0.35, 0.35, 1)), (0.5, (1, 1, 1, 1))]).outputs[0]
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0); lk(nt, tcoord(nt, 'Object', (30, 30, 30)), n.inputs['Vector'])
    base = ramp(nt, n.outputs['Fac'], [(0.3, (0.40, 0.24, 0.10, 1)), (0.7, (0.62, 0.42, 0.20, 1))]).outputs[0]
    c = mix(nt, 1.0, base, gaps, 'MULTIPLY')
    b = principled(nt, Roughness=0.55, Coat_Weight=0.25, Coat_Roughness=0.25, Specular_IOR_Level=0.5)
    lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=1.0, Distance=0.006); lk(nt, gaps, bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _fabric(name, c):
    m, nt, out = newmat(name)
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=2.0); lk(nt, tcoord(nt, 'Object', (400, 400, 400)), n.inputs['Vector'])
    b = principled(nt, Base_Color=(*c, 1), Roughness=0.9, Sheen_Weight=0.7, Sheen_Roughness=0.4, Specular_IOR_Level=0.3)
    bp = nd(nt, 'ShaderNodeBump', Strength=0.25, Distance=0.002); lk(nt, n.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _foliage(name, c1, c2, sss=0.25):
    m, nt, out = newmat(name)
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=4.0); lk(nt, tcoord(nt, 'Object', (3, 3, 3)), n.inputs['Vector'])
    r = island_rand(nt)
    c = ramp(nt, math_(nt, 'ADD', math_(nt, 'MULTIPLY', n.outputs['Fac'], 0.6), math_(nt, 'MULTIPLY', r, 0.4)), [(0.2, (*c1, 1)), (0.8, (*c2, 1))]).outputs[0]
    b = principled(nt, Roughness=0.45, Subsurface_Weight=sss, Subsurface_Scale=0.02, Specular_IOR_Level=0.45, Coat_Weight=0.15)
    b.inputs['Subsurface Radius'].default_value = (0.4, 1.0, 0.25)
    lk(nt, c, b.inputs['Base Color'])
    tr = nt.nodes.new('ShaderNodeBsdfTranslucent'); lk(nt, c, tr.inputs['Color'])
    vs = nd(nt, 'ShaderNodeTexWave', {'wave_type': 'BANDS', 'bands_direction': 'X'}, Scale=1.0, Distortion=1.0); lk(nt, tcoord(nt, 'Object', (60, 60, 60)), vs.inputs['Vector'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.15, Distance=0.003); lk(nt, vs.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, mix_shader(nt, 0.22, b, tr), out.inputs['Surface']); return m

def _palm_trunk():
    m, nt, out = newmat('PalmTrunk')
    tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, tc.outputs['Object'], sp.inputs[0])
    rings = math_(nt, 'POWER', math_(nt, 'ABSOLUTE', math_(nt, 'SINE', math_(nt, 'MULTIPLY', sp.outputs['Z'], math.pi / 0.11))), 6.0)
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=6.0); lk(nt, tcoord(nt, 'Object', (2, 2, 30)), n.inputs['Vector'])
    c = ramp(nt, n.outputs['Fac'], [(0.3, (0.18, 0.15, 0.12, 1)), (0.7, (0.38, 0.33, 0.27, 1))]).outputs[0]
    c = mix(nt, math_(nt, 'MULTIPLY', rings, 0.6), c, (0.08, 0.06, 0.05, 1))
    b = principled(nt, Roughness=0.9); lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.8, Distance=0.02); lk(nt, math_(nt, 'ADD', math_(nt, 'MULTIPLY', rings, -1.0), n.outputs['Fac']), bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _lawn():
    m, nt, out = newmat('Lawn')
    n = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=8.0); lk(nt, tcoord(nt, 'Object', (2, 2, 2)), n.inputs['Vector'])
    n2 = nd(nt, 'ShaderNodeTexNoise', Scale=1.0, Detail=2.0); lk(nt, tcoord(nt, 'Object', (300, 300, 300)), n2.inputs['Vector'])
    c = ramp(nt, n.outputs['Fac'], [(0.3, (0.03, 0.10, 0.02, 1)), (0.7, (0.10, 0.22, 0.05, 1))]).outputs[0]
    b = principled(nt, Roughness=0.85, Subsurface_Weight=0.1, Subsurface_Scale=0.01); lk(nt, c, b.inputs['Base Color'])
    bp = nd(nt, 'ShaderNodeBump', Strength=0.7, Distance=0.02); lk(nt, n2.outputs['Fac'], bp.inputs['Height']); lk(nt, bp, b.inputs['Normal'])
    lk(nt, b, out.inputs['Surface']); return m

def _emissive(name, strength, on, temp=2800.0, unlit=(0.9, 0.88, 0.82)):
    m, nt, out = newmat(name)
    if on:
        bb = nd(nt, 'ShaderNodeBlackbody', Temperature=temp); e = nd(nt, 'ShaderNodeEmission', Strength=strength); lk(nt, bb, e.inputs['Color'])
        lk(nt, e, out.inputs['Surface'])
    else:
        lk(nt, principled(nt, Base_Color=(*unlit, 1), Roughness=0.3, Transmission_Weight=0.4), out.inputs['Surface'])
    return m

def _interior_glow(name, on):
    """Warm-lit interior surfaces seen through glass: diffuse cream wall plus a soft lamp-lit emission when the interiors are on."""
    m, nt, out = newmat(name)
    b = principled(nt, Base_Color=(0.78, 0.66, 0.50, 1), Roughness=0.8)
    if on:
        bb = nd(nt, 'ShaderNodeBlackbody', Temperature=2700.0); e = nd(nt, 'ShaderNodeEmission', Strength=0.9); lk(nt, bb, e.inputs['Color'])
        lk(nt, mix_shader(nt, 0.35, b, e), out.inputs['Surface'])
    else: lk(nt, b, out.inputs['Surface'])
    return m

TOY = {'toy_villa': (0.98, 0.95, 0.85), 'toy_roof': (0.95, 0.25, 0.10), 'toy_pool': (0.05, 0.65, 1.0), 'toy_deck': (0.95, 0.60, 0.15),
       'toy_wall': (0.90, 0.20, 0.15), 'toy_chair': (1.0, 0.85, 0.10), 'toy_table': (0.65, 0.25, 0.90), 'toy_trunk': (0.65, 0.40, 0.15),
       'toy_leaf': (0.10, 0.80, 0.25), 'toy_leaf2': (0.40, 0.90, 0.10), 'toy_ground': (0.85, 0.85, 0.80), 'toy_lawn': (0.35, 0.85, 0.35),
       'toy_bound': (0.98, 0.70, 0.75), 'toy_niche': (1.0, 0.95, 0.30), 'toy_post': (0.55, 0.25, 0.10), 'toy_cushion': (1, 1, 1)}
FLAT = {'plaster': (0.85, 0.83, 0.78), 'granite': (0.12, 0.12, 0.12), 'coping': (0.50, 0.50, 0.48), 'paving': (0.62, 0.58, 0.50),
        'lawn': (0.12, 0.30, 0.08), 'brick': (0.55, 0.20, 0.10), 'tile': (0.55, 0.18, 0.08), 'tile_cap': (0.45, 0.15, 0.07),
        'wood_post': (0.30, 0.15, 0.07), 'wood_x': (0.36, 0.20, 0.09), 'wood_y': (0.36, 0.20, 0.09), 'wood_deck': (0.45, 0.28, 0.14),
        'wood_trim': (0.33, 0.16, 0.07), 'wood_soffit': (0.42, 0.25, 0.12), 'wood_rafter': (0.28, 0.14, 0.06), 'rattan': (0.60, 0.42, 0.20),
        'cushion': (0.92, 0.91, 0.88), 'water': (0.20, 0.55, 0.65), 'waterfall': (0.70, 0.85, 0.90), 'pool_tile': (0.35, 0.65, 0.68),
        'iron': (0.05, 0.05, 0.05), 'glass': (0.55, 0.62, 0.65), 'pot': (0.55, 0.25, 0.12), 'palm_leaf': (0.12, 0.35, 0.08),
        'banana_leaf': (0.25, 0.50, 0.12), 'palm_trunk': (0.35, 0.30, 0.24), 'banana_stem': (0.35, 0.40, 0.15), 'interior': (0.85, 0.75, 0.60),
        'floor_int': (0.40, 0.28, 0.18), 'leaf_dry': (0.55, 0.38, 0.12), 'petal': (0.95, 0.93, 0.85), 'petal_c': (0.95, 0.75, 0.20),
        'soil': (0.15, 0.10, 0.07), 'coconut': (0.35, 0.40, 0.12), 'table_top': (0.30, 0.17, 0.08), 'sofa': (0.55, 0.45, 0.35),
        'haze': (1, 1, 1)}
for g in range(6): FLAT[f'em_g{g}'] = (1.0, 0.85, 0.55)

def proc(kind):
    on = lambda g: S >= 4 and g < LIT
    P = {
        'plaster': lambda: _plaster(),
        'granite': lambda: _stone('Granite', (0.05, 0.05, 0.055), (0.16, 0.16, 0.17), None, 0.35, False),
        'coping': lambda: _stone('Coping', (0.30, 0.30, 0.29), (0.52, 0.51, 0.49), (0.9, 0.40), 0.55),
        'paving': lambda: _stone('Paving', (0.42, 0.38, 0.32), (0.66, 0.61, 0.53), (0.60, 0.60), 0.72),
        'lawn': _lawn, 'brick': _brick, 'tile': _roof_tile,
        'tile_cap': lambda: _simple('TileCap', (0.42, 0.13, 0.06), 0.6),
        'wood_post': lambda: _wood('WoodPost', (0.10, 0.045, 0.02), (0.36, 0.17, 0.07), 'Z', rough=0.45, varnish=0.3, tone=0.15),
        'wood_x': lambda: _wood('WoodX', (0.13, 0.06, 0.025), (0.40, 0.21, 0.09), 'X', rough=0.5, varnish=0.2, tone=0.15),
        'wood_y': lambda: _wood('WoodY', (0.13, 0.06, 0.025), (0.40, 0.21, 0.09), 'Y', rough=0.5, varnish=0.2, tone=0.15),
        'wood_rafter': lambda: _wood('Rafter', (0.10, 0.05, 0.02), (0.32, 0.16, 0.07), 'Y', rough=0.55, varnish=0.1, tone=0.2),
        'wood_soffit': lambda: _wood('Soffit', (0.16, 0.08, 0.035), (0.45, 0.25, 0.11), 'X', rough=0.55, varnish=0.1, tone=0.2),
        'wood_deck': lambda: _wood('Deck', (0.17, 0.09, 0.04), (0.48, 0.29, 0.14), 'X', rough=0.5, varnish=0.25, tone=0.18),
        'wood_trim': lambda: _wood('Trim', (0.10, 0.045, 0.02), (0.33, 0.15, 0.06), 'X', rough=0.5, varnish=0.25, tone=0.1),
        'table_top': lambda: _wood('TableTop', (0.10, 0.05, 0.02), (0.32, 0.16, 0.07), 'X', rough=0.35, varnish=0.5, tone=0.05),
        'rattan': _rattan,
        'cushion': lambda: _fabric('Cushion', (0.86, 0.85, 0.82)),
        'sofa': lambda: _fabric('Sofa', (0.50, 0.40, 0.30)),
        'water': lambda: _water(False), 'waterfall': lambda: _water(True),
        'pool_tile': _pool_tile,
        'iron': lambda: _simple('Iron', (0.025, 0.025, 0.03), 0.45, 0.8),
        'glass': lambda: _simple('WindowGlass', (0.9, 0.95, 0.95), 0.02, 0.0, Transmission_Weight=1.0, IOR=1.05),
        'pot': lambda: _stone('Terracotta', (0.38, 0.14, 0.06), (0.55, 0.24, 0.11), None, 0.8, False),
        'palm_leaf': lambda: _foliage('PalmLeaf', (0.05, 0.13, 0.03), (0.20, 0.32, 0.08), 0.25),
        'banana_leaf': lambda: _foliage('BananaLeaf', (0.10, 0.26, 0.05), (0.30, 0.48, 0.10), 0.35),
        'palm_trunk': _palm_trunk,
        'banana_stem': lambda: _foliage('BananaStem', (0.20, 0.25, 0.08), (0.35, 0.36, 0.14), 0.1),
        'coconut': lambda: _simple('Coconut', (0.22, 0.28, 0.06), 0.5),
        'interior': lambda: _interior_glow('Interior', on(5)),
        'floor_int': lambda: _wood('FloorInt', (0.15, 0.08, 0.035), (0.40, 0.22, 0.10), 'X', rough=0.3, varnish=0.6, tone=0.1),
        'leaf_dry': lambda: _foliage('LeafDry', (0.32, 0.18, 0.05), (0.62, 0.42, 0.12), 0.2),
        'petal': lambda: _foliage('Petal', (0.88, 0.85, 0.78), (0.97, 0.95, 0.90), 0.5),
        'petal_c': lambda: _foliage('PetalCentre', (0.85, 0.60, 0.10), (0.95, 0.80, 0.25), 0.5),
        'soil': lambda: _simple('Soil', (0.05, 0.035, 0.02), 0.95),
        'haze': _haze,
    }
    strengths = {0: 30.0, 1: 40.0, 2: 30.0, 3: 18.0, 4: 22.0, 5: 25.0}
    for g in range(6):
        P[f'em_g{g}'] = (lambda g=g: _emissive(f'Fixture{g}', strengths[g], on(g)))
    return P[kind]()

def _haze():
    m, nt, out = newmat('Haze')
    vs = nd(nt, 'ShaderNodeVolumeScatter', Color=(0.80, 0.82, 0.95, 1), Density=0.0035, Anisotropy=0.35)
    lk(nt, vs, out.inputs['Volume']); return m

def _clay():
    global CLAY
    if CLAY is None:
        m, nt, out = newmat('Clay'); lk(nt, principled(nt, Base_Color=(0.62, 0.61, 0.60, 1), Roughness=0.9), out.inputs['Surface']); CLAY = m
    return CLAY

def M(kind):
    if kind in MATS: return MATS[kind]
    if S == 0:
        m, nt, out = newmat(kind); lk(nt, principled(nt, Base_Color=(*TOY[kind], 1), Roughness=0.8, Specular_IOR_Level=0.2), out.inputs['Surface'])
    elif S == 1:
        m = _clay()
    elif S == 2:
        m, nt, out = newmat(kind)
        lk(nt, principled(nt, Base_Color=(*FLAT.get(kind, (0.5, 0.5, 0.5)), 1), Roughness=1.0, Specular_IOR_Level=0.0), out.inputs['Surface'])
    else:
        m = proc(kind)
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

def resample(pts, step):
    out = [pts[0]]; need = step
    for a, b in zip(pts[:-1], pts[1:]):
        seg = (b - a).length; pos = 0.0
        while seg - pos >= need:
            pos += need; out.append(a.lerp(b, pos / seg)); need = step
        need -= (seg - pos)
    return out



# ================================================================= scene
HARD = Bag(); SOFT = Bag(); LEAF = Bag(); WATER = Bag()
LIGHTS = []    # (group, type, location, direction, energy, size, extra)
K2700 = (1.0, 0.62, 0.33); K3000 = (1.0, 0.70, 0.44)

def boxr(bag, kind, x0, y0, z0, x1, y1, z1):
    bag.box(kind, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0))

def light(g, typ, loc, d=(0, 0, -1), energy=10.0, size=0.1, size_y=None, spot=None, blend=0.6, color=K2700):
    LIGHTS.append(dict(g=g, typ=typ, loc=Vector(loc), d=Vector(d), e=energy, size=size, size_y=size_y, spot=spot, blend=blend, color=color))

# ---------------------------------------------------------------- ground, pool, coping
def build_ground():
    P = 'paving'
    boxr(HARD, P, -6.5, -5, -0.1, -2.8, 14.0, 0)
    boxr(HARD, P, 2.8, -5, -0.1, 10, 14.0, 0)
    boxr(HARD, P, -2.8, -5, -0.1, 2.8, POOL[1] - COPING, 0)
    boxr(HARD, P, -2.8, DECK[3], -0.1, 2.8, 14.0, 0)
    boxr(HARD, 'lawn', -60, -5, -0.3, 60, 80, -0.12)          # the land beyond the walls
    boxr(HARD, 'lawn', -6.37, 1.0, -0.05, -3.4, 8.2, 0.035)    # lawn strip by the boundary wall
    boxr(HARD, 'granite', -6.37, 0.93, -0.05, -3.33, 1.0, 0.05); boxr(HARD, 'granite', -3.4, 1.0, -0.05, -3.33, 8.2, 0.05)
    boxr(HARD, 'granite', -6.37, 8.2, -0.05, -3.33, 8.27, 0.05)

def build_pool():
    x0, y0, x1, y1 = POOL; T = 'pool_tile'
    boxr(HARD, T, x0, y0, POOL_FLOOR - 0.15, x1, y1, POOL_FLOOR)
    boxr(HARD, T, x0 - 0.4, y0 - 0.4, POOL_FLOOR - 0.15, x0, y1 + 0.2, -0.06)
    boxr(HARD, T, x1, y0 - 0.4, POOL_FLOOR - 0.15, x1 + 0.4, y1 + 0.2, -0.06)
    boxr(HARD, T, x0, y0 - 0.4, POOL_FLOOR - 0.15, x1, y0, -0.06)
    boxr(HARD, T, x0, y1, POOL_FLOOR - 0.15, x1, y1 + 0.2, -0.14)
    C = 'coping'; o = 0.03
    boxr(HARD, C, x0 - COPING, y0 - COPING, -0.06, x1 + COPING, y0 + o, COPING_Z)
    boxr(HARD, C, x0 - COPING, y0 + o, -0.06, x0 + o, y1, COPING_Z)
    boxr(HARD, C, x1 - o, y0 + o, -0.06, x1 + COPING, y1, COPING_Z)
    e = 0.004
    boxr(WATER, 'water', x0 + e, y0 + e, POOL_FLOOR + e, x1 - e, y1 - e, WATER_Z)

# ---------------------------------------------------------------- deck, waterfall, brick wall with niches
LIP_Y = 8.62; LIP_Z = 0.42; FALL_W = 2.8

def build_deck():
    dx0, dy0, dx1, dy1 = DECK
    boxr(HARD, 'granite', dx0, POOL[3], -0.14, dx1, dy1, DECK_Z - 0.05)
    n = int((dy1 - dy0) / 0.148)
    for k in range(n):
        y = dy0 + k * 0.148 + (dy1 - dy0 - n * 0.148) / 2
        boxr(HARD, 'wood_deck', dx0 + 0.02, y + 0.004, DECK_Z - 0.05, dx1 - 0.02, y + 0.144, DECK_Z)
    boxr(HARD, 'coping', dx0, LIP_Y, LIP_Z, dx1, dy0 + 0.02, DECK_Z + 0.012)       # stone spill lip / deck nosing
    boxr(HARD, 'wood_deck', dx0 - 0.42, 9.5, -0.02, dx0, 11.7, 0.25)                 # side step
    # LED strip under the lip, lighting the falling sheet (group 4)
    boxr(HARD, 'em_g4', -FALL_W / 2, LIP_Y + 0.04, LIP_Z - 0.012, FALL_W / 2, LIP_Y + 0.10, LIP_Z)
    light(4, 'AREA', (0, LIP_Y + 0.07, LIP_Z - 0.02), (0, -0.25, -1), 40.0, FALL_W - 0.1, 0.05, color=K3000)
    # the waterfall: a thin closed sheet falling on a parabola from the lip into the pool
    nz, nx = 14, 12; v = 0.75; g = 9.81; h = LIP_Z - WATER_Z + 0.02; tf = math.sqrt(2 * h / g)
    def P(i, j, side):
        t = tf * i / nz; x = -FALL_W / 2 + 0.03 + (FALL_W - 0.06) * j / nx
        th = 0.012 + 0.01 * i / nz
        return Vector((x, LIP_Y + 0.025 - v * t + side * th / 2, LIP_Z - 0.006 - 0.5 * g * t * t))
    vs = []; fs = []
    for side in (-1, 1):
        for i in range(nz + 1):
            for j in range(nx + 1): vs.append(P(i, j, side))
    W_ = nx + 1; off = (nz + 1) * W_
    idx = lambda s, i, j: s * off + i * W_ + j
    for i in range(nz):
        for j in range(nx):
            fs.append((idx(0, i, j), idx(0, i, j + 1), idx(0, i + 1, j + 1), idx(0, i + 1, j)))
            fs.append((idx(1, i, j), idx(1, i + 1, j), idx(1, i + 1, j + 1), idx(1, i, j + 1)))
    for i in range(nz):
        fs.append((idx(0, i, 0), idx(0, i + 1, 0), idx(1, i + 1, 0), idx(1, i, 0)))
        fs.append((idx(0, i, nx), idx(1, i, nx), idx(1, i + 1, nx), idx(0, i + 1, nx)))
    for j in range(nx):
        fs.append((idx(0, 0, j), idx(1, 0, j), idx(1, 0, j + 1), idx(0, 0, j + 1)))
        fs.append((idx(0, nz, j), idx(0, nz, j + 1), idx(1, nz, j + 1), idx(1, nz, j)))
    b = Bag(); b.raw('waterfall', vs, fs); ob = b.build('Waterfall', smooth=True)

def build_brick():
    bx0, by0, bx1, by1 = BRICK; K = 'brick'; z0, z1 = NICHE_Z
    yf = by0 + NICHE_D
    boxr(HARD, K, bx0, yf, 0, bx1, by1, BRICK_TOP)
    boxr(HARD, K, bx0, by0, 0, bx1, yf, z0)
    boxr(HARD, K, bx0, by0, z1, bx1, yf, BRICK_TOP)
    cur = bx0
    for c in NICHES:
        a, b = c - NICHE_W / 2, c + NICHE_W / 2
        boxr(HARD, K, cur, by0, z0, a, yf, z1); cur = b
        boxr(HARD, 'plaster', a, yf - 0.006, z0, b, yf + 0.001, z1)               # lime-washed lining at the back
        boxr(HARD, 'granite', a - 0.01, by0 - 0.015, z0 - 0.02, b + 0.01, yf, z0 + 0.004)   # sill
        boxr(HARD, 'em_g3', a + 0.025, by0 + 0.035, z1 - 0.012, b - 0.025, by0 + 0.075, z1)  # LED strip in the head
        light(3, 'AREA', (c, by0 + 0.07, z1 - 0.02), (0, 0.15, -1), 9.0, NICHE_W - 0.06, 0.05, color=K2700)
    boxr(HARD, K, cur, by0, z0, bx1, yf, z1)
    boxr(HARD, 'granite', bx0 - 0.03, by0 - 0.03, BRICK_TOP, bx1 + 0.03, by1 + 0.03, BRICK_TOP + 0.06)

# ---------------------------------------------------------------- roofs
def scallop_pts(L, top=0.06, depth=0.20, pitch=0.28):
    pts = [(0, top), (L, top)]
    n = max(8, int(L / pitch * 10)); bot = []
    for i in range(n + 1):
        x = L * (1 - i / n); ph = (x / pitch) % 1.0
        bot.append((x, -depth + 0.07 * (1 - math.sqrt(max(0.0, math.sin(math.pi * ph))))))
    return pts + bot

def board(bag, kind, p0, p1, n, top=0.06, depth=0.20, thick=0.035):
    """Carved (scalloped) bargeboard from p0 to p1 in the plane whose normal is n."""
    p0 = Vector(p0); p1 = Vector(p1); e = (p1 - p0); L = e.length; e.normalize(); n = Vector(n).normalized()
    y = n.cross(e); Mb = basis(e, y, n)
    bag.poly(kind, scallop_pts(L, top, depth), thick, p0, Mb)

def roof_face(name, o, xd, yd, pts, inset=(0.0, 0.0), rafters=True, fascia=True):
    o = Vector(o); xd = Vector(xd).normalized(); yd = Vector(yd).normalized(); n = xd.cross(yd)
    Mx = basis(xd, yd, n); b = Bag()
    b.poly('tile', pts, 0.05, (0, 0, 0.055))
    b.poly('wood_soffit', pts, 0.025, (0, 0, 0.0125))
    W = max(p[0] for p in pts)
    if rafters:
        x = 0.22
        while x < W - 0.1:
            l = 0.95
            if inset[0] > 1e-6: l = min(l, x / inset[0] - 0.06)
            if inset[1] > 1e-6: l = min(l, (W - x) / inset[1] - 0.06)
            if l > 0.15: b.box('wood_rafter', (x, l / 2, -0.04), (0.06, l, 0.08))
            x += 0.45
    if fascia:
        b.poly('wood_trim', scallop_pts(W, 0.08, 0.17), 0.03, (0, -0.02, 0), rotx(math.pi / 2))
    ob = b.build(name, bevel=0.004, loc=o, M=Mx)
    return ob

def cap(p0, p1, r=0.085):
    SOFT.cyl('tile_cap', Vector(p0) + Vector((0, 0, 0.10)), Vector(p1) + Vector((0, 0, 0.10)), r, seg=10)

def hip_roof(name, x0, y0, x1, y1, ez, H):
    W = x1 - x0; D = y1 - y0; r = min(W, D) / 2; L = math.hypot(r, H)
    def dd(p):
        out = []
        for q in p:
            if not out or (abs(q[0] - out[-1][0]) > 1e-6 or abs(q[1] - out[-1][1]) > 1e-6): out.append(q)
        return out
    faces = [((x0, y0, ez), (1, 0, 0), (0, r, H), W), ((x1, y1, ez), (-1, 0, 0), (0, -r, H), W),
             ((x0, y1, ez), (0, -1, 0), (r, 0, H), D), ((x1, y0, ez), (0, 1, 0), (-r, 0, H), D)]
    for i, (o, xd, yd, ln) in enumerate(faces):
        roof_face(f'{name}_{i}', o, xd, yd, dd([(0, 0), (ln, 0), (ln - r, L), (r, L)]), (r / L, r / L))
    if W >= D: ra = Vector((x0 + r, (y0 + y1) / 2, ez + H)); rb = Vector((x1 - r, (y0 + y1) / 2, ez + H)); cs = [((x0, y0), ra), ((x0, y1), ra), ((x1, y0), rb), ((x1, y1), rb)]
    else: ra = Vector(((x0 + x1) / 2, y0 + r, ez + H)); rb = Vector(((x0 + x1) / 2, y1 - r, ez + H)); cs = [((x0, y0), ra), ((x1, y0), ra), ((x0, y1), rb), ((x1, y1), rb)]
    if (ra - rb).length > 0.01: cap(ra, rb)
    for (c, t) in cs: cap((c[0], c[1], ez), t)

def lean_to(name, x0, x1, y_low, z_low, run_y, rise, barge=True, rafters=True):
    """A single sloped roof face; eave along x at y_low, rising toward +y (run_y>0) or -y."""
    sg = 1 if run_y > 0 else -1; W = x1 - x0; L = math.hypot(run_y, rise)
    if sg > 0: o, xd = (x0, y_low, z_low), (1, 0, 0)
    else: o, xd = (x1, y_low, z_low), (-1, 0, 0)
    roof_face(name, o, xd, (0, run_y, rise), [(0, 0), (W, 0), (W, L), (0, L)], rafters=rafters)
    if barge:
        for xs, nx in ((x0, -1), (x1, 1)):
            board(HARD, 'wood_trim', (xs + nx * 0.035, y_low - sg * 0.05, z_low - 0.02), (xs + nx * 0.035, y_low + run_y, z_low + rise - 0.02), (nx, 0, 0), 0.12, 0.22)

def side_lean(name, x_low, x_high, y0, y1, z_low, rise, front_barge=True):
    """Single slope roof rising along x from x_low to x_high (either direction), eave along y."""
    run = x_high - x_low; L = math.hypot(run, rise); D = y1 - y0
    if run > 0: o, xd = (x_low, y1, z_low), (0, -1, 0)
    else: o, xd = (x_low, y0, z_low), (0, 1, 0)
    roof_face(name, o, xd, (run, 0, rise), [(0, 0), (D, 0), (D, L), (0, L)])
    if front_barge:
        board(HARD, 'wood_trim', (x_low, y0 - 0.035, z_low - 0.02), (x_high, y0 - 0.035, z_low + rise - 0.02), (0, -1, 0), 0.12, 0.24)

def gable_roof(name, x0, x1, y0, y1, ez, H):
    r = (x1 - x0) / 2; L = math.hypot(r, H); D = y1 - y0; cx = (x0 + x1) / 2
    roof_face(name + '_L', (x0, y1, ez), (0, -1, 0), (r, 0, H), [(0, 0), (D, 0), (D, L), (0, L)])
    roof_face(name + '_R', (x1, y0, ez), (0, 1, 0), (-r, 0, H), [(0, 0), (D, 0), (D, L), (0, L)])
    cap((cx, y0, ez + H), (cx, y1, ez + H))
    for xs in (x0, x1):
        board(HARD, 'wood_trim', (xs, y0 - 0.04, ez - 0.03), (cx, y0 - 0.04, ez + H + 0.02), (0, -1, 0), 0.14, 0.26, 0.045)
    # timber gable infill: vertical boards, tie beam and king post, set back from the bargeboards
    yi = y0 + 0.28; Mi = basis((1, 0, 0), (0, 0, 1), (0, -1, 0))
    tri = [(-(r - 0.25), 0.0), (r - 0.25, 0.0), (0, H - 0.18)]
    HARD.poly('wood_post', tri, 0.04, (cx, yi, ez), Mi)
    k = -r + 0.45
    while k < r - 0.4:
        hh = (H - 0.18) * (1 - abs(k) / (r - 0.25)) - 0.04
        if hh > 0.1: boxr(HARD, 'wood_trim', cx + k - 0.025, yi - 0.045, ez, cx + k + 0.025, yi - 0.02, ez + hh)
        k += 0.22
    boxr(HARD, 'wood_x', x0 + 0.15, yi - 0.12, ez - 0.22, x1 - 0.15, yi + 0.05, ez + 0.02)
    boxr(HARD, 'wood_post', cx - 0.06, yi - 0.1, ez, cx + 0.06, yi, ez + H - 0.3)
    SOFT.lathe('wood_trim', [(0, 0), (0.05, 0), (0.07, -0.08), (0.03, -0.18), (0.05, -0.28), (0, -0.36)], (cx, y0 - 0.06, ez + H + 0.02), seg=12)

# ---------------------------------------------------------------- turned pillars, railings, walls with lit openings
def turned_post(x, y, z0, z1, R=0.11, kind='wood_post', plinth=True):
    h = z1 - z0
    if plinth: boxr(HARD, 'granite', x - R - 0.06, y - R - 0.06, z0, x + R + 0.06, y + R + 0.06, z0 + 0.22)
    zb = z0 + (0.22 if plinth else 0.0)
    hh = z1 - zb
    prof = [(0, 0), (R * 1.15, 0), (R * 1.15, 0.05), (R * 0.95, 0.07), (R * 1.0, 0.11), (R * 0.75, 0.16), (R * 0.85, 0.26), (R * 1.1, 0.36), (R * 0.8, 0.46),
            (R * 0.62, 0.52), (R * 0.70, hh * 0.5), (R * 0.62, hh - 0.62), (R * 0.8, hh - 0.52), (R * 1.08, hh - 0.40), (R * 0.85, hh - 0.30),
            (R * 0.7, hh - 0.24), (R * 0.95, hh - 0.18), (R * 1.25, hh - 0.08), (R * 1.25, hh), (0, hh)]
    SOFT.lathe(kind, prof, (x, y, zb), seg=16)

def railing_run(p0, p1, z0, rail_h=0.92):
    p0 = Vector(p0); p1 = Vector(p1); d = p1 - p0; L = d.length; t = d / L
    if abs(t.x) > 0.5: boxr(HARD, 'wood_x', min(p0.x, p1.x), p0.y - 0.045, z0 + rail_h - 0.06, max(p0.x, p1.x), p0.y + 0.045, z0 + rail_h)
    else: boxr(HARD, 'wood_y', p0.x - 0.045, min(p0.y, p1.y), z0 + rail_h - 0.06, p0.x + 0.045, max(p0.y, p1.y), z0 + rail_h)
    if abs(t.x) > 0.5: boxr(HARD, 'wood_x', min(p0.x, p1.x), p0.y - 0.035, z0 + 0.06, max(p0.x, p1.x), p0.y + 0.035, z0 + 0.13)
    else: boxr(HARD, 'wood_y', p0.x - 0.035, min(p0.y, p1.y), z0 + 0.06, p0.x + 0.035, max(p0.y, p1.y), z0 + 0.13)
    n = int(L / 0.12)
    for i in range(1, n):
        c = p0 + t * (L * i / n)
        SOFT.lathe('wood_trim', [(0, 0), (0.022, 0), (0.022, 0.05), (0.014, 0.12), (0.03, 0.34), (0.014, rail_h - 0.38), (0.022, rail_h - 0.27), (0.022, rail_h - 0.19), (0, rail_h - 0.19)],
                   (c.x, c.y, z0 + 0.13), seg=8)

def wall(kind, axis, plane, u0, u1, t, z0, z1, openings, room_depth=3.0, base=None):
    def P(u, d, z): return (u, plane + d, z) if axis == 'x' else (plane + d, u, z)
    def bx(k, ua, da, za, ub, db, zb):
        a = P(ua, da, za); b = P(ub, db, zb)
        boxr(HARD, k, min(a[0], b[0]), min(a[1], b[1]), min(a[2], b[2]), max(a[0], b[0]), max(a[1], b[1]), max(a[2], b[2]))
    ops = sorted(openings); cur = u0
    for (uc, w, zb, zt) in ops:
        a, b = uc - w / 2, uc + w / 2
        if a > cur: bx(kind, cur, 0, z0, a, t, z1)
        if zb > z0: bx(kind, a, 0, z0, b, t, zb)
        if zt < z1: bx(kind, a, 0, zt, b, t, z1)
        cur = b
    if cur < u1: bx(kind, cur, 0, z0, u1, t, z1)
    if base: bx('granite', u0, -0.02, z0, u1, 0.0, z0 + base)
    for (uc, w, zb, zt) in ops:
        a, b = uc - w / 2, uc + w / 2; f = 0.08
        bx('wood_trim', a - 0.06, -0.04, zb, a + f, t * 0.6, zt + 0.06); bx('wood_trim', b - f, -0.04, zb, b + 0.06, t * 0.6, zt + 0.06)
        bx('wood_trim', a - 0.06, -0.05, zt - f, b + 0.06, t * 0.6, zt + 0.08)
        if zb > z0 + 0.2: bx('granite', a - 0.08, -0.06, zb - 0.05, b + 0.08, t * 0.6, zb)
        else: bx('wood_trim', a, -0.02, zb, b, t * 0.6, zb + 0.04)
        bx('glass', a + f, t * 0.45, zb + 0.04, b - f, t * 0.45 + 0.012, zt - f)
        nm = max(1, round(w / 0.75))
        for i in range(1, nm):
            u = a + (b - a) * i / nm; bx('wood_trim', u - 0.025, t * 0.38, zb, u + 0.025, t * 0.52 + 0.012, zt)
        if zt - zb > 1.9: bx('wood_trim', a, t * 0.38, zt - 0.56, b, t * 0.52 + 0.012, zt - 0.50)
        d0, d1 = t, t + room_depth; ua, ub = a - 1.0, b + 1.0; zc = z1 - 0.02
        bx('floor_int', ua, d0, z0 - 0.06, ub, d1, z0 + 0.005)
        bx('interior', ua - 0.1, d1, z0, ub + 0.1, d1 + 0.1, zc)
        bx('interior', ua - 0.1, d0, z0, ua, d1, zc); bx('interior', ub, d0, z0, ub + 0.1, d1, zc)
        bx('interior', ua - 0.1, d0, zc - 0.12, ub + 0.1, d1 + 0.1, zc)
        bx('sofa', uc - 0.9, d1 - 0.85, z0, uc + 0.9, d1 - 0.02, z0 + 0.42)
        bx('sofa', uc - 0.9, d1 - 0.25, z0 + 0.42, uc + 0.9, d1 - 0.02, z0 + 0.85)
        bx('table_top', uc - 0.45, d1 - 1.7, z0, uc + 0.45, d1 - 1.15, z0 + 0.38)
        pc = P(uc + 0.3 * w, t + 1.3, zc - 0.75)
        SOFT.sphere('em_g5', pc, 0.13, seg=14, ring=8, scale=(1, 1, 0.75))
        SOFT.cyl('iron', Vector(pc) + Vector((0, 0, 0.05)), Vector(pc) + Vector((0, 0, 0.75)), 0.006, seg=5)
        light(5, 'POINT', Vector(pc) - Vector((0, 0, 0.12)), energy=18.0, size=0.08)
        light(5, 'AREA', P(uc, t + 1.6, zc - 0.15), (0, 0, -1), 110.0, w + 1.2, 1.6, color=K2700)

# ---------------------------------------------------------------- the villa
def build_villa():
    # ground floor block (largely hidden behind the brick wall; its ends show either side)
    wall('plaster', 'x', 14.0, -6.2, 5.0, 0.25, 0.0, 3.3, [(-4.95, 1.7, 0.02, 2.45), (4.35, 0.9, 0.02, 2.45)], base=0.3)
    boxr(HARD, 'plaster', -6.2, 17.5, 0, 5.0, 22, 3.3)
    boxr(HARD, 'plaster', -6.2, 14.25, 0, -6.0, 17.5, 3.3); boxr(HARD, 'plaster', 4.8, 14.25, 0, 5.0, 17.5, 3.3)
    boxr(HARD, 'plaster', -6.3, 13.85, 3.3, 5.1, 22, 3.5)                       # first-floor slab, its edge a white band
    boxr(HARD, 'granite', -4.0, 14.35, 3.5, 3.0, 16.0, 3.52)                     # balcony floor
    # first floor
    wall('plaster', 'x', 16.0, -4.0, 3.0, 0.25, 3.52, 6.9, [(-2.75, 1.3, 3.54, 5.9), (-0.5, 2.0, 3.54, 5.9), (1.75, 1.3, 3.54, 5.9)])
    boxr(HARD, 'plaster', -4.0, 19.5, 3.52, 3.0, 22, 6.9)
    boxr(HARD, 'plaster', -4.0, 16.25, 3.52, -3.8, 19.5, 6.9); boxr(HARD, 'plaster', 2.8, 16.25, 3.52, 3.0, 19.5, 6.9)
    # balcony: turned posts carrying the eave beam, railing between
    xs = [-3.85, -2.05, 1.05, 2.85]
    for x in xs: turned_post(x, 14.55, 3.52, 6.72, R=0.09, plinth=False)
    boxr(HARD, 'wood_x', -4.05, 14.45, 6.72, 3.05, 14.66, 6.92)
    for a, b in zip(xs[:-1], xs[1:]): railing_run((a + 0.1, 14.55), (b - 0.1, 14.55), 3.52)
    railing_run((-3.85, 14.66), (-3.85, 15.95), 3.52); railing_run((2.85, 14.66), (2.85, 15.95), 3.52)
    # roofs: first-floor hip, front gable over the balcony, ground-floor lean-tos either side
    hip_roof('RoofFF', -4.9, 14.2, 3.9, 22.9, 6.9, 2.6)
    gable_roof('Gable', -2.15, 1.15, 13.85, 16.6, 6.92, 1.15)
    side_lean('RoofGFL', -6.75, -4.0, 13.6, 22.5, 3.5, 1.45)
    side_lean('RoofGFR', 5.45, 3.0, 13.6, 22.5, 3.5, 1.35)

def build_wing():
    # single-storey wing on the right with a verandah of turned pillars facing the pool
    boxr(HARD, 'granite', 3.85, -2.5, -0.02, 5.0, 13.2, 0.45)
    boxr(HARD, 'paving', 3.9, -2.5, 0.45, 5.0, 13.2, 0.47)
    wall('plaster', 'y', 5.0, -2.5, 13.2, 0.25, 0.47, 3.1, [(1.2, 1.4, 0.49, 2.6), (5.0, 1.4, 0.49, 2.6), (8.8, 1.4, 0.49, 2.6)], base=0.25)
    boxr(HARD, 'plaster', 8.2, -2.5, 0.0, 9.0, 13.2, 3.1)
    for y in (-1.6, 1.4, 4.4, 7.4, 10.4, 12.9):
        turned_post(4.2, y, 0.47, 2.92, R=0.1)
    boxr(HARD, 'wood_y', 4.08, -2.6, 2.92, 4.32, 13.3, 3.12)
    hip_roof('RoofWing', 3.75, -3.2, 9.6, 13.65, 3.12, 1.7)

def build_boundary():
    x = BOUND_X
    boxr(HARD, 'plaster', x - 0.125, -5, 0, x + 0.125, 13.9, 2.4)
    boxr(HARD, 'granite', x - 0.17, -5, 2.4, x + 0.17, 13.9, 2.48)
    boxr(HARD, 'granite', x + 0.125, -5, 0, x + 0.145, 13.9, 0.32)
    for y in (-0.5, 2.2, 4.9, 7.6, 10.3, 12.9):
        boxr(HARD, 'iron', x + 0.12, y - 0.11, 0.36, x + 0.15, y + 0.11, 0.56)          # recessed housing
        boxr(HARD, 'em_g0', x + 0.15, y - 0.08, 0.40, x + 0.155, y + 0.08, 0.52)
        light(0, 'SPOT', (x + 0.2, y, 0.55), (-0.18, 0, 1), 22.0, 0.03, spot=70, blend=0.9)
        light(0, 'SPOT', (x + 0.2, y, 0.38), (-0.35, 0, -1), 7.0, 0.03, spot=80, blend=0.9)

# ---------------------------------------------------------------- canopy over the deck
def build_canopy():
    x0, x1 = -3.55, 3.55; ye, ze = 9.05, 2.98
    for x in (-3.05, 3.05): turned_post(x, 9.3, DECK_Z, 2.80, R=0.1)
    boxr(HARD, 'wood_x', x0 + 0.05, 9.2, 2.80, x1 - 0.05, 9.4, 2.98)
    boxr(HARD, 'wood_x', x0 + 0.05, 12.25, BRICK_TOP + 0.06, x1 - 0.05, 12.55, BRICK_TOP + 0.24)
    run = 12.6 - ye; rise = (BRICK_TOP + 0.30) - ze
    lean_to('Canopy', x0, x1, ye, ze, run, rise)
    xd = Vector((1, 0, 0)); yd = Vector((0, run, rise)).normalized(); n = xd.cross(yd); o = Vector((x0, ye, ze))
    for lx in (1.0, 2.7, 4.4, 6.1):
        p = o + xd * lx + yd * 0.85 - n * 0.002
        SOFT.cyl('iron', p, p - n * 0.02, 0.06, seg=14)
        SOFT.cyl('em_g2', p - n * 0.02, p - n * 0.024, 0.045, seg=14)
        light(2, 'SPOT', p - n * 0.04, (0, 0.12, -1), 45.0, 0.03, spot=75, blend=0.85, color=K3000)

# ---------------------------------------------------------------- furniture
def tub_chair(c, face):
    """Rattan tub armchair, opening toward `face` (radians, direction it looks)."""
    c = Vector(c); R = rotz(face + math.pi / 2)   # local -y is the front
    vs = []; fs = []; m = 30; a0, a1 = math.radians(-25), math.radians(205)
    prof_n = 5
    for k in range(m + 1):
        a = a0 + (a1 - a0) * k / m
        back = max(0.0, math.sin(a))                    # 1 at the back (+y local), 0 at the arms
        h = 0.62 + 0.16 * back ** 1.5
        ring = [(0.43, 0.02), (0.47, h - 0.04), (0.45, h), (0.38, h - 0.02), (0.36, 0.40)]
        for (r, z) in ring:
            vs.append(c + R @ Vector((r * math.cos(a), r * math.sin(a), z)))
    for k in range(m):
        for i in range(prof_n - 1):
            p = k * prof_n + i; q = (k + 1) * prof_n + i
            fs.append((p, q, q + 1, p + 1))
    fs.append(tuple(range(prof_n - 1, -1, -1))); fs.append(tuple(m * prof_n + i for i in range(prof_n)))
    SOFT.raw('rattan', vs, fs)
    SOFT.lathe('rattan', [(0, 0.0), (0.40, 0.0), (0.43, 0.02), (0.38, 0.38), (0, 0.38)], c, seg=24)
    SOFT.lathe('cushion', [(0, 0.38), (0.33, 0.38), (0.37, 0.41), (0.375, 0.45), (0.36, 0.49), (0.32, 0.505), (0, 0.51)], c, seg=24)
    for a in (55, 90, 125):
        ar = math.radians(a); p = c + R @ Vector((0.27 * math.cos(ar), 0.27 * math.sin(ar), 0.66))
        SOFT.sphere('cushion', p, 0.16, seg=14, ring=8, scale=(1.05, 0.55, 1.0), M=R @ rotz(ar - math.pi / 2))

def build_furniture():
    z = DECK_Z
    tub_chair((-0.95, 10.75, z), math.radians(-90 + 22))
    tub_chair((0.95, 10.75, z), math.radians(-90 - 22))
    SOFT.lathe('rattan', [(0, 0), (0.22, 0), (0.25, 0.04), (0.21, 0.36), (0, 0.36)], (0, 10.15, z), seg=24)
    SOFT.lathe('table_top', [(0, 0.36), (0.40, 0.36), (0.42, 0.38), (0.40, 0.40), (0, 0.40)], (0, 10.15, z), seg=32)
    SOFT.lathe('pot', [(0, 0), (0.06, 0), (0.1, 0.03), (0.12, 0.10), (0.09, 0.16), (0.05, 0.19), (0.06, 0.22), (0, 0.21)], (0.12, 10.1, z + 0.40), seg=18)
    # big terracotta urns on the deck corners
    for (x, y) in ((-2.75, 9.55), (2.75, 9.55)):
        pot_plant((x, y, z), 0.32, 0.62, seed=int(x * 10) + 99)
    pot_plant((-3.1, 0.35, 0.0), 0.28, 0.5, seed=5)

def pot_plant(c, r, h, seed):
    c = Vector(c); rr = random.Random(seed)
    SOFT.lathe('pot', [(0, 0), (r * 0.6, 0), (r * 0.9, h * 0.25), (r, h * 0.6), (r * 0.82, h * 0.92), (r * 0.9, h), (r * 0.8, h), (r * 0.78, h - 0.03), (0, h - 0.03)], c, seg=24)
    LEAF.lathe('soil', [(0, h - 0.06), (r * 0.8, h - 0.06), (0, h - 0.055)], c, seg=12)
    for i in range(70):
        u = rr.random(); a = rr.uniform(0, 2 * math.pi); rad = r * 0.7 * math.sqrt(u)
        base = c + Vector((rad * math.cos(a), rad * math.sin(a), h - 0.05))
        L = rr.uniform(0.35, 0.6); el = math.radians(rr.uniform(35, 80)); az = a + rr.uniform(-0.5, 0.5)
        dirv = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        leaf_blade(LEAF, 'palm_leaf', base, dirv, L, L * 0.22, droop=0.35, seg=5)

def leaf_blade(bag, kind, base, dirv, L, Wd, droop=0.3, seg=6, fold=0.25):
    """A simple lance-shaped leaf: a strip of quads along a drooping midrib with a slight V fold."""
    dirv = dirv.normalized(); side = dirv.cross(Vector((0, 0, 1)))
    if side.length < 1e-4: side = Vector((1, 0, 0))
    side.normalize(); up = side.cross(dirv)
    vs = []; fs = []
    for i in range(seg + 1):
        t = i / seg; p = base + dirv * (L * t) - Vector((0, 0, droop * L * t * t))
        w = Wd * math.sin(math.pi * min(1.0, 0.12 + 0.88 * t)) * (1 - 0.15 * t)
        mid = p + up * (fold * w * 0.3)
        vs += [p - side * w / 2, mid, p + side * w / 2]
    for i in range(seg):
        a = i * 3; b = a + 3
        fs.append((a, b, b + 1, a + 1)); fs.append((a + 1, b + 1, b + 2, a + 2))
    bag.raw(kind, vs, fs)

# ---------------------------------------------------------------- plants
def coconut_palm(base, H, lean_dir, lean, seed, uplight=False):
    rr = random.Random(seed); base = Vector(base); ld = Vector((lean_dir[0], lean_dir[1], 0)).normalized()
    pts = []; n = 28
    for i in range(n + 1):
        t = i / n; off = lean * (t ** 1.7)
        pts.append(base + ld * off + Vector((0, 0, t * H)))
    SOFT.tube('palm_trunk', pts, 0.0, seg=12, rfun=lambda t: 0.14 + 0.06 * (1 - t) + 0.10 * max(0.0, 0.12 - t) / 0.12)
    top = pts[-1]
    SOFT.sphere('palm_trunk', top + Vector((0, 0, 0.1)), 0.2, seg=12, ring=7, scale=(1, 1, 1.5))
    for k in range(7):
        a = 2 * math.pi * k / 7 + rr.random(); p = top + Vector((0.16 * math.cos(a), 0.16 * math.sin(a), -0.12 - rr.random() * 0.12))
        SOFT.sphere('coconut', p, 0.1, seg=10, ring=6)
    nf = 20
    for k in range(nf):
        az = 2 * math.pi * k / nf + rr.uniform(-0.12, 0.12); el = rr.uniform(-0.25, 0.85); length = rr.uniform(3.4, 4.5)
        d0 = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        start = top + Vector((0, 0, 0.25)) + d0 * 0.15
        ns = 16; rach = []
        for i in range(ns + 1):
            t = i / ns; rach.append(start + d0 * (length * t) - Vector((0, 0, (0.9 + 0.4 * (1 - el)) * length * 0.42 * t * t)))
        LEAF.tube('palm_trunk' if False else 'banana_stem', rach, 0.0, seg=5, rfun=lambda t: 0.035 * (1 - t) + 0.006)
        side0 = d0.cross(Vector((0, 0, 1)))
        if side0.length < 1e-3: side0 = Vector((1, 0, 0))
        side0.normalize()
        nl = 30
        for j in range(4, nl):
            t = j / nl; i = min(ns - 1, int(t * ns)); f = t * ns - i
            p = rach[i].lerp(rach[i + 1], f); T = (rach[i + 1] - rach[i]).normalized()
            sd = T.cross(Vector((0, 0, 1)))
            sd = sd.normalized() if sd.length > 1e-3 else side0
            lf = 1.05 * math.sin(math.pi * (0.08 + 0.92 * t)) ** 0.7 + 0.12
            for s in (-1, 1):
                dl = (sd * s * 0.85 + T * 0.45 + Vector((0, 0, -0.35 - 0.35 * t))).normalized()
                jit = rr.uniform(-0.12, 0.12)
                dl = (dl + Vector((0, 0, jit))).normalized()
                tip = p + dl * lf - Vector((0, 0, 0.12 * lf))
                mid = p + dl * (lf * 0.5)
                w = 0.035
                LEAF.raw('palm_leaf', [p - T * w, p + T * w, mid + T * w * 0.9, mid - T * w * 0.9, tip], [(0, 1, 2, 3), (3, 2, 4)])
    if uplight:
        lp = base + Vector((0.45, -0.45, 0.06))
        SOFT.cyl('iron', lp - Vector((0, 0, 0.06)), lp + Vector((0, 0, 0.02)), 0.07, seg=12)
        SOFT.cyl('em_g1', lp + Vector((0, 0, 0.02)), lp + Vector((0, 0, 0.025)), 0.05, seg=12)
        tgt = top - Vector((0, 0, 2.2)); d = (tgt - lp).normalized()
        light(1, 'SPOT', lp + Vector((0, 0, 0.06)), d, 700.0, 0.03, spot=34, blend=0.6, color=K3000)

def banana(base, H, seed, fan=False):
    rr = random.Random(seed); base = Vector(base)
    top = base + Vector((0, 0, H * (0.55 if not fan else 0.45)))
    SOFT.lathe('banana_stem', [(0, 0), (0.16, 0), (0.13, (top - base).z * 0.5), (0.10, (top - base).z), (0, (top - base).z)], base, seg=14)
    nl = 8 if not fan else 11
    for k in range(nl):
        if fan:
            az = math.radians(15) + (math.pi if k % 2 else 0.0); el = math.radians(20 + 60 * (k / nl))
            sidesign = 1 if k % 2 else -1
            d0 = Vector((math.cos(az) * math.cos(el) * sidesign * 0 + math.cos(math.radians(15)) * math.cos(el) * (1 if k % 2 else -1),
                         math.sin(math.radians(15)) * math.cos(el) * (1 if k % 2 else -1), math.sin(el)))
            pet = 1.1
        else:
            az = 2 * math.pi * k / nl + rr.uniform(-0.3, 0.3); el = math.radians(rr.uniform(30, 70))
            d0 = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el))); pet = 0.35
        p0 = top + Vector((0, 0, rr.uniform(-0.1, 0.25)))
        p1 = p0 + d0 * pet
        SOFT.cyl('banana_stem', p0, p1, 0.035, seg=6)
        L = rr.uniform(1.5, 2.0) * (1.0 if not fan else 1.15)
        leaf_blade(LEAF, 'banana_leaf', p1, d0 + Vector((0, 0, -0.1)), L, 0.5 if not fan else 0.42, droop=0.32 if not fan else 0.12, seg=9, fold=0.4)

def build_plants():
    coconut_palm((-4.6, 3.2, 0.03), 8.6, (0.6, -0.2), 1.1, 11, uplight=True)
    coconut_palm((-5.2, 7.4, 0.03), 11.5, (0.3, 0.6), 0.9, 12, uplight=True)
    coconut_palm((-1.2, 24.5, 0.0), 13.5, (-0.4, -0.3), 1.0, 13)
    coconut_palm((5.2, 23.5, 0.0), 12.0, (0.5, -0.4), 1.2, 14)
    coconut_palm((10.5, 15.5, 0.0), 11.0, (-0.6, -0.2), 1.0, 15)
    coconut_palm((-9.0, 18.0, 0.0), 12.5, (0.6, -0.3), 1.3, 16)
    banana((-4.3, 12.6, 0.0), 3.4, 21, fan=True)                # traveller's palm beside the brick wall
    banana((3.45, 11.6, 0.0), 3.0, 22)
    banana((-5.7, 11.0, 0.0), 2.8, 23)
    pot_plant((-3.35, 8.8, 0.0), 0.3, 0.55, seed=31)

# ---------------------------------------------------------------- stage 6: fallen leaves and frangipani along the stone edge
def build_litter():
    rr = random.Random(SEED + 606)
    x0, y0, x1, y1 = POOL
    def flower(p, rot, kind_scale=1.0):
        for k in range(5):
            a = rot + 2 * math.pi * k / 5
            d = Vector((math.cos(a), math.sin(a), 0.0))
            sd = Vector((-d.y, d.x, 0))
            q0 = p + Vector((0, 0, 0.002)); tip = p + d * 0.045 + Vector((0, 0, 0.012))
            LEAF.raw('petal', [q0, q0 + d * 0.02 + sd * 0.016, tip, q0 + d * 0.02 - sd * 0.016 + d * 0.012], [(0, 1, 2, 3)])
        LEAF.sphere('petal_c', p + Vector((0, 0, 0.006)), 0.008, seg=6, ring=4)
    def dry(p, rot, L):
        d = Vector((math.cos(rot), math.sin(rot), 0)); sd = Vector((-d.y, d.x, 0))
        vs = [p - d * L / 2, p - d * L / 4 + sd * L * 0.18 + Vector((0, 0, 0.006)), p + d * L / 4 + sd * L * 0.16 + Vector((0, 0, 0.01)), p + d * L / 2 + Vector((0, 0, 0.012)),
              p + d * L / 4 - sd * L * 0.16 + Vector((0, 0, 0.01)), p - d * L / 4 - sd * L * 0.18 + Vector((0, 0, 0.006)), p + Vector((0, 0, 0.004))]
        LEAF.raw('leaf_dry', vs, [(0, 1, 6, 5), (1, 2, 6), (2, 3, 4, 6), (4, 5, 6)])
    edges = [((x0 - COPING + 0.05, y0 - 0.3), (x1 + COPING - 0.05, y0 - 0.1)), ((x0 - 0.35, y0 + 0.2), (x0 - 0.05, y1 - 0.2)), ((x1 + 0.05, y0 + 0.2), (x1 + 0.35, y1 - 0.2))]
    for k in range(70):
        (ax, ay), (bx, by) = edges[k % 3]
        p = Vector((rr.uniform(ax, bx), rr.uniform(ay, by), COPING_Z + 0.001))
        if rr.random() < 0.55: flower(p, rr.uniform(0, 6.3))
        else: dry(p, rr.uniform(0, 6.3), rr.uniform(0.08, 0.16))
    for k in range(25):     # on the paving around, thinning out
        p = Vector((rr.uniform(-3.6, 3.4), rr.uniform(-0.9, 0.7), 0.001))
        if rr.random() < 0.5: flower(p, rr.uniform(0, 6.3))
        else: dry(p, rr.uniform(0, 6.3), rr.uniform(0.08, 0.16))
    for k in range(9):      # a few floating
        p = Vector((rr.uniform(x0 + 0.3, x1 - 0.3), rr.uniform(y0 + 0.3, y1 - 1.5), WATER_Z + 0.001))
        flower(p, rr.uniform(0, 6.3)) if k % 2 else dry(p, rr.uniform(0, 6.3), 0.12)

# ---------------------------------------------------------------- stage 0: toy blocks
def build_toy():
    T = HARD
    boxr(T, 'toy_ground', -60, -5, -0.3, 60, 80, 0)
    boxr(T, 'toy_pool', POOL[0], POOL[1], 0, POOL[2], POOL[3], 0.02)
    boxr(T, 'toy_deck', DECK[0], POOL[3], 0, DECK[2], DECK[3], DECK_Z)
    boxr(T, 'toy_wall', BRICK[0], BRICK[1], 0, BRICK[2], BRICK[3], BRICK_TOP)
    for c in NICHES: boxr(T, 'toy_niche', c - NICHE_W / 2, BRICK[1] - 0.02, NICHE_Z[0], c + NICHE_W / 2, BRICK[1], NICHE_Z[1])
    boxr(T, 'toy_villa', -6.2, 14.0, 0, 5.0, 22, 3.5); boxr(T, 'toy_villa', -4.0, 16.0, 3.5, 3.0, 22, 6.9)
    boxr(T, 'toy_villa', 5.0, -2.5, 0, 9.0, 13.2, 3.1)
    boxr(T, 'toy_roof', -4.9, 14.2, 6.9, 3.9, 22.9, 8.4); boxr(T, 'toy_roof', 3.75, -3.2, 3.1, 9.6, 13.65, 4.2)
    boxr(T, 'toy_roof', -3.55, 9.05, 2.95, 3.55, 12.6, 3.25)
    boxr(T, 'toy_roof', -6.75, 13.6, 3.5, -4.0, 22.5, 4.4); boxr(T, 'toy_roof', 3.0, 13.6, 3.5, 5.45, 22.5, 4.4)
    for x in (-3.05, 3.05): boxr(T, 'toy_post', x - 0.1, 9.2, DECK_Z, x + 0.1, 9.4, 2.95)
    for y in (-1.6, 1.4, 4.4, 7.4, 10.4, 12.9): boxr(T, 'toy_post', 4.1, y - 0.1, 0, 4.3, y + 0.1, 3.1)
    boxr(T, 'toy_bound', BOUND_X - 0.125, -5, 0, BOUND_X + 0.125, 13.9, 2.4)
    boxr(T, 'toy_lawn', -6.37, 1.0, 0, -3.4, 8.2, 0.035)
    for (x, y, H) in ((-4.6, 3.2, 8.6), (-5.2, 7.4, 11.5), (-1.2, 24.5, 13.5), (5.2, 23.5, 12.0), (10.5, 15.5, 11.0), (-9.0, 18.0, 12.5)):
        boxr(T, 'toy_trunk', x - 0.15, y - 0.15, 0, x + 0.15, y + 0.15, H); boxr(T, 'toy_leaf', x - 2.2, y - 2.2, H - 0.8, x + 2.2, y + 2.2, H + 0.4)
    for (x, y, H) in ((-4.3, 12.6, 3.4), (3.45, 11.6, 3.0), (-5.7, 11.0, 2.8)): boxr(T, 'toy_leaf2', x - 0.8, y - 0.8, 0, x + 0.8, y + 0.8, H)
    for x in (-0.95, 0.95):
        boxr(T, 'toy_chair', x - 0.43, 10.35, DECK_Z, x + 0.43, 11.2, DECK_Z + 0.75); boxr(T, 'toy_cushion', x - 0.35, 10.38, DECK_Z + 0.4, x + 0.35, 10.95, DECK_Z + 0.52)
    boxr(T, 'toy_table', -0.4, 9.8, DECK_Z, 0.4, 10.5, DECK_Z + 0.4)

# ---------------------------------------------------------------- light, world, render
def world_grad(zen, hor, strength, ground=None):
    w = bpy.data.worlds.new('W'); scene.world = w; w.use_nodes = True; nt = w.node_tree
    for n in list(nt.nodes):
        if n.type != 'OUTPUT_WORLD': nt.nodes.remove(n)
    out = nt.nodes['World Output']; bg = nd(nt, 'ShaderNodeBackground', Strength=strength)
    tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nd(nt, 'ShaderNodeSeparateXYZ'); lk(nt, tc.outputs['Generated'], sp.inputs[0])
    st = [(0.0, (*(ground or hor), 1)), (0.48, (*hor, 1)), (0.62, (*[0.5 * (a + b) for a, b in zip(hor, zen)], 1)), (0.85, (*zen, 1)), (1.0, (*zen, 1))]
    r = ramp(nt, math_(nt, 'ADD', math_(nt, 'MULTIPLY', sp.outputs['Z'], 0.5), 0.5), st)
    lk(nt, r, bg.inputs['Color']); lk(nt, bg, out.inputs['Surface']); return nt

def sun(strength, elev=38, az=-35, color=(1.0, 0.96, 0.9), angle=1.5):
    s = bpy.data.lights.new('Sun', 'SUN'); s.energy = strength; s.angle = math.radians(angle); s.color = color
    so = bpy.data.objects.new('Sun', s); COL.objects.link(so)
    e, a = math.radians(elev), math.radians(az)
    d = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), -math.sin(e)))   # direction the light travels (toward +y = away from camera)
    so.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def lights_and_world():
    if S == 0:
        world_grad((0.35, 0.55, 0.95), (0.75, 0.85, 1.0), 1.0); sun(4.0); return
    if S == 1:
        world_grad((0.85, 0.87, 0.90), (0.95, 0.96, 0.98), 1.25, ground=(0.5, 0.5, 0.5)); return
    if S in (2, 3):
        world_grad((0.25, 0.45, 0.85), (0.70, 0.80, 0.95), 1.0); sun(4.0); return
    # blue hour: the sun is down; deep blue zenith, a soft warm band low in the west, a cool fill from the sky dome
    world_grad((0.020, 0.050, 0.17), (0.24, 0.27, 0.42), 1.4, ground=(0.03, 0.035, 0.05))
    fill = bpy.data.lights.new('SkyFill', 'AREA'); fill.shape = 'DISK'; fill.size = 40.0; fill.energy = 2600.0; fill.color = (0.40, 0.55, 1.0)
    fo = bpy.data.objects.new('SkyFill', fill); fo.location = (2, -6, 26); fo.rotation_euler = (math.radians(20), 0, 0); COL.objects.link(fo)
    for i, L in enumerate(LIGHTS):
        if L['g'] >= LIT: continue
        ld = bpy.data.lights.new(f"G{L['g']}_{i}", L['typ'])
        ld.energy = L['e']; ld.color = L['color']
        if L['typ'] == 'AREA':
            ld.shape = 'RECTANGLE'; ld.size = L['size']; ld.size_y = L['size_y'] or L['size']
            if S >= 5: ld.spread = math.radians(110)
        else:
            ld.shadow_soft_size = L['size'] if S < 5 else L['size'] * 0.5
        if L['typ'] == 'SPOT':
            ld.spot_size = math.radians(L['spot']); ld.spot_blend = L['blend']
        lo = bpy.data.objects.new(ld.name, ld); lo.location = L['loc']
        lo.rotation_euler = L['d'].normalized().to_track_quat('-Z', 'Y').to_euler(); COL.objects.link(lo)

def add_volume():
    b = Bag(); b.box('haze', (1, 12, 7.5), (34, 40, 16)); ob = b.build('Haze'); ob.visible_shadow = False

def finalize_render():
    sc = scene; sc.render.engine = 'CYCLES'; cy = sc.cycles
    sc.render.resolution_x = 1080; sc.render.resolution_y = 1920; sc.render.resolution_percentage = max(1, A.pct)
    cy.samples = A.samples; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.01; cy.adaptive_min_samples = 16
    cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    cy.max_bounces = 12; cy.diffuse_bounces = 4; cy.glossy_bounces = 6; cy.transmission_bounces = 10; cy.volume_bounces = 1; cy.transparent_max_bounces = 8
    cy.caustics_reflective = S >= 5; cy.caustics_refractive = S >= 5; cy.blur_glossy = 0.6
    cy.sample_clamp_indirect = 6.0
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
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0 if S < 4 else 0.6
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_depth = '8'
    sc.render.filepath = A.out

def camera():
    cd = bpy.data.cameras.new('Cam'); cd.lens = CAM_LENS; cd.sensor_width = 36; cd.sensor_fit = 'HORIZONTAL'; cd.clip_start = 0.05; cd.clip_end = 500
    co = bpy.data.objects.new('Cam', cd); co.location = CAM_POS; co.rotation_euler = (CAM_TGT - CAM_POS).to_track_quat('-Z', 'Y').to_euler()
    COL.objects.link(co); scene.camera = co
    if S >= 7:
        cd.dof.use_dof = True; cd.dof.focus_distance = (FOCUS_PT - CAM_POS).length; cd.dof.aperture_fstop = 0.7
        cd.dof.aperture_blades = 0          # 0 blades = perfectly round bokeh
    return co

def compositor():
    scene.render.compositor_device = 'CPU'
    ng = bpy.data.node_groups.new('Comp', 'CompositorNodeTree'); scene.compositing_node_group = ng
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    rl = ng.nodes.new('CompositorNodeRLayers'); go = ng.nodes.new('NodeGroupOutput')
    gl = ng.nodes.new('CompositorNodeGlare')
    for k, v in (('Type', 'Bloom'), ('Quality', 'High'), ('Threshold', 0.9), ('Strength', 0.45), ('Size', 0.5), ('Saturation', 1.0), ('Smoothness', 0.4)):
        try: gl.inputs[k].default_value = v
        except Exception as e: print('glare', k, e)
    gl2 = ng.nodes.new('CompositorNodeGlare')
    for k, v in (('Type', 'Fog Glow'), ('Quality', 'High'), ('Threshold', 1.5), ('Strength', 0.25), ('Size', 7)):
        try: gl2.inputs[k].default_value = v
        except Exception as e: print('glare2', k, e)
    cb = ng.nodes.new('CompositorNodeColorBalance')
    try: cb.inputs['Type'].default_value = 'Lift/Gamma/Gain'
    except Exception: pass
    try:
        cb.inputs[4].default_value = (0.98, 0.99, 1.03, 1); cb.inputs[6].default_value = (1.0, 1.0, 1.02, 1); cb.inputs[8].default_value = (1.05, 1.0, 0.95, 1)
    except Exception as e: print('cb', e)
    cu = ng.nodes.new('CompositorNodeBrightContrast')
    try: cu.inputs['Brightness'].default_value = 0.0; cu.inputs['Contrast'].default_value = 0.14
    except Exception as e: print('bc', e)
    ng.links.new(rl.outputs['Image'], gl.inputs['Image']); ng.links.new(gl.outputs[0], gl2.inputs['Image'])
    ng.links.new(gl2.outputs[0], cb.inputs['Image']); ng.links.new(cb.outputs[0], cu.inputs['Image']); ng.links.new(cu.outputs[0], go.inputs[0])

# ================================================================= main
t0 = time.time()
camera()
if S == 0:
    build_toy(); HARD.build('Toy')
else:
    build_ground(); build_pool(); build_deck(); build_brick(); build_canopy()
    build_villa(); build_wing(); build_boundary(); build_furniture(); build_plants()
    if S >= 6: build_litter()
    HARD.build('Hard', bevel=0.006); SOFT.build('Soft', smooth=True); LEAF.build('Leaves', smooth=True)
    WATER.build('Water')
    if S >= 6: add_volume()
lights_and_world()
finalize_render()
if S >= 7: compositor()
print(f'[villa] stage {S}: built in {time.time() - t0:.1f}s, objects {len(bpy.data.objects)}, lights {sum(1 for o in bpy.data.objects if o.type == "LIGHT")}', flush=True)
t1 = time.time()
bpy.ops.render.render(write_still=True)
print(f'[villa] stage {S}: render {time.time() - t1:.1f}s -> {A.out}', flush=True)
