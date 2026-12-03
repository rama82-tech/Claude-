"""Carbonated energy drink in a glass: EEVEE studio scene built from the two library scripts.

    blender -b -P carbonated_drink_scene.py -- out.png [width height samples]

Uses eevee_glass_studio.py (engine, 3-point rig, studio world) and carbonation_gn.py (Geometry Nodes bubbles).
Layering for EEVEE: the liquid is the refractive surface (screen-space / ray-traced refraction) and the bubbles
are opaque inside it, so the liquid bends them; the glass is a thin blended shell with reflections on top.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "//carbonated_drink.png"
RX = int(argv[1]) if len(argv) > 1 else 1920
RY = int(argv[2]) if len(argv) > 2 else 1080
SAMPLES = int(argv[3]) if len(argv) > 3 else 64


def load_lib(name, flag):
    g = {"__name__": "lib", flag: True}
    saved = sys.argv
    sys.argv = [saved[0]]
    try:
        exec(compile(open(os.path.join(HERE, name)).read(), name, "exec"), g)
    except SystemExit as e:
        if str(e) != "__lib__":
            raise
    finally:
        sys.argv = saved
    return g


studio = load_lib("eevee_glass_studio.py", "GLASS_STUDIO_LIB")
carb = load_lib("carbonation_gn.py", "CARBONATION_LIB")
sc = bpy.context.scene
NEXT = studio["NEXT"]
rng = random.Random(3)

studio["SAMPLES"] = SAMPLES
studio["setup_eevee"]()
sc.eevee.taa_render_samples = SAMPLES
studio["setup_world"]()
# darker studio for a drink ad: dim the world's camera-visible gradient
w = sc.world.node_tree
for n in w.nodes:
    if n.type == "VALTORGB":
        n.color_ramp.elements[0].color = (0.002, 0.002, 0.003, 1)
        n.color_ramp.elements[1].color = (0.018, 0.019, 0.024, 1)
L = studio["area_light"]
L("LGT_Key", (-0.50, -0.45, 0.45), 40.0, 0.35, 0.8, (1.0, 0.95, 0.88), target=(0, 0, 0.06))
L("LGT_Fill", (0.60, -0.50, 0.20), 10.0, 0.9, 0.9, (0.85, 0.92, 1.0), target=(0, 0, 0.06))
L("LGT_Rim", (0.05, 0.55, 0.20), 60.0, 0.30, 0.6, (1.0, 0.92, 0.80), target=(0, 0, 0.06))      # backlight: glow
L("LGT_RimTop", (-0.15, 0.35, 0.55), 25.0, 0.2, 0.6, (1, 1, 1), target=(0, 0, 0.10))


# ------------------------------------------------------------------ glass: thin blended shell with crisp reflections
H, BASE, WALL = 0.115, 0.013, 0.0026
ro = lambda z: 0.030 + 0.0055 * z / H
ri = lambda z: ro(z) - WALL
zs = [H * i / 48 for i in range(49)]
prof = [(0.0, 0.0), (ro(0) - 0.002, 0.0), (ro(0), 0.002)] + [(ro(z), z) for z in zs[1:]] + \
       [(ro(H) - WALL / 2, H + 0.0007)] + [(ri(z), z) for z in reversed(zs) if z > BASE + 0.003] + \
       [(ri(BASE) - 0.006, BASE), (0.0, BASE - 0.0012)]
glass = studio["lathe"]("SM_Glass", prof)
gm = bpy.data.materials.new("MAT_GlassShell")
gm.use_nodes = True
gb = gm.node_tree.nodes["Principled BSDF"]
gb.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1)     # no diffuse veil: reflections only
gb.inputs["Roughness"].default_value = 0.0
gb.inputs["IOR"].default_value = 1.52
gb.inputs["Specular IOR Level"].default_value = 0.7
# glass shows reflections everywhere and becomes opaque-ish only at grazing angles (Fresnel)
lw = gm.node_tree.nodes.new("ShaderNodeLayerWeight")
lw.inputs["Blend"].default_value = 0.12
mr = gm.node_tree.nodes.new("ShaderNodeMapRange")
mr.inputs["To Min"].default_value = 0.0
mr.inputs["To Max"].default_value = 0.85
gm.node_tree.links.new(lw.outputs["Fresnel"], mr.inputs["Value"])
gm.node_tree.links.new(mr.outputs["Result"], gb.inputs["Alpha"])
if NEXT:
    gm.surface_render_method = "BLENDED"
else:
    gm.blend_method = "BLEND"
    gm.show_transparent_back = False
    gm.shadow_method = "NONE"
glass.data.materials.append(gm)

# ------------------------------------------------------------------ the drink: refractive amber, bubbles inside
TOP = BASE + 0.080
lz = [BASE + 0.0004 + (TOP - BASE - 0.0004) * i / 40 for i in range(41)]
liq = studio["lathe"]("SM_Liquid", [(0.0, BASE + 0.0004)] + [(ri(z) - 0.0003, z) for z in lz] + [(0.0, TOP)], N=96)
lm = bpy.data.materials.new("MAT_EnergyDrink")
lm.use_nodes = True
lb = lm.node_tree.nodes["Principled BSDF"]
lb.inputs["Base Color"].default_value = (0.95, 0.42, 0.035, 1)
lb.inputs["Roughness"].default_value = 0.0
lb.inputs["IOR"].default_value = 1.34
lb.inputs["Transmission Weight"].default_value = 1.0
lb.inputs["Specular IOR Level"].default_value = 0.8
# lit-through amber glow from the backlight
lb.inputs["Emission Color"].default_value = (0.85, 0.30, 0.02, 1)
lb.inputs["Emission Strength"].default_value = 0.6
if NEXT:
    lm.surface_render_method = "DITHERED"
    lm.use_raytrace_refraction = True
else:
    lm.blend_method = "OPAQUE"
    lm.use_screen_refraction = True
    lm.refraction_depth = 0.004               # thick-slab bend without screen-space smearing of the bubbles
    lm.shadow_method = "NONE"
liq.data.materials.append(lm)

# carbonation: the Geometry Nodes bubble cloud inside the liquid (keep the liquid surface itself)
mod = carb["add_carbonation"](liq)
ng = mod.node_group
for item in ng.interface.items_tree:
    if getattr(item, "in_out", "") != "INPUT":
        continue
    if item.name.startswith("Density"):
        mod[item.identifier] = 1.2e7
    elif item.name == "Small-Bubble Bias":
        mod[item.identifier] = 3.5
    elif item.name == "Seed":
        mod[item.identifier] = 11
bm_ = bpy.data.materials["MAT_CarbonationBubble"]
bm_.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (1.0, 0.82, 0.45, 1)

# fizz ring and a thin head of foam at the surface
import bmesh
fm = bpy.data.meshes.new("SM_Fizz")
bm = bmesh.new()
for k in range(700):
    a = rng.uniform(0, 2 * math.pi)
    t = rng.random() ** 0.35                       # crowd toward the wall (meniscus)
    rr = (ri(TOP) - 0.0006) * t
    br = rng.uniform(0.00025, 0.0009)
    res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=br)
    bmesh.ops.translate(bm, verts=res["verts"], vec=(rr * math.cos(a), rr * math.sin(a), TOP + br * 0.3 + 0.0012 * t ** 6))
for f in bm.faces:
    f.smooth = True
bm.to_mesh(fm)
bm.free()
fizz = bpy.data.objects.new("SM_Fizz", fm)
sc.collection.objects.link(fizz)
fz = bpy.data.materials.new("MAT_Fizz")
fz.use_nodes = True
fb = fz.node_tree.nodes["Principled BSDF"]
fb.inputs["Base Color"].default_value = (1.0, 0.95, 0.85, 1)
fb.inputs["Roughness"].default_value = 0.08
fb.inputs["Subsurface Weight"].default_value = 0.5
fm.materials.append(fz)

# foam cap: a thin aerated layer with real displacement (lumpy, rising at the meniscus) + cellular bump
from mathutils import noise as mnoise
fcm = bpy.data.meshes.new("SM_FoamCap")
bm = bmesh.new()
RF, NR, NA = ri(TOP) - 0.0003, 28, 160
rows = []
for i in range(NR + 1):
    t = i / NR
    row = []
    for j in range(NA if i else 1):
        a_ = 2 * math.pi * j / NA
        x, y = RF * t * math.cos(a_), RF * t * math.sin(a_)
        lump = mnoise.fractal(Vector((x, y, 0)) * 260.0, 0.6, 2.0, 4)       # aerated lumps, ~mm scale
        h = 0.0010 + 0.00045 * lump + 0.0016 * t ** 8                         # thicker meniscus at the wall
        row.append(bm.verts.new((x, y, TOP + max(0.0002, h))))
    rows.append(row)
for j in range(NA):
    bm.faces.new((rows[0][0], rows[1][j], rows[1][(j + 1) % NA]))
for i in range(1, NR):
    for j in range(NA):
        bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][(j + 1) % NA], rows[i][(j + 1) % NA]))
for f in bm.faces:
    f.smooth = True
bm.to_mesh(fcm)
bm.free()
foam = bpy.data.objects.new("SM_FoamCap", fcm)
sc.collection.objects.link(foam)
fom = bpy.data.materials.new("MAT_Foam")
fom.use_nodes = True
ft = fom.node_tree
fp = ft.nodes["Principled BSDF"]
fp.inputs["Base Color"].default_value = (1.0, 0.93, 0.78, 1)
fp.inputs["Roughness"].default_value = 0.35
fp.inputs["Subsurface Weight"].default_value = 0.6
fp.inputs["Subsurface Radius"].default_value = (1.0, 0.7, 0.4)
fp.inputs["Subsurface Scale"].default_value = 0.002
ftc = ft.nodes.new("ShaderNodeTexCoord")
for scale, strength in ((900.0, 0.55), (2600.0, 0.3)):                     # big cells + fine micro-bubbles
    vo = ft.nodes.new("ShaderNodeTexVoronoi")
    vo.feature = "DISTANCE_TO_EDGE"
    vo.inputs["Scale"].default_value = scale
    vo.inputs["Randomness"].default_value = 1.0
    ft.links.new(ftc.outputs["Object"], vo.inputs["Vector"])
    bump = ft.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.0004
    ft.links.new(vo.outputs["Distance"], bump.inputs["Height"])
    if fp.inputs["Normal"].is_linked:
        ft.links.new(fp.inputs["Normal"].links[0].from_socket, bump.inputs["Normal"])
    ft.links.new(bump.outputs["Normal"], fp.inputs["Normal"])
fcm.materials.append(fom)

# two ice cubes floating at the surface (rounded, slightly frosted)
ice_m = bpy.data.materials.new("MAT_Ice")
ice_m.use_nodes = True
ib = ice_m.node_tree.nodes["Principled BSDF"]
ib.inputs["Base Color"].default_value = (1.0, 0.70, 0.30, 1)
ib.inputs["Roughness"].default_value = 0.05
ib.inputs["IOR"].default_value = 1.31
ib.inputs["Transmission Weight"].default_value = 0.0
ib.inputs["Subsurface Weight"].default_value = 0.0
ib.inputs["Alpha"].default_value = 0.35
ib.inputs["Subsurface Scale"].default_value = 0.004
ib.inputs["Coat Weight"].default_value = 1.0
ib.inputs["Emission Color"].default_value = (1.0, 0.62, 0.15, 1)
ib.inputs["Emission Strength"].default_value = 0.15
if not NEXT:
    ice_m.blend_method = "BLEND"
    ice_m.shadow_method = "NONE"
else:
    ice_m.surface_render_method = "BLENDED"
for k, (dx, dy, rz, rx) in enumerate(((-0.008, 0.006, 25, 10), (0.010, -0.004, -40, -14))):
    me = bpy.data.meshes.new(f"SM_Ice{k}")
    b2 = bmesh.new()
    bmesh.ops.create_cube(b2, size=0.018)
    bmesh.ops.bevel(b2, geom=b2.verts[:] + b2.edges[:], offset=0.003, segments=4, affect="EDGES")
    for f in b2.faces:
        f.smooth = True
    b2.to_mesh(me)
    b2.free()
    ice = bpy.data.objects.new(f"SM_Ice{k}", me)
    sc.collection.objects.link(ice)
    ice.location = (dx, dy, TOP - 0.004)
    ice.rotation_euler = (math.radians(rx), math.radians(8), math.radians(rz))
    me.materials.append(ice_m)

# condensation on the chilled glass, above and below the liquid line
drops = bpy.data.meshes.new("SM_Condensation")
bm = bmesh.new()
for k in range(1800):
    a = rng.uniform(-math.pi, 0.15)                 # the camera-facing half
    z = rng.uniform(0.004, H - 0.004)
    r_ = rng.uniform(0.00012, 0.0004) if rng.random() < 0.82 else rng.uniform(0.0005, 0.0012)
    nrm = Vector((math.cos(a), math.sin(a), 0))
    res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for v in res["verts"]:
        d = v.co.copy()
        v.co = nrm * (ro(z) + r_ * 0.2) + Vector((0, 0, z)) + nrm * d.dot(nrm) * r_ * 0.45 + \
            (d - nrm * d.dot(nrm)) * r_ * Vector((1, 1, 1.3))
for f in bm.faces:
    f.smooth = True
bm.to_mesh(drops)
bm.free()
cond = bpy.data.objects.new("SM_Condensation", drops)
sc.collection.objects.link(cond)
dm = bpy.data.materials.new("MAT_Droplet")
dm.use_nodes = True
db = dm.node_tree.nodes["Principled BSDF"]
db.inputs["Roughness"].default_value = 0.0
db.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1)
db.inputs["Specular IOR Level"].default_value = 1.0
db.inputs["Coat Weight"].default_value = 1.0
# clear droplets: reflections + dark Fresnel rim, see-through centre (only one refraction layer in EEVEE)
dlw = dm.node_tree.nodes.new("ShaderNodeLayerWeight")
dlw.inputs["Blend"].default_value = 0.35
dm.node_tree.links.new(dlw.outputs["Fresnel"], db.inputs["Alpha"])
if NEXT:
    dm.surface_render_method = "BLENDED"
else:
    dm.blend_method = "BLEND"
    dm.shadow_method = "NONE"
drops.materials.append(dm)

# ------------------------------------------------------------------ set: dark glossy floor sweeping into a wall
me = bpy.data.meshes.new("SM_Backdrop")
bm = bmesh.new()
pr = [(-0.8, 0.0)] + [(0.18 + 0.2 * math.sin(math.radians(a)), 0.2 - 0.2 * math.cos(math.radians(a)))
                      for a in range(0, 91, 5)] + [(0.38, 0.9)]
cols = [[bm.verts.new((x, y, z)) for y, z in pr] for x in (-1.5, 1.5)]
for i in range(len(pr) - 1):
    bm.faces.new([cols[0][i], cols[1][i], cols[1][i + 1], cols[0][i + 1]]).smooth = True
bm.to_mesh(me)
bm.free()
bd = bpy.data.objects.new("SM_Backdrop", me)
sc.collection.objects.link(bd)
bmat = bpy.data.materials.new("MAT_Backdrop")
bmat.use_nodes = True
bp = bmat.node_tree.nodes["Principled BSDF"]
bp.inputs["Base Color"].default_value = (0.006, 0.006, 0.008, 1)
bp.inputs["Roughness"].default_value = 0.45
bp.inputs["Specular IOR Level"].default_value = 0.04
me.materials.append(bmat)
# warm glow on the wall behind the glass: the drink is backlit by it through refraction
gw = bpy.data.meshes.new("SM_WallGlow")
gw.from_pydata([(-.5, 0, -.5), (.5, 0, -.5), (.5, 0, .5), (-.5, 0, .5)], [], [(0, 1, 2, 3)])
glow = bpy.data.objects.new("SM_WallGlow", gw)
sc.collection.objects.link(glow)
glow.location = (0.0, 0.36, 0.07)
glow.scale = (0.42, 1, 0.30)
gmat = bpy.data.materials.new("MAT_WallGlow")
gmat.use_nodes = True
nt = gmat.node_tree
nt.nodes.clear()
tc = nt.nodes.new("ShaderNodeTexCoord")
mp = nt.nodes.new("ShaderNodeMapping")
mp.vector_type = "POINT"
mp.inputs["Scale"].default_value = (2, 2, 2)
nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
gr = nt.nodes.new("ShaderNodeTexGradient")
gr.gradient_type = "SPHERICAL"
nt.links.new(mp.outputs["Vector"], gr.inputs["Vector"])
cr = nt.nodes.new("ShaderNodeValToRGB")
cr.color_ramp.elements[0].color = (0, 0, 0, 1)
cr.color_ramp.elements[1].color = (1.0, 0.55, 0.12, 1)
nt.links.new(gr.outputs["Fac"], cr.inputs["Fac"])
em = nt.nodes.new("ShaderNodeEmission")
em.inputs["Strength"].default_value = 1.2
nt.links.new(cr.outputs["Color"], em.inputs["Color"])
tr = nt.nodes.new("ShaderNodeBsdfTransparent")
mx = nt.nodes.new("ShaderNodeMixShader")
nt.links.new(gr.outputs["Fac"], mx.inputs[0])
nt.links.new(tr.outputs[0], mx.inputs[1])
nt.links.new(em.outputs[0], mx.inputs[2])
o = nt.nodes.new("ShaderNodeOutputMaterial")
nt.links.new(mx.outputs[0], o.inputs["Surface"])
if not NEXT:
    gmat.blend_method = "BLEND"
    gmat.shadow_method = "NONE"
gw.materials.append(gmat)
if not NEXT:
    probe = bpy.data.objects.new("LP_Cubemap", bpy.data.lightprobes.new("LP_Cubemap", "CUBE"))
    probe.location = (0, 0, 0.06)
    probe.data.influence_distance = 0.5
    sc.collection.objects.link(probe)

# ------------------------------------------------------------------ camera: low hero angle, shallow focus
cd = bpy.data.cameras.new("CAM_Hero")
cd.lens = 90
cam = bpy.data.objects.new("CAM_Hero", cd)
sc.collection.objects.link(cam)
cam.location = (0.03, -0.50, 0.135)
tgt = Vector((0.0, 0.0, 0.062))
cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
cd.dof.use_dof = True
cd.dof.focus_distance = (tgt - cam.location).length - 0.03     # focus on the front wall of the glass
cd.dof.aperture_fstop = 4.0
sc.camera = cam

sc.render.use_motion_blur = False                               # crisp bubbles in a still
sc.frame_set(24)                                               # bubbles mid-rise
sc.render.resolution_x, sc.render.resolution_y = RX, RY
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = "PNG"
sc.render.filepath = OUT
if bpy.app.background:
    if not NEXT:
        bpy.ops.scene.light_cache_bake()
    bpy.ops.render.render(write_still=True)
    print("rendered", OUT)
