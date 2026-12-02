"""Night city (S4) in Blender: buildings with lit windows, streets, street lights, 3D home pin.

blender -b -P src/blender_city.py -- <params.json> <outdir> [percent] [samples] [every]
Camera, block heights and pin scale come from export_blender.py, so the route line drawn by the
Python compositor lands exactly on these streets.
"""
import json
import math
import sys

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
P = json.load(open(argv[0]))
OUT = argv[1]
PCT = int(argv[2]) if len(argv) > 2 else 67
SAMPLES = int(argv[3]) if len(argv) > 3 else 16
EVERY = int(argv[4]) if len(argv) > 4 else 1
ONLY = [int(x) for x in argv[5].split(",")] if len(argv) > 5 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
col = sc.collection


def mat_principled(name, color, rough=0.6, emit=None, strength=0.0, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


def building_material():
    m = bpy.data.materials.new("building")
    m.use_nodes = True
    nt = m.node_tree
    N = nt.nodes
    Lk = nt.links
    b = N["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.55
    tc = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ")
    Lk.new(tc.outputs["Object"], sep.inputs[0])
    # horizontal coordinate along either facade axis, vertical = z
    hsum = N.new("ShaderNodeMath"); hsum.operation = "ADD"
    Lk.new(sep.outputs[0], hsum.inputs[0]); Lk.new(sep.outputs[1], hsum.inputs[1])
    hsc = N.new("ShaderNodeMath"); hsc.operation = "MULTIPLY"; hsc.inputs[1].default_value = 10.0
    Lk.new(hsum.outputs[0], hsc.inputs[0])
    vsc = N.new("ShaderNodeMath"); vsc.operation = "MULTIPLY"; vsc.inputs[1].default_value = 9.0
    Lk.new(sep.outputs[2], vsc.inputs[0])

    def frac_band(src, lo, hi):
        fr = N.new("ShaderNodeMath"); fr.operation = "FRACT"; Lk.new(src.outputs[0], fr.inputs[0])
        a = N.new("ShaderNodeMath"); a.operation = "GREATER_THAN"; a.inputs[1].default_value = lo
        c = N.new("ShaderNodeMath"); c.operation = "LESS_THAN"; c.inputs[1].default_value = hi
        Lk.new(fr.outputs[0], a.inputs[0]); Lk.new(fr.outputs[0], c.inputs[0])
        m_ = N.new("ShaderNodeMath"); m_.operation = "MULTIPLY"
        Lk.new(a.outputs[0], m_.inputs[0]); Lk.new(c.outputs[0], m_.inputs[1])
        return m_

    wx = frac_band(hsc, 0.28, 0.72)
    wy = frac_band(vsc, 0.30, 0.78)
    win = N.new("ShaderNodeMath"); win.operation = "MULTIPLY"
    Lk.new(wx.outputs[0], win.inputs[0]); Lk.new(wy.outputs[0], win.inputs[1])
    # which windows are lit: white noise on the cell index (+ object random)
    fx = N.new("ShaderNodeMath"); fx.operation = "FLOOR"; Lk.new(hsc.outputs[0], fx.inputs[0])
    fy = N.new("ShaderNodeMath"); fy.operation = "FLOOR"; Lk.new(vsc.outputs[0], fy.inputs[0])
    oi = N.new("ShaderNodeObjectInfo")
    comb = N.new("ShaderNodeCombineXYZ")
    Lk.new(fx.outputs[0], comb.inputs[0]); Lk.new(fy.outputs[0], comb.inputs[1]); Lk.new(oi.outputs["Random"], comb.inputs[2])
    wn = N.new("ShaderNodeTexWhiteNoise"); wn.noise_dimensions = "3D"
    Lk.new(comb.outputs[0], wn.inputs["Vector"])
    lit = N.new("ShaderNodeMath"); lit.operation = "GREATER_THAN"; lit.inputs[1].default_value = 0.68
    Lk.new(wn.outputs["Value"], lit.inputs[0])
    # only on walls (not roofs)
    geo = N.new("ShaderNodeNewGeometry")
    nsep = N.new("ShaderNodeSeparateXYZ"); Lk.new(geo.outputs["Normal"], nsep.inputs[0])
    wall = N.new("ShaderNodeMath"); wall.operation = "LESS_THAN"; wall.inputs[1].default_value = 0.5
    Lk.new(nsep.outputs[2], wall.inputs[0])
    m1 = N.new("ShaderNodeMath"); m1.operation = "MULTIPLY"
    Lk.new(win.outputs[0], m1.inputs[0]); Lk.new(lit.outputs[0], m1.inputs[1])
    m2 = N.new("ShaderNodeMath"); m2.operation = "MULTIPLY"
    Lk.new(m1.outputs[0], m2.inputs[0]); Lk.new(wall.outputs[0], m2.inputs[1])
    # warmth/brightness variation per window
    br = N.new("ShaderNodeMath"); br.operation = "MULTIPLY_ADD"
    br.inputs[1].default_value = 1.6; br.inputs[2].default_value = 0.6
    Lk.new(wn.outputs["Value"], br.inputs[0])
    st = N.new("ShaderNodeMath"); st.operation = "MULTIPLY"
    Lk.new(m2.outputs[0], st.inputs[0]); Lk.new(br.outputs[0], st.inputs[1])
    b.inputs["Emission Color"].default_value = (1.0, 0.62, 0.30, 1)
    Lk.new(st.outputs[0], b.inputs["Emission Strength"])
    # facade colour: dark blue-grey, roofs a bit lighter, per-building tone
    ramp = N.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.020, 0.025, 0.036, 1)
    ramp.color_ramp.elements[1].color = (0.050, 0.058, 0.075, 1)
    Lk.new(oi.outputs["Random"], ramp.inputs["Fac"])
    unlit = N.new("ShaderNodeMix"); unlit.data_type = "RGBA"
    Lk.new(win.outputs[0], unlit.inputs["Factor"])
    Lk.new(ramp.outputs["Color"], unlit.inputs[6])
    unlit.inputs[7].default_value = (0.012, 0.014, 0.02, 1)  # dark glass
    roofmix = N.new("ShaderNodeMix"); roofmix.data_type = "RGBA"
    inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
    Lk.new(wall.outputs[0], inv.inputs[1])
    Lk.new(inv.outputs[0], roofmix.inputs["Factor"])
    Lk.new(unlit.outputs[2], roofmix.inputs[6])
    roofmix.inputs[7].default_value = (0.07, 0.08, 0.10, 1)
    Lk.new(roofmix.outputs[2], b.inputs["Base Color"])
    m.cycles.emission_sampling = "NONE"
    return m


def box_mesh(name, x0, x1, y0, y1, h):
    me = bpy.data.meshes.new(name)
    v = [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0), (x0, y0, h), (x1, y0, h), (x1, y1, h), (x0, y1, h)]
    f = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]
    me.from_pydata(v, [], f)
    return me


# ---------------------------------------------------------------- build
bmat = building_material()
ext = (P["nb"] // 2 + 1.2) * P["pitch"]
ground = bpy.data.objects.new("ground", box_mesh("g", -ext * 2, ext * 2, -ext * 2, ext * 2, 0))
ground.data.polygons[-1].select = True
col.objects.link(ground)
bpy.ops.mesh.primitive_plane_add(size=ext * 4, location=(0, 0, 0))
gp = bpy.context.object
gp.data.materials.append(mat_principled("ground", (0.010, 0.012, 0.016), 0.85))
bpy.data.objects.remove(ground)
streetm = mat_principled("street", (0.028, 0.032, 0.040), 0.5)
lampm = mat_principled("lamp", (1, 0.8, 0.5), 0.5, emit=(1.0, 0.70, 0.38), strength=18)
pitch = P["pitch"]
lampm.cycles.emission_sampling = "NONE"
sv, sf_ = [], []
lv, lf = [], []


def quad(x0, x1, y0, y1, z):
    i = len(sv)
    sv.extend([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)])
    sf_.append((i, i + 1, i + 2, i + 3))


def octa(x, y, z, r):
    i = len(lv)
    lv.extend([(x + r, y, z), (x - r, y, z), (x, y + r, z), (x, y - r, z), (x, y, z + r), (x, y, z - r)])
    for a, b in ((0, 2), (2, 1), (1, 3), (3, 0)):
        lf.append((i + a, i + b, i + 4))
        lf.append((i + b, i + a, i + 5))


for k in range(-P["nb"] // 2, P["nb"] // 2 + 1):
    s_ = (k + 0.5) * pitch
    quad(-ext, ext, s_ - 0.2, s_ + 0.2, 0.004)
    quad(s_ - 0.2, s_ + 0.2, -ext, ext, 0.005)
u = -ext
while u < ext:
    for k in range(-P["nb"] // 2, P["nb"] // 2 + 1):
        s_ = (k + 0.5) * pitch
        octa(u, s_ + 0.17, 0.05, 0.03)
        octa(s_ + 0.17, u, 0.05, 0.03)
    u += pitch / 2
for name, v, f_, m_ in (("streets", sv, sf_, streetm), ("lamps", lv, lf, lampm)):
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f_)
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(m_)
    col.objects.link(ob)
    if name == "lamps":
        ob.visible_diffuse = False
        ob.visible_glossy = False
        ob.visible_shadow = False

buildings = []
for i, (x, z, w, d, h, tone) in enumerate(P["blocks"]):
    me = box_mesh(f"b{i}", -w / 2, w / 2, -d / 2, d / 2, h)
    ob = bpy.data.objects.new(f"b{i}", me)
    ob.location = (x, z, 0)
    ob.data.materials.append(bmat)
    col.objects.link(ob)
    buildings.append((ob, h))

# home pin (teardrop)
pinm = mat_principled("pin", (1.0, 0.36, 0.0), 0.3, emit=(1.0, 0.45, 0.0), strength=1.6)
hx, hz = P["home"]
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.16, location=(0, 0, 0.42))
pin_head = bpy.context.object
bpy.ops.mesh.primitive_cone_add(radius1=0.0, radius2=0.135, depth=0.34, location=(0, 0, 0.20))
pin_tip = bpy.context.object
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.065, location=(0, -0.13, 0.44))
pin_dot = bpy.context.object
pin_dot.data.materials.append(mat_principled("dot", (0.03, 0.03, 0.03), 0.4))
for o in (pin_head, pin_tip):
    o.data.materials.append(pinm)
    for p_ in o.data.polygons:
        p_.use_smooth = True
pin = bpy.data.objects.new("pin", None)
col.objects.link(pin)
for o in (pin_head, pin_tip, pin_dot):
    o.parent = pin
pin.location = (hx, hz, 0.0)

# lights
world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.004, 0.006, 0.012, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
bpy.ops.object.light_add(type="SUN", rotation=(math.radians(50), 0, math.radians(35)))
moon = bpy.context.object
moon.data.energy = 0.35
moon.data.color = (0.6, 0.7, 1.0)
moon.data.angle = math.radians(3)

cam_d = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", cam_d)
col.objects.link(cam)
sc.camera = cam
cam_d.sensor_fit = "HORIZONTAL"
cam_d.sensor_width = 36
cam_d.clip_start = 0.05
cam_d.clip_end = 500

sc.render.engine = "CYCLES"
sc.cycles.samples = SAMPLES
sc.cycles.use_adaptive_sampling = True
sc.cycles.adaptive_threshold = 0.08
sc.cycles.light_sampling_threshold = 0.05
sc.cycles.use_denoising = False
sc.cycles.max_bounces = 3
sc.cycles.diffuse_bounces = 1
sc.cycles.glossy_bounces = 1
sc.cycles.blur_glossy = 1.0
sc.render.film_transparent = False
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_depth = "8"
sc.render.threads_mode = "AUTO"

for k, fr in enumerate(P["frames"]):
    if ONLY is not None:
        if fr["frame"] not in ONLY:
            continue
    elif k % EVERY:
        continue
    c = fr["cam"]
    sc.render.resolution_x = c["W"]
    sc.render.resolution_y = c["H"]
    sc.render.resolution_percentage = PCT
    r, u_, f, p = (Vector(c[k_]) for k_ in ("right", "up", "fwd", "pos"))
    cam.matrix_world = Matrix(((r.x, u_.x, -f.x, p.x), (r.y, u_.y, -f.y, p.y), (r.z, u_.z, -f.z, p.z), (0, 0, 0, 1)))
    cam_d.lens = c["focal"] * 36 / c["W"]
    for (ob, h), hh in zip(buildings, fr["heights"]):
        ob.scale = (1, 1, hh / h)
    s = max(fr["pin"], 0.0001)
    pin.scale = (s, s, s)
    pin.hide_render = fr["pin"] <= 0.001
    sc.render.filepath = f"{OUT}/{fr['frame']:05d}.png"
    bpy.ops.render.render(write_still=True)
    print("frame", fr["frame"], flush=True)
