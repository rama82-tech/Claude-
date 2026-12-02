"""Model and render unbranded over-ear headphones in Blender (Cycles), one PNG per colourway.

Run: blender -b -P src/blender_headphones.py -- <outdir> [size] [samples]
"""
import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "/tmp/hp"
SIZE = int(argv[1]) if len(argv) > 1 else 900
SAMPLES = int(argv[2]) if len(argv) > 2 else 96

COLORWAYS = {  # shell colour (linear-ish sRGB 0..1), roughness, metal accent
    "0_black": ((0.016, 0.017, 0.019), 0.42),
    "1_silver": ((0.62, 0.63, 0.66), 0.30),
    "2_sand": ((0.62, 0.50, 0.36), 0.50),
    "3_navy": ((0.06, 0.10, 0.22), 0.40),
    "4_rose": ((0.62, 0.40, 0.40), 0.45),
    "5_sage": ((0.18, 0.28, 0.22), 0.45),
}


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough=0.5, metal=0.0, sheen=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    for key in ("Coat Weight", "Clearcoat"):
        if key in b.inputs:
            b.inputs[key].default_value = coat
            break
    for key in ("Sheen Weight", "Sheen"):
        if key in b.inputs:
            b.inputs[key].default_value = sheen
            break
    return m


def leather_mat():
    m = mat("leather", (0.025, 0.025, 0.027), rough=0.62, sheen=0.4)
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = 900
    tex.inputs["Detail"].default_value = 6
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.12
    nt.links.new(tex.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def smooth(obj, levels=2):
    for p in obj.data.polygons:
        p.use_smooth = True
    m = obj.modifiers.new("sub", "SUBSURF")
    m.levels = levels
    m.render_levels = levels


def arc_curve(name, radius, a0, a1, y_scale, depth, mat_, z0=0.0, n=24):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    sp = cu.splines.new("POLY")
    sp.points.add(n - 1)
    for i in range(n):
        a = math.radians(a0 + (a1 - a0) * i / (n - 1))
        sp.points[i].co = (radius * math.cos(a), 0, z0 + radius * math.sin(a) * 1.12, 1)
    cu.bevel_depth = depth
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    ob = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(ob)
    ob.scale = (1, y_scale, 1)
    ob.data.materials.append(mat_)
    return ob


def cylinder_x(name, r, depth, loc, mat_, scale_z=1.18, bevel=0.006):
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=depth, location=loc,
                                        rotation=(0, math.radians(90), 0))
    ob = bpy.context.object
    ob.name = name
    ob.scale = (scale_z, 1, 1)  # after rotation, local X maps to world Z
    bv = ob.modifiers.new("bev", "BEVEL")
    bv.width = bevel
    bv.segments = 6
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.materials.append(mat_)
    return ob


def build(shell_col, rough):
    before = set(bpy.data.objects)
    shell = mat("shell", shell_col, rough=rough, coat=0.25)
    metal = mat("metal", (0.80, 0.80, 0.82), rough=0.22, metal=1.0)
    lea = leather_mat()
    mesh_m = mat("mesh", (0.02, 0.02, 0.022), rough=0.8)

    R = 0.092
    arc_curve("band", R, 8, 172, 2.4, 0.0085, shell, z0=0.0)
    arc_curve("pad", R - 0.011, 22, 158, 2.0, 0.0075, lea, z0=0.0)
    parts = []
    for sx in (-1, 1):
        x = sx * R * math.cos(math.radians(8))
        ztop = R * math.sin(math.radians(8)) * 1.12
        # telescopic slider (metal rod)
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.0035, depth=0.064,
                                            location=(x, 0, ztop - 0.03))
        rod = bpy.context.object
        rod.data.materials.append(metal)
        for p in rod.data.polygons:
            p.use_smooth = True
        # yoke: half torus around the cup
        bpy.ops.mesh.primitive_torus_add(major_radius=0.034, minor_radius=0.0035, major_segments=48,
                                         minor_segments=12, location=(x, 0, -0.088),
                                         rotation=(0, math.radians(90), 0))
        yk = bpy.context.object
        yk.scale = (1.25, 1, 1)
        yk.data.materials.append(metal)
        for p in yk.data.polygons:
            p.use_smooth = True
        # ear cup shell
        cx = x + sx * 0.004
        cup = cylinder_x("cup", 0.040, 0.030, (cx, 0, -0.088), shell)
        # outer cap (slightly inset, satin)
        cap = cylinder_x("cap", 0.031, 0.006, (cx + sx * 0.0155, 0, -0.088), mat("cap", tuple(c * 0.8 for c in shell_col), 0.25, coat=0.6), bevel=0.0025)
        # metal trim ring
        bpy.ops.mesh.primitive_torus_add(major_radius=0.0355, minor_radius=0.0016, major_segments=64,
                                         minor_segments=8, location=(cx + sx * 0.0152, 0, -0.088),
                                         rotation=(0, math.radians(90), 0))
        ring = bpy.context.object
        ring.scale = (1.18, 1, 1)
        ring.data.materials.append(metal)
        # cushion (leather torus) on the inner side
        bpy.ops.mesh.primitive_torus_add(major_radius=0.030, minor_radius=0.0115, major_segments=64,
                                         minor_segments=24, location=(cx - sx * 0.020, 0, -0.088),
                                         rotation=(0, math.radians(90), 0))
        cush = bpy.context.object
        cush.scale = (1.18, 1, 0.85)
        cush.data.materials.append(lea)
        for p in cush.data.polygons:
            p.use_smooth = True
        # fabric inside the cushion
        cylinder_x("fabric", 0.024, 0.004, (cx - sx * 0.022, 0, -0.088), mesh_m, bevel=0.001)
    # group under an empty for posing
    root = bpy.data.objects.new("root", None)
    bpy.context.collection.objects.link(root)
    for ob in list(bpy.data.objects):
        if ob is not root and ob not in before and ob.parent is None:
            ob.parent = root
    return root


def studio():
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = False
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.max_bounces = 6
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.blur_glossy = 1.0
    sc.render.resolution_x = SIZE
    sc.render.resolution_y = SIZE
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "Filmic"
    sc.view_settings.look = "Medium High Contrast"
    sc.view_settings.exposure = 0.0
    world = bpy.data.worlds.new("w")
    sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.75, 0.75, 0.76, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.25
    # seamless sweep backdrop
    bpy.ops.mesh.primitive_plane_add(size=2, location=(0, 0, -0.135))
    floor = bpy.context.object
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.subdivide(number_cuts=20)
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in floor.data.vertices:
        y = v.co.y
        if y > 0.15:
            v.co.z += (y - 0.15) ** 2 * 3.0
    smooth(floor, 1)
    floor.data.materials.append(mat("sweep", (0.84, 0.84, 0.85), rough=0.9))

    def area(name, loc, energy, size, color=(1, 1, 1)):
        bpy.ops.object.light_add(type="AREA", location=loc)
        l = bpy.context.object
        l.data.energy = energy
        l.data.size = size
        l.data.color = color
        d = Vector((0, 0, -0.06)) - l.location
        l.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        return l

    area("key", (-0.35, -0.45, 0.45), 4, 0.45, (1.0, 0.97, 0.93))
    area("fill", (0.5, -0.35, 0.15), 1.0, 0.6, (0.92, 0.95, 1.0))
    area("rim", (0.1, 0.5, 0.35), 3.5, 0.35)
    area("top", (0, 0, 0.6), 1.5, 0.8)

    cam_d = bpy.data.cameras.new("cam")
    cam_d.lens = 85
    cam = bpy.data.objects.new("cam", cam_d)
    bpy.context.collection.objects.link(cam)
    cam.location = (0.0, -0.78, 0.13)
    d = Vector((0, 0, -0.035)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam


def main():
    import os
    os.makedirs(OUT, exist_ok=True)
    for name, (col, rough) in COLORWAYS.items():
        clear()
        studio()
        root = build(col, rough)
        root.rotation_euler = (math.radians(-6), 0, math.radians(-38))
        bpy.context.scene.render.filepath = f"{OUT}/hp_{name}.png"
        bpy.ops.render.render(write_still=True)
        print("rendered", name, flush=True)


main()
