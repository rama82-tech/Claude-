"""
CITRA FIZZ - 8 second can-soda commercial, built entirely with bpy.

Hero effect   : two jets of orange soda splash up and collide behind the can (Mantaflow).
Support effect: cold condensation droplets on the label (Geometry Nodes).
End card      : title + tagline, held on the product for the last second.

"CITRA FIZZ" is a placeholder brand made up for this ad. Swap in your own
name/label; do not use a real brand's trademarks.

Run (Blender 4.2+ / 5.x):
    blender -b -P build_soda_ad.py -- [options]
or with the `bpy` pip module:
    python build_soda_ad.py [options]

Options:
    --out DIR        output folder (default: ./soda_ad_out next to this script)
    --preview        low resolution / low samples / low fluid resolution
    --bake           bake the splash simulation (needed before rendering it)
    --stills F,F,..  render single frames, e.g. --stills 30,90,130,230
    --render         render the whole animation to PNGs, then MP4 (needs ffmpeg)
    --res N          override fluid domain resolution
    --samples N      override Cycles samples
    --scale PCT      override render resolution percentage
Without --bake/--stills/--render it only builds and saves soda_ad.blend.
"""

import math
import os
import shutil
import subprocess
import sys

import bpy  # noqa: I001  (bpy must load before bmesh/mathutils in the pip module)
import bmesh
from mathutils import Vector

# --------------------------------------------------------------------------- #
# Settings
# --------------------------------------------------------------------------- #
FPS = 30
FRAME_END = 240                 # 8 s
SPLASH_START, SPLASH_END = 40, 200

# Scene units: the can is modelled 20x real size (2.44 tall) so Mantaflow
# behaves like the tutorial setups and the splash reads as gentle slow motion.
CAN_R = 0.66
CAN_H = 2.44
LABEL_Z0, LABEL_Z1 = 0.22, 2.16

ORANGE = (0.95, 0.26, 0.015, 1.0)
ORANGE_DEEP = (0.40, 0.05, 0.005, 1.0)
ORANGE_LIGHT = (1.0, 0.50, 0.10, 1.0)
WHITE = (0.95, 0.95, 0.93, 1.0)
NAVY = (0.006, 0.012, 0.025, 1.0)

FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
]


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    opts = {"out": None, "preview": False, "bake": False, "stills": [], "render": False,
            "res": None, "samples": None, "scale": None}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--out":
            opts["out"] = argv[i + 1]; i += 1
        elif a == "--preview":
            opts["preview"] = True
        elif a == "--bake":
            opts["bake"] = True
        elif a == "--render":
            opts["render"] = True
        elif a == "--stills":
            opts["stills"] = [int(f) for f in argv[i + 1].split(",") if f]; i += 1
        elif a in ("--res", "--samples", "--scale"):
            opts[a[2:]] = int(argv[i + 1]); i += 1
        i += 1
    if opts["out"] is None:
        here = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else os.getcwd()
        opts["out"] = os.path.join(here, "soda_ad_out")
    opts["out"] = os.path.abspath(opts["out"])
    return opts


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "CitraFizzAd"
    return scene


def link(obj, scene):
    scene.collection.objects.link(obj)
    return obj


def ease_keys(id_data, data_path, keys, interp="BEZIER", easing="EASE_IN_OUT", index=-1):
    """keys = [(frame, value), ...]"""
    target = id_data
    for frame, value in keys:
        if index >= 0:
            getattr(target, data_path)[index] = value
        else:
            setattr(target, data_path, value)
        target.keyframe_insert(data_path=data_path, frame=frame, index=index)
    set_interp(id_data, interp, easing)


def set_interp(id_data, interp="BEZIER", easing="EASE_IN_OUT"):
    ad = id_data.animation_data
    if not ad or not ad.action:
        return
    for fc in iter_fcurves(ad.action):
        for kp in fc.keyframe_points:
            kp.interpolation = interp
            kp.easing = easing
            if interp == "BEZIER":
                kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"


def iter_fcurves(action):
    if hasattr(action, "fcurves") and not hasattr(action, "layers"):
        yield from action.fcurves
        return
    # Blender 4.4+ layered actions
    try:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    yield from bag.fcurves
    except AttributeError:
        yield from getattr(action, "fcurves", [])


def principled(name, color, metallic=0.0, roughness=0.4, transmission=0.0, ior=1.45,
               coat=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Transmission Weight"].default_value = transmission
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Coat Weight"].default_value = coat
    if emission:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def load_font():
    for p in FONT_PATHS:
        if os.path.exists(p):
            try:
                return bpy.data.fonts.load(p)
            except RuntimeError:
                pass
    return None  # Blender's built-in font


# --------------------------------------------------------------------------- #
# Materials
# --------------------------------------------------------------------------- #
def make_materials():
    mats = {}
    mats["alu"] = principled("Aluminium", (0.86, 0.87, 0.89, 1), metallic=1.0, roughness=0.16)

    # Label: vertical orange gradient + a white wave band, metallic paint with a clear coat.
    lab = principled("Label", ORANGE, metallic=0.2, roughness=0.32, coat=0.5)
    nt = lab.node_tree
    n, l = nt.nodes, nt.links
    bsdf = n["Principled BSDF"]
    bsdf.inputs["Coat Roughness"].default_value = 0.04
    tc = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(tc.outputs["Object"], sep.inputs[0])

    zmap = n.new("ShaderNodeMapRange")
    zmap.inputs["From Min"].default_value = LABEL_Z0
    zmap.inputs["From Max"].default_value = LABEL_Z1
    l.new(sep.outputs["Z"], zmap.inputs["Value"])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = ORANGE_DEEP
    ramp.color_ramp.elements[1].color = (0.85, 0.2, 0.01, 1)
    mid = ramp.color_ramp.elements.new(0.55)
    mid.color = ORANGE
    l.new(zmap.outputs["Result"], ramp.inputs["Fac"])

    # band centre = 0.70 + 0.07*sin(2*theta)
    theta = n.new("ShaderNodeMath"); theta.operation = "ARCTAN2"
    l.new(sep.outputs["Y"], theta.inputs[0]); l.new(sep.outputs["X"], theta.inputs[1])
    two = n.new("ShaderNodeMath"); two.operation = "MULTIPLY"; two.inputs[1].default_value = 2.0
    l.new(theta.outputs[0], two.inputs[0])
    sin = n.new("ShaderNodeMath"); sin.operation = "SINE"
    l.new(two.outputs[0], sin.inputs[0])
    amp = n.new("ShaderNodeMath"); amp.operation = "MULTIPLY_ADD"
    amp.inputs[1].default_value = 0.07; amp.inputs[2].default_value = 0.70
    l.new(sin.outputs[0], amp.inputs[0])
    diff = n.new("ShaderNodeMath"); diff.operation = "SUBTRACT"
    l.new(sep.outputs["Z"], diff.inputs[0]); l.new(amp.outputs[0], diff.inputs[1])
    ab = n.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"
    l.new(diff.outputs[0], ab.inputs[0])
    band = n.new("ShaderNodeMath"); band.operation = "LESS_THAN"; band.inputs[1].default_value = 0.11
    l.new(ab.outputs[0], band.inputs[0])
    # thin pinstripe above the band
    diff2 = n.new("ShaderNodeMath"); diff2.operation = "SUBTRACT"
    l.new(ab.outputs[0], diff2.inputs[0]); diff2.inputs[1].default_value = 0.17
    ab2 = n.new("ShaderNodeMath"); ab2.operation = "ABSOLUTE"
    l.new(diff2.outputs[0], ab2.inputs[0])
    pin = n.new("ShaderNodeMath"); pin.operation = "LESS_THAN"; pin.inputs[1].default_value = 0.012
    l.new(ab2.outputs[0], pin.inputs[0])
    both = n.new("ShaderNodeMath"); both.operation = "MAXIMUM"
    l.new(band.outputs[0], both.inputs[0]); l.new(pin.outputs[0], both.inputs[1])

    mix = n.new("ShaderNodeMix"); mix.data_type = "RGBA"
    l.new(both.outputs[0], mix.inputs["Factor"])
    l.new(ramp.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = WHITE
    l.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    mats["label"] = lab

    mats["title"] = principled("TitleInk", WHITE, roughness=0.3, coat=0.7)
    mats["ink"] = principled("OrangeInk", ORANGE_DEEP, roughness=0.3, coat=0.7)
    mats["drop"] = principled("Droplet", (1, 1, 1, 1), roughness=0.06, transmission=1.0, ior=1.33)

    # Orange soda: clear orange glass + absorption for depth.
    soda = principled("Soda", (1.0, 0.62, 0.2, 1), roughness=0.02, transmission=1.0, ior=1.34)
    out = soda.node_tree.nodes["Material Output"]
    absn = soda.node_tree.nodes.new("ShaderNodeVolumeAbsorption")
    absn.inputs["Color"].default_value = (1.0, 0.42, 0.05, 1)
    absn.inputs["Density"].default_value = 0.22
    soda.node_tree.links.new(absn.outputs[0], out.inputs["Volume"])
    mats["soda"] = soda

    # Background: warm radial glow fading to navy.
    bg = bpy.data.materials.new("Backdrop"); bg.use_nodes = True
    nt = bg.node_tree; n, l = nt.nodes, nt.links
    n.remove(n["Principled BSDF"])
    tc = n.new("ShaderNodeTexCoord")
    mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (5.0, 3.6, 1)
    l.new(tc.outputs["Object"], mp.inputs["Vector"])
    gr = n.new("ShaderNodeTexGradient"); gr.gradient_type = "SPHERICAL"
    l.new(mp.outputs[0], gr.inputs["Vector"])
    rp = n.new("ShaderNodeValToRGB")
    rp.color_ramp.elements[0].color = NAVY
    rp.color_ramp.elements[1].color = (0.30, 0.065, 0.01, 1)
    rp.color_ramp.elements[1].position = 1.0
    rp.color_ramp.interpolation = "EASE"
    l.new(gr.outputs["Fac"], rp.inputs["Fac"])
    em = n.new("ShaderNodeEmission"); em.inputs["Strength"].default_value = 1.0
    l.new(rp.outputs["Color"], em.inputs["Color"])
    l.new(em.outputs[0], n["Material Output"].inputs["Surface"])
    mats["bg"] = bg

    mats["end_title"] = principled("EndTitle", WHITE, emission=WHITE, emission_strength=1.5)
    mats["end_tag"] = principled("EndTag", ORANGE_LIGHT, emission=ORANGE_LIGHT, emission_strength=2.0)
    return mats


# --------------------------------------------------------------------------- #
# Geometry
# --------------------------------------------------------------------------- #
def build_can(scene, mats):
    # (radius, z) profile, bottom -> top, lathed around Z.
    profile = [
        (0.0, 0.09), (0.30, 0.07), (0.47, 0.025), (0.53, 0.0), (0.58, 0.02),
        (0.64, 0.12), (CAN_R, 0.21), (CAN_R, LABEL_Z0), (CAN_R, LABEL_Z1), (CAN_R, 2.20),
        (0.63, 2.29), (0.575, 2.37), (0.58, 2.42), (0.565, CAN_H), (0.535, 2.42),
        (0.52, 2.39), (0.30, 2.385), (0.0, 2.385),
    ]
    bm = bmesh.new()
    verts = [bm.verts.new((r, 0.0, z)) for r, z in profile]
    edges = [bm.edges.new((verts[i], verts[i + 1])) for i in range(len(verts) - 1)]
    bmesh.ops.spin(bm, geom=verts + edges, cent=(0, 0, 0), axis=(0, 0, 1),
                   angle=math.tau, steps=128, use_merge=True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for f in bm.faces:
        zs = [v.co.z for v in f.verts]
        rs = [math.hypot(v.co.x, v.co.y) for v in f.verts]
        on_wall = min(rs) > CAN_R - 1e-4
        f.material_index = 1 if (on_wall and min(zs) >= LABEL_Z0 - 1e-4 and max(zs) <= LABEL_Z1 + 1e-4) else 0
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("Can")
    bm.to_mesh(me); bm.free()
    can = link(bpy.data.objects.new("Can", me), scene)
    can.data.materials.append(mats["alu"])
    can.data.materials.append(mats["label"])

    # Pull tab
    bpy.ops.mesh.primitive_cube_add(size=1)
    tab = bpy.context.active_object
    tab.name = "PullTab"
    tab.scale = (0.17, 0.30, 0.012)
    tab.location = (0, -0.12, 2.40)
    bev = tab.modifiers.new("Bevel", "BEVEL"); bev.width = 0.05; bev.segments = 4
    tab.data.materials.append(mats["alu"])
    tab.parent = can
    for p in tab.data.polygons:
        p.use_smooth = True
    return can


def wrap_text(scene, name, body, size, z_center, mat, font, parent, extrude=0.004, spacing=1.0):
    """Create text and bend it onto the can wall, centred on the front (-Y)."""
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.size = size
    cu.extrude = extrude
    cu.space_character = spacing
    cu.space_line = 0.85
    if font:
        cu.font = font
    tmp = link(bpy.data.objects.new(name + "_tmp", cu), scene)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp); bpy.data.curves.remove(cu)
    base_r = CAN_R + 0.004 + extrude
    for v in me.vertices:
        x, y, z = v.co
        r = base_r + z
        phi = -math.pi / 2 + x / base_r
        v.co = (r * math.cos(phi), r * math.sin(phi), z_center + y)
    me.update()
    for p in me.polygons:
        p.use_smooth = False
    obj = link(bpy.data.objects.new(name, me), scene)
    obj.data.materials.append(mat)
    obj.parent = parent
    return obj


def add_condensation(can, mats):
    ng = bpy.data.node_groups.new("Condensation", "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    n, l = ng.nodes, ng.links
    gi = n.new("NodeGroupInput"); go = n.new("NodeGroupOutput")
    sel = n.new("GeometryNodeMaterialSelection")
    sel.inputs["Material"].default_value = mats["label"]
    join = n.new("GeometryNodeJoinGeometry")
    l.new(gi.outputs[0], join.inputs[0])

    for i, (density, radius, flat) in enumerate([(8.0, 0.032, 0.45), (120.0, 0.010, 0.5)]):
        dist = n.new("GeometryNodeDistributePointsOnFaces")
        dist.inputs["Density"].default_value = density
        dist.inputs["Seed"].default_value = 7 + i
        l.new(gi.outputs[0], dist.inputs["Mesh"])
        l.new(sel.outputs["Selection"], dist.inputs["Selection"])
        ico = n.new("GeometryNodeMeshIcoSphere")
        ico.inputs["Radius"].default_value = radius
        ico.inputs["Subdivisions"].default_value = 2
        smooth = n.new("GeometryNodeSetShadeSmooth")
        l.new(ico.outputs["Mesh"], smooth.inputs["Geometry"])
        setm = n.new("GeometryNodeSetMaterial")
        setm.inputs["Material"].default_value = mats["drop"]
        l.new(smooth.outputs[0], setm.inputs["Geometry"])
        rnd = n.new("FunctionNodeRandomValue"); rnd.data_type = "FLOAT"
        rnd.inputs["Min"].default_value = 0.45
        rnd.inputs["Max"].default_value = 1.35
        rnd.inputs["Seed"].default_value = 3 + i
        vs = n.new("ShaderNodeVectorMath"); vs.operation = "SCALE"
        vs.inputs[0].default_value = (1.0, 1.0, flat)
        l.new(rnd.outputs["Value"], vs.inputs["Scale"])
        inst = n.new("GeometryNodeInstanceOnPoints")
        l.new(dist.outputs["Points"], inst.inputs["Points"])
        l.new(setm.outputs[0], inst.inputs["Instance"])
        l.new(dist.outputs["Rotation"], inst.inputs["Rotation"])
        l.new(vs.outputs["Vector"], inst.inputs["Scale"])
        l.new(inst.outputs["Instances"], join.inputs[0])
    l.new(join.outputs[0], go.inputs[0])
    mod = can.modifiers.new("Condensation", "NODES")
    mod.node_group = ng


def build_backdrop(scene, mats):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 14, 1.4), rotation=(math.radians(90), 0, 0))
    bg = bpy.context.active_object
    bg.name = "Backdrop"
    bg.scale = (60, 34, 1)
    bg.data.materials.append(mats["bg"])
    bg.visible_shadow = False
    world = bpy.data.worlds.new("World"); scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.01, 0.012, 0.018, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.4


def area_light(scene, name, loc, target, size, size_y, energy, color, shape="RECTANGLE"):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = shape; ld.size = size; ld.size_y = size_y
    ld.energy = energy; ld.color = color
    ob = link(bpy.data.objects.new(name, ld), scene)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return ob


def build_lights(scene):
    key = area_light(scene, "Key", (-4.5, -5.5, 4.0), (0, 0, 1.2), 4.0, 4.0, 900, (1.0, 0.96, 0.92))
    fill = area_light(scene, "Fill", (5.0, -6.0, 1.5), (0, 0, 1.2), 5.0, 5.0, 160, (0.85, 0.9, 1.0))
    rim_l = area_light(scene, "RimLeft", (-3.2, 2.6, 1.3), (0, 0, 1.2), 0.35, 7.0, 2600, (1.0, 0.72, 0.45))
    rim_r = area_light(scene, "RimRight", (3.2, 2.6, 1.3), (0, 0, 1.2), 0.35, 7.0, 2600, (0.75, 0.85, 1.0))
    top = area_light(scene, "Top", (0, -0.8, 6.0), (0, 0, 1.2), 2.0, 2.0, 350, (1, 1, 1))
    # Fade up from darkness over the first 24 frames.
    for ob, full in ((key, 900), (fill, 160), (rim_l, 2600), (rim_r, 2600), (top, 350)):
        ease_keys(ob.data, "energy", [(1, 0.0 if ob in (key, fill, top) else full * 0.25), (24, full)])


def build_splash(scene, mats, can, res, preview, cache_dir):
    # Domain
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 1.1, 1.95))
    dom = bpy.context.active_object
    dom.name = "SplashDomain"
    dom.scale = (4.6, 4.5, 4.1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    m = dom.modifiers.new("Fluid", "FLUID"); m.fluid_type = "DOMAIN"
    ds = m.domain_settings
    ds.domain_type = "LIQUID"
    ds.resolution_max = res
    ds.use_mesh = True
    ds.mesh_scale = 1 if preview else 3
    ds.particle_radius = 1.6
    ds.mesh_smoothen_pos = 1
    ds.mesh_smoothen_neg = 1
    ds.cache_type = "ALL"
    ds.cache_directory = cache_dir
    ds.cache_frame_start = SPLASH_START - 4
    ds.cache_frame_end = SPLASH_END
    for side in ("front", "back", "right", "left", "top", "bottom"):
        setattr(ds, "use_collision_border_" + side, False)
    dom.data.materials.append(mats["soda"])
    sm = dom.modifiers.new("Smooth", "SMOOTH"); sm.factor = 1.0; sm.iterations = 4
    # Domain must not render before the liquid exists or after the cache ends.
    for f, hide in ((1, True), (SPLASH_START - 1, True), (SPLASH_START, False), (SPLASH_END, False),
                    (SPLASH_END + 1, True)):
        dom.hide_render = hide; dom.hide_viewport = False
        dom.keyframe_insert("hide_render", frame=f)
    set_interp(dom, "CONSTANT")

    # Two inflow jets low behind the can, aimed up and inward so they meet above it.
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.2, location=(sx * 1.3, 2.45, 0.35))
        fl = bpy.context.active_object
        fl.name = "Jet" + ("L" if sx < 0 else "R")
        fm = fl.modifiers.new("Fluid", "FLUID"); fm.fluid_type = "FLOW"
        fs = fm.flow_settings
        fs.flow_type = "LIQUID"
        fs.flow_behavior = "INFLOW"
        fs.use_initial_velocity = True
        fs.velocity_coord = (-sx * 2.6, 0.0, 7.4)
        fs.use_inflow = False
        fs.keyframe_insert("use_inflow", frame=SPLASH_START - 1)
        fs.use_inflow = True
        fs.keyframe_insert("use_inflow", frame=SPLASH_START)
        fs.keyframe_insert("use_inflow", frame=SPLASH_START + 26)
        fs.use_inflow = False
        fs.keyframe_insert("use_inflow", frame=SPLASH_START + 27)
        fl.hide_render = True
        fl.display_type = "WIRE"

    # Can as effector (proxy cylinder so text/drops don't matter to the sim).
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=CAN_R, depth=CAN_H, location=(0, 0, CAN_H / 2))
    proxy = bpy.context.active_object
    proxy.name = "CanCollider"
    em = proxy.modifiers.new("Fluid", "FLUID"); em.fluid_type = "EFFECTOR"
    em.effector_settings.surface_distance = 0.25
    em.effector_settings.subframes = 2
    proxy.hide_render = True
    proxy.display_type = "WIRE"
    proxy.parent = can
    proxy.matrix_parent_inverse = can.matrix_world.inverted()
    return dom


def build_camera(scene, can):
    rig = link(bpy.data.objects.new("CamRig", None), scene)
    rig.location = (0, 0, 1.45)
    cam_d = bpy.data.cameras.new("Camera")
    cam_d.lens = 85
    cam_d.dof.use_dof = True
    cam_d.dof.aperture_fstop = 2.2
    cam = link(bpy.data.objects.new("Camera", cam_d), scene)
    cam.parent = rig
    cam.location = (0, -15.5, 0.55)
    cam.rotation_euler = (math.radians(88), 0, 0)
    scene.camera = cam

    focus = link(bpy.data.objects.new("Focus", None), scene)
    focus.location = (0, -CAN_R, 1.35)
    cam_d.dof.focus_object = focus

    # Slow orbit in, then slide right so the can sits on the left third for the end card.
    ease_keys(rig, "rotation_euler", [(1, math.radians(-18)), (175, math.radians(0))], index=2)
    ease_keys(cam, "location", [(1, -17.5), (175, -13.6), (240, -13.2)], index=1)
    ease_keys(cam, "location", [(1, 0.75), (175, 0.45)], index=2)
    bg = scene.objects.get("Backdrop")
    if bg:  # keep the glow centred behind the can whatever the camera does
        bg.parent = rig
        bg.location = (0, 14, -0.05)
    ease_keys(rig, "location", [(1, 0.0), (180, 0.0), (214, 1.55)], index=0)
    return cam


def animate_can(can):
    can.rotation_euler = (0, 0, 0)
    ease_keys(can, "rotation_euler",
              [(1, math.radians(-200)), (70, math.radians(-12)), (180, math.radians(4)), (240, math.radians(0))],
              index=2)
    ease_keys(can, "location", [(1, -0.35), (60, 0.0)], index=2)


def build_end_card(scene, mats, font):
    items = []
    for name, body, size, z, mat in (("EndTitle", "CITRA FIZZ", 0.5, 1.75, mats["end_title"]),
                                     ("EndTag", "Taste the sunshine.", 0.26, 1.18, mats["end_tag"])):
        cu = bpy.data.curves.new(name, "FONT")
        cu.body = body; cu.size = size; cu.align_x = "CENTER"; cu.align_y = "CENTER"
        cu.extrude = 0.02
        cu.bevel_depth = 0.004
        if font:
            cu.font = font
        ob = link(bpy.data.objects.new(name, cu), scene)
        ob.data.materials.append(mat)
        ob.location = (2.95, 0.0, z)
        ob.rotation_euler = (math.radians(90), 0, 0)
        items.append(ob)
    # Pop in with a little overshoot, title first, tagline a beat later.
    for ob, start in ((items[0], 196), (items[1], 206)):
        ob.scale = (0, 0, 0)
        ob.keyframe_insert("scale", frame=start)
        ob.scale = (1.08, 1.08, 1.08)
        ob.keyframe_insert("scale", frame=start + 9)
        ob.scale = (1, 1, 1)
        ob.keyframe_insert("scale", frame=start + 15)
        set_interp(ob, "BEZIER", "EASE_OUT")


# --------------------------------------------------------------------------- #
# Render settings
# --------------------------------------------------------------------------- #
def setup_render(scene, preview, samples, scale, out_dir):
    r = scene.render
    scene.render.engine = "CYCLES"
    r.fps = FPS
    scene.frame_start, scene.frame_end = 1, FRAME_END
    r.resolution_x, r.resolution_y = 1920, 1080
    r.resolution_percentage = scale or (33 if preview else 100)
    r.use_motion_blur = True
    r.motion_blur_shutter = 0.5
    c = scene.cycles
    c.samples = samples or (24 if preview else 256)
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.05 if preview else 0.01
    c.use_denoising = True
    c.max_bounces = 16
    c.transmission_bounces = 16
    c.glossy_bounces = 8
    c.transparent_max_bounces = 16
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
            try:
                prefs.compute_device_type = kind
                prefs.get_devices()
                if any(d.type == kind for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = True
                    c.device = "GPU"
                    break
            except TypeError:
                continue
    except Exception:
        c.device = "CPU"
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    r.image_settings.file_format = "PNG"
    r.filepath = os.path.join(out_dir, "frames", "frame_")


# --------------------------------------------------------------------------- #
# Main
# --------------------------------------------------------------------------- #
def build(opts):
    out = opts["out"]
    os.makedirs(out, exist_ok=True)
    scene = reset_scene()
    mats = make_materials()
    font = load_font()

    can = build_can(scene, mats)
    wrap_text(scene, "CanTitle", "CITRA\nFIZZ", 0.40, 1.48, mats["title"], font, can)
    wrap_text(scene, "CanSub", "ORANGE SODA", 0.105, 0.70, mats["ink"], font, can, spacing=1.15)
    add_condensation(can, mats)
    animate_can(can)
    build_backdrop(scene, mats)
    build_lights(scene)
    res = opts["res"] or (64 if opts["preview"] else 160)
    dom = build_splash(scene, mats, can, res, opts["preview"], os.path.join(out, "cache"))
    build_camera(scene, can)
    build_end_card(scene, mats, font)
    setup_render(scene, opts["preview"], opts["samples"], opts["scale"], out)
    scene.frame_set(1)
    blend = os.path.join(out, "soda_ad.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    print("saved", blend)
    return scene, dom


def bake(scene, dom):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    dom.select_set(True)
    bpy.context.view_layer.objects.active = dom
    with bpy.context.temp_override(object=dom, active_object=dom, selected_objects=[dom]):
        res = bpy.ops.fluid.bake_all()
    print("bake:", res)


def render_stills(scene, frames, out):
    os.makedirs(os.path.join(out, "stills"), exist_ok=True)
    for f in frames:
        scene.frame_set(f)
        scene.render.filepath = os.path.join(out, "stills", f"still_{f:04d}.png")
        bpy.ops.render.render(write_still=True)
        print("rendered", scene.render.filepath)


def render_movie(scene, out, preview):
    scene.render.filepath = os.path.join(out, "frames", "frame_")
    bpy.ops.render.render(animation=True)
    if shutil.which("ffmpeg"):
        mp4 = os.path.join(out, "citra_fizz_preview.mp4" if preview else "citra_fizz_ad.mp4")
        subprocess.run(["ffmpeg", "-y", "-framerate", str(FPS), "-i",
                        os.path.join(out, "frames", "frame_%04d.png"),
                        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", mp4], check=True)
        print("movie", mp4)
    else:
        print("ffmpeg not found: PNG frames are in", os.path.join(out, "frames"))


if __name__ == "__main__":
    o = parse_args()
    sc, domain = build(o)
    if o["bake"]:
        bake(sc, domain)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(o["out"], "soda_ad.blend"))
    if o["stills"]:
        render_stills(sc, o["stills"], o["out"])
    if o["render"]:
        render_movie(sc, o["out"], o["preview"])
