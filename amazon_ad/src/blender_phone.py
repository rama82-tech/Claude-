"""Titanium phone (unbranded) in Blender, front view, screen cut out (holdout) for the live UI.

blender -b -P src/blender_phone.py -- <out.png> [px_per_pt] [samples]
Geometry in points (1 pt = 1 mm * 0.001 scale): screen 393 x 852 r55, bezel 13 -> body 419 x 878 r68.
The image has a 20 pt margin on every side.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
OUT = argv[0]
K = float(argv[1]) if len(argv) > 1 else 2.6
SAMPLES = int(argv[2]) if len(argv) > 2 else 128
U = 0.001
SW, SH, BZ, SR = 393.0, 852.0, 13.0, 55.0
PW, PH = SW + 2 * BZ, SH + 2 * BZ
M = 20.0
T = 44.0  # thickness in pt

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
col = sc.collection


def rrect_pts(w, h, r, n=20):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180),
                       (w / 2 - r, -h / 2 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def slab(name, w, h, r, z0, z1, mat, bevel=0.0, seg=4):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vs = [bm.verts.new(((x) * U, (y) * U, z0 * U)) for x, y in rrect_pts(w, h, r)]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
        v.co.z = z1 * U
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    if bevel:
        b = ob.modifiers.new("bev", "BEVEL")
        b.width = bevel * U
        b.segments = seg
        b.limit_method = "ANGLE"
        b.angle_limit = math.radians(40)
    for p in me.polygons:
        p.use_smooth = True
    ob.data.materials.append(mat)
    return ob


def mat(name, color, rough, metal=0.0, aniso=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if "Anisotropic" in b.inputs:
        b.inputs["Anisotropic"].default_value = aniso
    return m


ti = mat("titanium", (0.56, 0.54, 0.51), 0.30, 1.0, 0.4)
glass = mat("glass", (0.004, 0.004, 0.005), 0.06)
hold = bpy.data.materials.new("hold")
hold.use_nodes = True
nt = hold.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
o = nt.nodes.new("ShaderNodeOutputMaterial")
h = nt.nodes.new("ShaderNodeHoldout")
nt.links.new(h.outputs[0], o.inputs["Surface"])

slab("body", PW, PH, SR + BZ, -T / 2, T / 2 - 1.5, ti, bevel=7.0, seg=6)
slab("front", PW - 3.0, PH - 3.0, SR + BZ - 1.5, T / 2 - 2.0, T / 2, glass, bevel=1.2, seg=3)
slab("screen", SW, SH, SR, T / 2, T / 2 + 0.05, hold)
# side buttons (action, volume up/down on the left; side button on the right)
for (side, y0, ln) in ((-1, 180, 32), (-1, 245, 60), (-1, 318, 60), (1, 270, 100)):
    yc = PH / 2 - y0 - ln / 2
    x = side * (PW / 2 + 0.8)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x * U, yc * U, 0))
    bt = bpy.context.object
    bt.scale = (4.5 * U, ln * U, 13 * U)
    bv = bt.modifiers.new("bev", "BEVEL")
    bv.width = 1.8 * U
    bv.segments = 4
    bt.data.materials.append(ti)

# studio light: soft boxes for long highlights along the rails
world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.05, 0.045, 0.04, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
for loc, e, s, c in (((-0.45, 0.25, 0.30), 9, 0.5, (1.0, 0.92, 0.82)), ((0.5, -0.2, 0.25), 10, 0.6, (0.85, 0.9, 1.0)),
                     ((0.0, 0.7, 0.2), 8, 0.4, (1, 1, 1)), ((0.0, -0.7, 0.15), 6, 0.4, (1, 0.9, 0.8))):
    bpy.ops.object.light_add(type="AREA", location=loc)
    l = bpy.context.object
    l.data.energy = e
    l.data.size = s
    l.data.color = c
    l.rotation_euler = (Vector((0, 0, 0)) - l.location).to_track_quat("-Z", "Y").to_euler()

cd = bpy.data.cameras.new("cam")
cd.type = "ORTHO"
cd.ortho_scale = (PH + 2 * M) * U
cam = bpy.data.objects.new("cam", cd)
col.objects.link(cam)
cam.location = (0, 0, 1.0)
sc.camera = cam
sc.render.engine = "CYCLES"
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = False
sc.render.film_transparent = True
sc.view_settings.view_transform = "Standard"
sc.render.resolution_x = int(round((PW + 2 * M) * K))
sc.render.resolution_y = int(round((PH + 2 * M) * K))
cd.sensor_fit = "VERTICAL"
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGBA"
sc.render.image_settings.color_depth = "16"
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("phone done", sc.render.resolution_x, sc.render.resolution_y)
