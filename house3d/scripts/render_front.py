import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index("--") + 1:]
out, w, h, spp = a[0], int(a[1]), int(a[2]), int(a[3])
CORE = {"__name__": "home_tour_core"}
exec(bpy.data.texts["home_tour_core.py"].as_string(), CORE)
CORE["apply_style"]("modern"); CORE["apply_time"](float(a[4]) if len(a) > 4 else 10.0)
FT, D = 0.3048, 39.625
W = lambda x, t, z: Vector((x * FT, (D - t) * FT, z * FT))
for ob in bpy.data.objects:
    if ob.name.startswith("Label_"): ob.hide_render = True
for n in ("Roof",):
    c = bpy.data.collections.get(n)
    if c: c.hide_render = False
cd = bpy.data.cameras.new("FrontCam"); cd.lens = 24
cam = bpy.data.objects.new("FrontCam", cd); bpy.context.scene.collection.objects.link(cam)
cam.location = W(14.0, 66.0, 5.5)
d = W(14.0, 39.0, 8.5) - cam.location
cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
sc = bpy.context.scene; sc.camera = cam; sc.frame_set(1)
sc.render.engine = "CYCLES"; sc.cycles.samples = spp; sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = w, h
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
