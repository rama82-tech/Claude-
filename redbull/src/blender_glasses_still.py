"""Hero still "vF": five chilled cans alternating with five golden, foam-topped pint glasses on a wet dark floor,
water splashes erupting on both sides and behind, studio softboxes in the top corners.

xvfb-run -a -s "-screen 0 1920x1080x24" blender -b -P src/blender_glasses_still.py -- out.png [W H samples]

Cans keep this project's own label designs (official mark unmodified + spec disclaimer).
EEVEE layering: the beer is the refractive surface, the Geometry Nodes bubbles are opaque inside it, the glass is
a thin blended shell with reflections on top, so all three read through one another.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils import noise as mnoise

ROOT_S = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT_S = os.path.abspath(_a[0]) if _a else os.path.join(ROOT_S, "out", "RedBull_glasses_still.png")
RX = int(_a[1]) if len(_a) > 1 else 1920
RY = int(_a[2]) if len(_a) > 2 else 1080
SMP = int(_a[3]) if len(_a) > 3 else 64

# ---------------------------------------------------------------- shared scene: chilled cans, studio, water mats
os.environ.setdefault("RB_LABELS", "labels_v2")          # guide-matched ink PBR maps (label.py)
sys.argv = [sys.argv[0], "--", "vF", "/dev/null", str(SMP), "100", "--norender"]
G = {"__name__": "__main__", "__file__": os.path.join(ROOT_S, "src", "blender_cans.py")}
try:
    exec(compile(open(G["__file__"]).read(), G["__file__"], "exec"), G)
except SystemExit as e:
    if str(e) != "__built__":
        raise
globals().update({k: v for k, v in G.items() if k not in ("__name__", "__file__")})

CARB = {"__name__": "lib", "CARBONATION_LIB": True}
_cp = os.path.join(os.path.dirname(ROOT_S), "blender_scripts", "carbonation_gn.py")
exec(compile(open(_cp).read(), _cp, "exec"), CARB)

sc = bpy.context.scene
rng = random.Random(21)
I3 = (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
CAM_D = 1.85                                    # 85 mm product lens (reference guide), pulled back

# ---------------------------------------------------------------- layout (left -> right), cans face the camera
CAN_AT = {"cola": (-0.330, 0.070), "energy": (-0.095, 0.010), "bitter_lemon": (0.095, 0.010),
          "ginger_ale": (0.236, 0.040), "tonic": (0.322, 0.075)}
GLASSES = [(-0.250, 0.092, False), (-0.165, 0.066, False), (0.0, -0.040, True),
           (0.166, 0.072, False), (0.262, 0.118, False)]          # (x, y, hero)
for fl, c in zip(order, cans):
    x, y = CAN_AT[fl]
    c.location = (x, y, 0)
    c.rotation_euler.z = math.radians(-math.degrees(math.atan2(x, CAM_D + y)))

# ---------------------------------------------------------------- materials
def blended(m):
    m.blend_method = "BLEND"
    m.shadow_method = "NONE"
    m.show_transparent_back = False


def shell_mat(name, spec=0.8, rim=0.12, alpha_max=0.9, blend=0.14, ior=1.50, rough=0.0):
    """clear glass / water drop: black base (no milky veil), Fresnel alpha, a faint bright rim, coat for sparkle"""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0, 0, 0, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["IOR"].default_value = ior
    b.inputs["Specular IOR Level"].default_value = spec
    b.inputs["Coat Weight"].default_value = 0.6
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = blend
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 0.0
    mr.inputs["To Max"].default_value = alpha_max
    nt.links.new(lw.outputs["Fresnel"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], b.inputs["Alpha"])
    b.inputs["Emission Color"].default_value = (0.9, 0.95, 1.0, 1)
    em = nt.nodes.new("ShaderNodeMath")
    em.operation = "MULTIPLY"
    em.inputs[1].default_value = rim
    nt.links.new(lw.outputs["Facing"], em.inputs[0])
    nt.links.new(em.outputs[0], b.inputs["Emission Strength"])
    blended(m)
    return m


GLASS_BASE = bpy.data.materials.new("MAT_PintGlassBase")
GLASS_BASE.use_nodes = True
_gb = GLASS_BASE.node_tree.nodes["Principled BSDF"]
_gb.inputs["Base Color"].default_value = (0.94, 0.98, 0.97, 1)
_gb.inputs["Roughness"].default_value = 0.0
_gb.inputs["IOR"].default_value = 1.50
_gb.inputs["Transmission Weight"].default_value = 1.0
_gb.inputs["Specular IOR Level"].default_value = 0.8
GLASS_BASE.use_screen_refraction = True          # EEVEE Legacy: screen-space refraction ("raytraced transmission")
GLASS_BASE.refraction_depth = 0.013               # thickness = the glass base (12-14 mm)
GLASS_BASE.shadow_method = "NONE"
SPLASH_CLEAR = shell_mat("MAT_SplashClear", spec=1.0, rim=0.7, alpha_max=1.0, blend=0.30, ior=1.333, rough=0.01)
_sc = SPLASH_CLEAR.node_tree
[n for n in _sc.nodes if n.type == "MAP_RANGE"][0].inputs["To Min"].default_value = 0.22   # body, not just edges
_sc.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.05, 0.06, 0.07, 1)
GLASS = shell_mat("MAT_PintGlass", spec=0.9, rim=0.10, alpha_max=0.85, blend=0.12)
DROPM = shell_mat("MAT_GlassDrop", spec=1.0, rim=0.25, alpha_max=1.0, blend=0.35, ior=1.333, rough=0.01)

BEER = bpy.data.materials.new("MAT_GoldenDrink")
BEER.use_nodes = True
bb = BEER.node_tree.nodes["Principled BSDF"]
bb.inputs["Base Color"].default_value = (0.7835, 0.3231, 0.0052, 1)          # #E59A10 amber-gold
bb.inputs["Roughness"].default_value = 0.01
bb.inputs["IOR"].default_value = 1.333
bb.inputs["Transmission Weight"].default_value = 1.0
bb.inputs["Specular IOR Level"].default_value = 0.8
# lit-through golden glow, brighter toward the top where the backlight passes through the foam line
_tc = BEER.node_tree.nodes.new("ShaderNodeTexCoord")
_sz = BEER.node_tree.nodes.new("ShaderNodeSeparateXYZ")
BEER.node_tree.links.new(_tc.outputs["Generated"], _sz.inputs["Vector"])
_rp = BEER.node_tree.nodes.new("ShaderNodeValToRGB")
_rp.color_ramp.elements[0].color = (0.36, 0.12, 0.0, 1)
_rp.color_ramp.elements[1].color = (0.7835, 0.3231, 0.0052, 1)
BEER.node_tree.links.new(_sz.outputs["Z"], _rp.inputs["Fac"])
BEER.node_tree.links.new(_rp.outputs["Color"], bb.inputs["Emission Color"])
bb.inputs["Emission Strength"].default_value = 0.45     # glow, kept low so it stays transparent
BEER.use_screen_refraction = True
BEER.refraction_depth = 0.004
BEER.shadow_method = "NONE"

FOAM = bpy.data.materials.new("MAT_FoamHead")
FOAM.use_nodes = True
ft = FOAM.node_tree
fp = ft.nodes["Principled BSDF"]
fp.inputs["Base Color"].default_value = (0.80, 0.76, 0.68, 1)
fp.inputs["Roughness"].default_value = 0.4
fp.inputs["Subsurface Weight"].default_value = 0.15
fp.inputs["Subsurface Radius"].default_value = (1.0, 0.75, 0.45)
fp.inputs["Subsurface Scale"].default_value = 0.003
ftc = ft.nodes.new("ShaderNodeTexCoord")
_prev = None
for scale, strength, feat in ((250.0, 0.07, "DISTANCE_TO_EDGE"), (700.0, 0.05, "DISTANCE_TO_EDGE"), (2200.0, 0.04, "DISTANCE_TO_EDGE")):        # open foam cells + fine micro-bubbles
    vo = ft.nodes.new("ShaderNodeTexVoronoi")
    vo.feature = feat                       # F1 + Distance at 200: aerated bubble cells; finer layers on top
    vo.inputs["Scale"].default_value = scale
    ft.links.new(ftc.outputs["Object"], vo.inputs["Vector"])
    bump = ft.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.0005
    ft.links.new(vo.outputs["Distance"], bump.inputs["Height"])
    if _prev:
        ft.links.new(_prev.outputs["Normal"], bump.inputs["Normal"])
    _prev = bump
ft.links.new(_prev.outputs["Normal"], fp.inputs["Normal"])
_fv = ft.nodes.new("ShaderNodeTexVoronoi")
_fv.feature = "DISTANCE_TO_EDGE"
_fv.inputs["Scale"].default_value = 250.0
ft.links.new(ftc.outputs["Object"], _fv.inputs["Vector"])
_fr = ft.nodes.new("ShaderNodeValToRGB")
_fr.color_ramp.elements[0].color = (0.72, 0.68, 0.60, 1)     # cell walls: barely shadowed cream
_fr.color_ramp.elements[1].position = 0.45
_fr.color_ramp.elements[1].color = (0.84, 0.80, 0.72, 1)     # bubble faces: off-white
ft.links.new(_fv.outputs["Distance"], _fr.inputs["Fac"])
ft.links.new(_fr.outputs["Color"], fp.inputs["Base Color"])


# ---------------------------------------------------------------- geometry helpers
def lathe_obj(name, prof, cx, cy, mat, N=128, smooth=True):
    me = bpy.data.meshes.new(name)
    vs, fs = [], []
    for i in range(N):
        a = 2 * math.pi * i / N
        for r, z in prof:
            vs.append((cx + r * math.cos(a), cy + r * math.sin(a), z))
    P = len(prof)
    for i in range(N):
        j = (i + 1) % N
        for k in range(P - 1):
            fs.append((i * P + k, j * P + k, j * P + k + 1, i * P + k + 1))
    me.from_pydata(vs, [], fs)
    _bm = bmesh.new()                                # weld the pole vertices on the axis: watertight for GN volume
    _bm.from_mesh(me)
    bmesh.ops.remove_doubles(_bm, verts=_bm.verts, dist=1e-6)
    _bm.to_mesh(me)
    _bm.free()
    me.validate()
    for p in me.polygons:
        p.use_smooth = smooth
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    COL_FX.objects.link(ob)
    return ob


def pint(hero):
    """tapered pint (hero: bigger nonic with the bulge under the lip) -> outer ro(z), inner ri(z), base, height"""
    if hero:
        H, base, wall = 0.168, 0.014, 0.0030
        ro = lambda z: 0.031 + 0.010 * z / H + 0.0042 * math.exp(-((z - 0.140) / 0.013) ** 2)
    else:
        H, base, wall = 0.136, 0.012, 0.0028
        ro = lambda z: 0.029 + 0.0105 * z / H
    ri = lambda z: ro(z) - wall
    return ro, ri, base, H


def foam_head(name, cx, cy, ri, z0, z_rim, dome, over, seed):
    """aerated head: follows the glass wall from z0, crowns above the rim, overhangs the lip by `over`"""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    NA, NS, NT = 128, 10, 18
    r_rim = ri(z_rim)
    rings = []
    for k in range(NS + 1):                         # side wall inside the glass
        z = z0 + (z_rim - z0) * k / NS
        rings.append([(ri(z) - 0.0003, z)])
    for k in range(1, NT + 1):                      # muffin crown: out over the lip, then up and over to the centre
        t = k / NT
        r = (r_rim + over * math.sin(math.pi * min(t * 2.2, 1.0))) * math.cos(t * math.pi / 2) ** 0.55
        z = z_rim + dome * math.sin(t * math.pi / 2) ** 0.7
        rings.append([(r, z)])
    verts = []
    for ring in rings:
        r, z = ring[0]
        row = []
        for j in range(NA):
            a = 2 * math.pi * j / NA
            d = Vector((math.cos(a), math.sin(a), 0))
            p = Vector((cx, cy, 0)) + d * r + Vector((0, 0, z))
            lump = mnoise.fractal(Vector((p.x, p.y, p.z)) * 230 + Vector((seed, 0, 0)), 0.6, 2.0, 4)
            if z > z_rim - 0.001:                    # lumpy, aerated surface on the visible crown
                p += (d * 0.6 + Vector((0, 0, 1))) * (0.0011 * lump)
            else:                                    # side wall: cells pressed against the glass, pushed inward only
                p -= d * (0.00045 * (0.5 + 0.5 * math.tanh(lump * 2.0)))
            row.append(bm.verts.new(p))
        verts.append(row)
    centre = bm.verts.new((cx, cy, z_rim + dome))
    for i in range(len(verts) - 1):
        for j in range(NA):
            bm.faces.new((verts[i][j], verts[i][(j + 1) % NA], verts[i + 1][(j + 1) % NA], verts[i + 1][j]))
    for j in range(NA):
        bm.faces.new((verts[-1][j], verts[-1][(j + 1) % NA], centre))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    me.materials.append(FOAM)
    ob = bpy.data.objects.new(name, me)
    COL_FX.objects.link(ob)
    return ob


# ---------------------------------------------------------------- the five pints
carb_mat = None
for gi_, (gx, gy, hero) in enumerate(GLASSES):
    ro, ri, base, H = pint(hero)
    zs = [H * i / 60 for i in range(61)]
    # walls: thin blended shell (reflections + Fresnel), from the top of the base up and back down inside
    prof = [(ro(base), base)] + [(ro(z), z) for z in zs if z > base] + \
           [(ro(H) - 0.0015, H + 0.0008)] + [(ri(z), z) for z in reversed(zs) if z > base + 0.003] + \
           [(ri(base) - 0.003, base + 0.0004)]
    lathe_obj(f"SM_Pint{gi_}", prof, gx, gy, GLASS)
    # base: a solid slab of glass with real refraction through its full thickness (clear, no black trap)
    bz = [base * i / 12 for i in range(13)]
    bprof = [(0.0, 0.0), (ro(0) - 0.002, 0.0), (ro(0), 0.002)] + [(ro(z), z) for z in bz[1:]] + [(0.0, base)]
    lathe_obj(f"SM_PintBase{gi_}", bprof, gx, gy, GLASS_BASE)
    # beer: fills to below the head; the head starts slightly under the beer top so they overlap cleanly
    top = H - (0.030 if hero else 0.024)
    lz = [base + 0.0005 + (top - base - 0.0005) * i / 40 for i in range(41)]
    liq = lathe_obj(f"SM_Beer{gi_}", [(0.0, base + 0.0005)] + [(ri(z) - 0.0003, z) for z in lz] + [(0.0, top)],
                    gx, gy, BEER, N=96)
    mod = CARB["add_carbonation"](liq)
    for item in mod.node_group.interface.items_tree:
        if getattr(item, "in_out", "") != "INPUT":
            continue
        val = {"Density (bubbles/m³)": 1.6e7, "Small-Bubble Bias": 4.0, "Seed": 31 + gi_ * 7,
               "Clump Amount": 0.45, "Min Radius": 0.0004, "Max Radius": 0.0020, "Clump Scale": 60.0, "Wall Clearance": 0.0025}.get(item.name)
        if val is not None:
            mod[item.identifier] = val
    foam_head(f"SM_Head{gi_}", gx, gy, ri, top - 0.002, H, dome=(0.011 if hero else 0.006),
              over=(0.0022 if hero else 0.0008), seed=gi_ * 13.7)
    # condensation beads on the chilled glass (camera-facing half), fewer under the foam line
    buf = MeshBuf()
    for k in range(1700 if hero else 1100):
        a = rng.uniform(-math.pi * 1.05, 0.05)
        z = rng.uniform(0.006, H - 0.004)
        r_ = rng.uniform(0.00015, 0.00045) if rng.random() < 0.8 else rng.uniform(0.0006, 0.0013)
        nrm = Vector((math.cos(a), math.sin(a), 0))
        tan = Vector((0, 0, 1)).cross(nrm)
        buf.add(Vector((gx, gy, z)) + nrm * (ro(z) + r_ * 0.15), (tan, Vector((0, 0, 1)), nrm),
                (r_, r_ * 1.2, r_ * 0.45))
    buf.build(f"SM_PintDrops{gi_}", DROPM)

# bubble look: clear glass beads. EEVEE Legacy refracts one layer, so the bubbles stay opaque under the
# refracting beer, but they are shaded like clear glass: they carry the beer's colour through their centre,
# IOR 1.33 / roughness 0 specular + coat for the sharp studio catch-lights, and a bright Fresnel rim.
bmat = bpy.data.materials.get("MAT_CarbonationBubble")
if bmat:
    nt = bmat.node_tree
    for n_ in list(nt.nodes):
        nt.nodes.remove(n_)
    pb_ = nt.nodes.new("ShaderNodeBsdfPrincipled")
    pb_.inputs["Base Color"].default_value = (0.50, 0.22, 0.03, 1)   # core: the beer seen through the bubble
    pb_.inputs["Roughness"].default_value = 0.0
    pb_.inputs["IOR"].default_value = 1.33
    pb_.inputs["Specular IOR Level"].default_value = 1.0
    pb_.inputs["Coat Weight"].default_value = 1.0
    pb_.inputs["Coat Roughness"].default_value = 0.0
    lw_ = nt.nodes.new("ShaderNodeLayerWeight")
    lw_.inputs["Blend"].default_value = 0.45
    rim = nt.nodes.new("ShaderNodeMath")
    rim.operation = "POWER"
    rim.inputs[1].default_value = 2.0
    nt.links.new(lw_.outputs["Fresnel"], rim.inputs[0])
    sc_ = nt.nodes.new("ShaderNodeMath")
    sc_.operation = "MULTIPLY"
    sc_.inputs[1].default_value = 1.6
    nt.links.new(rim.outputs[0], sc_.inputs[0])
    pb_.inputs["Emission Color"].default_value = (1.0, 0.95, 0.82, 1)
    nt.links.new(sc_.outputs[0], pb_.inputs["Emission Strength"])
    out_ = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(pb_.outputs[0], out_.inputs["Surface"])
ng = bpy.data.node_groups.get("GN_Carbonation")
if ng:
    for n in ng.nodes:
        if n.bl_idname == "GeometryNodeMeshIcoSphere":
            n.inputs["Subdivisions"].default_value = 1        # tiny beads: 80 tris is plenty, keeps EEVEE fast

# ---------------------------------------------------------------- wet floor + puddles
bpy.data.objects["SM_Cyc"].location.z = -0.001          # no coplanar faces with the glass and can bottoms
for _v in bpy.data.objects["SM_Cyc"].data.vertices:        # 85 mm camera sits further back: run the floor under it
    if _v.co.y < -0.59:
        _v.co.y = -3.0
pbs = bpy.data.materials["MAT_Cyc"].node_tree.nodes["Principled BSDF"]
pbs.inputs["Base Color"].default_value = (0.0103, 0.0103, 0.0103, 1)     # #1A1A1A charcoal
pbs.inputs["Roughness"].default_value = 0.20
pbs.inputs["Specular IOR Level"].default_value = 0.22
_cn = bpy.data.materials["MAT_Cyc"].node_tree
_geo = _cn.nodes.new("ShaderNodeNewGeometry")
_sy = _cn.nodes.new("ShaderNodeSeparateXYZ")
_cn.links.new(_geo.outputs["Position"], _sy.inputs["Vector"])
for _sock, lo, hi in (("Roughness", 0.55, 0.20), ("Specular IOR Level", 0.0, 0.22)):
    _mr = _cn.nodes.new("ShaderNodeMapRange")
    _mr.inputs["From Min"].default_value = -0.45                # foreground
    _mr.inputs["From Max"].default_value = -0.16                # the wet zone around the lineup
    _mr.inputs["To Min"].default_value = lo
    _mr.inputs["To Max"].default_value = hi
    _cn.links.new(_sy.outputs["Y"], _mr.inputs["Value"])
    _cn.links.new(_mr.outputs["Result"], pbs.inputs[_sock])
pud = MeshBuf()
for k in range(320):
    x = rng.uniform(-0.45, 0.45)
    y = rng.uniform(-0.16, 0.14)
    rr = rng.uniform(0.002, 0.016) if rng.random() < 0.85 else rng.uniform(0.02, 0.045)
    a = rng.uniform(0, math.pi)
    ax = Vector((math.cos(a), math.sin(a), 0))
    pud.add(Vector((x, y, 0.0)), (ax, Vector((0, 0, 1)).cross(ax), Vector((0, 0, 1))),
            (rr, rr * rng.uniform(0.5, 0.9), min(0.0016, rr * 0.12)), hi=rr > 0.01)
for _wm in (MAT_DROP, MAT_SPLASH):
    _wm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.01
    _wm.node_tree.nodes["Principled BSDF"].inputs["IOR"].default_value = 1.333
pud.build("SM_Puddles", MAT_DROP)

# ---------------------------------------------------------------- splashes: side sheets + crowns behind + spray
# Each jet is a dense chain of spheres (centre + radius). Geometry Nodes fuses the whole cloud into ONE solid,
# watertight water mesh (Points to Volume -> Volume to Mesh -> smooth), so neighbouring jets merge into thick
# connected sheets and crowns that split into fingers and beads at their tips, like a real liquid surface.
SPL_P, SPL_R = [], []
beads = MeshBuf()
g = Vector((0, 0, -9.81))


def tendril(base, vel, r0, t1, n=150):
    wob = rng.uniform(0, 6.28)
    for k in range(n + 1):
        t = t1 * k / n
        f = k / n
        r = r0 * (1.0 - 0.8 * f ** 0.8) * (1 + 0.3 * f * math.sin(28 * f + wob))
        SPL_P.append(base + vel * t + 0.5 * g * t * t)
        SPL_R.append(max(r, 0.0007))
    for k in range(rng.randint(2, 6)):           # tip break-up into beads (part of the same fused mesh)
        tt = t1 + 0.006 * (k + 1) + rng.uniform(0, 0.005)
        SPL_P.append(base + vel * tt + 0.5 * g * tt * tt + Vector((rng.gauss(0, 0.003), 0, rng.gauss(0, 0.003))))
        SPL_R.append(r0 * rng.uniform(0.18, 0.36))


def fuse_splash(name, lo=0, hi=None, mat=None, voxel=0.0007, radius_scale=1.8):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in SPL_P[lo:hi]], [], [])
    att = me.attributes.new("radius", "FLOAT", "POINT")
    att.data.foreach_set("value", [r * radius_scale for r in SPL_R[lo:hi]])   # fatter droplets fuse into ribbons
    ob = bpy.data.objects.new(name, me)
    COL_FX.objects.link(ob)
    ng_ = bpy.data.node_groups.new("GN_FuseLiquid", "GeometryNodeTree")
    ng_.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng_.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    N_, L_ = ng_.nodes, ng_.links
    gin, gout = N_.new("NodeGroupInput"), N_.new("NodeGroupOutput")
    rad = N_.new("GeometryNodeInputNamedAttribute")
    rad.data_type = "FLOAT"
    rad.inputs["Name"].default_value = "radius"
    p2v = N_.new("GeometryNodePointsToVolume")
    p2v.resolution_mode = "VOXEL_SIZE"
    p2v.inputs["Voxel Size"].default_value = voxel
    p2v.inputs["Density"].default_value = 1.0
    L_.new(gin.outputs[0], p2v.inputs["Points"])
    L_.new(rad.outputs["Attribute"], p2v.inputs["Radius"])
    v2m = N_.new("GeometryNodeVolumeToMesh")
    v2m.inputs["Threshold"].default_value = 0.3
    v2m.inputs["Adaptivity"].default_value = 0.0
    L_.new(p2v.outputs[0], v2m.inputs["Volume"])
    sm = N_.new("GeometryNodeSetShadeSmooth")
    L_.new(v2m.outputs[0], sm.inputs["Geometry"])
    sm_ = N_.new("GeometryNodeSetMaterial")
    sm_.inputs["Material"].default_value = mat or SPLASH_CLEAR
    L_.new(sm.outputs[0], sm_.inputs["Geometry"])
    L_.new(sm_.outputs[0], gout.inputs[0])
    ob.modifiers.new("FuseLiquid", "NODES").node_group = ng_
    smo = ob.modifiers.new("Smooth", "SMOOTH")                         # remove voxel jaggies
    smo.factor = 0.5
    smo.iterations = 4
    return ob


# big side sheets sweeping up and outward from the floor at the front corners (frame the lineup)
for side in (-1, 1):
    for k in range(44):
        u = k / 43
        bx = side * (0.30 + 0.16 * u + rng.uniform(-0.01, 0.01))
        base = Vector((bx, -0.10 + 0.12 * u + rng.uniform(-0.01, 0.01), 0.0))
        vel = Vector((side * (0.30 + 0.45 * u + rng.uniform(-0.03, 0.03)), -0.06 + rng.uniform(-0.02, 0.02),
                      (1.25 + 0.30 * math.sin(u * 7.0)) * (1 - 0.35 * u) + rng.uniform(-0.04, 0.04)))
        tendril(base, vel, rng.uniform(0.005, 0.010), rng.uniform(0.11, 0.17))
N_SIDE = len(SPL_P)          # side sheets end here; crowns follow
# crowns erupting behind the lineup between the glasses
for cx in (-0.20, 0.20):
    for k in range(26):
        u = (k + rng.uniform(-0.3, 0.3)) / 25 * 2 - 1
        base = Vector((cx + u * 0.05, 0.19 + rng.uniform(-0.01, 0.01), 0.0))
        vel = Vector((u * (0.78 + rng.uniform(-0.04, 0.04)), -0.07 + rng.uniform(-0.015, 0.015),
                      (2.0 + 0.18 * math.sin(u * 9.0)) * (1 - 0.2 * abs(u)) + rng.uniform(-0.05, 0.05)))
        tendril(base, vel, rng.uniform(0.0055, 0.009), rng.uniform(0.16, 0.21))
# airborne droplets everywhere above and around
for k in range(220):
    side = rng.choice((-1, 1))
    if rng.random() < 0.5:
        p = Vector((side * 0.20 + rng.gauss(0, 0.07), rng.uniform(0.08, 0.22), rng.uniform(0.17, 0.33)))
    else:
        p = Vector((side * rng.uniform(0.30, 0.55), rng.uniform(-0.16, 0.08), rng.uniform(0.01, 0.24)))
    rr = rng.uniform(0.0006, 0.0028)
    beads.add(p, I3, (rr, rr, rr * 1.1), hi=rr > 0.0013)
# fine mist sparkling over the hero glass
for k in range(140):
    p = Vector((rng.gauss(0, 0.035), rng.uniform(-0.06, 0.0), rng.uniform(0.18, 0.24)))
    rr = rng.uniform(0.0003, 0.0007)
    beads.add(p, I3, (rr, rr, rr))
beads.build("SM_SprayF", MAT_SPLASH)
# crowns sit mid-frame: real screen-space refraction reads as glassy water there.
# side sheets run off the frame edge, where refraction has no pixels: clear-water shell for them.
fuse_splash("SM_SplashSides", 0, N_SIDE, SPLASH_CLEAR)
fuse_splash("SM_SplashCrowns", N_SIDE, None, MAT_SPLASH)
print("splash points", len(SPL_P))

# ---------------------------------------------------------------- studio: dark charcoal wall, visible softboxes
bg_ = bpy.data.objects["SM_BackGlow"]
bg_.location = (0.0, 0.42, 0.20)
bg_.scale = (2.6, 1, 1.1)
_bgm = bpy.data.materials["MAT_BackGlow"].node_tree
for n in _bgm.nodes:
    if n.type == "VALTORGB":
        n.color_ramp.elements[1].color = (0.55, 0.60, 0.68, 1)
    if n.type == "EMISSION":
        n.inputs["Strength"].default_value = 0.22


def softbox(name, loc, w, h, tilt_to):
    """a real softbox in shot: white diffuser with soft falloff, black frame, plus its light"""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-.5, -.5, 0), (.5, -.5, 0), (.5, .5, 0), (-.5, .5, 0)], [], [(0, 1, 2, 3)])
    ob = bpy.data.objects.new(name, me)
    COL_STUDIO.objects.link(ob)
    ob.location = loc
    ob.scale = (w, h, 1)
    ob.rotation_euler = (Vector(tilt_to) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    m = bpy.data.materials.new("MAT_" + name)
    m.use_nodes = True
    nt = m.node_tree
    for n_ in list(nt.nodes):
        nt.nodes.remove(n_)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sx = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sx.inputs["Vector"])
    edge = []
    for ax in ("X", "Y"):
        pp = nt.nodes.new("ShaderNodeMath")
        pp.operation = "PINGPONG"
        pp.inputs[1].default_value = 0.5
        nt.links.new(sx.outputs[ax], pp.inputs[0])
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.interpolation_type = "SMOOTHSTEP"
        mr.inputs["From Min"].default_value = 0.035
        mr.inputs["From Max"].default_value = 0.20
        nt.links.new(pp.outputs[0], mr.inputs["Value"])
        edge.append(mr)
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    nt.links.new(edge[0].outputs[0], mul.inputs[0])
    nt.links.new(edge[1].outputs[0], mul.inputs[1])
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (1.0, 0.99, 0.97, 1)
    s = nt.nodes.new("ShaderNodeMath")
    s.operation = "MULTIPLY"
    s.inputs[1].default_value = 3.5
    nt.links.new(mul.outputs[0], s.inputs[0])
    nt.links.new(s.outputs[0], e.inputs["Strength"])
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(e.outputs[0], o.inputs["Surface"])
    m.shadow_method = "NONE"
    me.materials.append(m)
    lt = area(name.replace("SM_", "LGT_"), loc, w * 0.8, 26.0, (1.0, 0.98, 0.95), target=tilt_to, size_y=h * 0.8)
    lt.data.specular_factor = 0.0      # lights the set; the visible panel itself supplies the reflections
    return ob


softbox("SM_BoxUL", (-0.56, 0.30, 0.42), 0.34, 0.30, (-0.10, 0.0, 0.10))
softbox("SM_BoxUR", (0.56, 0.30, 0.42), 0.34, 0.30, (0.10, 0.0, 0.10))
for n in ("SM_Softbox_BoxUL", "SM_Softbox_BoxUR"):     # area() adds reflection cards: the real boxes cover it
    if n in bpy.data.objects:
        bpy.data.objects[n].hide_render = True
for n, sx in (("LGT_RimL", -1), ("LGT_RimR", 1)):
    rl = bpy.data.objects[n]
    rl.data.energy = 40
    rl.data.specular_factor = 0.0                   # the wet floor mirrored them into the lower frame; panels give sparkle
    rl.location = (sx * 0.40, 0.42, 0.60)
    rl.rotation_euler = (Vector((sx * 0.05, 0.0, 0.10)) - rl.location).to_track_quat("-Z", "Y").to_euler()
bpy.data.objects["LGT_Wall"].data.specular_factor = 0.0
_bk = area("LGT_Back", (0.0, 0.48, 0.42), 0.60, 34.0, (1.0, 0.93, 0.80), target=(0.0, 0.05, 0.12), size_y=0.14)
_bk.data.specular_factor = 0.5                     # backlights the golden beer and the water; floor stays dark
if "SM_Softbox_Back" in bpy.data.objects:
    bpy.data.objects["SM_Softbox_Back"].hide_render = True
for n in ("LGT_RimL", "LGT_RimR", "SM_Softbox_RimL", "SM_Softbox_RimR"):   # wet-floor glare source
    if n in bpy.data.objects:
        bpy.data.objects[n].hide_render = True
bpy.data.objects["LGT_Key"].data.energy *= 1.3

# ---------------------------------------------------------------- camera: low, wide hero framing
cam = bpy.data.objects["CAM_Main"]
cd = cam.data
cd.lens = 85
cam.location = (0.0, -CAM_D, 0.12)
tgt = Vector((0.0, 0.04, 0.140))
cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
cd.dof.use_dof = True
cd.dof.focus_distance = (Vector((0, -0.04, 0.09)) - cam.location).length
cd.dof.aperture_fstop = 5.6
if os.environ.get("RB_CLOSE"):
    cd.lens = 50
    cam.location = (0.02, -0.32, 0.10)
    cam.rotation_euler = (Vector((0, -0.04, 0.085)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cd.dof.focus_distance = 0.24

for n in ("SM_Softbox_Key", "SM_Softbox_Front"):          # low cards: the wet floor mirrors them into the lens
    if n in bpy.data.objects:
        bpy.data.objects[n].hide_render = True
# debug: count the carbonation bubbles actually generated
_dg = bpy.context.evaluated_depsgraph_get()
sc.frame_set(30)
_n = sum(1 for i in _dg.object_instances if i.is_instance and i.parent and i.parent.original.name.startswith("SM_Beer"))
print("bubbles", _n)
if os.environ.get("RB_DEBUG_ONLY"):
    from collections import defaultdict
    st = defaultdict(list)
    for i in _dg.object_instances:
        if i.is_instance and i.parent and i.parent.original.name.startswith("SM_Beer"):
            st[i.parent.original.name].append((i.matrix_world.translation.copy(), i.matrix_world.to_scale()[0],
                                               i.object.original.name if i.object else None))
    for k, v in sorted(st.items()):
        xs = [p.x for p, _, _ in v]; ys = [p.y for p, _, _ in v]; zs_ = [p.z for p, _, _ in v]; rs = [r for _, r, _ in v]
        print(k, len(v), "x %.3f..%.3f y %.3f..%.3f z %.3f..%.3f r %.4f..%.4f" % (min(xs), max(xs), min(ys), max(ys),
              min(zs_), max(zs_), min(rs), max(rs)), "inst", v[0][2])
    ev = bpy.data.objects["SM_Beer2"].evaluated_get(_dg)
    print("beer2 mats", [m.name for m in ev.data.materials], "polys", len(ev.data.polygons))
    raise SystemExit(0)
# softbox reflection cards from blender_cans that the camera would see directly
from bpy_extras.object_utils import world_to_camera_view
for ob in [o for o in bpy.data.objects if o.name.startswith("SM_Softbox_")]:
    for c in [ob.matrix_world @ Vector((x, y, 0)) for x in (-0.5, 0, 0.5) for y in (-0.5, 0, 0.5)]:
        v = world_to_camera_view(sc, cam, c)
        if v.z > 0 and -0.1 < v.x < 1.1 and -0.1 < v.y < 1.1:
            ob.hide_render = True

cube.location = (0, 0, 0.09)
cube.data.influence_distance = 0.8
grid.scale = (0.5, 0.25, 0.12)
sc.render.resolution_x, sc.render.resolution_y = RX, RY
sc.render.resolution_percentage = 100
sc.eevee.taa_render_samples = SMP
sc.eevee.use_motion_blur = False
sc.render.image_settings.color_depth = "8"
# single clean frame: square pixels, no stereoscopy/multiview, no compositor splitting the image
sc.render.pixel_aspect_x = sc.render.pixel_aspect_y = 1.0
sc.render.use_multiview = False
sc.render.use_compositing = False
sc.use_nodes = False
print("frame", sc.render.resolution_x, sc.render.resolution_y, "aspect", sc.render.pixel_aspect_x,
      sc.render.pixel_aspect_y, "multiview", sc.render.use_multiview, "compositor nodes", sc.use_nodes)
sc.eevee.use_overscan = True
sc.eevee.overscan_size = 0.05
sc.render.use_border = False
sc.view_settings.view_transform = "AgX"
for _look in ("AgX - Medium High Contrast", "Medium High Contrast"):
    try:
        sc.view_settings.look = _look
        break
    except TypeError:
        pass
sc.view_settings.exposure = -0.5
sc.eevee.ssr_quality = 1.0                                       # Legacy equivalent of raytracing accuracy 1.0
print("color", sc.view_settings.view_transform, sc.view_settings.look, sc.view_settings.exposure)
sc.render.filepath = OUT_S
sc.frame_set(30)
for n in filter(None, os.environ.get("RB_HIDE", "").split(",")):   # diagnostics: hide objects by name prefix
    for o in bpy.data.objects:
        if o.name.startswith(n):
            o.hide_render = True
if bpy.app.background:
    import time
    t0 = time.time()
    if not os.environ.get("RB_NOBAKE"):
        bpy.ops.scene.light_cache_bake()
    print("baked", round(time.time() - t0, 1))
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    print("rendered", OUT_S, round(time.time() - t0, 1))
