"""Hero can hit by a Mantaflow liquid splash (blender_scripts/mantaflow_splash.py), rendered in Cycles.

xvfb-run -a blender -b -P src/blender_can_splash_sim.py -- save [resolution]      (scene .blend for the baker)
~/bpy42/bin/python src/manta_bake_42.py build/splash_sim_<res>.blend build/manta_mesh_<res>
LD_PRELOAD=build/manta_shim.so xvfb-run -a blender -b -P src/blender_can_splash_sim.py -- bake [resolution]
    (in-process bake + per-frame mesh export; the shim, tools/manta_py312_shim.c, is needed with Python 3.12)
xvfb-run -a blender -b -P src/blender_can_splash_sim.py -- preview 10,14,18,22 [resolution]     (Workbench strip)
xvfb-run -a blender -b -P src/blender_can_splash_sim.py -- render <frame> <out.png> [W H samples] [resolution]

An inflow plane behind the can fires a short burst (frames 7-8) at it along its normal; the domain runs at time
scale 0.25 for slow motion; particle sampling 4; the liquid mesh is baked and shaded smooth. The cache lives in
build/manta_can_<resolution>.
"""
import os
import sys

import bpy
from mathutils import Vector

ROOT_S = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
MODE = _a[0] if _a else "bake"
if MODE in ("bake", "save"):
    RES = int(_a[1]) if len(_a) > 1 else 128
elif MODE == "preview":
    FRAMES = [int(f) for f in _a[1].split(",")]
    RES = int(_a[2]) if len(_a) > 2 else 128
else:
    FRAME, OUT_S = int(_a[1]), os.path.abspath(_a[2])
    RX, RY, SMP = (int(v) for v in (_a[3:6] if len(_a) >= 6 else (1600, 2000, 128)))
    RES = int(_a[6]) if len(_a) > 6 else 128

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

# clear water: transmission 1, IOR 1.333, roughness 0.01
water = bpy.data.materials.new("MAT_Water_Sim")
water.use_nodes = True
water.use_fake_user = True          # kept in the saved .blend for the external baker
pb = water.node_tree.nodes["Principled BSDF"]
pb.inputs["Base Color"].default_value = (1, 1, 1, 1)
pb.inputs["Transmission Weight"].default_value = 1.0
pb.inputs["IOR"].default_value = 1.333
pb.inputs["Roughness"].default_value = 0.01

CACHE = os.path.join(ROOT_S, "build", f"manta_can_{RES}")
SPLASH = dict(
    bounds=((-0.12, -0.12, 0.0), (0.12, 0.11, 0.26)),
    flow_center=(0.0, 0.075, 0.035),     # plane directly behind the can
    flow_size=(0.09, 0.04),
    flow_dir=(0.0, -0.75, 0.66),         # normal: toward the can (and camera), angled up
    speed=float(os.environ.get("MANTA_SPEED", "2.0")),
    cache_dir=CACHE,
    resolution=RES,
    time_scale=0.25,
    inflow_frames=(7, 8),
    particle_sampling=4,
    particle_radius=1.6,
    frame_end=48,
)
COLLIDERS = ["SM_Can_energy"]
sc.frame_start, sc.frame_end = 1, 48

# a little more room around the can for the liquid: 85 mm, pulled back
cam = sc.camera
cam.data.lens = 85
cam.location = (0.07, -0.66, 0.125)
tgt = Vector((0.0, 0.0, 0.09))
cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.dof.focus_distance = (tgt - cam.location).length
cam.data.dof.aperture_fstop = 11

if MODE == "save":
    # no Fluid modifiers here: evaluating one initialises Mantaflow, which aborts under Python 3.12
    import json
    bl = os.path.join(ROOT_S, "build", f"splash_sim_{RES}.blend")
    bpy.ops.wm.save_as_mainfile(filepath=bl)
    json.dump(dict(SPLASH, colliders=COLLIDERS, material="MAT_Water_Sim"), open(bl[:-6] + ".json", "w"), indent=1)
    raise SystemExit(0)

if MODE == "bake":
    import time
    dom = MF["add_mantaflow_splash"](colliders=[bpy.data.objects[n] for n in COLLIDERS], material=water, **SPLASH)
    t = time.time()
    MF["bake"](dom)
    print("baked", RES, "in %.0f s" % (time.time() - t))
    # export the liquid surface per frame (world space) so render runs need no Fluid modifier
    from array import array
    out = os.path.join(ROOT_S, "build", f"manta_mesh_{RES}")
    os.makedirs(out, exist_ok=True)
    for f in range(1, SPLASH["frame_end"] + 1):
        sc.frame_set(f)
        ev = dom.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        me.transform(ev.matrix_world)
        me.calc_loop_triangles()
        v = array("f", bytes(4 * 3 * len(me.vertices)))
        me.vertices.foreach_get("co", v)
        t = array("i", bytes(4 * 3 * len(me.loop_triangles)))
        me.loop_triangles.foreach_get("vertices", t)
        with open(os.path.join(out, f"{f:04d}.bin"), "wb") as fh:
            array("i", [len(v) // 3, len(t) // 3]).tofile(fh)
            v.tofile(fh)
            t.tofile(fh)
        print("frame", f, len(v) // 3, "verts", flush=True)
        ev.to_mesh_clear()
    raise SystemExit(0)

# baked liquid surface for a frame, exported by manta_bake_42.py (Mantaflow aborts under this Blender's Python 3.12)
MESH_DIR = os.path.join(ROOT_S, "build", f"manta_mesh_{RES}")


def load_liquid(frame):
    from array import array
    with open(os.path.join(MESH_DIR, f"{frame:04d}.bin"), "rb") as fh:
        n = array("i"); n.fromfile(fh, 2)
        v = array("f"); v.fromfile(fh, 3 * n[0])
        t = array("i"); t.fromfile(fh, 3 * n[1])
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
    ob = bpy.data.objects.get("LIQ_Splash")
    if ob is None:
        ob = bpy.data.objects.new("LIQ_Splash", me)
        sc.collection.objects.link(ob)
    ob.data = me
    print("liquid", frame, n[0], "verts")


if MODE == "preview":
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.render.resolution_x, sc.render.resolution_y = 400, 500
    sc.render.resolution_percentage = 100
    cam.data.dof.use_dof = False
    for f in FRAMES:
        sc.frame_set(f)
        load_liquid(f)
        sc.render.filepath = os.path.join(ROOT_S, "build", f"splash_prev_{RES}_{f:03d}.png")
        bpy.ops.render.render(write_still=True)
    raise SystemExit(0)

sc.render.engine = "CYCLES"
cy = sc.cycles
cy.device = "CPU"
cy.samples = SMP
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.01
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
bpy.ops.render.render(write_still=True)
print("done", OUT_S)
