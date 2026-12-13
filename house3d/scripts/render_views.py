"""Render stills from home_tour.blend.
blender -b home_tour.blend -P render_views.py -- --views living,kitchen --style modern --hour 10
        --samples 64 --width 1600 --out renders/ [--frame N]"""
import bpy, os, sys, time
a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
o = {"views": "living", "style": "modern", "hour": "10", "samples": "64", "width": "1600", "out": "renders",
     "frame": "1", "engine": "cycles", "tag": ""}
for i in range(0, len(a) - 1, 2):
    o[a[i].lstrip("-")] = a[i + 1]
txt = bpy.data.texts["home_tour_core.py"].as_string()
CORE = {"__name__": "home_tour_core"}
exec(txt, CORE)
sc = bpy.context.scene
CORE["apply_style"](o["style"])
sc.render.engine = "CYCLES" if o["engine"] == "cycles" else "BLENDER_EEVEE_NEXT"
sc.cycles.samples = int(o["samples"])
sc.cycles.use_denoising = True
sc.cycles.denoiser = "OPENIMAGEDENOISE"
sc.cycles.max_bounces = 6
sc.cycles.diffuse_bounces = 3
sc.cycles.glossy_bounces = 3
sc.cycles.transparent_max_bounces = 16
sc.cycles.light_sampling_threshold = 0.01
sc.cycles.use_light_tree = True
sc.cycles.sample_clamp_indirect = 8
w = int(o["width"])
sc.render.resolution_x, sc.render.resolution_y = w, int(w * 9 / 16)
os.makedirs(o["out"], exist_ok=True)
for v in o["views"].split(","):
    fr = int(o["frame"])
    if v == "dollhouse":
        fr = sc.frame_end
        sc.camera = bpy.data.objects["Cam_Tour"]
    else:
        sc.camera = bpy.data.objects[f"Cam_{v}"]
    sc.frame_set(fr)
    CORE["apply_time"](float(o["hour"]))
    sc.render.filepath = os.path.join(os.path.abspath(o["out"]), f"{v}_{o['style']}_{o['hour'].replace('.', 'h')}{o['tag']}.png")
    t = time.time()
    bpy.ops.render.render(write_still=True)
    print("RENDERED", sc.render.filepath, round(time.time() - t, 1), "s")
