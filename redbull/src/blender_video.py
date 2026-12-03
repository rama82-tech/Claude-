"""Build one animated shot of the Red Bull spec video (EEVEE), bake its light cache, save the .blend.

xvfb-run -a blender -b -P src/blender_video.py -- <vA|vB|vC> <out.blend> [samples]
Then render frames from the saved .blend (bake reused):
xvfb-run -a blender -b build/v_vA.blend -o build/frames/vA/#### -F PNG -s 1 -e 96 -a

vA  hero open   : chilled Energy can in the pool, camera pushes in, the tab cracks, fizz pops out
vB  the pour    : can tilted over a glass with ice, amber stream, level and foam rising, bubbles
vC  finale      : five-can lineup in the pool, the water crown erupts behind them
24 fps, 3840 x 2160.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SHOTV, BLEND_OUT = argv[0], argv[1]
SAMPLES_V = int(argv[2]) if len(argv) > 2 else 16
ROOT_V = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FPS = 24
LEN = {"vA": 96, "vB": 96, "vC": 120}[SHOTV]

# build the shared scene (cans, labels, chilled FX, studio) without rendering
sys.argv = [sys.argv[0], "--", SHOTV, "/dev/null", str(SAMPLES_V), "100", "--norender"]
G = {"__name__": "__main__", "__file__": os.path.join(ROOT_V, "src", "blender_cans.py")}
try:
    exec(compile(open(G["__file__"]).read(), G["__file__"], "exec"), G)
except SystemExit as e:
    if str(e) != "__built__":
        raise
globals().update({k: v for k, v in G.items() if k not in ("__name__", "__file__")})

sc = bpy.context.scene
rng = random.Random(5)
sc.render.fps = FPS
sc.frame_start, sc.frame_end = 1, LEN
RES = os.environ.get("RB_RES", "1920x1080").split("x")
sc.render.resolution_x, sc.render.resolution_y = int(RES[0]), int(RES[1])
sc.render.resolution_percentage = 100
sc.eevee.taa_render_samples = SAMPLES_V
sc.eevee.use_motion_blur = True
sc.eevee.motion_blur_shutter = 0.5
sc.eevee.motion_blur_steps = 1
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGB"
sc.render.image_settings.color_depth = "8"
cam = bpy.data.objects["CAM_Main"]
I3 = (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def key_cam(frames):
    """frames: [(frame, location, target, lens)] -> keyed camera + target empty"""
    tgt = bpy.data.objects.new("EMPTY_CamTarget", None)
    COL_STUDIO.objects.link(tgt)
    con = cam.constraints.new("TRACK_TO")
    con.target = tgt
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"
    for f, loc, t, lens in frames:
        cam.location = loc
        tgt.location = t
        cam.data.lens = lens
        cam.keyframe_insert("location", frame=f)
        tgt.keyframe_insert("location", frame=f)
        cam.data.keyframe_insert("lens", frame=f)
    for ob in (cam, tgt, cam.data):
        if ob.animation_data and ob.animation_data.action:
            for fc in ob.animation_data.action.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = "BEZIER"
                    kp.easing = "EASE_IN_OUT"
    cam.data.dof.focus_object = tgt
    return tgt


def sphere_mesh(name, r=1.0, sub=2):
    import bmesh
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    return me


def flat_mat(name, rgb, rough=0.2, metal=0.0, alpha=1.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
        m.shadow_method = "HASHED"
        m.show_transparent_back = False
    if emit:
        b.inputs["Emission Color"].default_value = (*emit[0], 1)
        b.inputs["Emission Strength"].default_value = emit[1]
    return m


def liquid_mat(name):
    """energy drink: dense amber that glows where light passes through it. Opaque mode on purpose:
    EEVEE's screen-space refraction only bends opaque surfaces, so this lets the glass refract the drink."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.92, 0.42, 0.02, 1)
    b.inputs["Roughness"].default_value = 0.0
    b.inputs["IOR"].default_value = 1.34
    b.inputs["Specular IOR Level"].default_value = 1.0
    b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Coat Roughness"].default_value = 0.0
    b.inputs["Subsurface Weight"].default_value = 0.8
    b.inputs["Subsurface Radius"].default_value = (1.0, 0.42, 0.08)
    b.inputs["Subsurface Scale"].default_value = 0.012
    # depth glow: brighter where the eye looks through more liquid (facing ratio), golden core
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.35
    cr = nt.nodes.new("ShaderNodeValToRGB")
    cr.color_ramp.elements[0].color = (1.0, 0.62, 0.10, 1)
    cr.color_ramp.elements[1].color = (0.28, 0.06, 0.0, 1)
    # richer molten look: swirling density (noise) + deeper colour toward the bottom of the column
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 18.0
    nz.inputs["Detail"].default_value = 4.0
    nz.inputs["Distortion"].default_value = 1.5
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    mix1 = nt.nodes.new("ShaderNodeMath")
    mix1.operation = "MULTIPLY_ADD"          # facing*0.6 + noise*0.35
    nt.links.new(lw.outputs["Facing"], mix1.inputs[0])
    mix1.inputs[1].default_value = 0.6
    mix2 = nt.nodes.new("ShaderNodeMath")
    mix2.operation = "MULTIPLY"
    nt.links.new(nz.outputs["Fac"], mix2.inputs[0])
    mix2.inputs[1].default_value = 0.35
    nt.links.new(mix2.outputs[0], mix1.inputs[2])
    mix3 = nt.nodes.new("ShaderNodeMath")
    mix3.operation = "MULTIPLY_ADD"          # + (1 - height) * 0.25
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    nt.links.new(sep.outputs["Z"], inv.inputs[1])
    nt.links.new(inv.outputs[0], mix3.inputs[0])
    mix3.inputs[1].default_value = 0.25
    nt.links.new(mix1.outputs[0], mix3.inputs[2])
    nt.links.new(mix3.outputs[0], cr.inputs["Fac"])
    cr.color_ramp.elements.new(0.45).color = (0.85, 0.36, 0.02, 1)
    nt.links.new(cr.outputs["Color"], b.inputs["Emission Color"])
    nt.links.new(cr.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Emission Strength"].default_value = 0.42
    m.use_sss_translucency = True
    m.shadow_method = "HASHED"
    return m


def glass_mat(name):
    """clear soda-lime glass: screen-space refraction through a thin wall, crisp Fresnel reflections"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.97, 0.99, 1.0, 1)
    b.inputs["Roughness"].default_value = 0.0
    b.inputs["IOR"].default_value = 1.52
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["Specular IOR Level"].default_value = 0.42
    m.use_screen_refraction = True
    m.refraction_depth = 0.0025          # wall thickness
    m.blend_method = "OPAQUE"
    m.shadow_method = "NONE"
    return m


def ice_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.70, 0.80, 0.92, 1)
    b.inputs["Roughness"].default_value = 0.04
    b.inputs["Subsurface Weight"].default_value = 0.5
    b.inputs["Subsurface Radius"].default_value = (0.9, 0.95, 1.0)
    b.inputs["Subsurface Scale"].default_value = 0.006
    b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Coat Roughness"].default_value = 0.02
    # frozen-in cracks and air: noise in roughness and a pale core
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 260.0
    nz.inputs["Detail"].default_value = 8.0
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 0.02
    mr.inputs["To Max"].default_value = 0.35
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], b.inputs["Roughness"])
    # the drink glows through the ice
    b.inputs["Emission Color"].default_value = (1.0, 0.6, 0.12, 1)
    b.inputs["Emission Strength"].default_value = 0.30
    m.use_sss_translucency = True
    return m


def lathe(name, prof, cx=0.0, cy=0.0, N=128, mat=None, coll=None):
    """revolve an (r, z) profile around a vertical axis at (cx, cy); r == 0 rows become poles"""
    import bmesh
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for r, z in prof:
        rings.append([bm.verts.new((cx + r * math.cos(2 * math.pi * j / N), cy + r * math.sin(2 * math.pi * j / N), z))
                      for j in range(N)] if r > 0 else [bm.verts.new((cx, cy, z))])
    for a, b_ in zip(rings, rings[1:]):
        for j in range(N):
            j2 = (j + 1) % N
            if len(a) == 1:
                f = bm.faces.new([a[0], b_[j], b_[j2]])
            elif len(b_) == 1:
                f = bm.faces.new([a[j], a[j2], b_[0]])
            else:
                f = bm.faces.new([a[j], a[j2], b_[j2], b_[j]])
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (coll or COL_FX).objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def opening_disc(can):
    """dark teardrop opening under the score line (hidden until the tab cracks)"""
    pts = [(5.2 * math.sin(t) * (1 - 0.15 * math.cos(t)), -11.2 + 6.4 * math.cos(t) - 0.6 * math.cos(2 * t))
           for t in [2 * math.pi * i / 64 for i in range(64)]]
    me = bpy.data.meshes.new("SM_Opening")
    me.from_pydata([(x * 0.00098, y * 0.00098 - 0.0002, 0.13036) for x, y in pts] + [(0, -0.011, 0.13036)], [],
                   [(i, (i + 1) % 64, 64) for i in range(64)])
    ob = bpy.data.objects.new("SM_Opening", me)
    COL_CAN.objects.link(ob)
    ob.parent = can
    me.materials.append(flat_mat("MAT_Opening", (0.08, 0.035, 0.0), rough=0.05))
    return ob


def find(prefix, parent):
    return [o for o in bpy.data.objects if o.name.startswith(prefix) and o.parent == parent][0]


# ============================================================ vA: hero open
if SHOTV == "vA":
    can = cans[0]
    can.rotation_euler.z = math.radians(8)
    key_cam([(1, (0.22, -0.50, 0.075), (0, 0, 0.068), 70),
             (40, (0.09, -0.36, 0.175), (0, -0.004, 0.112), 78),
             (96, (0.035, -0.27, 0.205), (0, -0.006, 0.126), 88)])
    tab = find("SM_Tab", can)
    op = opening_disc(can)
    # tab: rest, lift (pierces the score), settle back down
    for f, deg in ((1, -2), (42, -2), (47, 48), (52, 56), (60, 6), (64, -2)):
        tab.rotation_euler.x = math.radians(deg)
        tab.keyframe_insert("rotation_euler", index=0, frame=f)
    for f, s_ in ((1, 0.0), (45, 0.0), (47, 1.0)):
        op.scale = (s_, s_, 1)
        op.keyframe_insert("scale", frame=f)
    # fizz: droplets and mist bursting from the opening
    drop = sphere_mesh("ME_FizzDrop", 1.0, 2)
    mouth = can.matrix_world @ Vector((0, -0.011, 0.1306))
    for k in range(70):
        o = bpy.data.objects.new(f"SM_Fizz{k:02d}", drop)
        COL_FX.objects.link(o)
        o.data.materials.append(MAT_SPLASH) if not o.data.materials else None
        r = rng.uniform(0.0003, 0.0011)
        v = Vector((rng.gauss(0, 0.18), rng.gauss(-0.05, 0.18), rng.uniform(0.35, 0.9)))
        t0 = 46 + rng.uniform(0, 6)
        for f in range(1, LEN + 1, 2):
            t = (f - t0) / FPS
            if t < 0:
                o.location = mouth
                o.scale = (0, 0, 0)
            else:
                o.location = mouth + v * t + Vector((0, 0, -4.9 * t * t))
                life = max(0.0, 1 - t / 0.9)
                o.scale = (r * life,) * 3
            o.keyframe_insert("location", frame=f)
            o.keyframe_insert("scale", frame=f)

# ============================================================ vB: the pour
if SHOTV == "vB":
    import bmesh
    can = cans[0]
    GX = 0.05                         # glass centre x
    GH, GB = 0.115, 0.012                       # glass height, inner floor (thick base)
    RO0, RO1 = 0.0305, 0.0360                   # outer radius at foot / lip
    WALL = 0.0026
    r_out = lambda z: RO0 + (RO1 - RO0) * z / GH
    r_in = lambda z: r_out(z) - WALL
    R_O, R_I = RO1, r_in(GH)
    prof = [(0.0, 0.0), (RO0 - 0.0025, 0.0), (RO0 - 0.0006, 0.0006), (RO0, 0.003), (r_out(GH - 0.0015), GH - 0.0015),
            (r_out(GH) - 0.0004, GH - 0.0002), (r_out(GH) - WALL * 0.5, GH + 0.0001), (r_in(GH) + 0.0003, GH - 0.0003),
            (r_in(GH - 0.002), GH - 0.002), (r_in(GB + 0.004), GB + 0.004), (r_in(GB) - 0.0035, GB + 0.0002),
            (r_in(GB) - 0.009, GB - 0.0006), (0.0, GB - 0.0012)]
    glass = lathe("SM_Glass", prof, GX, 0, mat=glass_mat("MAT_Glass"))

    # liquid: a cone from the inner floor to the level; a shape key carries it from low to full, so its
    # top ring always sits on the tapered wall
    import bmesh
    L0, L1 = 0.022, 0.080
    def liquid_ring_prof(L):
        return [(0.0, GB + 0.0002), (r_in(GB) - 0.0004, GB + 0.0002), (r_in(GB + L) - 0.0004, GB + L), (0.0, GB + L)]
    liq = lathe("SM_Drink", liquid_ring_prof(L0), GX, 0, N=96)
    liq.shape_key_add(name="Basis")
    sk = liq.shape_key_add(name="Full")
    full = lathe("TMP_Full", liquid_ring_prof(L1), GX, 0, N=96)
    for v, w in zip(sk.data, full.data.vertices):
        v.co = w.co
    bpy.data.objects.remove(full)
    MAT_LIQ = liquid_mat("MAT_EnergyDrink")
    liq.data.materials.append(MAT_LIQ)
    level = lambda f: L0 + (L1 - L0) * ease((f - 1) / (LEN - 1)) ** 0.9   # liquid height above GB
    for f in range(1, LEN + 1, 4):
        sk.value = (level(f) - L0) / (L1 - L0)
        sk.keyframe_insert("value", frame=f)
    # foam head: a crowd of small bubbles on the surface, thicker toward the glass wall
    import bmesh as _bmf
    fm = bpy.data.meshes.new("SM_Foam")
    bm = _bmf.new()
    for k in range(900):
        a_ = rng.uniform(0, 2 * math.pi)
        rr = (R_I - 0.0012) * math.sqrt(rng.uniform(0.15, 1.0))
        br = rng.uniform(0.0004, 0.0013) * (0.7 + 0.6 * rr / R_I)
        res = _bmf.ops.create_icosphere(bm, subdivisions=1, radius=br)
        _bmf.ops.translate(bm, verts=res["verts"], vec=(rr * math.cos(a_), rr * math.sin(a_),
                                                         rng.uniform(-0.0003, 0.0012) * (rr / R_I) ** 2))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(fm)
    bm.free()
    foam = bpy.data.objects.new("SM_Foam", fm)
    COL_FX.objects.link(foam)
    foam_m = flat_mat("MAT_Foam", (1.0, 0.90, 0.70), rough=0.15)
    foam_m.node_tree.nodes["Principled BSDF"].inputs["Subsurface Weight"].default_value = 0.6
    foam_m.node_tree.nodes["Principled BSDF"].inputs["Subsurface Scale"].default_value = 0.002
    fm.materials.append(foam_m)
    for f in range(1, LEN + 1, 4):
        foam.location = (GX, 0, GB + level(f))
        sc_ = 0.6 + 0.4 * f / LEN
        k_ = r_in(GB + level(f)) / R_I
        foam.scale = (k_, k_, sc_)
        foam.keyframe_insert("location", frame=f)
        foam.keyframe_insert("scale", frame=f)
    # condensation beads on the chilled glass
    gd = bpy.data.meshes.new("SM_GlassDrops")
    bm = _bmf.new()
    for k in range(1100):
        a_ = rng.uniform(0, 2 * math.pi)
        z = rng.uniform(0.006, GH - 0.004)
        q = rng.random()
        br = rng.uniform(0.00012, 0.0004) if q < 0.8 else rng.uniform(0.0005, 0.0011)
        res = _bmf.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        nrm = Vector((math.cos(a_), math.sin(a_), 0))
        for v in res["verts"]:
            d = v.co.copy()
            v.co = Vector((GX, 0, z)) + nrm * (r_out(z) + br * 0.2) + nrm * d.dot(nrm) * br * 0.45 + \
                (d - nrm * d.dot(nrm)) * br * Vector((1, 1, 1.25))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(gd)
    bm.free()
    gdo = bpy.data.objects.new("SM_GlassDrops", gd)
    COL_FX.objects.link(gdo)
    gd.materials.append(MAT_DROP)
    # ice cubes riding near the surface, slowly turning
    import bmesh as _bm
    ice_mat_ = ice_mat("MAT_Ice")
    for k, (dx, dy, rz) in enumerate(((-0.010, 0.008, 20), (0.011, -0.006, -35), (0.004, 0.014, 60))):
        me = bpy.data.meshes.new(f"SM_Ice{k}")
        bm = _bm.new()
        _bm.ops.create_cube(bm, size=0.017)
        _bm.ops.bevel(bm, geom=bm.verts[:] + bm.edges[:], offset=0.0025, segments=3, affect="EDGES")
        for f in bm.faces:
            f.smooth = True
        bm.to_mesh(me)
        bm.free()
        ice = bpy.data.objects.new(f"SM_Ice{k}", me)
        COL_FX.objects.link(ice)
        me.materials.append(ice_mat_)
        for f in range(1, LEN + 1, 4):
            ice.location = (GX + dx, dy, GB + level(f) - 0.004 + 0.0012 * math.sin(f * 0.21 + k))
            ice.rotation_euler = (math.radians(12 + 6 * math.sin(f * 0.1 + k)), math.radians(8 * k),
                                  math.radians(rz + f * 0.6))
            ice.keyframe_insert("location", frame=f)
            ice.keyframe_insert("rotation_euler", frame=f)
    # rising bubbles inside the drink
    bub = sphere_mesh("ME_Bubble", 1.0, 1)
    bub_mat = flat_mat("MAT_Bubble", (1.0, 0.95, 0.80), rough=0.02, emit=((1.0, 0.85, 0.5), 0.6))
    for k in range(140):
        o = bpy.data.objects.new(f"SM_Bub{k:03d}", bub)
        COL_FX.objects.link(o)
        if not o.data.materials:
            o.data.materials.append(bub_mat)
        a = rng.uniform(0, 2 * math.pi)
        rr = math.sqrt(rng.random()) * (r_in(GB) - 0.003)
        x, y = GX + rr * math.cos(a), rr * math.sin(a)
        sp = rng.uniform(0.03, 0.06)        # m/s
        ph = rng.uniform(0, 1)
        r = rng.uniform(0.00025, 0.0007)
        for f in range(1, LEN + 1, 3):
            top = level(f) - 0.002
            z = GB + 0.001 + ((ph * top + sp * f / FPS) % max(top, 0.002))
            o.location = (x + 0.0006 * math.sin(f * 0.5 + k), y, z)
            o.scale = (r, r, r)
            o.keyframe_insert("location", frame=f)
        o.keyframe_insert("scale", frame=1)

    # the can: front (opening side, local -Y) turned to face +X, tilted over the glass
    tab = find("SM_Tab", can)
    tab.rotation_euler.x = math.radians(-2)
    opening_disc(can)
    MOUTH_L = Vector((0, -0.0115, 0.1306))
    POUR_AT = Vector((GX - 0.015, 0, GH + 0.035))
    for f in range(1, LEN + 1, 4):
        tilt = math.radians(104 + 12 * ease((f - 1) / (LEN - 1)))
        rot = Matrix.Rotation(tilt, 4, "Y") @ Matrix.Rotation(math.radians(90), 4, "Z")
        can.rotation_euler = rot.to_euler()
        can.location = POUR_AT - (rot @ MOUTH_L.to_4d()).to_3d()
        can.keyframe_insert("rotation_euler", frame=f)
        can.keyframe_insert("location", frame=f)
    # pour stream: tapered curve from the mouth to the drink surface, points keyed for a living wobble
    cu = bpy.data.curves.new("CU_Stream", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 1.0
    cu.bevel_resolution = 5
    cu.resolution_u = 6
    sp = cu.splines.new("NURBS")
    NP = 12
    sp.points.add(NP - 1)
    sp.use_endpoint_u = True
    sp.order_u = 4
    stream = bpy.data.objects.new("SM_Stream", cu)
    COL_FX.objects.link(stream)
    cu.materials.append(MAT_LIQ)
    for f in range(1, LEN + 1, 2):
        z_end = GB + level(f)
        x0 = POUR_AT.x
        drop_h = POUR_AT.z - z_end
        for i, q in enumerate(sp.points):
            u = i / (NP - 1)
            # leaves the lip with some forward speed, then falls (parabola), lands near the glass centre
            x = x0 + 0.012 * math.sqrt(u) + 0.0012 * math.sin(f * 0.9 + i * 1.7) * u
            z = POUR_AT.z - drop_h * u ** 1.6
            y = 0.0010 * math.sin(f * 0.7 + i * 2.3) * u
            q.co = (x, y, z, 1)
            q.radius = 0.0032 * (1 - 0.45 * u ** 0.6) * (1 + 0.08 * math.sin(f * 1.3 + i * 2.9))
            q.keyframe_insert("co", frame=f)
            q.keyframe_insert("radius", frame=f)
    # glossy black surface for the pour (no pool in this shot)
    key_cam([(1, (0.30, -0.36, 0.095), (GX - 0.012, 0, 0.088), 60),
             (96, (0.20, -0.30, 0.13), (GX - 0.008, 0, 0.098), 68)])
    pbs_ = bpy.data.materials["MAT_Cyc"].node_tree.nodes["Principled BSDF"]
    pbs_.inputs["Roughness"].default_value = 0.55   # grazing Fresnel would mirror the key strip
    pbs_.inputs["Specular IOR Level"].default_value = 0.06
    cube.location = (GX * 0.5, 0, 0.09)
    grid.location = (GX * 0.5, 0, 0.09)

# ============================================================ vC: finale
if SHOTV == "vC":
    key_cam([(1, (0.0, -1.02, 0.085), (0, 0.02, 0.07), 70),
             (70, (0.0, -0.86, 0.105), (0, 0.02, 0.078), 70),
             (120, (0.0, -0.81, 0.115), (0, 0.02, 0.08), 70)])
    spl = bpy.data.objects["SM_Splash"]
    spl.data.bevel_factor_mapping_end = "SPLINE"
    for f, v in ((1, 0.0), (18, 0.0), (44, 0.82), (62, 1.0)):
        spl.data.bevel_factor_end = v
        spl.data.keyframe_insert("bevel_factor_end", frame=f)
    spray = bpy.data.objects["SM_Spray"]
    for f, h in ((1, True), (40, True), (41, False)):
        spray.hide_render = h
        spray.keyframe_insert("hide_render", frame=f)
    for f, z in ((40, -0.03), (60, 0.0), (120, 0.006)):
        spray.location.z = z
        spray.keyframe_insert("location", index=2, frame=f)
    # the pool swells a little as the crown launches
    pool_ob = bpy.data.objects["SM_WaterPool"]
    for f, z in ((1, 0.0), (20, 0.0), (34, 0.0012), (70, -0.0004), (120, 0.0)):
        pool_ob.location.z = z
        pool_ob.keyframe_insert("location", index=2, frame=f)

for ob in bpy.data.objects:
    if ob.animation_data and ob.animation_data.action:
        for fc in ob.animation_data.action.fcurves:
            if fc.data_path in ("hide_render",):
                for kp in fc.keyframe_points:
                    kp.interpolation = "CONSTANT"

# close shots: keep the back glow a small cool halo so the set stays dark
if SHOTV in ("vA", "vB"):
    bg_ = bpy.data.objects["SM_BackGlow"]
    bg_.scale = (0.30, 1, 0.20)
    bg_.location = (0.0 if SHOTV == "vA" else 0.03, 0.40, 0.14)
    bpy.data.materials["MAT_BackGlow"].node_tree.nodes["Emission"].inputs["Strength"].default_value = 0.35
    for n in ("LGT_RimL", "LGT_RimR"):
        bpy.data.objects[n].data.energy *= 0.6

# softbox cards are for reflections only: hide any that the moving camera would see directly
from bpy_extras.object_utils import world_to_camera_view
for ob in [o for o in bpy.data.objects if o.name.startswith("SM_Softbox_")]:
    seen = False
    for f in range(1, LEN + 1, 8):
        sc.frame_set(f)
        for c in [ob.matrix_world @ Vector((x, y, 0)) for x in (-0.5, 0, 0.5) for y in (-0.5, 0, 0.5)]:
            v = world_to_camera_view(sc, cam, c)
            if v.z > 0 and -0.15 < v.x < 1.15 and -0.15 < v.y < 1.15:
                seen = True
    if seen:
        ob.hide_render = True
        print("hide card", ob.name)

sc.frame_set(1)
import time
t0 = time.time()
bpy.ops.scene.light_cache_bake()
print("baked", round(time.time() - t0, 1))
bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
print("saved", BLEND_OUT)
