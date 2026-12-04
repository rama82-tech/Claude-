"""250 ml slim aluminium can, modelled in Blender, with a lineup / hero / lid studio render.

blender -b -P src/blender_cans.py -- <shot> <out.png> [samples] [pct] [--blend out.blend]
shots: lineup | hero | lid
Units: modelled in mm, scaled 0.001 (metres). Can: body d 53 mm, height 133.7 mm, 202 end.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SHOT = argv[0]
LINEUP = SHOT in ("lineup", "splash", "vC", "vE", "vF")
SPLASH = SHOT in ("splash", "vA", "vB", "vC", "vD", "vE", "vF")   # chilled look + water FX
FX_SPLASH = SHOT in ("splash", "vC")
POOL = SHOT in ("splash", "vA", "vC")
NORENDER = "--norender" in sys.argv
OUT = argv[1]
SAMPLES = int(argv[2]) if len(argv) > 2 else 256
PCT = int(argv[3]) if len(argv) > 3 else 100
BLEND = argv[argv.index("--blend") + 1] if "--blend" in argv else None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAB = os.path.join(ROOT, "assets", os.environ.get("RB_LABELS", "labels"))
U = 0.001
H = 134.0
SEG = 192

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
root_col = sc.collection


def coll(name):
    c = bpy.data.collections.new(name)
    root_col.children.link(c)
    return c


COL_CAN = coll("COL_Cans")
COL_STUDIO = coll("COL_Studio")

# ---------------------------------------------------------------- profile (r, z) in mm
PROFILE = [
    (0.0, 10.2), (5.0, 10.0), (10.0, 9.3), (14.5, 8.0), (18.0, 6.3), (20.2, 4.2), (20.9, 2.4),
    (21.3, 0.9), (21.9, 0.15), (22.6, 0.0), (23.3, 0.25), (24.1, 1.0), (25.0, 2.3), (25.8, 3.9),
    (26.3, 5.6), (26.5, 7.4), (26.5, 12.0),
    (26.5, 60.0), (26.5, 111.0), (26.42, 113.6), (26.1, 116.4), (25.55, 119.2), (24.95, 121.8),
    (24.45, 124.0), (24.15, 125.7), (24.08, 126.6), (24.3, 127.1), (24.9, 127.4), (25.3, 127.9),
    (25.42, 128.8), (25.42, 132.5), (25.3, 133.35), (25.0, 133.7), (24.6, 133.65), (24.35, 133.3),
    (24.2, 132.2), (24.0, 130.4), (23.75, 129.35), (23.4, 129.2), (23.05, 129.45), (22.6, 130.1),
    (21.6, 130.35), (20.6, 130.35), (20.25, 130.6), (19.9, 130.35), (12.0, 130.3), (0.0, 130.3),
]
# indices where the label starts / ends (outer wall); the rest uses lid/bottom metal
LABEL_Z = (5.0, 127.0)


def densify(pts, k=3):
    """Catmull-Rom through the profile for a smooth lathe."""
    out = []
    n = len(pts)
    for i in range(n - 1):
        p0 = Vector(pts[max(i - 1, 0)])
        p1 = Vector(pts[i])
        p2 = Vector(pts[i + 1])
        p3 = Vector(pts[min(i + 2, n - 1)])
        seg_len = (p2 - p1).length
        steps = k if seg_len < 8 else max(k, int(seg_len / 2.5))
        for s in range(steps):
            t = s / steps
            t2, t3 = t * t, t * t * t
            p = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
                       (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append((max(p.x, 0.0), p.y))
    out.append(pts[-1])
    return out


def mat_label(flavor):
    m = bpy.data.materials.new(f"MAT_Label_{flavor}")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")

    def tex(name, non_color):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(LAB, flavor, name.replace(".png", "_2k.png") if LINEUP else name))
        if non_color:
            t.image.colorspace_settings.name = "Non-Color"
        t.interpolation = "Cubic"
        nt.links.new(tc.outputs["UV"], t.inputs["Vector"])
        return t

    nt.links.new(tex("color.png", False).outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex("metal.png", True).outputs["Color"], b.inputs["Metallic"])
    nt.links.new(tex("rough.png", True).outputs["Color"], b.inputs["Roughness"])
    # clear over-varnish: a glossy coat on top of ink and metal
    b.inputs["Coat Weight"].default_value = 0.6
    b.inputs["Coat Roughness"].default_value = 0.06
    if SPLASH:
        # chilled: a patchy micro-condensation haze in the clear coat
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = 900.0
        nz.inputs["Detail"].default_value = 6.0
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["From Min"].default_value = 0.35
        mr.inputs["From Max"].default_value = 0.75
        mr.inputs["To Min"].default_value = 0.05
        mr.inputs["To Max"].default_value = 0.32
        nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], b.inputs["Coat Roughness"])
        b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Anisotropic"].default_value = 0.35
    # anisotropy follows the circumference: tangent around Z
    tg = nt.nodes.new("ShaderNodeTangent")
    tg.direction_type = "RADIAL"
    tg.axis = "Z"
    nt.links.new(tg.outputs["Tangent"], b.inputs["Tangent"])
    return m


def mat_metal(name, rgb, rough, aniso=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = 1.0
    b.inputs["Roughness"].default_value = rough
    if aniso:
        b.inputs["Anisotropic"].default_value = aniso
        tg = m.node_tree.nodes.new("ShaderNodeTangent")
        tg.direction_type = "RADIAL"
        tg.axis = "Z"
        m.node_tree.links.new(tg.outputs["Tangent"], b.inputs["Tangent"])
    return m


MAT_LID = mat_metal("MAT_Lid_Aluminium", (0.80, 0.81, 0.83), 0.24, aniso=0.5)
MAT_TAB = mat_metal("MAT_Tab_Aluminium", (0.84, 0.85, 0.87), 0.22)        # guide: bare aluminium, 0.18-0.25
MAT_SCORE = mat_metal("MAT_Score", (0.45, 0.46, 0.48), 0.45)


def build_can(flavor, name):
    prof = densify(PROFILE)
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    rows = []
    for (r, z) in prof:
        if r < 1e-6:
            rows.append([bm.verts.new((0, 0, z * U))])
        else:
            rows.append([bm.verts.new((r * math.cos(2 * math.pi * j / SEG) * U,
                                       r * math.sin(2 * math.pi * j / SEG) * U, z * U))
                         for j in range(SEG)])
    bm.verts.ensure_lookup_table()
    faces_label, faces_metal = [], []
    for i in range(len(rows) - 1):
        a, b_ = rows[i], rows[i + 1]
        zmid = (prof[i][1] + prof[i + 1][1]) / 2
        on_label = LABEL_Z[0] <= zmid <= LABEL_Z[1] and prof[i][0] > 20 and prof[i + 1][0] > 20
        for j in range(SEG):
            j2 = (j + 1) % SEG
            if len(a) == 1:
                vs = [a[0], b_[j2], b_[j]]
            elif len(b_) == 1:
                vs = [a[j], a[j2], b_[0]]
            else:
                vs = [a[j], a[j2], b_[j2], b_[j]]
            # bottom rows run outward then up: keep normals outward by consistent winding
            f = bm.faces.new(vs)
            f.smooth = True
            (faces_label if on_label else faces_metal).append(f)
            # UVs: u around (seam at +X), v = z / H
            for loop in f.loops:
                co = loop.vert.co
                u_ = (math.atan2(co.y, co.x) / (2 * math.pi)) % 1.0
                loop[uv].uv = (u_, co.z / U / H)
            us = [l[uv].uv.x for l in f.loops]
            if max(us) - min(us) > 0.5:
                for l in f.loops:
                    if l[uv].uv.x < 0.5:
                        l[uv].uv.x += 1.0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in faces_label:
        f.material_index = 0
    for f in faces_metal:
        f.material_index = 1
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    COL_CAN.objects.link(ob)
    me.materials.append(mat_label(flavor))
    me.materials.append(MAT_LID)
    return ob


def curve_obj(name, splines, extrude=0.0, bevel=0.0, mat=None, z=0.0, fill="BOTH", closed=True):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "2D" if fill != "NONE" else "3D"
    if fill != "NONE":
        cu.fill_mode = fill
    cu.extrude = extrude * U
    cu.bevel_depth = bevel * U
    cu.bevel_resolution = 3
    for pts in splines:
        sp = cu.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for p, (x, y) in zip(sp.points, pts):
            p.co = (x * U, y * U, 0, 1)
        sp.use_cyclic_u = closed
    ob = bpy.data.objects.new(name, cu)
    ob.location.z = z * U
    COL_CAN.objects.link(ob)
    if mat:
        cu.materials.append(mat)
    return ob


def arc(cx, cy, r, a0, a1, n=24):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def rrect(cx, cy, hw, hh, r, n=8):
    return (arc(cx + hw - r, cy - hh + r, r, -90, 0, n) + arc(cx + hw - r, cy + hh - r, r, 0, 90, n) +
            arc(cx - hw + r, cy + hh - r, r, 90, 180, n) + arc(cx - hw + r, cy - hh + r, r, 180, 270, n))


def build_tab(parent):
    """Stay-on tab, rivet, score line and lid bead (tab handle toward +Y, opening toward -Y/front)."""
    # outline: nose arc over the opening, straight flanks, rounded finger end
    nose = arc(0, -4.0, 5.6, 200, 340, 18)
    right = [(5.7, -1.0), (6.3, 3.0)] + arc(2.4, 8.6, 4.0, 0, 90, 10)
    left = arc(-2.4, 8.6, 4.0, 90, 180, 10) + [(-6.3, 3.0), (-5.7, -1.0)]
    outer = nose + right + left
    hole = list(reversed(rrect(0, 7.9, 4.0, 2.3, 2.1)))
    slit = list(reversed(arc(0, 0.4, 2.6, 200, 340, 12) + arc(0, 0.4, 2.0, 340, 200, 12)))
    tab = curve_obj("SM_Tab", [outer, hole, slit], extrude=0.16, bevel=0.10, mat=MAT_TAB, z=130.85)
    tab.rotation_euler.x = math.radians(-2.0)
    rivet = curve_obj("SM_Rivet", [arc(0, 0.4, 1.35, 0, 360, 24)[:-1]], extrude=0.35, bevel=0.25,
                      mat=MAT_TAB, z=130.6)
    # score: teardrop opening at the front, a thin dark groove plus a raised bead outside it
    tear = [(5.2 * math.sin(t) * (1 - 0.15 * math.cos(t)), -11.2 + 6.4 * math.cos(t) - 0.6 * math.cos(2 * t))
            for t in [2 * math.pi * i / 64 for i in range(64)]]
    curve_obj("SM_Score", [tear], bevel=0.13, mat=MAT_SCORE, z=130.33, fill="NONE")
    bead = [(x * 1.18, -11.2 + (y + 11.2) * 1.15) for x, y in tear]
    curve_obj("SM_Bead", [bead], bevel=0.32, mat=MAT_LID, z=130.25, fill="NONE")
    curve_obj("SM_LidRing", [arc(0, 0, 18.6, 0, 360, 96)[:-1]], bevel=0.36, mat=MAT_LID, z=130.2,
              fill="NONE")
    for ob in [o for o in COL_CAN.objects if o.name.startswith(("SM_Tab", "SM_Rivet", "SM_Score", "SM_Bead",
                                                                  "SM_LidRing")) and o.parent is None]:
        ob.parent = parent


FLAVORS = ["energy", "cola", "ginger_ale", "bitter_lemon", "tonic"]
cans = []


def make_can(flavor, x, y, rot_deg):
    c = build_can(flavor, f"SM_Can_{flavor}")
    build_tab(c)
    c.location = (x, y, 0)
    c.rotation_euler.z = math.radians(rot_deg)
    cans.append(c)
    return c


if LINEUP:
    # hero flavour pulled forward, the rest on a shallow arc, angled inward (+z turns the front to +X)
    xs = [-0.134, -0.068, 0.0, 0.068, 0.134]
    ys = [0.018, 0.004, -0.034, 0.004, 0.018]
    rot = [9.0, 5.0, 0.0, -5.0, -9.0]
    order = ["cola", "ginger_ale", "energy", "bitter_lemon", "tonic"]
    for f, x, y, r in zip(order, xs, ys, rot):
        make_can(f, x, y, r)
else:
    make_can("energy", 0, 0, 14 if SHOT == "hero" else 0)

# ---------------------------------------------------------------- studio
world = bpy.data.worlds.new("WORLD")
sc.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.002, 0.0025, 0.004, 1)
bg.inputs["Strength"].default_value = 1.0

# cyclorama: floor curving up into a back wall, dark glossy
me = bpy.data.meshes.new("SM_Cyc")
bm = bmesh.new()
prof = [(-0.6, 0.0)] + [(0.25 + 0.18 * math.sin(math.radians(a)), 0.18 - 0.18 * math.cos(math.radians(a)))
                         for a in range(0, 91, 6)] + [(0.43, 0.9)]
cols = []
for x in (-1.2, 1.2):
    cols.append([bm.verts.new((x, y, z)) for y, z in prof])
for i in range(len(prof) - 1):
    f = bm.faces.new([cols[0][i], cols[1][i], cols[1][i + 1], cols[0][i + 1]])
    f.smooth = True
bm.to_mesh(me)
bm.free()
cyc = bpy.data.objects.new("SM_Cyc", me)
COL_STUDIO.objects.link(cyc)
mcyc = bpy.data.materials.new("MAT_Cyc")
mcyc.use_nodes = True
pb = mcyc.node_tree.nodes["Principled BSDF"]
pb.inputs["Base Color"].default_value = (0.004, 0.005, 0.008, 1)
pb.inputs["Roughness"].default_value = 0.07
pb.inputs["Specular IOR Level"].default_value = 0.5
me.materials.append(mcyc)


def area(name, loc, size, energy, color, target=(0, 0, 0.065), shape="RECTANGLE", size_y=None):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = shape
    ld.size = size
    if size_y:
        ld.size_y = size_y
    ld.energy = energy
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    COL_STUDIO.objects.link(ob)
    ld.use_contact_shadow = True
    ld.contact_shadow_distance = 0.01
    ld.contact_shadow_thickness = 0.002
    # a matching emissive card so EEVEE's reflection probe and SSR see the softbox shape in the metal
    if name not in ("LGT_Wall",):
        pm = bpy.data.meshes.new("SM_Softbox_" + name[4:])
        pm.from_pydata([(-.5, -.5, 0), (.5, -.5, 0), (.5, .5, 0), (-.5, .5, 0)], [], [(0, 1, 2, 3)])
        card = bpy.data.objects.new("SM_Softbox_" + name[4:], pm)
        COL_STUDIO.objects.link(card)
        card.scale = (size, size_y or size, 1)
        card.location = Vector(loc) - (Vector(target) - Vector(loc)).normalized() * 0.002
        card.rotation_euler = ob.rotation_euler
        em = bpy.data.materials.new("MAT_Softbox_" + name[4:])
        em.use_nodes = True
        nt = em.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        e = nt.nodes.new("ShaderNodeEmission")
        e.inputs["Color"].default_value = (*color, 1)
        # soft edges across the card's width, like a real diffused softbox
        tcg = nt.nodes.new("ShaderNodeTexCoord")
        sxy = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(tcg.outputs["Generated"], sxy.inputs["Vector"])
        mr_ = nt.nodes.new("ShaderNodeMapRange")
        mr_.interpolation_type = "SMOOTHSTEP"
        mr_.inputs["From Min"].default_value = 0.0
        mr_.inputs["From Max"].default_value = 0.5
        pp = nt.nodes.new("ShaderNodeMath")
        pp.operation = "PINGPONG"
        pp.inputs[1].default_value = 0.5
        nt.links.new(sxy.outputs["X"], pp.inputs[0])
        nt.links.new(pp.outputs[0], mr_.inputs["Value"])
        mul_ = nt.nodes.new("ShaderNodeMath")
        mul_.operation = "MULTIPLY"
        mul_.inputs[1].default_value = energy / max(size * (size_y or size), 1e-4) * 0.06
        nt.links.new(mr_.outputs["Result"], mul_.inputs[0])
        nt.links.new(mul_.outputs[0], e.inputs["Strength"])
        o = nt.nodes.new("ShaderNodeOutputMaterial")
        # seen by reflections and the probe, invisible to the camera
        lp = nt.nodes.new("ShaderNodeLightPath")
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        mx = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(lp.outputs["Is Camera Ray"], mx.inputs[0])
        nt.links.new(e.outputs[0], mx.inputs[1])
        nt.links.new(tr.outputs[0], mx.inputs[2])
        nt.links.new(mx.outputs[0], o.inputs["Surface"])
        em.blend_method = "BLEND"
        em.shadow_method = "NONE"
        card.data.materials.append(em)
    return ob


S = 1.6 if LINEUP else 1.0
# narrow strips -> long crisp highlights on the cylinder, dark gaps between them show the metal
area("LGT_Key", (-0.52 * S, -0.20 * S, 0.12), 0.06, 14 * S, (1.0, 0.96, 0.92), size_y=0.7)
area("LGT_StripL", (-0.26 * S, 0.16, 0.10), 0.03, 9 * S, (0.75, 0.85, 1.0), size_y=0.6)
area("LGT_StripR", (0.26 * S, 0.14, 0.10), 0.03, 11 * S, (1.0, 0.55, 0.60), size_y=0.6)
area("LGT_Top", (0.0, -0.02, 0.50), 0.30, 3.5 * S, (1, 1, 1))
area("LGT_Front", (0.50 * S, -0.30 * S, 0.10), 0.12, 6 * S, (0.9, 0.93, 1.0), size_y=0.5)
# soft glow on the back wall behind the product, for separation
area("LGT_Wall", (0.0, 0.05, 0.03), 0.25, 3.0 * S, (0.30, 0.45, 1.0), target=(0, 0.45, 0.25))

if SHOT in ("hero", "lid"):
    # single-can product shots: a broad soft reflector above and behind, so the flat tab and lid read as
    # bright brushed aluminium instead of mirroring the dark studio ceiling
    area("LGT_TopBack", (0.0, 0.42, 0.40), 0.40, float(os.environ.get("RB_TOPBACK", "0.3")), (1.0, 0.99, 0.97), target=(0, 0, 0.13), size_y=0.16)
    # backdrop: keep the floor glossy (crisp can reflection) but make the curved wall matte, so it shows a
    # soft gradient instead of hard mirrored softbox bars
    _ct = mcyc.node_tree
    _g = _ct.nodes.new("ShaderNodeNewGeometry")
    _sz = _ct.nodes.new("ShaderNodeSeparateXYZ")
    _ct.links.new(_g.outputs["Position"], _sz.inputs["Vector"])
    for _sock, lo, hi in (("Roughness", 0.07, 0.50), ("Specular IOR Level", 0.5, 0.08)):
        _m = _ct.nodes.new("ShaderNodeMapRange")
        _m.inputs["From Min"].default_value = 0.004
        _m.inputs["From Max"].default_value = 0.05
        _m.inputs["To Min"].default_value = lo
        _m.inputs["To Max"].default_value = hi
        _ct.links.new(_sz.outputs["Z"], _m.inputs["Value"])
        _ct.links.new(_m.outputs["Result"], pb.inputs[_sock])

if SPLASH:
    exec(open(os.path.join(ROOT, "src", "splash_fx.py")).read(), globals())

# ---------------------------------------------------------------- camera
cd = bpy.data.cameras.new("CAM_Main")
cam = bpy.data.objects.new("CAM_Main", cd)
COL_STUDIO.objects.link(cam)
sc.camera = cam
cd.sensor_width = 36
if LINEUP:
    cd.lens = 70
    cam.location = (0.0, -0.78, 0.13) if not SPLASH else (0.0, -0.80, 0.115)
    tgt = (0, 0, 0.060) if not SPLASH else (0, 0.02, 0.075)
    rx, ry = (2400, 1350) if not SPLASH else (3840, 2160)
elif SHOT == "hero":
    cd.lens = 100
    cam.location = (0.10, -0.50, 0.12)
    tgt = (0, 0, 0.066)
    rx, ry = 1600, 2000
else:  # lid close-up
    cd.lens = 100
    cam.location = (0.0, -0.20, 0.33)
    tgt = (0, -0.002, 0.128)
    rx, ry = 1800, 1800
cam.rotation_euler = (Vector(tgt) - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
cd.dof.use_dof = True
cd.dof.focus_distance = (Vector(tgt) - Vector(cam.location)).length
cd.dof.aperture_fstop = 11 if SHOT != "lid" else 8

# ---------------------------------------------------------------- render
SHADOW = os.environ.get("RB_SHADOW", "2048")
sc.render.engine = "BLENDER_EEVEE"
ee = sc.eevee
ee.taa_render_samples = SAMPLES
ee.use_ssr = True                 # screen-space reflections: floor + can-to-can
ee.use_ssr_refraction = SPLASH
ee.use_ssr_halfres = False        # full-resolution traces: smooth, not blocky
ee.ssr_quality = 1.0
ee.ssr_max_roughness = 0.6
ee.ssr_thickness = 0.02
ee.ssr_border_fade = 0.12
ee.ssr_firefly_fac = 8.0
ee.use_gtao = True
ee.gtao_distance = 0.03
ee.gtao_factor = 1.0
ee.use_soft_shadows = True
ee.shadow_cube_size = SHADOW
ee.shadow_cascade_size = SHADOW
ee.use_shadow_high_bitdepth = True
ee.light_threshold = 0.001
ee.use_bloom = False
ee.bloom_threshold = 1.2
ee.bloom_intensity = 0.02
ee.bloom_radius = 4.0
ee.gi_cubemap_resolution = os.environ.get("RB_CUBE", "1024")
ee.gi_diffuse_bounces = 2
ee.gi_glossy_clamp = 0.0
ee.gi_filter_quality = 3.0
# reflection cubemap around the products + irradiance volume, baked before render
cube = bpy.data.objects.new("LP_Cubemap", bpy.data.lightprobes.new("LP_Cubemap", "CUBE"))
cube.location = (0, 0, 0.07)
cube.data.influence_distance = 0.6 if LINEUP else 0.35
cube.data.clip_start = 0.035
grid = bpy.data.objects.new("LP_Grid", bpy.data.lightprobes.new("LP_Grid", "GRID"))
grid.location = (0, 0, 0.09)
grid.scale = (0.3, 0.2, 0.1)
if os.environ.get("RB_FASTBAKE"):
    grid.data.grid_resolution_x = grid.data.grid_resolution_y = grid.data.grid_resolution_z = 2
    ee.gi_diffuse_bounces = 1
for o in (cube, grid):
    COL_STUDIO.objects.link(o)
if os.environ.get("RB_RES"):
    rx, ry = (int(v) for v in os.environ["RB_RES"].split("x"))
sc.render.resolution_x, sc.render.resolution_y = rx, ry
sc.render.resolution_percentage = PCT
try:
    sc.view_settings.view_transform = "Filmic"
    sc.view_settings.look = "Medium High Contrast"
except TypeError:
    sc.view_settings.view_transform = "Filmic"
sc.view_settings.exposure = 0.0
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_depth = "16"
sc.render.filepath = OUT
if NORENDER:
    raise SystemExit("__built__")
sc.frame_set(1)
if "--nobake" not in argv:
    print("baking light cache"); sys.stdout.flush()
    import time as _t
    _t1 = _t.time()
    bpy.ops.scene.light_cache_bake()
    print("baked", round(_t.time() - _t1, 1)); sys.stdout.flush()
    _t1 = _t.time()
if BLEND:
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
import time as _t
_t2 = _t.time()
bpy.ops.render.render(write_still=True)
print("done", SHOT, OUT, "render s", round(_t.time() - _t2, 1))
