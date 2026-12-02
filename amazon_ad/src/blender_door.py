"""Doorstep (S5) in Blender.

blender -b -P src/blender_door.py -- <door.json> <outdir> plate|box [samples] [frames]
plate: the set (deck, wall, door, mat, light) without the box, with depth of field -> plate.png
box:   the kraft box per frame + shadow catcher floor, transparent -> box/#####.png
Python coords (x, y up, z to door) map to Blender (x, z, y).
"""
import json
import math
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
P = json.load(open(argv[0]))
OUT = argv[1]
MODE = argv[2]
SAMPLES = int(argv[3]) if len(argv) > 3 else 64
ONLY = [int(x) for x in argv[4].split(",")] if len(argv) > 4 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
col = sc.collection
rng_state = [12345]


def rnd():
    rng_state[0] = (rng_state[0] * 1103515245 + 12345) % (2 ** 31)
    return rng_state[0] / 2 ** 31


def B(x, y, z):  # python -> blender
    return (x, z, y)


def nodes_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]


def simple(name, color, rough=0.5, metal=0.0, emit=None, strength=0.0):
    m, N, Lk, b = nodes_mat(name)
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


def wood_mat():
    m, N, Lk, b = nodes_mat("wood")
    tc = N.new("ShaderNodeTexCoord")
    mp = N.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (14, 0.7, 14)  # grain runs along Y (toward the door)
    Lk.new(tc.outputs["Object"], mp.inputs["Vector"])
    wave = N.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 1.2
    wave.inputs["Distortion"].default_value = 6
    wave.inputs["Detail"].default_value = 3
    Lk.new(mp.outputs["Vector"], wave.inputs["Vector"])
    oi = N.new("ShaderNodeObjectInfo")
    ramp = N.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.085, 0.040, 0.018, 1)
    ramp.color_ramp.elements[1].color = (0.20, 0.105, 0.050, 1)
    mix = N.new("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"
    mix.inputs[1].default_value = 0.6
    Lk.new(wave.outputs["Fac"], mix.inputs[0])
    Lk.new(oi.outputs["Random"], mix.inputs[2])
    lim = N.new("ShaderNodeMath"); lim.operation = "MULTIPLY"; lim.inputs[1].default_value = 0.62
    Lk.new(mix.outputs[0], lim.inputs[0])
    Lk.new(lim.outputs[0], ramp.inputs["Fac"])
    Lk.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.55
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.25
    Lk.new(wave.outputs["Fac"], bump.inputs["Height"])
    Lk.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def kraft_mat():
    m, N, Lk, b = nodes_mat("kraft")
    tc = N.new("ShaderNodeTexCoord")
    n1 = N.new("ShaderNodeTexNoise"); n1.inputs["Scale"].default_value = 3.0; n1.inputs["Detail"].default_value = 4
    n2 = N.new("ShaderNodeTexNoise"); n2.inputs["Scale"].default_value = 180; n2.inputs["Detail"].default_value = 8
    Lk.new(tc.outputs["Object"], n1.inputs["Vector"]); Lk.new(tc.outputs["Object"], n2.inputs["Vector"])
    ramp = N.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.36, 0.20, 0.085, 1)
    ramp.color_ramp.elements[1].color = (0.50, 0.30, 0.14, 1)
    mix = N.new("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"
    mix.inputs[1].default_value = 0.35
    Lk.new(n2.outputs["Fac"], mix.inputs[0]); Lk.new(n1.outputs["Fac"], mix.inputs[2])
    Lk.new(mix.outputs[0], ramp.inputs["Fac"])
    Lk.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.82
    # fibres + soft dents
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.06
    Lk.new(n2.outputs["Fac"], bump.inputs["Height"])
    bump2 = N.new("ShaderNodeBump"); bump2.inputs["Strength"].default_value = 0.08
    Lk.new(n1.outputs["Fac"], bump2.inputs["Height"])
    Lk.new(bump.outputs["Normal"], bump2.inputs["Normal"])
    Lk.new(bump2.outputs["Normal"], b.inputs["Normal"])
    return m


def coir_mat():
    m, N, Lk, b = nodes_mat("coir")
    n = N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 400; n.inputs["Detail"].default_value = 10
    ramp = N.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.06, 0.035, 0.015, 1)
    ramp.color_ramp.elements[1].color = (0.22, 0.13, 0.06, 1)
    Lk.new(n.outputs["Fac"], ramp.inputs["Fac"]); Lk.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.95
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.6
    Lk.new(n.outputs["Fac"], bump.inputs["Height"]); Lk.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def cube(name, x0, x1, y0, y1, z0, z1, mat_, bevel=0.0, seg=2):
    """Axis-aligned box from python-space extents (x, y up, z depth)."""
    cx, cy, cz = (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2
    bpy.ops.mesh.primitive_cube_add(size=1, location=B(cx, cy, cz))
    ob = bpy.context.object
    ob.name = name
    ob.scale = (x1 - x0, z1 - z0, y1 - y0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        bv = ob.modifiers.new("bev", "BEVEL")
        bv.width = bevel
        bv.segments = seg
        bv.limit_method = "ANGLE"
        for p in ob.data.polygons:
            p.use_smooth = True
        ob.data.use_auto_smooth = True if hasattr(ob.data, "use_auto_smooth") else False
    ob.data.materials.append(mat_)
    return ob


SET = []


def build_set():
    W_Z = P["door"]["z"]
    wood = wood_mat()
    # deck planks running toward the door; a seam sits at x = -0.62 (the light line follows it)
    pw, gap = 0.50, 0.022
    for k in range(-14, 15):
        xc = -0.62 + (k + 0.5) * pw
        z = -9.0
        while z < W_Z:
            ln = 2.5 + rnd() * 3.5
            z1 = min(z + ln, W_Z)
            SET.append(cube("plank", xc - pw / 2 + gap / 2, xc + pw / 2 - gap / 2, -0.10, 0.0, z + 0.01, z1 - 0.01,
                            wood, bevel=0.012))
            z = z1
    # dark gap underneath
    SET.append(cube("under", -9, 9, -0.30, -0.08, -9, W_Z, simple("under", (0.005, 0.004, 0.003), 0.9)))
    # wall with lap siding
    sid = simple("siding", (0.050, 0.052, 0.056), 0.6)
    d = P["door"]
    x0, x1, h = d["x0"], d["x1"], d["h"]
    y = 0.0
    while y < 9:
        SET.append(cube("siding", -12, x0 - 0.30, y, y + 0.58, W_Z + 0.02, W_Z + 0.08, sid, bevel=0.01))
        SET.append(cube("siding", x1 + 0.30, 12, y, y + 0.58, W_Z + 0.02, W_Z + 0.08, sid, bevel=0.01))
        y += 0.55
    trim = simple("trim", (0.30, 0.29, 0.27), 0.45)
    door_m = simple("door", (0.010, 0.045, 0.060), 0.38)
    SET.append(cube("casingL", x0 - 0.32, x0, 0, h + 0.3, W_Z - 0.05, W_Z + 0.02, trim, 0.02))
    SET.append(cube("casingR", x1, x1 + 0.32, 0, h + 0.3, W_Z - 0.05, W_Z + 0.02, trim, 0.02))
    SET.append(cube("casingT", x0 - 0.32, x1 + 0.32, h, h + 0.3, W_Z - 0.05, W_Z + 0.02, trim, 0.02))
    SET.append(cube("door", x0, x1, 0.12, h, W_Z + 0.10, W_Z + 0.22, door_m, 0.01))
    # raised panels
    for (u0, u1, v0, v1) in ((0.12, 0.45, 0.10, 0.42), (0.55, 0.88, 0.10, 0.42), (0.12, 0.45, 0.52, 0.95),
                             (0.55, 0.88, 0.52, 0.95)):
        px0, px1 = x0 + (x1 - x0) * u0, x0 + (x1 - x0) * u1
        py0, py1 = 0.12 + (h - 0.12) * v0, 0.12 + (h - 0.12) * v1
        SET.append(cube("panel", px0, px1, py0, py1, W_Z + 0.06, W_Z + 0.10, door_m, 0.04, 3))
    SET.append(cube("kick", x0 + 0.05, x1 - 0.05, 0.14, 0.55, W_Z + 0.08, W_Z + 0.10,
                    simple("brass", (0.55, 0.40, 0.18), 0.32, 1.0), 0.005))
    SET.append(cube("sill", x0 - 0.35, x1 + 0.35, 0.0, 0.12, W_Z - 0.35, W_Z + 0.1,
                    simple("sill", (0.12, 0.11, 0.10), 0.5), 0.02))
    # coir doormat in front of the door
    SET.append(cube("mat", -0.75, 1.95, 0.0, 0.035, 0.95, 1.95, coir_mat(), 0.01))


def build_box():
    w, h, dd = P["box"]
    kr = kraft_mat()
    bpy.ops.mesh.primitive_cube_add(size=1)
    bx = bpy.context.object
    bx.name = "box"
    for v in bx.data.vertices:
        v.co = (v.co.x * w, v.co.y * dd, (v.co.z + 0.5) * h)
    bv = bx.modifiers.new("bev", "BEVEL")
    bv.width = 0.018
    bv.segments = 3
    for p in bx.data.polygons:
        p.use_smooth = True
    bx.data.materials.append(kr)
    tape = simple("tape", (0.46, 0.29, 0.13), 0.22)
    parts = []
    # tape across the top (front to back) and over the front/back edges
    tw = w * 0.15
    for (x0, x1, y0, y1, z0, z1) in ((-tw / 2, tw / 2, -dd / 2 - 0.004, dd / 2 + 0.004, h, h + 0.004),
                                     (-tw / 2, tw / 2, -dd / 2 - 0.004, -dd / 2, h - h * 0.13, h + 0.004),
                                     (-tw / 2, tw / 2, dd / 2, dd / 2 + 0.004, h - h * 0.13, h + 0.004)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        t = bpy.context.object
        t.scale = (x1 - x0, y1 - y0, z1 - z0)
        bpy.ops.object.transform_apply(scale=True)
        t.data.materials.append(tape)
        parts.append(t)
    # flap seam under the tape (thin dark groove visible at the tape edges)
    root = bpy.data.objects.new("boxroot", None)
    col.objects.link(root)
    for o in [bx] + parts:
        o.parent = root
    return root


def lights():
    world = bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.003, 0.004, 0.008, 1)
    lx, ly, lz = P["lamp"]
    bpy.ops.object.light_add(type="POINT", location=B(lx, ly, lz))
    l = bpy.context.object
    l.data.energy = 1500
    l.data.color = (1.0, 0.66, 0.36)
    l.data.shadow_soft_size = 0.35
    # soft top light: shapes the lid and grounds the box with a contact shadow
    bpy.ops.object.light_add(type="AREA", location=B(0.3, 6.0, 0.2))
    tl = bpy.context.object
    tl.data.energy = 220
    tl.data.size = 2.5
    tl.data.color = (1.0, 0.85, 0.7)
    # cool moon fill from the front right
    bpy.ops.object.light_add(type="AREA", location=B(5, 7, -5))
    f = bpy.context.object
    f.data.energy = 70
    f.data.size = 4
    f.data.color = (0.55, 0.65, 1.0)
    f.rotation_euler = (Vector((0, 0, 0)) - f.location).to_track_quat("-Z", "Y").to_euler()
    # warm bounce from the right (fills the box's shadow side a little)
    bpy.ops.object.light_add(type="AREA", location=B(3.5, 1.2, -1.5))
    r = bpy.context.object
    r.data.energy = 30
    r.data.size = 2
    r.data.color = (1.0, 0.75, 0.5)
    r.rotation_euler = (Vector(B(0, 0.5, 0)) - r.location).to_track_quat("-Z", "Y").to_euler()


def camera():
    c = P["cam"]
    cd = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cd)
    col.objects.link(cam)
    sc.camera = cam
    cd.sensor_fit = "HORIZONTAL"
    cd.sensor_width = 36
    cd.lens = c["focal"] * 36 / c["W"]
    r, u, f, p = (Vector(c[k]) for k in ("right", "up", "fwd", "pos"))
    cam.matrix_world = Matrix(((r.x, u.x, -f.x, p.x), (r.y, u.y, -f.y, p.y), (r.z, u.z, -f.z, p.z), (0, 0, 0, 1)))
    cd.dof.use_dof = True
    cd.dof.focus_distance = (p - Vector((0.25, 0, 0.55))).length
    cd.dof.aperture_fstop = 0.32
    sc.render.resolution_x = c["W"]
    sc.render.resolution_y = c["H"]
    sc.render.resolution_percentage = 100 if MODE == "plate" else 67
    return cam


def render_setup(transparent):
    sc.render.engine = "CYCLES"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.03
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 4
    sc.cycles.blur_glossy = 1.0
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.render.film_transparent = transparent
    sc.view_settings.view_transform = "Standard"
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.image_settings.color_depth = "8"


lights()
cam = camera()
if MODE == "plate":
    build_set()
    render_setup(False)
    sc.render.filepath = f"{OUT}/plate.png"
    bpy.ops.render.render(write_still=True)
    print("plate done", flush=True)
else:
    root = build_box()
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
    catcher = bpy.context.object
    catcher.is_shadow_catcher = True
    catcher.data.materials.append(simple("catch", (0.15, 0.09, 0.05), 0.6))
    render_setup(True)
    w, h, dd = P["box"]
    for fr in P["frames"]:
        if ONLY and fr["frame"] not in ONLY:
            continue
        sq = fr["squash"]
        root.location = (0, 0, fr["y"])
        root.rotation_euler = (0, 0, math.radians(-fr["yaw"]))
        root.scale = (1 + 0.6 * sq, 1 + 0.6 * sq, 1 - sq)
        # render only the region around the box and its shadow
        bpy.context.view_layer.update()
        pts = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                for z in (0, fr["y"] + h * 1.02):
                    pts.append(Vector((sx * w * 0.85, sy * dd * 0.85, z)))
                    pts.append(Vector((sx * w * 1.3, sy * dd * 1.3, 0)))
        cs = [world_to_camera_view(sc, cam, root.matrix_world.to_translation() * 0 + p) for p in pts]
        xs = [c.x for c in cs]
        ys = [c.y for c in cs]
        sc.render.use_border = True
        sc.render.use_crop_to_border = False
        sc.render.border_min_x = max(0, min(xs) - 0.04)
        sc.render.border_max_x = min(1, max(xs) + 0.04)
        sc.render.border_min_y = max(0, min(ys) - 0.06)
        sc.render.border_max_y = min(1, max(ys) + 0.04)
        sc.render.filepath = f"{OUT}/box/{fr['frame']:05d}.png"
        bpy.ops.render.render(write_still=True)
        print("frame", fr["frame"], flush=True)
