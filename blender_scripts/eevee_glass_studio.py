"""EEVEE glass studio: raytracing + refraction, 3-point area-light rig, studio HDRI-style world, clear glass.

Run headless and render one frame:
    blender -b -P eevee_glass_studio.py -- out.png [width height samples]
or paste into Blender's Text Editor and press Run Script (then F12).

Works on both EEVEE generations:
  * Blender 4.2+ (EEVEE Next): real ray tracing (scene.eevee.use_raytracing), ray-traced refraction on the
    material, fast-GI, shadows from area lights.
  * Blender <= 4.1 (EEVEE Legacy): the nearest equivalent, i.e. screen-space reflections + screen-space
    refraction, soft shadows and a baked reflection cubemap so the glass sees the studio.
"""
import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "//glass_studio.png"
RES_X = int(argv[1]) if len(argv) > 1 else 1920
RES_Y = int(argv[2]) if len(argv) > 2 else 1080
SAMPLES = int(argv[3]) if len(argv) > 3 else 64

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
NEXT = bpy.app.version >= (4, 2, 0)          # EEVEE Next has real ray tracing


# ------------------------------------------------------------------ render engine: raytracing + refraction
def setup_eevee():
    sc.render.engine = "BLENDER_EEVEE_NEXT" if NEXT and "BLENDER_EEVEE_NEXT" in {
        e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items} else "BLENDER_EEVEE"
    ee = sc.eevee
    ee.taa_render_samples = SAMPLES
    if NEXT:
        ee.use_raytracing = True                      # screen-traced reflections/refraction, denoised
        ee.ray_tracing_method = "SCREEN"
        ee.ray_tracing_options.resolution_scale = "1"
        ee.ray_tracing_options.screen_trace_quality = 1.0
        ee.ray_tracing_options.screen_trace_thickness = 0.05
        ee.ray_tracing_options.use_denoise = True
        ee.ray_tracing_options.trace_max_roughness = 0.5
        ee.use_shadows = True
        ee.shadow_ray_count = 2
        ee.shadow_step_count = 12
        ee.fast_gi_method = "GLOBAL_ILLUMINATION"
        ee.use_fast_gi = True
    else:
        ee.use_ssr = True                             # screen-space reflections
        ee.use_ssr_refraction = True                  # screen-space refraction
        ee.use_ssr_halfres = False
        ee.ssr_quality = 1.0
        ee.ssr_max_roughness = 0.5
        ee.ssr_thickness = 0.05
        ee.use_gtao = True
        ee.use_soft_shadows = True
        ee.shadow_cube_size = "2048"
        ee.shadow_cascade_size = "2048"
        ee.use_bloom = False
        ee.gi_cubemap_resolution = "512"
    sc.view_settings.view_transform = "AgX" if "AgX" in {
        t.identifier for t in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items} \
        else "Filmic"
    try:
        sc.view_settings.look = "AgX - Medium High Contrast" if sc.view_settings.view_transform == "AgX" \
            else "Medium High Contrast"
    except TypeError:
        pass


# ------------------------------------------------------------------ studio "HDRI" world (procedural)
def setup_world():
    """A studio-style environment built from nodes: dark floor/horizon, a soft bright overhead panel, two long
    side softboxes and a warm/cool gradient. Reflections in the glass see it; the camera sees a dim backdrop."""
    w = bpy.data.worlds.new("WORLD_StudioHDRI")
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])       # world: Generated = view direction

    def node(kind, **inputs):
        n = nt.nodes.new(kind)
        for k, v in inputs.items():
            n.inputs[k].default_value = v
        return n

    def smooth(value_socket, lo, hi):
        mr = node("ShaderNodeMapRange")
        mr.interpolation_type = "SMOOTHSTEP"
        mr.inputs["From Min"].default_value = lo
        mr.inputs["From Max"].default_value = hi
        nt.links.new(value_socket, mr.inputs["Value"])
        return mr.outputs["Result"]

    def mul(a, b):
        m = node("ShaderNodeMath")
        m.operation = "MULTIPLY"
        nt.links.new(a, m.inputs[0])
        if isinstance(b, float):
            m.inputs[1].default_value = b
        else:
            nt.links.new(b, m.inputs[1])
        return m.outputs[0]

    def add(a, b):
        m = node("ShaderNodeMath")
        m.operation = "ADD"
        nt.links.new(a, m.inputs[0])
        nt.links.new(b, m.inputs[1])
        return m.outputs[0]

    def absval(a):
        m = node("ShaderNodeMath")
        m.operation = "ABSOLUTE"
        nt.links.new(a, m.inputs[0])
        return m.outputs[0]

    def one_minus(a):
        m = node("ShaderNodeMath")
        m.operation = "SUBTRACT"
        m.inputs[0].default_value = 1.0
        nt.links.new(a, m.inputs[1])
        return m.outputs[0]

    z, x = sep.outputs["Z"], sep.outputs["X"]
    # overhead softbox: bright where the direction points up
    top = smooth(z, 0.80, 0.97)
    # two vertical strip boxes left and right: narrow in Y, mid-height
    y = sep.outputs["Y"]
    strip_band = mul(smooth(z, -0.05, 0.10), one_minus(smooth(z, 0.55, 0.70)))
    side = mul(smooth(absval(x), 0.88, 0.97), one_minus(smooth(absval(y), 0.10, 0.30)))
    strips = mul(side, strip_band)
    # base gradient: dark floor -> dim grey horizon -> slightly brighter ceiling
    grad = smooth(z, -0.2, 0.9)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.004, 0.004, 0.005, 1)
    ramp.color_ramp.elements[1].color = (0.06, 0.062, 0.07, 1)
    nt.links.new(grad, ramp.inputs["Fac"])
    panels = add(mul(top, 6.0), mul(strips, 4.0))
    pcol = node("ShaderNodeMix")
    pcol.data_type = "RGBA"
    pcol.inputs["Factor"].default_value = 1.0
    pcol.inputs[7].default_value = (1.0, 0.97, 0.93, 1)       # B colour: warm white panels
    # combine: background gradient + panels (as emission strength on white)
    pn = node("ShaderNodeEmission")
    nt.links.new(pcol.outputs[2], pn.inputs["Color"])
    nt.links.new(panels, pn.inputs["Strength"])
    bgn = node("ShaderNodeBackground")
    nt.links.new(ramp.outputs["Color"], bgn.inputs["Color"])
    bgn.inputs["Strength"].default_value = 1.0
    addsh = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(bgn.outputs[0], addsh.inputs[0])
    nt.links.new(pn.outputs[0], addsh.inputs[1])
    # camera rays see only the dim gradient, so the panels light the glass but never show as blobs
    lp = nt.nodes.new("ShaderNodeLightPath")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(addsh.outputs[0], mix.inputs[1])
    nt.links.new(bgn.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])


# ------------------------------------------------------------------ 3-point area-light rig around the origin
def area_light(name, location, energy, size, size_y, color, target=(0, 0, 0.08)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"
    ld.size, ld.size_y = size, size_y
    ld.energy = energy
    ld.color = color
    if hasattr(ld, "use_contact_shadow"):
        ld.use_contact_shadow = True
    ob = bpy.data.objects.new(name, ld)
    sc.collection.objects.link(ob)
    ob.location = location
    ob.rotation_euler = (Vector(target) - Vector(location)).to_track_quat("-Z", "Y").to_euler()
    return ob


def setup_lights():
    area_light("LGT_Key", (-0.55, -0.55, 0.55), 60.0, 0.5, 0.7, (1.0, 0.96, 0.90))   # key: front-left, high
    area_light("LGT_Fill", (0.70, -0.45, 0.25), 18.0, 0.9, 0.9, (0.88, 0.93, 1.0))   # fill: front-right, soft
    area_light("LGT_Rim", (0.10, 0.75, 0.45), 45.0, 0.25, 1.0, (1.0, 1.0, 1.0))      # rim: behind, edge light


# ------------------------------------------------------------------ realistic clear glass
def glass_material():
    m = bpy.data.materials.new("MAT_ClearGlass")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.96, 0.985, 0.98, 1)   # faint green-blue soda-lime tint
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Roughness"].default_value = 0.0
    b.inputs["IOR"].default_value = 1.52                           # soda-lime glass
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["Specular IOR Level"].default_value = 0.5
    # micro-imperfections: a whisper of roughness variation so highlights are not CG-perfect
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 400.0
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 0.0
    mr.inputs["To Max"].default_value = 0.015
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], b.inputs["Roughness"])
    if NEXT:
        m.surface_render_method = "DITHERED"
        m.use_raytrace_refraction = True        # ray-traced refraction through the glass
        m.thickness_mode = "SPHERE" if hasattr(m, "thickness_mode") else None
    else:
        m.blend_method = "OPAQUE"
        m.use_screen_refraction = True          # screen-space refraction
        m.refraction_depth = 0.003              # glass wall thickness (m)
    m.shadow_method = "NONE" if hasattr(m, "shadow_method") else None
    return m


# ------------------------------------------------------------------ a scene to show it: tumbler + sphere
def lathe(name, prof, N=128):
    import bmesh
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = [[bm.verts.new((r * math.cos(2 * math.pi * j / N), r * math.sin(2 * math.pi * j / N), z))
              for j in range(N)] if r > 0 else [bm.verts.new((0, 0, z))] for r, z in prof]
    for a, b_ in zip(rings, rings[1:]):
        for j in range(N):
            j2 = (j + 1) % N
            vs = ([a[0], b_[j], b_[j2]] if len(a) == 1 else
                  [a[j], a[j2], b_[0]] if len(b_) == 1 else [a[j], a[j2], b_[j2], b_[j]])
            bm.faces.new(vs).smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    sc.collection.objects.link(ob)
    return ob


def setup_props(glass):
    # tumbler: tapered, thick base, rounded lip (metres)
    H, base, wall = 0.11, 0.012, 0.0026
    ro = lambda z: 0.030 + 0.006 * z / H
    zs = [H * i / 40 for i in range(41)]
    prof = [(0.0, 0.0)] + [(ro(z), z) for z in zs] + [(ro(H) - wall / 2, H + 0.0007)] + \
           [(ro(z) - wall, z) for z in reversed(zs) if z > base + 0.003] + [(ro(base) - wall - 0.005, base), (0.0, base - 0.001)]
    t = lathe("SM_Tumbler", prof)
    t.location = (-0.045, 0.01, 0)
    t.data.materials.append(glass)
    # solid glass sphere
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=0.035, location=(0.06, -0.02, 0.035))
    s = bpy.context.object
    s.name = "SM_GlassSphere"
    for p in s.data.polygons:
        p.use_smooth = True
    s.data.materials.append(glass)
    # backdrop: floor sweeping up into a wall, so refraction has something to bend
    import bmesh
    me = bpy.data.meshes.new("SM_Backdrop")
    bm = bmesh.new()
    pr = [(-0.8, 0.0)] + [(0.15 + 0.2 * math.sin(math.radians(a)), 0.2 - 0.2 * math.cos(math.radians(a)))
                          for a in range(0, 91, 5)] + [(0.35, 0.9)]
    cols = [[bm.verts.new((x, y, z)) for y, z in pr] for x in (-1.5, 1.5)]
    for i in range(len(pr) - 1):
        bm.faces.new([cols[0][i], cols[1][i], cols[1][i + 1], cols[0][i + 1]]).smooth = True
    bm.to_mesh(me)
    bm.free()
    bd = bpy.data.objects.new("SM_Backdrop", me)
    sc.collection.objects.link(bd)
    mb = bpy.data.materials.new("MAT_Backdrop")
    mb.use_nodes = True
    pb = mb.node_tree.nodes["Principled BSDF"]
    pb.inputs["Roughness"].default_value = 0.35
    # a printed stripe pattern on the floor/wall: makes the refraction visible
    wave = mb.node_tree.nodes.new("ShaderNodeTexWave")
    wave.inputs["Scale"].default_value = 18.0
    wave.wave_profile = "SAW"
    cr = mb.node_tree.nodes.new("ShaderNodeValToRGB")
    cr.color_ramp.interpolation = "CONSTANT"
    cr.color_ramp.elements[0].color = (0.020, 0.022, 0.028, 1)
    cr.color_ramp.elements[1].position = 0.5
    cr.color_ramp.elements[1].color = (0.11, 0.12, 0.14, 1)
    mb.node_tree.links.new(wave.outputs["Fac"], cr.inputs["Fac"])
    mb.node_tree.links.new(cr.outputs["Color"], pb.inputs["Base Color"])
    me.materials.append(mb)
    if not NEXT:
        probe = bpy.data.objects.new("LP_Cubemap", bpy.data.lightprobes.new("LP_Cubemap", "CUBE"))
        probe.location = (0, 0, 0.06)
        probe.data.influence_distance = 0.5
        sc.collection.objects.link(probe)


def setup_camera():
    cd = bpy.data.cameras.new("CAM_Main")
    cd.lens = 85
    cd.dof.use_dof = True
    cd.dof.aperture_fstop = 5.6
    cam = bpy.data.objects.new("CAM_Main", cd)
    sc.collection.objects.link(cam)
    cam.location = (0.0, -0.62, 0.17)
    tgt = Vector((0.005, 0, 0.05))
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    cd.dof.focus_distance = (tgt - cam.location).length
    sc.camera = cam


if globals().get("GLASS_STUDIO_LIB"):        # imported as a library by another scene script
    raise SystemExit("__lib__")
setup_eevee()
setup_world()
setup_lights()
GLASS = glass_material()
setup_props(GLASS)
setup_camera()
sc.render.resolution_x, sc.render.resolution_y = RES_X, RES_Y
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = "PNG"
sc.render.filepath = OUT
if not NEXT and bpy.app.background:
    bpy.ops.scene.light_cache_bake()            # legacy EEVEE: bake the reflection cubemap
if bpy.app.background:
    bpy.ops.render.render(write_still=True)     # one frame
    print("rendered", OUT, "EEVEE Next" if NEXT else "EEVEE Legacy")
