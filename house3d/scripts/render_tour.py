"""Render the guided tour to PNG frames (Cycles), resumable.
blender -b home_tour.blend -P render_tour.py -- --out frames/ --step 2 --width 960 --samples 12
        [--start N --end M --style modern --hour 10]"""
import bpy, os, sys, time
a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
o = {"out": "frames", "step": "2", "width": "960", "samples": "12", "start": "1", "end": "0",
     "style": "modern", "hour": "10"}
for i in range(0, len(a) - 1, 2):
    o[a[i].lstrip("-")] = a[i + 1]
CORE = {"__name__": "home_tour_core"}
exec(bpy.data.texts["home_tour_core.py"].as_string(), CORE)
sc = bpy.context.scene
CORE["apply_style"](o["style"])
CORE["apply_time"](float(o["hour"]))
sc.camera = bpy.data.objects["Cam_Tour"]
sc.render.engine = "CYCLES"
cy = sc.cycles
cy.samples = int(o["samples"])
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.05
cy.use_denoising = True
cy.denoiser = "OPENIMAGEDENOISE"
cy.max_bounces, cy.diffuse_bounces, cy.glossy_bounces, cy.transmission_bounces = 5, 2, 2, 4
cy.transparent_max_bounces = 12
cy.sample_clamp_indirect = 6
cy.use_light_tree = True
sc.render.use_persistent_data = True
sc.render.use_simplify = True
sc.render.simplify_subdivision_render = 1
if o.get("labels", "0") == "0":           # crisp labels are drawn in post by make_video.py
    for ob in bpy.data.objects:
        if ob.name.startswith("Label_"):
            if ob.animation_data:
                ob.animation_data_clear()
            ob.hide_render = True
os.makedirs(o["out"], exist_ok=True)
secs = (sc.frame_end - sc.frame_start + 1) / sc.render.fps + 1
mpath = os.path.join(os.path.abspath(o["out"]), "music.wav")
if not os.path.exists(mpath):
    CORE["make_music"](secs, mpath, 44100)
    print("MUSIC", mpath)
w = int(o["width"])
sc.render.resolution_x, sc.render.resolution_y = w, int(w * 9 / 16) // 2 * 2
os.makedirs(o["out"], exist_ok=True)
end = int(o["end"]) or sc.frame_end
for fr in range(int(o["start"]), end + 1, int(o["step"])):
    path = os.path.join(os.path.abspath(o["out"]), f"f{fr:05d}.png")
    if os.path.exists(path):
        continue
    sc.frame_set(fr)
    t = time.time()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("FRAME", fr, round(time.time() - t, 1), flush=True)
