"""9:16 hero: the can stands in a dark water pool while a wide fan of water bursts out behind it (Mantaflow),
rings ripple out from its base, condensation beads on the can, fine spray hangs in the air. Cycles.

LD_PRELOAD=build/manta_shim.so xvfb-run -a blender -b -P src/blender_can_splash_burst.py -- bake [res]
xvfb-run -a blender -b -P src/blender_can_splash_burst.py -- preview 12,16,20 [res]          (Workbench frames)
xvfb-run -a blender -b -P src/blender_can_splash_burst.py -- render <frame> <out.png> [W H samples] [res]
    env BURST_VIEW=macro (bull/condensation close-up), BURST_NOCAN=1 (clean plate), BURST_PASSES=<dir> (writes
    depth_####.png = normalised inverse depth, mask1/2/3_####.png = can / water / pool, albedo_/normal_####.hdr for
    OpenImageDenoise), BURST_BORDER=x0,x1,y0,y1 (render a region only: the clean plate needs just the can's area)

The burst: sixteen small inflow emitters just behind the can, fanned out radially (with jitter) in the XZ plane (velocity given
explicitly, slightly away from camera so the label stays clear), on for frames 7-8 only; domain time scale 0.25;
particle sampling 4; the baked surface is exported per frame and loaded for rendering. The can keeps this project's
own label artwork.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT_S = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
MODE = _a[0] if _a else "bake"
if MODE == "bake":
    RES = int(_a[1]) if len(_a) > 1 else 160
elif MODE == "preview":
    FRAMES = [int(f) for f in _a[1].split(",")]
    RES = int(_a[2]) if len(_a) > 2 else 160
else:
    FRAME, OUT_S = int(_a[1]), os.path.abspath(_a[2])
    RX, RY, SMP = (int(v) for v in (_a[3:6] if len(_a) >= 6 else (1080, 1920, 128)))
    RES = int(_a[6]) if len(_a) > 6 else 160

os.environ.setdefault("RB_LABELS", "labels_v2")
sys.argv = [sys.argv[0], "--", "hero", "/dev/null", "64", "100", "--norender"]
G = {"__name__": "__main__", "__file__": os.path.join(ROOT_S, "src", "blender_cans.py")}
try:
    exec(compile(open(G["__file__"]).read(), G["__file__"], "exec"), G)
except SystemExit as e:
    if str(e) != "__built__":
        raise
MF = {"__name__": "lib", "MANTA_LIB": True}
_mp = os.path.join(os.path.dirname(ROOT_S), "blender_scripts", "mantaflow_splash.py")
exec(compile(open(_mp).read(), _mp, "exec"), MF)

sc = bpy.context.scene
can = bpy.data.objects["SM_Can_energy"]
can.rotation_euler.z = 0.0                         # label square to camera
rng = random.Random(11)
R_CAN = 0.0265

water = bpy.data.materials.new("MAT_Water_Burst")
water.use_nodes = True
pb = water.node_tree.nodes["Principled BSDF"]
pb.inputs["Base Color"].default_value = (1, 1, 1, 1)
pb.inputs["Transmission Weight"].default_value = 1.0
pb.inputs["IOR"].default_value = 1.333
pb.inputs["Roughness"].default_value = 0.0

# ---------------------------------------------------------------- burst emitters (fan behind the can)
C = Vector((0.0, 0.05, 0.078))                    # burst centre: behind the label, a little above mid-can
EMIT = []
_er = random.Random(5)
for k in range(16):                                # full halo, all round except straight down into the pool
    deg = -150 + 300 * k / 15 + _er.uniform(-6, 6)
    t = math.radians(deg)
    d = Vector((math.sin(t), 0.10, math.cos(t))).normalized()
    sp = float(os.environ.get("BURST_SPEED", "3.0")) * (1 - 0.15 * abs(math.sin(t))) * _er.uniform(0.85, 1.12)
    EMIT.append((tuple(C + Vector((math.sin(t), 0, math.cos(t))) * 0.03), 0.0085, tuple(d * sp)))   # ring
SPLASH = dict(bounds=((-0.19, -0.06, 0.0), (0.19, 0.16, 0.32)), emitters=EMIT,
              cache_dir=os.path.join(ROOT_S, "build", f"manta_burst_{RES}"), resolution=RES, time_scale=0.25,
              inflow_frames=(7, 8), particle_sampling=4, particle_radius=1.5, frame_end=40)
sc.frame_start, sc.frame_end = 1, 40
MESH_DIR = os.path.join(ROOT_S, "build", f"manta_burst_mesh_{RES}")

# ---------------------------------------------------------------- camera: 9:16, can low in frame, pool below
cam = sc.camera
cam.data.lens = 85
cam.data.sensor_fit = "AUTO"
cam.location = (0.0, -0.92, 0.155)
tgt = Vector((0.0, 0.0, 0.086))
cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = (Vector((0, -R_CAN, 0.07)) - cam.location).length
cam.data.dof.aperture_fstop = 8

if MODE == "bake":
    import time
    from array import array
    dom = MF["add_mantaflow_splash"](colliders=[can], material=water, **SPLASH)
    t0 = time.time()
    MF["bake"](dom)
    print("baked", RES, "in %.0f s" % (time.time() - t0), flush=True)
    os.makedirs(MESH_DIR, exist_ok=True)
    for f in range(1, SPLASH["frame_end"] + 1):
        sc.frame_set(f)
        ev = dom.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        me.transform(ev.matrix_world)
        me.calc_loop_triangles()
        v = array("f", bytes(12 * len(me.vertices)))
        me.vertices.foreach_get("co", v)
        tr = array("i", bytes(12 * len(me.loop_triangles)))
        me.loop_triangles.foreach_get("vertices", tr)
        with open(os.path.join(MESH_DIR, f"{f:04d}.bin"), "wb") as fh:
            array("i", [len(v) // 3, len(tr) // 3]).tofile(fh)
            v.tofile(fh)
            tr.tofile(fh)
        print("frame", f, len(v) // 3, "verts", flush=True)
        ev.to_mesh_clear()
    raise SystemExit(0)


def load_liquid(frame):
    from array import array
    with open(os.path.join(MESH_DIR, f"{frame:04d}.bin"), "rb") as fh:
        n = array("i")
        n.fromfile(fh, 2)
        v = array("f")
        v.fromfile(fh, 3 * n[0])
        t = array("i")
        t.fromfile(fh, 3 * n[1])
    me = bpy.data.meshes.new(f"LIQ_{frame}")
    me.vertices.add(n[0])
    me.vertices.foreach_set("co", v)
    me.loops.add(3 * n[1])
    me.loops.foreach_set("vertex_index", t)
    me.polygons.add(n[1])
    me.polygons.foreach_set("loop_start", array("i", range(0, 3 * n[1], 3)))
    me.update()
    me.materials.append(water)
    me.shade_smooth()
    ob = bpy.data.objects.get("LIQ_Burst")
    if ob is None:
        ob = bpy.data.objects.new("LIQ_Burst", me)
        sc.collection.objects.link(ob)
    ob.data = me
    print("liquid", frame, n[0], "verts")


def drops_mesh(name, items, subdiv, mat):
    """items: (centre, normal, radius, flatten)."""
    bm = bmesh.new()
    for c, nrm, r, fl in items:
        rot = Vector(nrm).to_track_quat("Z", "Y").to_matrix().to_4x4()
        m = Matrix.Translation(c) @ rot @ Matrix.Diagonal((r, r, r * fl, 1.0))
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0, matrix=m)
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    sc.collection.objects.link(ob)
    return ob


# ---------------------------------------------------------------- condensation beads on the can body
beads = []
for _ in range(650):
    phi = rng.uniform(0, 2 * math.pi)
    z = rng.uniform(0.016, 0.104)
    r = 0.00025 + 0.0011 * rng.random() ** 2.2
    nrm = Vector((math.cos(phi), math.sin(phi), 0.0))
    beads.append((Vector((0, 0, z)) + nrm * (R_CAN + r * 0.05), nrm, r, 0.5))
drops_mesh("SM_Condensation", beads, 2, water)

# ---------------------------------------------------------------- fine spray hanging around the burst
spray = []
while len(spray) < 320:
    p = Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.02, 0.12), rng.uniform(0.02, 0.31)))
    q = Vector((p.x, 0, p.z - C.z))
    if not 0.07 < q.length < 0.21 or (abs(p.x) < R_CAN + 0.006 and p.y < 0.03):
        continue
    spray.append((p, Vector((0, 0, 1)), 0.0003 + 0.0009 * rng.random() ** 2, 1.0))
drops_mesh("SM_Spray", spray, 1, water)

# ---------------------------------------------------------------- dark water pool with rings from the can's base
pm = bpy.data.meshes.new("SM_Pool")
pm.from_pydata([(-1.2, -2.0, 0), (1.2, -2.0, 0), (1.2, 0.24, 0), (-1.2, 0.24, 0)], [], [(0, 1, 2, 3)])
pool = bpy.data.objects.new("SM_Pool", pm)
pool.location.z = 0.0008
sc.collection.objects.link(pool)
mp = bpy.data.materials.new("MAT_Pool")
mp.use_nodes = True
nt = mp.node_tree
L = nt.links
pp = nt.nodes["Principled BSDF"]
pp.inputs["Base Color"].default_value = (0.002, 0.003, 0.006, 1)
pp.inputs["Roughness"].default_value = 0.015
pp.inputs["IOR"].default_value = 1.333
pp.inputs["Specular IOR Level"].default_value = 0.5
tc = nt.nodes.new("ShaderNodeTexCoord")
wv = nt.nodes.new("ShaderNodeTexWave")
wv.wave_type = "RINGS"
wv.rings_direction = "SPHERICAL"
wv.inputs["Scale"].default_value = 30.0               # ~1 cm between rings
wv.inputs["Distortion"].default_value = 1.5
wv.inputs["Detail"].default_value = 2.0
L.new(tc.outputs["Object"], wv.inputs["Vector"])
ln = nt.nodes.new("ShaderNodeVectorMath")
ln.operation = "LENGTH"
L.new(tc.outputs["Object"], ln.inputs[0])
dec = nt.nodes.new("ShaderNodeMapRange")              # rings fade out with distance from the can
dec.inputs["From Min"].default_value = 0.03
dec.inputs["From Max"].default_value = 0.32
dec.inputs["To Min"].default_value = 1.0
dec.inputs["To Max"].default_value = 0.0
L.new(ln.outputs["Value"], dec.inputs["Value"])
mul = nt.nodes.new("ShaderNodeMath")
mul.operation = "MULTIPLY"
L.new(wv.outputs["Fac"], mul.inputs[0])
L.new(dec.outputs["Result"], mul.inputs[1])
bump = nt.nodes.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = 1.0
bump.inputs["Distance"].default_value = 0.004
L.new(mul.outputs["Value"], bump.inputs["Height"])
L.new(bump.outputs["Normal"], pp.inputs["Normal"])
pm.materials.append(mp)

# ---------------------------------------------------------------- back / rim light for the water, out of frame
def rim(name, loc, size, energy, color, target):
    ld = bpy.data.lights.new(name, "AREA")
    ld.size = size
    ld.energy = energy
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(ob)


rim("LGT_BurstBack", (0.0, 0.42, 0.62), 0.35, 60.0, (0.80, 0.88, 1.0), (0, 0.04, 0.15))
rim("LGT_BurstL", (-0.55, 0.30, 0.18), 0.20, 26.0, (0.70, 0.82, 1.0), (0, 0.04, 0.12))
rim("LGT_BurstR", (0.55, 0.30, 0.18), 0.20, 26.0, (0.85, 0.90, 1.0), (0, 0.04, 0.12))

if MODE == "preview":
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.render.resolution_x, sc.render.resolution_y = 360, 640
    sc.render.resolution_percentage = 100
    cam.data.dof.use_dof = False
    for f in FRAMES:
        sc.frame_set(f)
        load_liquid(f)
        sc.render.filepath = os.path.join(ROOT_S, "build", f"burst_prev_{RES}_{f:03d}.png")
        bpy.ops.render.render(write_still=True)
    raise SystemExit(0)

sc.render.engine = "CYCLES"
cy = sc.cycles
cy.device = "CPU"
cy.samples = SMP
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.012
cy.max_bounces = 12
cy.transmission_bounces = 10
cy.glossy_bounces = 4
cy.diffuse_bounces = 2
cy.transparent_max_bounces = 8
cy.sample_clamp_indirect = 8.0
cy.caustics_reflective = False
cy.caustics_refractive = False
cy.use_denoising = bool(getattr(bpy.app.build_options, "openimagedenoise", False))
sc.render.resolution_x, sc.render.resolution_y = RX, RY
sc.render.resolution_percentage = 100
sc.render.filepath = OUT_S
sc.frame_set(FRAME)
load_liquid(FRAME)

# ---------------------------------------------------------------- plates for the 2.5D video (compose_burst_video.py)
VIEW = os.environ.get("BURST_VIEW", "main")
if VIEW == "macro":                               # bull mark + condensation, shallow focus, arch as bokeh
    cam.data.lens = 100
    cam.location = (0.014, -0.215, 0.090)
    mt = Vector((0.003, -R_CAN, 0.085))
    cam.rotation_euler = (mt - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.dof.focus_distance = (mt - cam.location).length
    cam.data.dof.aperture_fstop = 2.8
can_objs = list(G["COL_CAN"].all_objects) + [bpy.data.objects["SM_Condensation"]]
if os.environ.get("BURST_NOCAN"):                 # clean plate: everything but the can (and its beads)
    for ob in can_objs:
        ob.hide_render = True
if os.environ.get("BURST_BORDER"):               # render only a region (x0,x1,y0,y1 normalised, y from the bottom)
    x0, x1, y0, y1 = (float(v) for v in os.environ["BURST_BORDER"].split(","))
    sc.render.use_border = True
    sc.render.use_crop_to_border = False
    sc.render.border_min_x, sc.render.border_max_x = x0, x1
    sc.render.border_min_y, sc.render.border_max_y = y0, y1
PASSES = os.environ.get("BURST_PASSES")
if PASSES:
    for ob in can_objs:
        ob.pass_index = 1
    for n in ("LIQ_Burst", "SM_Spray"):
        bpy.data.objects[n].pass_index = 2
    pool.pass_index = 3
    vl = sc.view_layers[0]
    vl.use_pass_z = True
    vl.use_pass_object_index = True
    sc.use_nodes = True
    sc.render.use_compositing = True
    ct = sc.node_tree
    ct.nodes.clear()
    rl = ct.nodes.new("CompositorNodeRLayers")
    co = ct.nodes.new("CompositorNodeComposite")
    ct.links.new(rl.outputs["Image"], co.inputs["Image"])
    fo = ct.nodes.new("CompositorNodeOutputFile")
    fo.base_path = PASSES
    fo.format.file_format = "PNG"
    fo.format.color_mode = "BW"
    fo.format.color_depth = "16"
    fo.file_slots.clear()
    # inverse depth, 0 at 1/ZFAR .. 1 at 1/ZNEAR
    znear, zfar = (0.12, 3.0) if VIEW == "macro" else (0.5, 4.0)
    inv = ct.nodes.new("CompositorNodeMath")
    inv.operation = "DIVIDE"
    inv.inputs[0].default_value = 1.0
    ct.links.new(rl.outputs["Depth"], inv.inputs[1])
    mr = ct.nodes.new("CompositorNodeMapRange")
    mr.inputs["From Min"].default_value = 1 / zfar
    mr.inputs["From Max"].default_value = 1 / znear
    mr.inputs["To Min"].default_value = 0.0
    mr.inputs["To Max"].default_value = 1.0
    mr.use_clamp = True
    ct.links.new(inv.outputs[0], mr.inputs["Value"])
    fo.file_slots.new("depth_")
    ct.links.new(mr.outputs[0], fo.inputs["depth_"])
    # Albedo + Normal for OpenImageDenoise (denoise_plate.py), as float Radiance HDR; normal stored as n*0.5+0.5
    sc.view_layers[0].cycles.denoising_store_passes = True
    fa = ct.nodes.new("CompositorNodeOutputFile")
    fa.base_path = PASSES
    fa.format.file_format = "HDR"
    fa.file_slots.clear()
    fa.file_slots.new("albedo_")
    ct.links.new(rl.outputs["Denoising Albedo"], fa.inputs["albedo_"])
    m1 = ct.nodes.new("CompositorNodeMixRGB")
    m1.blend_type = "MULTIPLY"
    m1.inputs[2].default_value = (0.5, 0.5, 0.5, 1)
    ct.links.new(rl.outputs["Denoising Normal"], m1.inputs[1])
    m2 = ct.nodes.new("CompositorNodeMixRGB")
    m2.blend_type = "ADD"
    m2.inputs[2].default_value = (0.5, 0.5, 0.5, 1)
    ct.links.new(m1.outputs[0], m2.inputs[1])
    fa.file_slots.new("normal_")
    ct.links.new(m2.outputs[0], fa.inputs["normal_"])
    for idx in (1, 2, 3):
        im = ct.nodes.new("CompositorNodeIDMask")
        im.index = idx
        im.use_antialiasing = True
        ct.links.new(rl.outputs["IndexOB"], im.inputs["ID value"])
        fo.file_slots.new(f"mask{idx}_")
        ct.links.new(im.outputs["Alpha"], fo.inputs[f"mask{idx}_"])
bpy.ops.render.render(write_still=True)
print("done", OUT_S)
