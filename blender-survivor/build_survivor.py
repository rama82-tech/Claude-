"""
"The Last Survivor" — procedural Blender character (Blender 5.x).

Builds the character from the design sheet: dark-slate padded jacket, olive cargo
pants, brown leather boots and thigh holster, big canvas backpack with bedroll,
water bottle and rope, pistol and flashlight. Everything is rigged to one armature
(with finger bones) and five poses are stored as actions: Front, Side (aim),
Back, Sprint and Shove.

Run inside Blender:      blender -b -P build_survivor.py -- --out OUTDIR [--render]
or with the bpy module:  python build_survivor.py --out OUTDIR [--render]
Outputs: last_survivor.blend, last_survivor.glb, and (with --render) pose_*.png
With --zombie: zombie.blend, zombie.glb, zombie_*.png (rotted skin, torn bloody clothes, no gear,
clips ZIdle, ZWalk, ZRun, ZAttack, ZHit, ZDeath)
"""
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix, Quaternion, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
OUT = os.path.abspath(argv[argv.index('--out') + 1]) if '--out' in argv else os.getcwd()
DO_RENDER = '--render' in argv
SAMPLES = int(argv[argv.index('--samples') + 1]) if '--samples' in argv else 96
ZOMBIE = '--zombie' in argv          # build the infected variant (same body and rig, no gear, zombie clips)
NAME = 'zombie' if ZOMBIE else 'last_survivor'
os.makedirs(OUT, exist_ok=True)
random.seed(9)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = scene.collection
V = Vector

# ---------------------------------------------------------------- materials
def _bsdf(m):
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

def _mix_rgb(nt, fac, a, b):
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    ins = [i for i in mx.inputs if i.type == 'RGBA']
    ins[0].default_value = (*a, 1) if len(a) == 3 else a
    ins[1].default_value = (*b, 1) if len(b) == 3 else b
    nt.links.new(fac, mx.inputs[0])
    return next(o for o in mx.outputs if o.type == 'RGBA'), ins

def new_mat(name, color, rough=0.8, metal=0.0, **kw):
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    p = _bsdf(m)
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    for k, v in kw.items(): p.inputs[k].default_value = v
    m.diffuse_color = (*color, 1)
    return m

def textured(name, c1, c2, rough=0.8, metal=0.0, scale=7.0, weave=280.0, bump=0.25, dirt=None, folds=0.0):
    """Two-tone noise (wear) + fine bump (weave/grain) + optional dirt layer."""
    m = new_mat(name, c1, rough, metal)
    nt = m.node_tree; p = _bsdf(m)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    n1 = nt.nodes.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = scale; n1.inputs['Detail'].default_value = 6
    nt.links.new(tc.outputs['Object'], n1.inputs['Vector'])
    col, _ = _mix_rgb(nt, n1.outputs['Fac'], c1, c2)
    if dirt:
        n3 = nt.nodes.new('ShaderNodeTexNoise'); n3.inputs['Scale'].default_value = 3.0; n3.inputs['Detail'].default_value = 8
        nt.links.new(tc.outputs['Object'], n3.inputs['Vector'])
        ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.5; ramp.color_ramp.elements[1].position = 0.72
        nt.links.new(n3.outputs['Fac'], ramp.inputs['Fac'])
        col, _ = _mix_rgb_link(nt, ramp.outputs['Color'], col, dirt)
    nt.links.new(col, p.inputs['Base Color'])
    n2 = nt.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = weave; n2.inputs['Detail'].default_value = 2
    nt.links.new(tc.outputs['Object'], n2.inputs['Vector'])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.002
    nt.links.new(n2.outputs['Fac'], bp.inputs['Height'])
    n4 = nt.nodes.new('ShaderNodeTexNoise'); n4.inputs['Scale'].default_value = 16; n4.inputs['Detail'].default_value = 3
    n4.inputs['Distortion'].default_value = 0.6; nt.links.new(tc.outputs['Object'], n4.inputs['Vector'])
    bp2 = nt.nodes.new('ShaderNodeBump'); bp2.inputs['Strength'].default_value = folds; bp2.inputs['Distance'].default_value = 0.01
    nt.links.new(n4.outputs['Fac'], bp2.inputs['Height']); nt.links.new(bp.outputs['Normal'], bp2.inputs['Normal'])
    nt.links.new(bp2.outputs['Normal'], p.inputs['Normal'])
    return m

def _mix_rgb_link(nt, fac, a_socket, b_color):
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    ins = [i for i in mx.inputs if i.type == 'RGBA']
    nt.links.new(a_socket, ins[0]); ins[1].default_value = (*b_color, 1)
    nt.links.new(fac, mx.inputs[0])
    return next(o for o in mx.outputs if o.type == 'RGBA'), ins

def emissive(name, color, strength, alpha=None):
    m = new_mat(name, color, 0.5)
    p = _bsdf(m)
    p.inputs['Emission Color'].default_value = (*color, 1); p.inputs['Emission Strength'].default_value = strength
    if alpha is not None:
        p.inputs['Alpha'].default_value = alpha
        try: m.blend_method = 'BLEND'
        except Exception: pass
    return m

MAT = {
  'jacket':  textured('Jacket', (0.058, 0.07, 0.09), (0.03, 0.037, 0.05), 0.8, scale=5, weave=320, bump=0.3, dirt=(0.07, 0.062, 0.05), folds=0.35),
  'jacket2': textured('JacketDark', (0.032, 0.038, 0.048), (0.02, 0.024, 0.03), 0.8, scale=8, weave=320, bump=0.3),
  'shirt':   textured('Shirt', (0.035, 0.037, 0.04), (0.02, 0.02, 0.022), 0.9, weave=400),
  'pants':   textured('Pants', (0.085, 0.085, 0.048), (0.05, 0.05, 0.03), 0.88, scale=5, weave=300, bump=0.3, dirt=(0.1, 0.08, 0.055), folds=0.4),
  'pants2':  textured('PantsDark', (0.055, 0.055, 0.034), (0.035, 0.035, 0.022), 0.75, scale=9),
  'leather': textured('Leather', (0.13, 0.062, 0.028), (0.06, 0.028, 0.012), 0.5, scale=10, weave=90, bump=0.15),
  'boot':    textured('BootLeather', (0.14, 0.07, 0.032), (0.065, 0.033, 0.015), 0.55, scale=9, weave=80, bump=0.2, dirt=(0.11, 0.09, 0.07), folds=0.3),
  'sole':    new_mat('Sole', (0.025, 0.022, 0.02), 0.85),
  'canvas':  textured('Canvas', (0.17, 0.14, 0.072), (0.09, 0.075, 0.04), 0.9, scale=5, weave=260, bump=0.35, dirt=(0.12, 0.1, 0.07), folds=0.3),
  'canvas2': textured('CanvasDark', (0.11, 0.1, 0.055), (0.065, 0.06, 0.035), 0.9, scale=6, weave=260, bump=0.3),
  'webbing': textured('Webbing', (0.1, 0.075, 0.04), (0.055, 0.042, 0.024), 0.85, scale=12, weave=500, bump=0.35),
  'bedroll': textured('Bedroll', (0.15, 0.125, 0.065), (0.08, 0.068, 0.036), 0.9, scale=4, weave=200, bump=0.3, folds=0.3),
  'gunmetal': new_mat('Gunmetal', (0.025, 0.026, 0.03), 0.32, 0.85),
  'gungrip': new_mat('GunGrip', (0.02, 0.02, 0.02), 0.7),
  'flash':   new_mat('FlashlightBody', (0.02, 0.02, 0.022), 0.35, 0.7),
  'lens':    emissive('Lens', (1.0, 0.93, 0.75), 25),
  'bottle':  new_mat('Aluminium', (0.55, 0.55, 0.52), 0.35, 1.0),
  'rope':    textured('Rope', (0.42, 0.34, 0.2), (0.28, 0.22, 0.13), 0.9, scale=40, weave=600, bump=0.5),
  'brass':   new_mat('Buckle', (0.35, 0.3, 0.2), 0.35, 1.0),
  'hair':    new_mat('Hair', (0.035, 0.026, 0.02), 0.45, **{'Sheen Weight': 0.4}),
  'brow':    new_mat('Brow', (0.03, 0.022, 0.017), 0.6),
  'eyewhite': new_mat('EyeWhite', (0.42, 0.38, 0.34), 0.15),
  'iris':    new_mat('Iris', (0.09, 0.055, 0.03), 0.1),
  'pupil':   new_mat('Pupil', (0.005, 0.005, 0.005), 0.05),
  'lips':    new_mat('Lips', (0.33, 0.17, 0.13), 0.5),
  'ring':    emissive('HUDRing', (0.3, 0.5, 0.85), 0.9),
  'ring2':   emissive('HUDRingDim', (0.25, 0.42, 0.75), 0.45),
}
# skin with darker stubble on the jaw (object-space mask, head object sits at the origin)
def skin_material():
    m = new_mat('Skin', (0.48, 0.29, 0.2), 0.5, **{'Subsurface Weight': 0.18})
    nt = m.node_tree; p = _bsdf(m)
    p.inputs['Subsurface Radius'].default_value = (0.9, 0.45, 0.25); p.inputs['Subsurface Scale'].default_value = 0.004
    tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Object'], sep.inputs[0])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 1.632; mr.inputs['From Max'].default_value = 1.605
    nt.links.new(sep.outputs['Z'], mr.inputs['Value'])
    mr2 = nt.nodes.new('ShaderNodeMapRange'); mr2.inputs['From Min'].default_value = -0.02; mr2.inputs['From Max'].default_value = -0.06
    nt.links.new(sep.outputs['Y'], mr2.inputs['Value'])
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
    nt.links.new(mr.outputs['Result'], mul.inputs[0]); nt.links.new(mr2.outputs['Result'], mul.inputs[1])
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 900
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    mul2 = nt.nodes.new('ShaderNodeMath'); mul2.operation = 'MULTIPLY'; mul2.inputs[1].default_value = 0.85
    nt.links.new(mul.outputs[0], mul2.inputs[0])
    # blotchy skin variation first, stubble on top
    n2 = nt.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 60
    nt.links.new(tc.outputs['Object'], n2.inputs['Vector'])
    mr3 = nt.nodes.new('ShaderNodeMapRange'); mr3.inputs['To Max'].default_value = 0.35
    nt.links.new(n2.outputs['Fac'], mr3.inputs['Value'])
    base, _ = _mix_rgb(nt, mr3.outputs['Result'], (0.48, 0.29, 0.2), (0.4, 0.21, 0.15))
    col2, _ = _mix_rgb_link(nt, mul2.outputs[0], base, (0.13, 0.105, 0.09))
    nt.links.new(col2, p.inputs['Base Color'])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.08; bp.inputs['Distance'].default_value = 0.001
    nt.links.new(nz.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], p.inputs['Normal'])
    return m
MAT['skin'] = skin_material()
MAT['skin2'] = new_mat('SkinPlain', (0.46, 0.28, 0.19), 0.5, **{'Subsurface Weight': 0.18, 'Subsurface Scale': 0.004})

def zombie_skin():
    """Grey-green dead skin with bruised blotches and dark veins."""
    m = new_mat('ZSkin', (0.29, 0.31, 0.22), 0.62, **{'Subsurface Weight': 0.05})
    nt = m.node_tree; p = _bsdf(m)
    p.inputs['Subsurface Radius'].default_value = (0.5, 0.45, 0.3); p.inputs['Subsurface Scale'].default_value = 0.003
    tc = nt.nodes.new('ShaderNodeTexCoord')
    n1 = nt.nodes.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 45; n1.inputs['Detail'].default_value = 6
    nt.links.new(tc.outputs['Object'], n1.inputs['Vector'])
    col, _ = _mix_rgb(nt, n1.outputs['Fac'], (0.31, 0.33, 0.23), (0.2, 0.19, 0.16))
    n2 = nt.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 9; n2.inputs['Detail'].default_value = 4
    nt.links.new(tc.outputs['Object'], n2.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.55; ramp.color_ramp.elements[1].position = 0.7
    nt.links.new(n2.outputs['Fac'], ramp.inputs['Fac'])
    col, _ = _mix_rgb_link(nt, ramp.outputs['Color'], col, (0.17, 0.11, 0.13))          # bruises
    vor = nt.nodes.new('ShaderNodeTexVoronoi'); vor.feature = 'DISTANCE_TO_EDGE'; vor.inputs['Scale'].default_value = 70
    nt.links.new(tc.outputs['Object'], vor.inputs['Vector'])
    vr = nt.nodes.new('ShaderNodeMapRange'); vr.inputs['From Min'].default_value = 0.025; vr.inputs['From Max'].default_value = 0.0
    vr.inputs['To Max'].default_value = 0.55
    nt.links.new(vor.outputs['Distance'], vr.inputs['Value'])
    col, _ = _mix_rgb_link(nt, vr.outputs['Result'], col, (0.1, 0.12, 0.13))              # veins
    nt.links.new(col, p.inputs['Base Color'])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.15; bp.inputs['Distance'].default_value = 0.002
    nt.links.new(n1.outputs['Fac'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], p.inputs['Normal'])
    return m

if ZOMBIE:
    MAT['jacket'] = textured('ZShirt', (0.15, 0.14, 0.12), (0.08, 0.075, 0.06), 0.9, scale=5, weave=320, bump=0.3, dirt=(0.11, 0.025, 0.018), folds=0.5)
    MAT['jacket2'] = textured('ZShirtDark', (0.075, 0.068, 0.058), (0.04, 0.036, 0.03), 0.9, scale=8, dirt=(0.09, 0.02, 0.015))
    MAT['shirt'] = MAT['jacket2']
    MAT['pants'] = textured('ZJeans', (0.055, 0.07, 0.1), (0.03, 0.04, 0.06), 0.9, scale=5, weave=300, bump=0.3, dirt=(0.09, 0.07, 0.05), folds=0.45)
    MAT['pants2'] = textured('ZJeansDark', (0.035, 0.045, 0.065), (0.02, 0.028, 0.04), 0.85, scale=9)
    MAT['skin'] = zombie_skin()
    MAT['skin2'] = new_mat('ZSkinPlain', (0.28, 0.3, 0.21), 0.6, **{'Subsurface Weight': 0.05, 'Subsurface Scale': 0.003})
    MAT['hair'] = new_mat('ZHair', (0.07, 0.065, 0.06), 0.75)
    MAT['brow'] = new_mat('ZBrow', (0.06, 0.055, 0.05), 0.75)
    MAT['eyewhite'] = new_mat('ZEyeWhite', (0.4, 0.33, 0.14), 0.2)
    MAT['iris'] = new_mat('ZIris', (0.55, 0.56, 0.5), 0.15)
    MAT['pupil'] = new_mat('ZPupil', (0.33, 0.33, 0.3), 0.15)
    MAT['lips'] = new_mat('ZLips', (0.12, 0.05, 0.045), 0.4)
MAT['blood'] = new_mat('Blood', (0.075, 0.012, 0.009), 0.4)
MAT['wound'] = new_mat('Wound', (0.17, 0.03, 0.025), 0.5)

# ---------------------------------------------------------------- geometry helpers
PARTS = []          # (object, skin spec) — rigged at the end
SUBSURF = {}

def make_obj(name, verts, faces, mat, subsurf=0, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    for poly in me.polygons: poly.use_smooth = smooth
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob)
    if mat: me.materials.append(mat)
    if subsurf: SUBSURF[ob.name] = subsurf
    return ob

def frame(t, ref):
    x = (ref - t * ref.dot(t))
    if x.length < 1e-6: x = (V((1, 0, 0)) - t * t.x)
    x.normalize(); y = t.cross(x).normalized()
    return x, y

def tube(name, pts, radii, mat, ref=V((1, 0, 0)), n=16, caps=True, subsurf=2, refs=None, arc=None):
    """Loft elliptical rings along a polyline. radii: r or (rx, ry); rx lies along `ref`.
    arc=(a0, a1) makes an open strip (e.g. a collar) instead of a closed ring."""
    pts = [V(p) for p in pts]; verts, faces = [], []
    closed = arc is None
    segs = n if closed else n + 1
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        x, y = frame(t, V(refs[i]) if refs else ref)
        r = radii[i]; rx, ry = (r, r) if not isinstance(r, (tuple, list)) else r
        for k in range(segs):
            a = (2 * math.pi * k / n) if closed else (arc[0] + (arc[1] - arc[0]) * k / n)
            verts.append(p + x * (math.cos(a) * rx) + y * (math.sin(a) * ry))
    for i in range(len(pts) - 1):
        for k in range(segs if closed else segs - 1):
            k2 = (k + 1) % segs
            faces.append((i * segs + k, i * segs + k2, (i + 1) * segs + k2, (i + 1) * segs + k))
    if caps and closed:
        for end, sgn in ((0, -1), (len(pts) - 1, 1)):
            c = len(verts); t = (pts[min(end + 1, len(pts) - 1)] - pts[max(end - 1, 0)]).normalized()
            verts.append(pts[end] + t * sgn * 0.15 * (radii[end] if not isinstance(radii[end], (tuple, list)) else min(radii[end])))
            for k in range(segs):
                k2 = (k + 1) % segs
                f = (end * segs + k, end * segs + k2, c)
                faces.append(f if sgn > 0 else f[::-1])
    return make_obj(name, verts, faces, mat, subsurf)

def bmesh_obj(name, bm, mat, subsurf=0, matrix=None, smooth=True):
    if matrix is not None: bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for poly in me.polygons: poly.use_smooth = smooth
    ob = bpy.data.objects.new(name, me); COLL.objects.link(ob)
    if mat: me.materials.append(mat)
    if subsurf: SUBSURF[ob.name] = subsurf
    return ob

def rbox(name, size, matrix, mat, bevel=0.01, seg=3, subsurf=0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=V(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.verts[:] + bm.edges[:], offset=min(bevel, min(size) * 0.49), segments=seg, affect='EDGES', profile=0.5)
    return bmesh_obj(name, bm, mat, subsurf, matrix)

def cyl(name, r, depth, matrix, mat, seg=24, r2=None, bevel=0.0, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > 0.8], offset=bevel, segments=2, affect='EDGES')
    ob = bmesh_obj(name, bm, mat, 0, matrix, smooth)
    for poly in ob.data.polygons: poly.use_smooth = smooth and abs(poly.normal.z) < 0.9
    return ob

def sphere(name, r, matrix, mat, seg=24, rings=16, scale=(1, 1, 1)):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    bmesh.ops.scale(bm, vec=V(scale), verts=bm.verts)
    return bmesh_obj(name, bm, mat, 0, matrix)

def torus(name, R, r, matrix, mat, seg=32, rseg=10, arc=2 * math.pi):
    verts, faces = [], []
    full = abs(arc - 2 * math.pi) < 1e-6
    n = seg if full else seg + 1
    for i in range(n):
        a = arc * i / seg
        c = V((math.cos(a) * R, math.sin(a) * R, 0))
        for j in range(rseg):
            b = 2 * math.pi * j / rseg
            verts.append(c + V((math.cos(a) * math.cos(b) * r, math.sin(a) * math.cos(b) * r, math.sin(b) * r)))
    for i in range(seg if full else seg):
        for j in range(rseg):
            i2 = (i + 1) % n; j2 = (j + 1) % rseg
            faces.append((i * rseg + j, i2 * rseg + j, i2 * rseg + j2, i * rseg + j2))
    ob = make_obj(name, verts, faces, mat)
    ob.data.transform(matrix); return ob

def M_at(loc, rot=(0, 0, 0)):
    from mathutils import Euler
    return Matrix.Translation(V(loc)) @ Euler(rot).to_matrix().to_4x4()

def M_axes(origin, X, Y, Z):
    m = Matrix((X, Y, Z)).transposed().to_4x4(); m.translation = V(origin); return m

def rig(ob, bones, rigid=False):
    PARTS.append((ob, bones, rigid)); return ob

# =================================================================== BODY
# Rest pose is an A-pose (arms ~40 deg down) facing -Y. Character's right = -X.
TORSO = [  # z, rx, ry, y-offset
    (0.955, 0.178, 0.13, 0.0), (0.985, 0.186, 0.135, 0.0), (1.04, 0.183, 0.132, 0.0), (1.12, 0.19, 0.137, -0.004),
    (1.23, 0.207, 0.145, -0.01), (1.33, 0.214, 0.142, -0.008), (1.4, 0.205, 0.128, 0.0), (1.445, 0.17, 0.11, 0.004), (1.49, 0.1, 0.085, 0.008)]
def torso_surface(x, z, side=-1, extra=0.0):
    """Point on the jacket surface (front side=-1, back side=+1) at height z and lateral x."""
    for (z0, rx0, ry0, y0), (z1, rx1, ry1, y1) in zip(TORSO, TORSO[1:]):
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0); rx = rx0 + (rx1 - rx0) * t; ry = ry0 + (ry1 - ry0) * t; yo = y0 + (y1 - y0) * t; break
    else:
        rx, ry, yo = TORSO[-1][1:] if z > TORSO[-1][0] else TORSO[0][1:]
    k = max(0.0, 1 - (x / (rx + 1e-6)) ** 2)
    return V((x, yo + side * (ry * math.sqrt(k) + extra), z))

rig(tube('Jacket_Torso', [(0, s[3], s[0]) for s in TORSO], [(s[1], s[2]) for s in TORSO], MAT['jacket'], n=24), ['hips', 'spine', 'chest', 'shoulder.L', 'shoulder.R'])
# hem band, stand-up collar, t-shirt at the neck
rig(tube('Jacket_Hem', [(0, 0, 0.945), (0, 0, 0.985)], [(0.177, 0.129), (0.186, 0.135)], MAT['jacket2'], n=24, caps=False), ['hips', 'spine'])
rig(tube('Shirt_Neck', [(0, 0.006, 1.44), (0, 0.006, 1.49)], [(0.072, 0.064), (0.06, 0.056)], MAT['shirt'], n=20), ['chest'])
collar = tube('Jacket_Collar', [(0, 0.008, 1.455), (0, 0.006, 1.535)], [(0.098, 0.088), (0.093, 0.083)], MAT['jacket'], n=20, caps=False,
              ref=V((0, -1, 0)), arc=(0.42, 2 * math.pi - 0.42), subsurf=2)
collar.modifiers.new('thick', 'SOLIDIFY').thickness = 0.012
rig(collar, ['chest'], True)
# zipper + placket down the front
zp = [torso_surface(0.012, z, -1, 0.004) for z in [0.96, 1.04, 1.12, 1.2, 1.3, 1.38, 1.44]]
rig(tube('Jacket_Zip', zp, [(0.004, 0.006)] * len(zp), MAT['gunmetal'], ref=V((0, -1, 0)), n=8), ['hips', 'spine', 'chest'])
rig(tube('Jacket_Placket', [p + V((0.018, 0, 0)) for p in zp], [(0.003, 0.018)] * len(zp), MAT['jacket2'], ref=V((0, -1, 0)), n=8), ['hips', 'spine', 'chest'])
# chest flap pockets with buttons
for s in (-1, 1):
    c = torso_surface(s * 0.095, 1.27, -1, 0.006)
    rig(rbox('Jacket_ChestPocket', (0.085, 0.014, 0.09), M_at(c, (0, 0, s * 0.18)), MAT['jacket'], 0.006), ['chest'], True)
    f = torso_surface(s * 0.095, 1.325, -1, 0.012)
    rig(rbox('Jacket_PocketFlap', (0.092, 0.012, 0.03), M_at(f, (0.25, 0, s * 0.18)), MAT['jacket2'], 0.005), ['chest'], True)
    rig(sphere('Jacket_Button', 0.006, M_at(f + V((0, -0.008, -0.008))), MAT['gunmetal'], 10, 6), ['chest'], True)
    # lower hand-warmer pocket welts
    w = torso_surface(s * 0.11, 1.07, -1, 0.003)
    rig(rbox('Jacket_Welt', (0.012, 0.01, 0.12), M_at(w, (0, -0.35 * s, s * 0.25)), MAT['jacket2'], 0.004), ['spine', 'hips'])
# shoulder yokes (darker panel) — thin shells over each shoulder
for s in (-1, 1):
    rig(sphere('Jacket_Deltoid', 0.083, M_at((s * 0.178, 0.0, 1.405)), MAT['jacket'], 20, 12, (1.0, 1.05, 0.95)), ['chest', 'shoulder.' + ('L' if s > 0 else 'R'), 'upper_arm.' + ('L' if s > 0 else 'R')])

# arms (A-pose). shoulder -> elbow -> wrist
ARM = {}
for side, s in (('L', 1), ('R', -1)):
    sh = V((s * 0.19, 0.0, 1.43)); dirA = V((s * math.sin(math.radians(40)), 0, -math.cos(math.radians(40))))
    el = sh + dirA * 0.29 + V((0, 0.005, 0)); wr = el + dirA * 0.255 + V((0, -0.02, 0))
    d = (wr - el).normalized()
    n = V((-s * math.cos(math.radians(40)), 0, -math.sin(math.radians(40))))   # palm normal (toward body/down)
    ARM[side] = dict(sh=sh, el=el, wr=wr, d=d, n=n, idir=V((0, -1, 0)), s=s)
    sl = [sh - dirA * 0.03, sh + dirA * 0.06, sh + dirA * 0.17, el, el + d * 0.08, el + d * 0.17, wr - d * 0.02]
    rig(tube('Jacket_Sleeve.' + side, sl, [0.08, 0.079, 0.074, 0.07, 0.066, 0.06, 0.056], MAT['jacket'], ref=V((0, -1, 0)), n=18),
        ['shoulder.' + side, 'upper_arm.' + side, 'forearm.' + side])
    rig(tube('Jacket_Cuff.' + side, [wr - d * 0.045, wr + d * 0.005], [0.058, 0.055], MAT['jacket2'], ref=V((0, -1, 0)), n=18, caps=False), ['forearm.' + side], True)
    rig(sphere('Jacket_ElbowPatch.' + side, 0.05, M_axes(el + V((0, 0.045, 0)), V((s, 0, 0)).cross(d).normalized() * 0 + V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))) @ Matrix.Diagonal((1.0, 0.45, 1.25, 1)), MAT['jacket2'], 16, 10),
        ['upper_arm.' + side, 'forearm.' + side])
    # ---- hand: palm, four fingers (2 bones each) and thumb
    A = ARM[side]; d, n, idir = A['d'], A['n'], A['idir']
    knuck = wr + d * 0.092
    A['knuck'] = knuck
    rig(tube('Hand_Palm.' + side, [wr - d * 0.02, wr + d * 0.03, wr + d * 0.065, knuck], [(0.027, 0.02), (0.038, 0.019), (0.043, 0.018), (0.042, 0.015)],
             MAT['skin2'], ref=idir, n=16), ['forearm.' + side, 'hand.' + side])
    A['fingers'] = []
    for fi, (off, ln, rad) in enumerate([(0.028, 0.082, 0.0098), (0.0095, 0.09, 0.0102), (-0.0095, 0.084, 0.0097), (-0.028, 0.067, 0.0088)]):
        base = knuck + idir * off - d * 0.012
        mid = base + d * (ln * 0.5); tip = base + d * ln
        pts = [base, base + d * ln * 0.25, mid, base + d * ln * 0.78, tip]
        nm = ['index', 'middle', 'ring', 'pinky'][fi]
        A['fingers'].append((nm, base, mid, tip))
        rig(tube('Hand_Finger_%s.%s' % (nm, side), pts, [rad, rad * 0.98, rad * 0.95, rad * 0.88, rad * 0.78], MAT['skin2'], ref=idir, n=10),
            ['hand.' + side, 'f_%s1.%s' % (nm, side), 'f_%s2.%s' % (nm, side)])
    tb = wr + d * 0.022 + idir * 0.028 + n * 0.012
    tdir = (d * 0.5 + idir * 0.62 + n * 0.45).normalized()
    tm = tb + tdir * 0.038; tt = tm + (tdir + d * 0.3).normalized() * 0.034
    A['thumb'] = (tb, tm, tt)
    rig(tube('Hand_Thumb.' + side, [tb - tdir * 0.01, tb + tdir * 0.015, tm, tm + (tt - tm) * 0.5, tt], [0.016, 0.0135, 0.0118, 0.011, 0.0095], MAT['skin2'], ref=idir, n=10),
        ['hand.' + side, 'f_thumb1.' + side, 'f_thumb2.' + side])

# neck + head
rig(tube('Neck', [(0, 0.006, 1.44), (0, 0.006, 1.52), (0, 0.004, 1.6)], [0.062, 0.06, 0.057], MAT['skin2'], n=16), ['chest', 'neck', 'head'])
HC = V((0, -0.004, 1.662)); HS = V((0.082, 0.099, 0.114))
def head_shape(u):
    x, y, z = u
    if z < 0:
        x *= 1 - 0.17 * (-z) ** 1.6
        if -0.8 < z < -0.3 and y > -0.75: x *= 1 + 0.06 * math.sin((z + 0.8) / 0.5 * math.pi)   # jaw angle
        if y < 0: y *= 1 - 0.06 * (-z)
    if z < -0.5 and y < -0.1: y -= 0.1 * (-z - 0.5) * 2 * (-y)            # chin
    if y > 0 and z > -0.3: y *= 1.07                                        # occiput
    if y < -0.4 and z > 0.15: y *= 0.97                                     # forehead
    for ex in (-0.38, 0.38):                                               # eye sockets
        dd = (x - ex) ** 2 + (y + 0.86) ** 2 + (z - 0.1) ** 2
        y += 0.075 * math.exp(-dd / 0.025)
    for ex in (-0.62, 0.62):                                               # cheekbones
        dd = (x - ex) ** 2 + (y + 0.62) ** 2 + (z + 0.08) ** 2
        f = 0.05 * math.exp(-dd / 0.03); x += f * (1 if ex > 0 else -1); y -= f * 0.6
    dd = x * x + (y + 0.9) ** 2 + (z - 0.33) ** 2                         # brow ridge
    y -= 0.04 * math.exp(-dd / 0.04)
    return V((x * HS.x, y * HS.y, z * HS.z)) + HC
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=30, radius=1.0)
for v in bm.verts: v.co = head_shape(v.co)
rig(bmesh_obj('Head', bm, MAT['skin'], subsurf=1), ['head'], True)
# nose, ears, eyes, brows, lips
rig(tube('Nose', [(0, -0.09, 1.685), (0, -0.099, 1.658), (0, -0.106, 1.637), (0, -0.108, 1.626), (0, -0.101, 1.617)],
         [(0.008, 0.006), (0.01, 0.007), (0.013, 0.009), (0.016, 0.011), (0.013, 0.007)], MAT['skin'], n=12), ['head'], True)
for s in (-1, 1):
    rig(sphere('Nostril', 0.0085, M_at((s * 0.0118, -0.099, 1.62)), MAT['skin'], 12, 8, (1.0, 1.1, 0.8)), ['head'], True)
    rig(sphere('Ear', 0.03, M_at((s * 0.077, 0.008, 1.66), (0, 0, s * -0.25)), MAT['skin'], 16, 10, (0.33, 0.6, 1.25)), ['head'], True)
    e = V((s * 0.031, -0.0795, 1.672))
    rig(sphere('Eye', 0.0122, M_at(e), MAT['eyewhite'], 16, 12), ['head'], True)
    rig(sphere('Iris', 0.0068, M_at(e + V((0, -0.0112, -0.001)), (math.pi / 2, 0, 0)), MAT['iris'], 14, 8, (1, 1, 0.35)), ['head'], True)
    rig(sphere('Pupil', 0.003, M_at(e + V((0, -0.0128, -0.001)), (math.pi / 2, 0, 0)), MAT['pupil'], 10, 6, (1, 1, 0.3)), ['head'], True)
    lid = torus('Eyelid', 0.0128, 0.0032, M_at(e + V((0, 0.001, 0.002)), (math.pi / 2 + 0.25, 0, 0)), MAT['skin'], 16, 8, arc=math.pi)
    lid.data.transform(Matrix.Translation(e) @ Matrix.Rotation(-0.05 * s, 4, 'Y') @ Matrix.Translation(-e)); rig(lid, ['head'], True)
    rig(tube('Brow', [(s * 0.011, -0.0935, 1.688), (s * 0.03, -0.094, 1.693), (s * 0.05, -0.086, 1.695)], [(0.0055, 0.004), (0.0065, 0.0045), (0.004, 0.003)],
             MAT['brow'], ref=V((0, 0, 1)), n=8), ['head'], True)
rig(tube('Lip_Upper', [(-0.021, -0.094, 1.601), (-0.008, -0.1005, 1.602), (0.008, -0.1005, 1.602), (0.021, -0.094, 1.601)], [0.003, 0.004, 0.004, 0.003], MAT['lips'], ref=V((0, 0, 1)), n=8), ['head'], True)
rig(tube('Lip_Lower', [(-0.018, -0.093, 1.594), (0, -0.098, 1.592), (0.018, -0.093, 1.594)], [0.003, 0.0045, 0.003], MAT['lips'], ref=V((0, 0, 1)), n=8), ['head'], True)

# ---- hair: scalp shell + messy tufts (curves converted to one mesh)
def in_hair(u):
    x, y, z = u
    return (z > 0.42) or (y > -0.25 and z > -0.35) or (y > -0.55 and z > 0.1 and abs(x) > 0.55)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=30, radius=1.0)
keep = [f for f in bm.faces if all(in_hair(v.co) for v in f.verts)]
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in set(keep)], context='FACES')
for v in bm.verts: v.co = HC + (head_shape(v.co) - HC) * 1.045
rig(bmesh_obj('Hair_Cap', bm, MAT['hair'], subsurf=1), ['head'], True)
cu = bpy.data.curves.new('HairTufts', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 0.0125; cu.bevel_resolution = 2; cu.use_fill_caps = True
tries = 0; made = 0
while made < 300 and tries < 8000:
    tries += 1
    u = V((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
    if u.length > 1 or u.length < 0.2: continue
    u.normalize()
    if not in_hair(u) or u.z < -0.2: continue
    base = HC + (head_shape(u) - HC) * 1.03
    nrm = (base - HC).normalized()
    if u.y < -0.45 and u.z > 0.3:   flow = V((0.55 + random.uniform(-0.3, 0.3), -0.2, 0.35))   # fringe swept up and to the side
    elif u.z > 0.5:                 flow = V((u.x * 1.2 + random.uniform(-0.4, 0.4), 0.55 + random.uniform(-0.3, 0.3), 0.25))
    else:                           flow = V((u.x * 0.6, 0.45, -0.9))
    flow = (flow.normalized() + V((random.uniform(-.35, .35), random.uniform(-.35, .35), random.uniform(-.2, .2)))).normalized()
    L = random.uniform(0.04, 0.08) * (0.6 if u.z < 0.2 else 0.8 if u.y < -0.45 else 1.0)
    shell_hi = 1.2 if u.z > 0.45 else 1.09
    sp = cu.splines.new('POLY'); sp.points.add(4)
    p = base.copy(); dirv = ((flow - nrm * flow.dot(nrm)).normalized() + nrm * 0.35).normalized()
    for i in range(5):
        sp.points[i].co = (*p, 1); sp.points[i].radius = 1.0 - i * 0.2
        nrm_p = (p - HC).normalized()
        dirv = (dirv + flow * 0.35 - nrm_p * 0.22 + V((0, 0, -0.05))).normalized()
        nxt = p + dirv * (L / 4)
        rel = nxt - HC
        q = V((rel.x / HS.x, rel.y / HS.y, rel.z / HS.z))
        if q.length < 1.05: nxt = HC + rel * (1.05 / max(q.length, 1e-3))
        elif q.length > shell_hi: nxt = HC + rel * (shell_hi / q.length)
        p = nxt
    made += 1
hob = bpy.data.objects.new('HairTufts', cu); COLL.objects.link(hob); cu.materials.append(MAT['hair'])
bpy.context.view_layer.update()
me = bpy.data.meshes.new_from_object(hob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
bpy.data.objects.remove(hob); hair = bpy.data.objects.new('Hair_Tufts', me); COLL.objects.link(hair)
for poly in me.polygons: poly.use_smooth = True
rig(hair, ['head'], True)

# ---- legs (cargo pants), belt, pockets, knee pads, holster
rig(tube('Pants_Pelvis', [(0, 0, 0.82), (0, 0, 0.9), (0, 0, 0.98), (0, 0, 1.03)], [(0.16, 0.115), (0.172, 0.123), (0.172, 0.122), (0.165, 0.118)], MAT['pants'], n=22),
    ['hips', 'spine', 'thigh.L', 'thigh.R'])
LEG = {}
for side, s in (('L', 1), ('R', -1)):
    hip = V((s * 0.095, 0, 0.93)); kn = V((s * 0.105, -0.012, 0.51)); an = V((s * 0.11, 0.012, 0.1))
    LEG[side] = dict(hip=hip, kn=kn, an=an, toe=V((s * 0.112, -0.125, 0.032)), s=s)
    pts = [hip + V((0, 0, 0.04)), hip + (kn - hip) * 0.3, hip + (kn - hip) * 0.65, kn, kn + (an - kn) * 0.35, kn + (an - kn) * 0.7, an + V((0, 0, 0.1))]
    rig(tube('Pants_Leg.' + side, pts, [0.1, 0.094, 0.083, 0.068, 0.066, 0.064, 0.07], MAT['pants'], ref=V((0, -1, 0)), n=18), ['hips', 'thigh.' + side, 'shin.' + side])
    # bunched hem over the boot
    rig(tube('Pants_Hem.' + side, [an + V((0, 0, 0.08)), an + V((0, 0, 0.115))], [0.072, 0.073], MAT['pants2'], n=18, caps=False), ['shin.' + side], True)
    # cargo pocket on the outer thigh
    pk = hip + (kn - hip) * 0.55 + V((s * 0.082, -0.005, 0))
    rig(rbox('Pants_CargoPocket.' + side, (0.03, 0.1, 0.12), M_at(pk, (0, 0, 0)), MAT['pants'], 0.012), ['thigh.' + side], True)
    rig(rbox('Pants_CargoFlap.' + side, (0.036, 0.106, 0.035), M_at(pk + V((s * 0.004, 0, 0.055)), (0, s * 0.15, 0)), MAT['pants2'], 0.008), ['thigh.' + side], True)
    # knee pads
    rig(sphere('Pants_KneePad.' + side, 0.06, M_at(kn + V((0, -0.058, 0.01)), (0.12, 0, 0)), MAT['pants2'], 18, 12, (0.95, 0.42, 1.2)), ['shin.' + side, 'thigh.' + side])
    # boots: shaft, foot, sole, laces
    rig(tube('Boot_Shaft.' + side, [an + V((0, 0, -0.03)), an + V((0, 0, 0.05)), an + V((0, 0, 0.115))], [(0.058, 0.064), (0.06, 0.066), (0.063, 0.068)], MAT['boot'], n=18),
        ['shin.' + side], True)
    toe = LEG[side]['toe']; heel = V((s * 0.11, 0.06, 0.05))
    foot = [heel, heel + V((0, -0.06, 0.01)), V((s * 0.111, -0.06, 0.05)), V((s * 0.112, -0.13, 0.04)), V((s * 0.112, -0.17, 0.035))]
    rig(tube('Boot_Foot.' + side, foot, [(0.055, 0.05), (0.06, 0.052), (0.05, 0.054), (0.038, 0.052), (0.03, 0.04)], MAT['boot'], ref=V((0, 0, 1)), n=16), ['foot.' + side], True)
    rig(rbox('Boot_Sole.' + side, (0.125, 0.285, 0.032), M_at((s * 0.111, -0.058, 0.016)), MAT['sole'], 0.01), ['foot.' + side], True)
    for i in range(4):
        z = 0.08 + i * 0.03; y = -0.06 + i * 0.006
        rig(rbox('Boot_Lace.' + side, (0.05, 0.008, 0.005), M_at((s * 0.11, -0.068 - i * 0.004 + (0.0 if i else -0.002), 0.07 + i * 0.028), (0.3, 0, 0)), MAT['sole'], 0.002),
            ['shin.' + side if i > 1 else 'foot.' + side], True)
rig(tube('Belt', [(0, 0, 0.9), (0, 0, 0.94)], [(0.174, 0.126), (0.174, 0.126)], MAT['leather'], n=24, caps=False, subsurf=1), ['hips'], True)
rig(rbox('Belt_Buckle', (0.05, 0.012, 0.04), M_at((0.0, -0.129, 0.92)), MAT['brass'], 0.004), ['hips'], True)
# thigh holster on the right leg (char's right = -X)
L = LEG['R']; hp = L['hip'] + (L['kn'] - L['hip']) * 0.38 + V((-0.07, -0.035, 0))
for zz in (0.0, -0.11):
    rig(tube('Holster_Strap', [L['hip'] + (L['kn'] - L['hip']) * (0.3 + (-zz) * 1.6) + V((0, 0, 0)), L['hip'] + (L['kn'] - L['hip']) * (0.3 + (-zz) * 1.6) + V((0, 0, 0.02))],
             [0.097 - (-zz) * 0.08, 0.097 - (-zz) * 0.08], MAT['leather'], n=20, caps=False, subsurf=1), ['thigh.R'], True)
rig(rbox('Holster_Body', (0.045, 0.075, 0.17), M_at(hp, (0, 0.15, 0.3)), MAT['leather'], 0.014), ['thigh.R'], True)
rig(rbox('Holster_Flap', (0.05, 0.08, 0.04), M_at(hp + V((-0.003, 0, 0.085)), (0, 0.15, 0.3)), MAT['leather'], 0.01), ['thigh.R'], True)
rig(tube('Holster_Drop', [(-0.13, -0.02, 0.92), hp + V((0.0, 0, 0.1))], [(0.004, 0.018), (0.004, 0.018)], MAT['leather'], ref=V((1, 0, 0)), n=8), ['hips', 'thigh.R'])

# ---- straps: diagonal sling + backpack shoulder straps + sternum strap
sling = [torso_surface(-0.13 + 0.29 * t, 1.43 - 0.42 * t, -1, 0.012) for t in [i / 8 for i in range(9)]]
rig(tube('Strap_Sling', sling, [(0.005, 0.024)] * len(sling), MAT['webbing'], ref=V((0, -1, 0)), n=8), ['hips', 'spine', 'chest'])
for side, s in (('L', 1), ('R', -1)):
    pts = [V((s * 0.1, 0.17, 1.2)), V((s * 0.11, 0.145, 1.36)), V((s * 0.115, 0.095, 1.455)), V((s * 0.12, 0.0, 1.5)), V((s * 0.12, -0.09, 1.465)),
           torso_surface(s * 0.115, 1.38, -1, 0.012), torso_surface(s * 0.118, 1.26, -1, 0.014), torso_surface(s * 0.125, 1.13, -1, 0.012)]
    refs = []
    for p in pts:
        c = V((s * 0.05, 0.0, min(p.z, 1.38))); refs.append((p - c).normalized())
    rig(tube('Pack_ShoulderStrap.' + side, pts, [(0.009, 0.03)] * len(pts), MAT['webbing'], refs=refs, n=8), ['chest', 'spine', 'shoulder.' + side])
    rig(rbox('Pack_StrapBuckle.' + side, (0.034, 0.01, 0.02), M_at(torso_surface(s * 0.12, 1.2, -1, 0.024)), MAT['gungrip'], 0.003), ['spine'], True)
rig(tube('Pack_Sternum', [torso_surface(-0.12, 1.31, -1, 0.024), torso_surface(0.0, 1.31, -1, 0.02), torso_surface(0.12, 1.31, -1, 0.024)], [(0.004, 0.012)] * 3,
         MAT['webbing'], ref=V((0, -1, 0)), n=6), ['chest'], True)

# ---- backpack (rigid to chest)
P = []
P.append(rbox('Pack_Body', (0.36, 0.2, 0.46), M_at((0, 0.255, 1.19)), MAT['canvas'], 0.06, 4))
P.append(rbox('Pack_Lid', (0.37, 0.23, 0.07), M_at((0, 0.258, 1.42), (-0.06, 0, 0)), MAT['canvas2'], 0.03, 3))
P.append(rbox('Pack_FrontPocket', (0.27, 0.07, 0.22), M_at((0, 0.375, 1.09)), MAT['canvas'], 0.035, 3))
P.append(rbox('Pack_FrontPocketFlap', (0.28, 0.075, 0.06), M_at((0, 0.38, 1.205), (0.2, 0, 0)), MAT['canvas2'], 0.02, 3))
for s in (-1, 1):
    P.append(rbox('Pack_SidePocket', (0.06, 0.15, 0.17), M_at((s * 0.195, 0.265, 1.08)), MAT['canvas2'], 0.025, 3))
    P.append(rbox('Pack_CompStrap', (0.37, 0.012, 0.022), M_at((0, 0.358, 1.24 + s * 0.0)), MAT['webbing'], 0.004))
    P.append(rbox('Pack_VertStrap', (0.026, 0.012, 0.3), M_at((s * 0.08, 0.413, 1.15)), MAT['webbing'], 0.004))
    P.append(rbox('Pack_Buckle', (0.03, 0.014, 0.035), M_at((s * 0.08, 0.418, 1.2)), MAT['gungrip'], 0.004))
# bedroll on top, with two straps
P.append(cyl('Pack_Bedroll', 0.075, 0.44, M_at((0, 0.24, 1.53), (0, math.pi / 2, 0)), MAT['bedroll'], 32, bevel=0.012))
P.append(cyl('Pack_BedrollEnd', 0.05, 0.445, M_at((0, 0.24, 1.53), (0, math.pi / 2, 0)), MAT['canvas2'], 24))
for s in (-1, 1):
    P.append(torus('Pack_BedrollStrap', 0.078, 0.006, M_at((s * 0.12, 0.24, 1.53), (0, math.pi / 2, 0)), MAT['webbing'], 32, 6))
# water bottle (left side) and rope coil (right side)
P.append(cyl('Pack_Bottle', 0.036, 0.18, M_at((0.215, 0.27, 1.16)), MAT['bottle'], 24, bevel=0.008))
P.append(cyl('Pack_BottleCap', 0.022, 0.03, M_at((0.215, 0.27, 1.265)), MAT['gungrip'], 16))
for i in range(4):
    P.append(torus('Pack_Rope', 0.068 - i * 0.002, 0.011, M_at((-0.205 - i * 0.004, 0.3, 1.12 + i * 0.004), (0, math.pi / 2, 0)), MAT['rope'], 36, 8))
for ob in P: rig(ob, ['chest'], True)

# ---- props (bone-parented later): pistol and flashlight, built in grip space
def build_pistol():
    parts = []
    parts.append(rbox('Pistol_Slide', (0.028, 0.18, 0.03), M_at((0.045, 0.06, 0)), MAT['gunmetal'], 0.004))
    parts.append(rbox('Pistol_Frame', (0.024, 0.15, 0.026), M_at((0.022, 0.05, 0)), MAT['gunmetal'], 0.004))
    parts.append(rbox('Pistol_Grip', (0.1, 0.034, 0.028), M_at((-0.025, -0.012, 0), (0, 0, -0.25)), MAT['gungrip'], 0.006))
    parts.append(torus('Pistol_Guard', 0.018, 0.0035, M_at((0.0, 0.03, 0), (0, math.pi / 2, 0)), MAT['gunmetal'], 20, 6, arc=math.pi))
    parts.append(cyl('Pistol_Muzzle', 0.006, 0.01, M_at((0.045, 0.151, 0), (math.pi / 2, 0, 0)), MAT['gungrip'], 12))
    return parts
def build_flashlight():
    parts = []
    parts.append(cyl('Flashlight_Body', 0.0165, 0.13, M_at((0.0, 0, 0), (0, math.pi / 2, 0)), MAT['flash'], 24, bevel=0.002))
    parts.append(cyl('Flashlight_Head', 0.0175, 0.04, M_at((0.083, 0, 0), (0, math.pi / 2, 0)), MAT['flash'], 24, r2=0.025, bevel=0.002))
    parts.append(cyl('Flashlight_Lens', 0.022, 0.004, M_at((0.104, 0, 0), (0, math.pi / 2, 0)), MAT['lens'], 24))
    parts.append(cyl('Flashlight_Tail', 0.015, 0.012, M_at((-0.07, 0, 0), (0, math.pi / 2, 0)), MAT['gunmetal'], 16))
    for i in range(5):
        parts.append(torus('Flashlight_Knurl', 0.0168, 0.0012, M_at((-0.04 + i * 0.012, 0, 0), (0, math.pi / 2, 0)), MAT['gunmetal'], 24, 4))
    return parts
def join(name, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); objs[0].name = name; return objs[0]
pistol = join('Pistol', build_pistol())
flashlight = join('Flashlight', build_flashlight())
# flashlight beam + spot (children of the flashlight; lens points along local +X)
bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=False, segments=32, radius1=0.02, radius2=0.42, depth=1.3)
bmesh.ops.transform(bm, matrix=Matrix.Translation((0.108 + 0.65, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'), verts=bm.verts)
beam_mat = bpy.data.materials.new('Beam')
try: beam_mat.use_nodes = True
except Exception: pass
nt = beam_mat.node_tree
for nd in list(nt.nodes):
    if nd.type != 'OUTPUT_MATERIAL': nt.nodes.remove(nd)
out = next(nd for nd in nt.nodes if nd.type == 'OUTPUT_MATERIAL')
em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (1.0, 0.92, 0.72, 1); em.inputs['Strength'].default_value = 1.6
tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader')
tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Object'], sep.inputs[0])
mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.1; mr.inputs['From Max'].default_value = 1.4
mr.inputs['To Min'].default_value = 0.72; mr.inputs['To Max'].default_value = 1.0
nt.links.new(sep.outputs['X'], mr.inputs['Value']); lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = 0.35
mx2 = nt.nodes.new('ShaderNodeMath'); mx2.operation = 'MAXIMUM'
nt.links.new(mr.outputs['Result'], mx2.inputs[0]); nt.links.new(lw.outputs['Fresnel'], mx2.inputs[1])
nt.links.new(mx2.outputs[0], mix.inputs[0]); nt.links.new(em.outputs[0], mix.inputs[1]); nt.links.new(tr.outputs[0], mix.inputs[2])
nt.links.new(mix.outputs[0], out.inputs['Surface'])
beam = bmesh_obj('Flashlight_Beam', bm, beam_mat)
beam.parent = flashlight
spot_d = bpy.data.lights.new('FlashlightSpot', 'SPOT'); spot_d.energy = 60; spot_d.spot_size = math.radians(38); spot_d.spot_blend = 0.6
spot_d.color = (1.0, 0.92, 0.75); spot_d.shadow_soft_size = 0.01
spot = bpy.data.objects.new('FlashlightSpot', spot_d); COLL.objects.link(spot); spot.parent = flashlight
spot.location = (0.11, 0, 0); spot.rotation_euler = (0, -math.pi / 2, 0)

# ---- glowing HUD ring at the feet (not rigged, sits on the ground)
ring_objs = [torus('HUD_Ring', 0.4, 0.006, Matrix.Translation((0, 0, 0.003)), MAT['ring'], 96, 6),
             torus('HUD_RingOuter', 0.47, 0.0035, Matrix.Translation((0, 0, 0.003)), MAT['ring2'], 96, 6)]
for k in range(4):
    a = k * math.pi / 2
    ring_objs.append(rbox('HUD_Tick', (0.12, 0.008, 0.003), Matrix.Translation((math.cos(a) * 0.55, math.sin(a) * 0.55, 0.003)) @ Matrix.Rotation(a, 4, 'Z'), MAT['ring'], 0.0))
for k in range(3):
    ring_objs.append(torus('HUD_RingArc', 0.33, 0.004, Matrix.Translation((0, 0, 0.003)) @ Matrix.Rotation(k * 2.094 + 0.3, 4, 'Z'), MAT['ring2'], 48, 6, arc=1.4))
ring = join('HUD_Ring', ring_objs)
# shove impact arc (only shown in the shove pose)
fx_mat = emissive('ShoveFX', (0.85, 0.92, 1.0), 6)
fx_parts = []
for R, r, a in ((0.3, 0.012, 1.9), (0.36, 0.006, 1.5), (0.24, 0.005, 1.4)):
    t = torus('FX_ShoveArc', R, r, Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Rotation(-a / 2, 4, 'Z'), fx_mat, 48, 6, arc=a)
    t.data.transform(Matrix.Diagonal((1, 1, 1, 1))); fx_parts.append(t)
for k in range(5):                       # streaks
    ang = -0.6 + k * 0.3
    fx_parts.append(rbox('FX_Streak', (0.12, 0.004, 0.004), Matrix.Translation((math.cos(ang) * 0.44, 0, math.sin(ang) * 0.44)) @ Matrix.Rotation(-ang, 4, 'Y'), fx_mat, 0.0))
shove_fx = join('FX_ShoveArc', fx_parts)

# ---- zombie: strip the gear, add blood and wounds
if ZOMBIE:
    keep = []
    for ob, bones, rigid in PARTS:
        if ob.name.startswith(('Pack_', 'Strap_', 'Holster_')):
            bpy.data.objects.remove(ob)
        else:
            keep.append((ob, bones, rigid))
    PARTS[:] = keep
    for o in (pistol, flashlight, beam, ring, shove_fx):
        o.hide_render = True; o.hide_viewport = True
    spot.hide_render = True
    # soaked shirt front, splashes lower down and on the back
    for x, z, r, sx, sz in [(0.03, 1.3, 0.07, 1.2, 1.6), (-0.07, 1.2, 0.05, 1.0, 1.9), (0.09, 1.08, 0.04, 1.0, 1.4),
                            (-0.02, 1.0, 0.03, 1.4, 1.0), (0.11, 1.37, 0.035, 1.0, 1.0)]:
        c = torso_surface(x, z, -1, -0.004)
        rig(sphere('Blood_Shirt', r, M_at(c), MAT['blood'], 16, 10, (sx, 0.14, sz)), ['spine', 'chest'])
    for x, z in [(-0.08, 1.25), (0.06, 1.12)]:
        c = torso_surface(x, z, 1, -0.004)
        rig(sphere('Blood_Back', 0.045, M_at(c), MAT['blood'], 16, 10, (1.2, 0.14, 1.5)), ['spine', 'chest'])
    # bite wound on the neck, blood down from the mouth
    rig(sphere('Wound_Neck', 0.024, M_at((0.048, -0.022, 1.5)), MAT['wound'], 14, 10, (0.7, 1.0, 1.1)), ['neck'], True)
    rig(sphere('Blood_Neck', 0.03, M_at((0.05, -0.03, 1.47)), MAT['blood'], 14, 10, (0.6, 0.9, 1.8)), ['neck', 'chest'])
    rig(sphere('Blood_Mouth', 0.013, M_at((0.0, -0.096, 1.592)), MAT['blood'], 14, 10, (1.3, 0.3, 1.3)), ['head'], True)
    rig(sphere('Blood_Chin', 0.012, M_at((0.012, -0.095, 1.565)), MAT['blood'], 12, 8, (1.0, 0.4, 2.0)), ['head'], True)
    # torn jeans: a ripped knee with skin showing through
    rig(sphere('Wound_Knee', 0.034, M_at(LEG['L']['kn'] + V((0, -0.052, 0.0))), MAT['skin2'], 14, 10, (1.1, 0.3, 1.0)), ['thigh.L', 'shin.L'])
    rig(sphere('Blood_Knee', 0.02, M_at(LEG['L']['kn'] + V((0.012, -0.058, -0.02))), MAT['blood'], 12, 8, (1.0, 0.3, 1.6)), ['shin.L'])

# =================================================================== ARMATURE
arm_d = bpy.data.armatures.new('SurvivorRig'); arm = bpy.data.objects.new('Zombie' if ZOMBIE else 'Survivor', arm_d); COLL.objects.link(arm)
arm_d.display_type = 'STICK'
bpy.context.view_layer.objects.active = arm; arm.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
EB = arm_d.edit_bones
def bone(name, head, tail, parent=None, connect=False, roll_to=None):
    b = EB.new(name); b.head = V(head); b.tail = V(tail)
    if parent: b.parent = EB[parent]; b.use_connect = connect
    b.align_roll(V(roll_to) if roll_to is not None else V((0, -1, 0)) if abs((b.tail - b.head).normalized().y) < 0.9 else V((0, 0, 1)))
    return b
bone('hips', (0, 0, 0.93), (0, 0, 1.05))
bone('spine', (0, 0, 1.05), (0, -0.005, 1.23), 'hips', True)
bone('chest', (0, -0.005, 1.23), (0, 0.0, 1.43), 'spine', True)
bone('neck', (0, 0.004, 1.47), (0, 0.0, 1.58), 'chest')
bone('head', (0, 0.0, 1.58), (0, 0.0, 1.8), 'neck', True)
for side, A in ARM.items():
    s = A['s']
    bone('shoulder.' + side, (s * 0.04, 0, 1.42), A['sh'], 'chest')
    bone('upper_arm.' + side, A['sh'], A['el'], 'shoulder.' + side, True)
    bone('forearm.' + side, A['el'], A['wr'], 'upper_arm.' + side, True)
    bone('hand.' + side, A['wr'], A['knuck'], 'forearm.' + side, True, roll_to=A['n'])
    for nm, base, mid, tip in A['fingers']:
        bone('f_%s1.%s' % (nm, side), base, mid, 'hand.' + side, False, roll_to=A['n'])
        bone('f_%s2.%s' % (nm, side), mid, tip, 'f_%s1.%s' % (nm, side), True, roll_to=A['n'])
    tb, tm, tt = A['thumb']
    bone('f_thumb1.' + side, tb, tm, 'hand.' + side, False, roll_to=A['n'])
    bone('f_thumb2.' + side, tm, tt, 'f_thumb1.' + side, True, roll_to=A['n'])
for side, Lg in LEG.items():
    bone('thigh.' + side, Lg['hip'], Lg['kn'], 'hips')
    bone('shin.' + side, Lg['kn'], Lg['an'], 'thigh.' + side, True)
    bone('foot.' + side, Lg['an'], Lg['toe'], 'shin.' + side, True, roll_to=(0, 0, 1))
bpy.ops.object.mode_set(mode='OBJECT')
B = arm_d.bones

# ---- skinning: distance-to-bone weights over each part's candidate bones
def seg_dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (a + ab * t - p).length
for ob, bones, rigid in PARTS:
    groups = {b: ob.vertex_groups.new(name=b) for b in bones}
    if rigid:
        groups[bones[0]].add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')
    else:
        segs = [(b, B[b].head_local, B[b].tail_local) for b in bones]
        for v in ob.data.vertices:
            ds = sorted((max(seg_dist(v.co, h, t), 1e-4), b) for b, h, t in segs)[:3]
            ws = [1.0 / d ** 5 for d, _ in ds]; tot = sum(ws)
            for (d, b), w in zip(ds, ws):
                if w / tot > 0.01: groups[b].add([v.index], w / tot, 'ADD')
    mod = ob.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
    ob.parent = arm
for ob in list(COLL.objects):
    if ob.name in SUBSURF:
        m = ob.modifiers.new('Subdivision', 'SUBSURF'); m.levels = 1; m.render_levels = SUBSURF[ob.name]
def bone_parent(ob, bname):
    world = ob.matrix_world.copy()
    ob.parent = arm; ob.parent_type = 'BONE'; ob.parent_bone = bname
    b = B[bname]
    ob.matrix_parent_inverse = (arm.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted()
    ob.matrix_basis = world
# place props in the fists (rest pose): grip axis along idir, barrel/forward along d
def grip_matrix(side, extra=V((0, 0, 0))):
    A = ARM[side]; d, idir = A['d'], A['idir']
    c = A['knuck'] - d * 0.008 + A['n'] * 0.027 + extra
    X = idir.normalized(); Y = (d - X * d.dot(X)).normalized(); Z = X.cross(Y)
    return M_axes(c, X, Y, Z)
bpy.context.view_layer.update()
if not ZOMBIE:
    flashlight.matrix_world = grip_matrix('R') @ Matrix.Translation((-0.005, 0, 0)); bone_parent(flashlight, 'hand.R')
    pistol.matrix_world = grip_matrix('L') @ Matrix.Translation((-0.0, -0.01, 0)); bone_parent(pistol, 'hand.L')

# =================================================================== POSES
PB = arm.pose.bones
def reset_pose():
    for pb in PB: pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
def aim(name, direction, axis_local=None, target=None):
    pb = PB[name]; rest = pb.bone.matrix_local.to_3x3()
    d = V(direction).normalized()
    M = rest_dir_rot(rest, d)
    if axis_local is not None:
        a = M @ V(axis_local); t = V(target)
        ap = (a - d * a.dot(d)); tp = (t - d * t.dot(d))
        if ap.length > 1e-6 and tp.length > 1e-6:
            ap.normalize(); tp.normalize()
            ang = ap.angle(tp); sgn = 1 if ap.cross(tp).dot(d) > 0 else -1
            M = Quaternion(d, sgn * ang).to_matrix() @ M
    pb.matrix = Matrix.Translation(pb.head) @ M.to_4x4()
    bpy.context.view_layer.update()
def rest_dir_rot(rest, d):
    return rest.col[1].rotation_difference(d).to_matrix() @ rest
def idir_local(side):
    return B['hand.' + side].matrix_local.to_3x3().inverted() @ ARM[side]['idir']
def fingers(side, curl=1.25, thumb=0.6, spread=0.0):
    for nm in ('index', 'middle', 'ring', 'pinky'):
        for j, k in ((1, 1.0), (2, 0.85)):
            PB['f_%s%d.%s' % (nm, j, side)].rotation_quaternion = Euler((curl * k, 0, 0)).to_quaternion()
    for j in (1, 2):
        PB['f_thumb%d.%s' % (j, side)].rotation_quaternion = Euler((thumb * (0.8 if j == 1 else 0.6), 0, 0)).to_quaternion()
    bpy.context.view_layer.update()

F = V((0, -1, 0)); UP = V((0, 0, 1))
def pose_front():
    reset_pose()
    aim('spine', (0, -0.02, 1)); aim('chest', (0, 0.0, 1)); aim('neck', (0, -0.08, 1)); aim('head', (0, -0.03, 1))
    aim('upper_arm.R', (-0.2, -0.06, -1)); aim('forearm.R', (-0.12, -0.85, -0.6)); aim('hand.R', (-0.1, -1, -0.3), idir_local('R'), (-0.5, 0, -1))
    aim('upper_arm.L', (0.19, 0.02, -1)); aim('forearm.L', (0.08, -0.25, -1)); aim('hand.L', (0.05, -0.3, -1), idir_local('L'), (0.0, -1, 0.3))
    aim('thigh.R', (-0.07, 0.0, -1)); aim('shin.R', (-0.02, 0.03, -1)); aim('foot.R', (-0.05, -1, -0.25))
    aim('thigh.L', (0.07, 0.0, -1)); aim('shin.L', (0.02, 0.03, -1)); aim('foot.L', (0.05, -1, -0.25))
    fingers('R', 1.3, 0.7); fingers('L', 1.3, 0.7)
def pose_side():
    reset_pose()
    aim('spine', (0, -0.04, 1)); aim('chest', (0, -0.02, 1)); aim('neck', (0, -0.15, 1)); aim('head', (0, -0.05, 1))
    # pistol raised at the ready (left hand), flashlight low and forward (right hand)
    aim('upper_arm.L', (0.18, -0.45, -0.85)); aim('forearm.L', (0.0, -0.75, 0.75)); aim('hand.L', (0.0, -1, 0.35), idir_local('L'), (0, 0.15, 1))
    aim('upper_arm.R', (-0.15, -0.3, -1)); aim('forearm.R', (0.05, -1, -0.45)); aim('hand.R', (0.0, -0.35, -1), idir_local('R'), (0.1, -1, -0.15))
    aim('thigh.R', (-0.04, -0.12, -1)); aim('shin.R', (-0.02, 0.06, -1)); aim('foot.R', (0, -1, -0.25))
    aim('thigh.L', (0.04, 0.1, -1)); aim('shin.L', (0.02, 0.12, -1)); aim('foot.L', (0, -1, -0.25))
    fingers('R', 1.3, 0.7); fingers('L', 1.3, 0.7)
def pose_sprint():
    reset_pose()
    aim('spine', (0, -0.38, 1)); aim('chest', (0, -0.42, 1)); aim('neck', (0, -0.1, 1)); aim('head', (0, 0.1, 1))
    aim('thigh.R', (-0.03, -1, -0.35)); aim('shin.R', (-0.02, 0.15, -1)); aim('foot.R', (0, -1, -0.1))
    aim('thigh.L', (0.04, 0.55, -1)); aim('shin.L', (0.02, 1.0, -0.35)); aim('foot.L', (0, 0.45, -1))
    aim('upper_arm.R', (-0.18, -0.75, -0.6)); aim('forearm.R', (-0.08, -1, 0.05)); aim('hand.R', (-0.35, -0.45, -1), idir_local('R'), (0, -1, -0.3))
    aim('upper_arm.L', (0.15, 0.86, -0.5)); aim('forearm.L', (0.05, -0.5, -0.86)); aim('hand.L', (0.05, -0.6, -0.8))
    fingers('R', 1.3, 0.7); fingers('L', 1.45, 0.9)
def pose_shove():
    reset_pose()
    aim('spine', (0, -0.3, 1)); aim('chest', (0, -0.35, 1)); aim('neck', (0, -0.2, 1)); aim('head', (0, -0.05, 1))
    aim('thigh.L', (0.1, -0.7, -0.8)); aim('shin.L', (0.03, 0.0, -1)); aim('foot.L', (0.05, -1, -0.2))
    aim('thigh.R', (-0.1, 0.55, -1)); aim('shin.R', (-0.03, 0.4, -1)); aim('foot.R', (-0.05, -0.6, -1))
    for side, s in (('L', 1), ('R', -1)):
        aim('upper_arm.' + side, (s * 0.1, -1, -0.15)); aim('forearm.' + side, (-s * 0.08, -1, 0.08))
        aim('hand.' + side, (s * 0.05, -0.25, 1), (0, 0, 1), (0, -1, 0))   # wrist bent back, palm forward
        fingers(side, 0.12, 0.1)
POSES = [('Front', pose_front, 0), ('Side', pose_side, 90), ('Back', pose_front, 180), ('Sprint', pose_sprint, -28), ('Shove', pose_shove, 62)]

def ground():
    """Drop the rig so the lowest boot sole touches z=0."""
    arm.location.z = 0; bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); lo = 1e9
    for ob in COLL.objects:
        if ob.name.startswith('Boot_Sole') or (ZOMBIE and ob.type == 'MESH' and ob.parent is arm and not ob.hide_render):
            ev = ob.evaluated_get(dg)
            for v in ev.data.vertices: lo = min(lo, (ev.matrix_world @ v.co).z)
    arm.location.z = -lo; bpy.context.view_layer.update()

# ---- gameplay poses and cycles (the three.js game mixes upper and lower body clips)
def pose_aim():
    """Pistol (left hand) aimed straight ahead, flashlight (right hand) crossed under it."""
    reset_pose()
    aim('spine', (0, -0.03, 1)); aim('chest', (0, 0.01, 1)); aim('neck', (0, -0.06, 1)); aim('head', (0, -0.02, 1))
    aim('upper_arm.L', (-0.2, -1, -0.12)); aim('forearm.L', (-0.16, -1, 0.02)); aim('hand.L', (-0.05, -1, 0.02), idir_local('L'), (0, 0, 1))
    aim('upper_arm.R', (0.12, -1, -0.38)); aim('forearm.R', (0.42, -1, -0.02)); aim('hand.R', (1, -0.15, -0.35), idir_local('R'), (0, -1, 0))
    fingers('L', 1.3, 0.8); fingers('R', 1.3, 0.7)
def pose_reload():
    reset_pose()
    aim('spine', (0, -0.06, 1)); aim('chest', (0, -0.04, 1)); aim('neck', (0, -0.3, 1)); aim('head', (0, -0.25, 1))
    aim('upper_arm.L', (0.05, -0.45, -1)); aim('forearm.L', (-0.6, -1, 0.35)); aim('hand.L', (-0.3, -1, 0.3), idir_local('L'), (0.3, -0.3, 1))
    aim('upper_arm.R', (-0.05, -0.35, -1)); aim('forearm.R', (0.55, -1, 0.15)); aim('hand.R', (0.4, -0.6, 0.6), idir_local('R'), (0, -1, 0))
    fingers('L', 1.3, 0.8); fingers('R', 1.1, 0.6)
def legs(phase, amp, bend, lean=0.0):
    for side, s, ph in (('R', -1, phase), ('L', 1, phase + 0.5)):
        a = 2 * math.pi * ph
        th = amp * math.sin(a)                                   # + = thigh forward
        kb = 0.12 + bend * max(0.0, math.cos(a)) ** 1.4           # knee flex peaks mid-swing
        sh = th - kb
        aim('thigh.' + side, (s * 0.05, -math.sin(th + lean), -math.cos(th + lean)))
        aim('shin.' + side, (s * 0.02, -math.sin(sh + lean), -math.cos(sh + lean)))
        aim('foot.' + side, (s * 0.03, -1, -0.22 - 0.7 * max(0.0, -sh) + 0.25 * max(0.0, th)))
def arms_carry(sw=0.0):
    """Relaxed carry: pistol hand (L) at the side, flashlight (R) low and forward; sw swings the arms."""
    aim('spine', (0, -0.04, 1)); aim('chest', (0, -0.01, 1)); aim('neck', (0, -0.08, 1)); aim('head', (0, -0.03, 1))
    aim('upper_arm.L', (0.17, -0.35 * sw, -1)); aim('forearm.L', (0.07, -0.3 - 0.25 * sw, -1))
    aim('hand.L', (0.05, -0.3 - 0.2 * sw, -1), idir_local('L'), (0.0, -1, 0.3))
    aim('upper_arm.R', (-0.2, -0.06 + 0.2 * sw, -1)); aim('forearm.R', (-0.12, -0.85, -0.6))
    aim('hand.R', (-0.1, -1, -0.3), idir_local('R'), (-0.5, 0, -1))
    fingers('R', 1.3, 0.7); fingers('L', 1.3, 0.7)
def pose_idle():
    reset_pose(); legs(0.0, 0.0, 0.0)
    aim('thigh.R', (-0.08, 0.02, -1)); aim('thigh.L', (0.08, -0.03, -1))
    arms_carry(0.0)
def pose_walk(ph):
    reset_pose(); legs(ph, 0.5, 0.75)
    arms_carry(math.sin(2 * math.pi * ph))
def pose_run(ph):
    reset_pose(); legs(ph, 0.85, 1.35, lean=-0.1)
    a = 2 * math.pi * ph
    aim('spine', (0, -0.3, 1)); aim('chest', (0, -0.32, 1)); aim('neck', (0, -0.05, 1)); aim('head', (0, 0.12, 1))
    sw = math.sin(a)                                             # arms swing opposite to the legs
    aim('upper_arm.L', (0.18, -0.8 * sw, -0.75)); aim('forearm.L', (0.06, -0.85 - 0.3 * sw, 0.1 - 0.35 * sw)); aim('hand.L', (0.0, -1, -0.15 - 0.3 * sw))
    aim('upper_arm.R', (-0.18, -0.55 + 0.25 * sw, -0.8)); aim('forearm.R', (-0.05, -1, 0.1)); aim('hand.R', (-0.35, -0.45, -1), idir_local('R'), (0, -1, -0.3))
    fingers('L', 1.45, 0.9); fingers('R', 1.3, 0.7)

# ---- zombie poses: hunched, head lolling, arms reaching; shambling walk, lunging run
def z_arm(side, reach, swing=0.0, lift=0.0):
    s = 1 if side == 'L' else -1
    u = V((s * 0.22, -0.12, -1)).normalized().lerp(V((s * 0.12, -1, -0.28)).normalized(), reach) + V((0, -swing, lift))
    f = V((s * 0.06, -0.3, -1)).normalized().lerp(V((s * 0.02, -1, -0.02)).normalized(), reach) + V((0, -swing * 0.5, lift * 0.6))
    aim('upper_arm.' + side, u); aim('forearm.' + side, f)
    aim('hand.' + side, f.normalized() + V((0, 0, -0.45)), idir_local(side), (-s, 0, -0.4))
    fingers(side, 0.55, 0.3)
def z_torso(lean=-0.22, sway=0.0, head=(0.3, -0.25)):
    aim('spine', (sway * 0.1, lean, 1)); aim('chest', (sway * 0.16, lean * 1.4, 1))
    aim('neck', (head[0] * 0.5 + sway * 0.1, -0.5, 1)); aim('head', (head[0], head[1], 1))
def z_stance():
    aim('thigh.R', (-0.1, -0.12, -1)); aim('shin.R', (-0.03, 0.14, -1)); aim('foot.R', (-0.2, -1, -0.25))
    aim('thigh.L', (0.1, 0.05, -1)); aim('shin.L', (0.04, 0.16, -1)); aim('foot.L', (0.22, -1, -0.25))
def z_idle():
    reset_pose(); z_stance(); z_torso(-0.25, 0.0, (0.35, -0.2)); z_arm('L', 0.45); z_arm('R', 0.2)
def z_walk(ph):
    reset_pose(); legs(ph, 0.32, 0.5, lean=-0.04)
    a = 2 * math.pi * ph; sw = math.sin(a)
    aim('foot.R', (-0.18, -1, -0.15 - 0.2 * max(0.0, -sw)))           # the right foot drags
    z_torso(-0.24, sw, (0.32 + 0.1 * sw, -0.2)); z_arm('L', 0.95, 0.1 * sw); z_arm('R', 0.75, -0.1 * sw, -0.1)
def z_run(ph):
    reset_pose(); legs(ph, 0.72, 1.15, lean=-0.18)
    a = 2 * math.pi * ph; sw = math.sin(a)
    z_torso(-0.48, sw * 1.2, (0.2 + 0.15 * sw, -0.05)); z_arm('L', 1.0, 0.35 * sw, 0.15); z_arm('R', 1.0, -0.35 * sw, 0.15)
def z_attack(k):
    reset_pose()
    if k == 0:   # rear back, arms up
        z_stance(); z_torso(0.05, 0.0, (0.1, 0.1)); z_arm('L', 1.0, -0.2, 0.9); z_arm('R', 1.0, -0.2, 0.9)
    elif k == 1:  # lunge and grab
        aim('thigh.R', (-0.08, -0.6, -1)); aim('shin.R', (-0.03, 0.05, -1)); aim('foot.R', (-0.1, -1, -0.2))
        aim('thigh.L', (0.08, 0.35, -1)); aim('shin.L', (0.03, 0.5, -1)); aim('foot.L', (0.12, -1, -0.5))
        z_torso(-0.75, 0.0, (0.1, -0.6)); z_arm('L', 1.0, 0.25, -0.15); z_arm('R', 1.0, 0.25, -0.15)
        fingers('L', 1.2, 0.6); fingers('R', 1.2, 0.6)
    elif k == 2:  # pull back toward the mouth
        z_stance(); z_torso(-0.45, 0.0, (0.1, -0.5)); z_arm('L', 0.8, -0.3, 0.3); z_arm('R', 0.8, -0.3, 0.3)
        fingers('L', 1.3, 0.7); fingers('R', 1.3, 0.7)
    else:
        z_idle()
def z_hit(k):
    reset_pose(); z_stance()
    if k == 1:   # flinch back
        z_torso(0.3, 0.6, (-0.3, 0.45)); z_arm('L', 0.3, -0.4, 0.3); z_arm('R', 0.5, -0.5, 0.2)
    else:
        z_torso(); z_arm('L', 0.45); z_arm('R', 0.2)
def ground_all():
    """Drop the whole body so its lowest point touches z=0 (any orientation)."""
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); lo = 1e9
    for ob in COLL.objects:
        if ob.type == 'MESH' and ob.parent is arm and not ob.hide_render:
            ev = ob.evaluated_get(dg)
            for v in ev.data.vertices: lo = min(lo, (ev.matrix_world @ v.co).z)
    M = PB['hips'].matrix.copy(); M.translation.z -= lo; PB['hips'].matrix = M
    bpy.context.view_layer.update()
def z_death(k):
    """Knees buckle, then the body topples onto its back. Grounds itself."""
    reset_pose()
    tilt = [0, 8, 50, 86, 90][k]
    if k == 0:
        z_hit(1)
    elif k == 1:   # knees give way
        aim('thigh.R', (-0.1, -0.55, -1)); aim('shin.R', (-0.03, 0.6, -1)); aim('foot.R', (-0.15, -1, -0.3))
        aim('thigh.L', (0.1, -0.4, -1)); aim('shin.L', (0.03, 0.7, -1)); aim('foot.L', (0.15, -1, -0.3))
        z_torso(0.1, 0.4, (-0.4, 0.5)); z_arm('L', 0.2, -0.3, 0.2); z_arm('R', 0.3, -0.3, 0.3)
    else:          # falling, then flat with limbs splayed
        # legs are posed as if standing: the tilt below lays them flat along the ground
        aim('thigh.R', (-0.16, -0.3, -1)); aim('shin.R', (-0.08, 0.2, -1)); aim('foot.R', (-0.35, -1, -0.15))
        aim('thigh.L', (0.2, -0.08, -1)); aim('shin.L', (0.12, 0.05, -1)); aim('foot.L', (0.45, -1, -0.2))
        z_torso(0.15, 0.3, (0.6, 0.5)); z_arm('L', 0.1, -0.6, 1.2); z_arm('R', 0.2, -0.4, 1.0)
        fingers('L', 0.4, 0.2); fingers('R', 0.4, 0.2)
    pb = PB['hips']; bpy.context.view_layer.update()
    head = pb.head.copy()
    R = Matrix.Translation(head) @ Matrix.Rotation(math.radians(-tilt), 4, 'X') @ Matrix.Translation(-head)
    pb.matrix = R @ pb.matrix
    ground_all()

def ground_hips():
    """Raise/lower the hips so the lowest boot sole touches z=0 (armature at the origin)."""
    PB['hips'].location = (0, 0, 0); bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); lo = 1e9
    for ob in COLL.objects:
        if ob.name.startswith('Boot_Sole'):
            ev = ob.evaluated_get(dg)
            for v in ev.data.vertices: lo = min(lo, (ev.matrix_world @ v.co).z)
    PB['hips'].location = (0, -lo, 0)          # hips bone: local +Y is world up
    bpy.context.view_layer.update()
def bake(name, keys, ground=True):
    act = bpy.data.actions.new(name); act.use_fake_user = True
    arm.animation_data.action = act
    for f, fn in keys:
        fn()
        if ground: ground_hips()
        for pb in PB:
            pb.keyframe_insert('rotation_quaternion', frame=f); pb.keyframe_insert('location', frame=f)
    arm.animation_data.action = None

arm.location = (0, 0, 0); arm.rotation_euler = (0, 0, 0)
arm.animation_data_create()
CYC = 16
def cycle(fn, n=CYC):
    return [(1 + i * 2, (lambda ph: (lambda: fn(ph)))(i * 2 / n)) for i in range(n // 2 + 1)]
if ZOMBIE:
    POSES = [('Front', z_idle, 0), ('Side', lambda: z_walk(0.25), 90), ('Attack', lambda: z_attack(1), 35), ('Death', lambda: z_death(4), 35)]
    bake('ZIdle', [(1, z_idle)])
    bake('ZWalk', cycle(z_walk, 24))
    bake('ZRun', cycle(z_run))
    bake('ZAttack', [(1, z_idle), (5, lambda: z_attack(0)), (9, lambda: z_attack(1)), (13, lambda: z_attack(2)), (19, z_idle)])
    bake('ZHit', [(1, z_idle), (4, lambda: z_hit(1)), (11, z_idle)])
    bake('ZDeath', [(1, lambda: z_death(0)), (6, lambda: z_death(1)), (12, lambda: z_death(2)), (17, lambda: z_death(3)), (22, lambda: z_death(4))], ground=False)
    EXTRA = {'Run': lambda: z_run(0.25), 'Windup': lambda: z_attack(0), 'Hit': lambda: z_hit(1), 'Fall': lambda: z_death(2)}
else:
    for name, fn, rot in POSES:
        if name != 'Back': bake('Pose_' + name, [(1, fn)])
    bake('Aim', [(1, pose_aim)])
    bake('Reload', [(1, pose_reload)])
    bake('Idle', [(1, pose_idle)])
    bake('Walk', cycle(pose_walk))
    bake('Run', cycle(pose_run))
    EXTRA = {'Idle': pose_idle, 'Aim': pose_aim, 'Reload': pose_reload, 'Walk': lambda: pose_walk(0.25), 'Run': lambda: pose_run(0.25)}

# =================================================================== RENDER SETUP
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 760, 960
scene.view_settings.view_transform = 'AgX'
for lk in ('AgX - Medium High Contrast', 'Medium High Contrast'):
    try: scene.view_settings.look = lk; break
    except Exception: pass
world = bpy.data.worlds.new('World'); scene.world = world
try: world.use_nodes = True
except Exception: pass
bg = world.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.03, 0.04, 0.06, 1); bg.inputs['Strength'].default_value = 0.6
floor = rbox('ShadowCatcher', (8, 8, 0.01), Matrix.Translation((0, 0, -0.005)), new_mat('Floor', (0.1, 0.1, 0.1)), 0.0); floor.is_shadow_catcher = True
def area(name, loc, target, energy, size, color):
    ld = bpy.data.lights.new(name, 'AREA'); ld.energy = energy; ld.size = size; ld.color = color
    ob = bpy.data.objects.new(name, ld); COLL.objects.link(ob); ob.location = loc
    ob.rotation_euler = (V(target) - V(loc)).to_track_quat('-Z', 'Y').to_euler(); return ob
area('Key', (-2.2, -2.6, 3.0), (0, 0, 1.1), 230, 2.2, (1.0, 0.95, 0.88))
area('Fill', (2.6, -2.2, 1.6), (0, 0, 1.0), 55, 3.0, (0.7, 0.8, 1.0))
area('RimL', (-1.8, 2.4, 2.6), (0, 0, 1.2), 380, 1.5, (0.55, 0.7, 1.0))
area('RimR', (2.0, 2.2, 2.2), (0, 0, 1.1), 300, 1.5, (0.55, 0.7, 1.0))
cam_d = bpy.data.cameras.new('Cam'); cam_d.lens = 60; cam_d.sensor_fit = 'VERTICAL'; cam_d.sensor_height = 24
cam = bpy.data.objects.new('Camera', cam_d); COLL.objects.link(cam); scene.camera = cam
cam.location = (0, -5.4, 1.35); cam.rotation_euler = (V((0, 0, 0.93)) - cam.location).to_track_quat('-Z', 'Y').to_euler()

def show_pose(name):
    fn = dict([(n, f) for n, f, r in POSES] + list(EXTRA.items()))[name]; rot = dict((n, r) for n, f, r in POSES).get(name, 35)
    fn(); arm.rotation_euler = (0, 0, math.radians(rot)); ground()
    if not ZOMBIE:
        pistol.hide_render = name in ('Sprint', 'Shove', 'Run'); pistol.hide_viewport = pistol.hide_render
        for o in (flashlight, beam): o.hide_render = name == 'Shove'; o.hide_viewport = o.hide_render
        spot.hide_render = name == 'Shove'
        shove_fx.hide_render = name != 'Shove'; shove_fx.hide_viewport = shove_fx.hide_render
    if name == 'Shove':
        bpy.context.view_layer.update()
        hl = arm.matrix_world @ PB['hand.L'].tail; hr = arm.matrix_world @ PB['hand.R'].tail
        c = (hl + hr) / 2; fwd = (arm.matrix_world.to_3x3() @ F).normalized()
        shove_fx.location = c + fwd * 0.05
        shove_fx.rotation_euler = (0, 0, math.atan2(fwd.y, fwd.x))
    ring.location = (arm.location.x, arm.location.y, 0)
    cam.location.x = {'Shove': 0.32, 'Sprint': -0.12}.get(name, 0.0)
    bpy.context.view_layer.update()

show_pose('Front')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, NAME + '.blend'))
if DO_RENDER:
    only = argv[argv.index('--only') + 1].split(',') if '--only' in argv else [n for n, _, _ in POSES]
    for name in only:
        show_pose(name)
        scene.render.filepath = os.path.join(OUT, '%s_%s.png' % ('zombie' if ZOMBIE else 'pose', name.lower()))
        bpy.ops.render.render(write_still=True)
        print('rendered', name)

# ---- game GLB: just the rigged character, procedural shaders flattened to glTF colours
def export_game_glb(path):
    reset_pose(); arm.rotation_euler = (0, 0, 0); arm.location = (0, 0, 0); bpy.context.view_layer.update()
    for m in bpy.data.materials:
        if not m.node_tree: continue
        p = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not p: continue
        for sock in ('Base Color', 'Normal'):
            for l in list(p.inputs[sock].links): m.node_tree.links.remove(l)
        p.inputs['Base Color'].default_value = m.diffuse_color
    bpy.ops.object.select_all(action='DESELECT')
    for o in COLL.objects:
        q = o
        while q.parent: q = q.parent
        if q is arm and o not in (beam, spot): o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True,
                              export_animations=True, export_lights=False, export_yup=True)
try:
    export_game_glb(os.path.join(OUT, NAME + '.glb'))
except Exception as e:
    print('GLB export failed:', e)
print('done', OUT)
