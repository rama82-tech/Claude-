"""Build the furnished, lit, tour-ready house in Blender.

    blender -b -P build_house.py -- --plan plan.json --assets assets --out home_tour.blend

1. builds the shell from plan.json with build_floorplan.py (walls, openings, floors, ceilings)
2. adds the stair, roof + head room, kitchen, baths, wardrobes and all furniture
3. dresses it in three styles (Modern / Scandinavian / Warm Luxury) from Poly Haven models,
   textures and HDRIs, switchable at any time
4. lights it (sun + four Poly Haven skies + lamps / downlights driven by a time of day)
5. adds cameras, the guided-tour camera with room labels, and the Home Tour sidebar UI
All plan coordinates below are feet: x from the outer west face (drawing left), t from the
outer north face (drawing top) downwards, as the dimension strings are read on the sheet.
"""
import bpy, bmesh, json, math, os, sys
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
opt = {"plan": os.path.join(HERE, "..", "plan.json"), "assets": os.path.join(HERE, "..", "assets"),
       "out": os.path.join(HERE, "..", "blender", "home_tour.blend")}
for i in range(0, len(args) - 1, 2):
    opt[args[i].lstrip("-")] = args[i + 1]
opt = {k: os.path.abspath(v) for k, v in opt.items()}
A = opt["assets"]

# ---------------------------------------------------------------- shell ---
bpy.ops.wm.read_factory_settings(use_empty=True)
G = {"__name__": "fp_builder"}
exec(open(os.path.join(HERE, "build_floorplan.py")).read(), G)
PLAN = json.load(open(opt["plan"]))
INFO = G["build"](PLAN, labels=False)
CORE = {"__name__": "home_tour_core"}
exec(open(os.path.join(HERE, "home_core.py")).read(), CORE)

FT = 0.3048
D = 39.625
H = 10.0
sc = bpy.context.scene
ROOT = bpy.data.collections["Floorplan"]


def W(x, t, z=0.0):
    return Vector((x * FT, (D - t) * FT, z * FT))


FACE = {"S": 0, "N": 180, "E": 90, "W": -90}   # model front (-Y) turned to face this way


def coll(name, parent=None, hide=False):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in [x.name for x in (parent or sc.collection).children]:
        (parent or sc.collection).children.link(c)
    c.hide_render = c.hide_viewport = hide
    return c


C_FURN = coll("Furnishing")
C_COMMON = coll("Common", C_FURN)
C_STYLE = {s: coll(f"Style_{s}", C_FURN) for s in CORE["STYLES"]}
C_FIX = coll("CeilingFixtures", C_FURN)
C_LIGHT = coll("Lights", C_FURN)
C_ROOF = coll("Roof")
C_TOUR = coll("Tour")
C_LIB = coll("PH_Library", hide=True)

# ------------------------------------------------------------ materials ---
TEX_MM = {"large_grey_tiles": 3000, "marble_tiles": 2000, "laminate_floor_02": 1700, "white_plaster_02": 1000,
          "wool_boucle": 350, "black_oak_veneer": 1000, "marble_01": 1500, "plank_flooring_04": 2000,
          "white_rough_plaster": 1000, "rough_linen": 271, "oak_veneer_01": 1830, "terrazzo_tiles": 2000,
          "herringbone_parquet": 3400, "beige_wall_001": 3000, "velour_velvet": 280, "brown_leather": 400,
          "european_walnut_veneer_04": 1000, "granite_tile_04": 2000, "granite_tile": 2300,
          "anti_skid_tiles": 1800, "patio_tiles": 2150, "herringbone_pavement_02": 2480,
          "poly_wool_herringbone": 272, "caban": 273, "curly_teddy_natural": 333, "bi_stretch": 264,
          "white_oak_veneer": 500, "square_tiles_02": 2400, "long_white_tiles": 1270, "cotton_jersey": 264,
          "plastered_wall_04": 3200, "painted_plaster_wall": 2000, "sandstone_blocks_08": 3000,
          "exterior_wall_cladding_02": 1990}
TEX_MEAN = {"plastered_wall_04": 0.54, "painted_plaster_wall": 0.645, "sandstone_blocks_08": 0.58}


def _img(path, color=True):
    im = bpy.data.images.load(path, check_existing=True)
    if not color:
        im.colorspace_settings.name = "Non-Color"
    return im


def pbr(name, tex, tint=None, rough=1.0, box=False, scale=1.0, coat=0.0, sheen=0.0, normal=1.0, hue_sat=None):
    """Poly Haven texture set, mapped at its real-world size in object space (metres)."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    size = TEX_MM.get(tex, 1000) / 1000.0 * scale
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / size,) * 3
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    d = os.path.join(A, "textures", tex)

    def tx(kind, color=True):
        p = os.path.join(d, f"{tex}_{kind}_1k.jpg")
        if not os.path.exists(p):
            return None
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = _img(p, color)
        if box:
            n.projection = "BOX"
            n.projection_blend = 0.25
        nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
        return n

    dif = tx("diff")
    col = dif.outputs["Color"] if dif else None
    if col is not None and hue_sat:
        hs = nt.nodes.new("ShaderNodeHueSaturation")
        hs.inputs["Hue"].default_value, hs.inputs["Saturation"].default_value, hs.inputs["Value"].default_value = hue_sat
        nt.links.new(col, hs.inputs["Color"])
        col = hs.outputs["Color"]
    if col is not None and tint:
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[7].default_value = (*tint, 1)
        nt.links.new(col, mix.inputs[6])
        col = mix.outputs[2]
    if col is not None:
        nt.links.new(col, b.inputs["Base Color"])
    r = tx("rough", False)
    if r:
        mm = nt.nodes.new("ShaderNodeMath")
        mm.operation = "MULTIPLY"
        mm.inputs[1].default_value = rough
        nt.links.new(r.outputs["Color"], mm.inputs[0])
        nt.links.new(mm.outputs[0], b.inputs["Roughness"])
    nrm = tx("nor_gl", False)
    if nrm:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal
        nt.links.new(nrm.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if coat:
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = 0.05
    if sheen:
        b.inputs["Sheen Weight"].default_value = sheen
    m.diffuse_color = (*(tint or (0.7, 0.7, 0.7)), 1)
    return m


def paint(name, rgb, rough=0.5, metal=0.0, coat=0.0, trans=0.0, sheen=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Transmission Weight"].default_value = trans
    b.inputs["Sheen Weight"].default_value = sheen
    m.diffuse_color = (*rgb, 1)
    return m


def glow(name, rgb, strength, base=None, temp_shade=False):
    """Emissive material whose 'Glow' strength follows the time of day (0 by day)."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    out = nt.nodes["Material Output"]
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*(base or (0.9, 0.88, 0.84)), 1)
    b.inputs["Roughness"].default_value = 0.6
    if temp_shade:
        b.inputs["Subsurface Weight"].default_value = 0.3
    em = nt.nodes.new("ShaderNodeEmission")
    em.name = "Glow"
    em.inputs[0].default_value = (*rgb, 1)
    em.inputs[1].default_value = strength
    add = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(b.outputs[0], add.inputs[0])
    nt.links.new(em.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], out.inputs["Surface"])
    m["glow"] = strength
    return m


def art(name, palette, seed):
    """Mid-century style abstract print (arches, sun disc, bands) drawn into an image with numpy."""
    import numpy as np
    m = bpy.data.materials.get(name)
    if m:
        return m
    rng = np.random.default_rng(int(seed * 10))
    Wd, Ht = 768, 480
    yy, xx = np.mgrid[0:Ht, 0:Wd].astype(np.float32)
    img = np.ones((Ht, Wd, 3), np.float32) * np.array(palette[0])
    def put(mask, col):
        img[mask] = np.array(col)
    cx = Wd * (0.3 + 0.4 * rng.random())
    put((xx - cx) ** 2 + (yy - Ht * 0.62) ** 2 < (Ht * 0.28) ** 2, palette[2])            # sun disc
    ax = Wd * (0.15 + 0.2 * rng.random())
    for k, rr in enumerate((0.42, 0.3, 0.18)):                                             # arches
        put(((xx - ax) ** 2 + (yy - 0) ** 2 < (Ht * rr) ** 2) & (yy < Ht * 0.5), palette[1 + (k % 3)])
    bx = Wd * (0.62 + 0.15 * rng.random())
    put((np.abs(xx - bx) < Wd * 0.06) & (yy < Ht * 0.75), palette[3])                       # band
    put((yy < Ht * 0.06), palette[1])
    img *= (0.96 + 0.04 * rng.random((Ht, Wd, 1))).astype(np.float32)                       # paper grain
    im = bpy.data.images.new(name + "_print", Wd, Ht)
    rgba = np.concatenate([img ** 2.2, np.ones((Ht, Wd, 1), np.float32)], -1)
    im.pixels.foreach_set(rgba.astype(np.float32).ravel())
    im.pack()
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    tx_ = nt.nodes.new("ShaderNodeTexImage")
    tx_.image = im
    tx_.extension = "EXTEND"
    nt.links.new(tc.outputs["Generated"], tx_.inputs["Vector"])
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    com = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs[0], com.inputs[0])
    nt.links.new(sep.outputs[2], com.inputs[1])      # canvas boxes stand upright: use x and z
    nt.links.new(com.outputs[0], tx_.inputs["Vector"])
    nt.links.new(tx_.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.8
    return m


def plaster(name, rgb, tex, strength=0.35):
    """Painted plaster: a flat paint colour with the Poly Haven texture's relief only."""
    m = paint(name, rgb, 0.88)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / (TEX_MM.get(tex, 1000) / 1000.0),) * 3
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = _img(os.path.join(A, "textures", tex, f"{tex}_nor_gl_1k.jpg"), False)
    n.projection = "BOX"
    n.projection_blend = 0.25
    nt.links.new(mp.outputs["Vector"], n.inputs["Vector"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = strength
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], nt.nodes["Principled BSDF"].inputs["Normal"])
    return m


def wall_finish(name, rgb, tex, vary=0.55, bump=0.5, rough=(0.55, 0.85), base=None, base_h=0.1,
                base_rough=0.35, base_tex=None):
    """Real wall surface from a Poly Haven scan: the scan's trowel marks, patches and roughness
    show through a paint colour (vary = how much), and a band at the foot of the wall
    (skirting inside, stone plinth outside) up to base_h metres in world height."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    N = nt.nodes.new
    L = nt.links.new
    b = nt.nodes["Principled BSDF"]
    tc, mp = N("ShaderNodeTexCoord"), N("ShaderNodeMapping")
    L(tc.outputs["Object"], mp.inputs["Vector"])

    def tx(t, kind, color, scale_m):
        n = N("ShaderNodeTexImage")
        n.image = _img(os.path.join(A, "textures", t, f"{t}_{kind}_1k.jpg"), color)
        n.projection, n.projection_blend = "BOX", 0.2
        mm = N("ShaderNodeMapping")
        mm.inputs["Scale"].default_value = (1 / scale_m,) * 3
        L(tc.outputs["Object"], mm.inputs["Vector"])
        L(mm.outputs["Vector"], n.inputs["Vector"])
        return n

    size = TEX_MM[tex] / 1000.0
    dif = tx(tex, "diff", True, size)
    norm = N("ShaderNodeVectorMath")             # the scan's tone variation around 1.0
    norm.operation = "SCALE"
    norm.inputs["Scale"].default_value = 1.0 / TEX_MEAN[tex]
    L(dif.outputs["Color"], norm.inputs[0])
    mix = N("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = vary
    mix.inputs[6].default_value = (*rgb, 1)
    L(norm.outputs[0], mix.inputs[7])
    wall_col = mix.outputs[2]
    rg = tx(tex, "rough", False, size)
    mr = N("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = rough
    L(rg.outputs["Color"], mr.inputs["Value"])
    wall_rough = mr.outputs["Result"]
    nr = tx(tex, "nor_gl", False, size)
    nm = N("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = bump
    L(nr.outputs["Color"], nm.inputs["Color"])
    wall_nrm = nm.outputs["Normal"]
    if base is None:
        L(wall_col, b.inputs["Base Color"])
        L(wall_rough, b.inputs["Roughness"])
        L(wall_nrm, b.inputs["Normal"])
        return m
    # band at the foot of the wall, by world height
    geo = N("ShaderNodeNewGeometry")
    sep = N("ShaderNodeSeparateXYZ")
    L(geo.outputs["Position"], sep.inputs[0])
    lt = N("ShaderNodeMath")
    lt.operation = "LESS_THAN"
    lt.inputs[1].default_value = base_h
    L(sep.outputs[2], lt.inputs[0])
    if base_tex:
        bs = TEX_MM[base_tex] / 1000.0
        bd = tx(base_tex, "diff", True, bs)
        bcol = bd.outputs["Color"]
        if base != (1, 1, 1):
            bm_ = N("ShaderNodeMix")
            bm_.data_type, bm_.blend_type = "RGBA", "MULTIPLY"
            bm_.inputs["Factor"].default_value = 1.0
            bm_.inputs[7].default_value = (*base, 1)
            L(bcol, bm_.inputs[6])
            bcol = bm_.outputs[2]
        br = tx(base_tex, "rough", False, bs).outputs["Color"]
        bnm = N("ShaderNodeNormalMap")
        bnm.inputs["Strength"].default_value = 1.0
        L(tx(base_tex, "nor_gl", False, bs).outputs["Color"], bnm.inputs["Color"])
        bnrm = bnm.outputs["Normal"]
    else:
        bcol, br, bnrm = None, None, wall_nrm
    for kind, wv, bv in (("RGBA", wall_col, bcol), ("FLOAT", wall_rough, br)):
        mx = N("ShaderNodeMix")
        mx.data_type = kind
        L(lt.outputs[0], mx.inputs["Factor"])
        ia, ib = (6, 7) if kind == "RGBA" else (2, 3)
        L(wv, mx.inputs[ia])
        if bv is None:
            mx.inputs[ib].default_value = (*base, 1) if kind == "RGBA" else base_rough
        else:
            L(bv, mx.inputs[ib])
        L(mx.outputs[2 if kind == "RGBA" else 0], b.inputs["Base Color" if kind == "RGBA" else "Roughness"])
    vm = N("ShaderNodeMix")
    vm.data_type = "VECTOR"
    L(lt.outputs[0], vm.inputs["Factor"])
    L(wall_nrm, vm.inputs[4])
    L(bnrm, vm.inputs[5])
    L(vm.outputs[1], b.inputs["Normal"])
    return m


# material per style slot ------------------------------------------------
S = {}


def slot(name, modern, scandi, lux):
    S[name] = {"modern": modern, "scandinavian": scandi, "luxury": lux}
    for st, mat in S[name].items():
        mat.name = f"{name}__{st}"
        mat.use_fake_user = True


def porcelain(name, rgb, rgb2, w_ft, h_ft, rough=0.14):
    m = G["mat_pattern"](name, rgb, rgb2, tuple(c * 0.8 for c in rgb), w_ft, h_ft, 0.5, 0.008, rough, noise=0.06)
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Coat Weight"].default_value = 0.35
    b.inputs["Coat Roughness"].default_value = 0.06
    return m


slot("floor_living", porcelain("t1", (0.74, 0.73, 0.71), (0.71, 0.7, 0.68), 4.0, 2.0), pbr("t2", "plank_flooring_04", rough=0.8, hue_sat=(0.5, 0.7, 1.8)),
     pbr("t3", "marble_tiles", rough=0.25, coat=0.5, tint=(1.0, 0.95, 0.88)))
slot("floor_bed", pbr("t4", "laminate_floor_02", rough=0.7), pbr("t5", "plank_flooring_04", rough=0.8, hue_sat=(0.5, 0.7, 1.8)),
     pbr("t6", "herringbone_parquet", rough=0.6, coat=0.25))
slot("floor_kitchen", porcelain("t7", (0.62, 0.62, 0.61), (0.6, 0.6, 0.59), 2.0, 2.0, 0.2), pbr("t8", "terrazzo_tiles", rough=0.6),
     pbr("t9", "marble_tiles", rough=0.3, coat=0.3))
slot("floor_bath", pbr("t10", "anti_skid_tiles", rough=0.9, tint=(0.75, 0.75, 0.75)),
     pbr("t11", "anti_skid_tiles", rough=0.9), pbr("t12", "anti_skid_tiles", rough=0.9, tint=(0.95, 0.85, 0.72)))
slot("wall", wall_finish("t13", (0.88, 0.875, 0.86), "plastered_wall_04", vary=0.8, bump=0.7, base=(0.06, 0.06, 0.065)),
     wall_finish("t14", (0.93, 0.91, 0.87), "plastered_wall_04", vary=0.7, bump=0.7, base=(0.93, 0.91, 0.87), base_rough=0.25),
     wall_finish("t15", (0.84, 0.76, 0.64), "plastered_wall_04", vary=0.85, bump=0.7, base=(0.3, 0.2, 0.12), base_rough=0.3))
# limewash feature wall behind the beds: the scan's full cloudy tone and trowel relief
slot("accent", wall_finish("t13a", (0.78, 0.7, 0.6), "plastered_wall_04", vary=1.0, bump=1.2, base=(0.06, 0.06, 0.065)),
     wall_finish("t14a", (0.62, 0.67, 0.58), "plastered_wall_04", vary=1.0, bump=1.2, base=(0.93, 0.91, 0.87), base_rough=0.25),
     wall_finish("t15a", (0.72, 0.55, 0.42), "plastered_wall_04", vary=1.0, bump=1.2, base=(0.3, 0.2, 0.12), base_rough=0.3))
slot("wood", pbr("t16", "black_oak_veneer", box=True, rough=0.8), pbr("t17", "oak_veneer_01", box=True, rough=0.9, scale=0.5),
     pbr("t18", "european_walnut_veneer_04", box=True, rough=0.5, coat=0.4))
slot("fabric", pbr("t19", "bi_stretch", box=True, tint=(0.42, 0.42, 0.42), hue_sat=(0.5, 0.0, 1.1), sheen=0.5),
     pbr("t20", "rough_linen", box=True, tint=(0.86, 0.8, 0.7), hue_sat=(0.5, 0.0, 1.1), sheen=0.4),
     pbr("t21", "velour_velvet", box=True, tint=(0.12, 0.3, 0.26), hue_sat=(0.5, 0.0, 1.1), sheen=1.0))
slot("fabric2", pbr("t22", "curly_teddy_natural", box=True, tint=(0.92, 0.91, 0.88), hue_sat=(0.5, 0.0, 1.1), sheen=0.6),
     pbr("t23", "rough_linen", box=True, tint=(0.86, 0.74, 0.58), hue_sat=(0.5, 0.0, 1.1), sheen=0.5),
     pbr("t24", "velour_velvet", box=True, tint=(0.75, 0.48, 0.18), hue_sat=(0.5, 0.0, 1.1), sheen=1.0))
slot("sheet", pbr("t25", "cotton_jersey", box=True, tint=(0.97, 0.97, 0.97), hue_sat=(0.5, 0.0, 1.1), sheen=0.3),
     pbr("t26", "rough_linen", box=True, tint=(0.98, 0.96, 0.92), hue_sat=(0.5, 0.0, 1.1), sheen=0.3),
     pbr("t27", "cotton_jersey", box=True, tint=(1.0, 0.95, 0.86), hue_sat=(0.5, 0.0, 1.1), sheen=0.5))
slot("duvet", pbr("t28", "cotton_jersey", box=True, tint=(0.55, 0.57, 0.6), hue_sat=(0.5, 0.0, 1.1), sheen=0.3),
     pbr("t29", "rough_linen", box=True, tint=(0.78, 0.8, 0.72), hue_sat=(0.5, 0.0, 1.1), sheen=0.3),
     pbr("t30", "velour_velvet", box=True, tint=(0.62, 0.42, 0.3), hue_sat=(0.5, 0.0, 1.1), sheen=0.8))
slot("stone", pbr("t31", "marble_01", box=True, rough=0.2, coat=0.6), pbr("t32", "terrazzo_tiles", box=True, rough=0.4, coat=0.3),
     pbr("t33", "marble_01", box=True, rough=0.15, coat=0.8, tint=(1.0, 0.96, 0.9)))
slot("cabinet", paint("t34", (0.08, 0.085, 0.09), 0.45), paint("t35", (0.47, 0.54, 0.46), 0.55),
     pbr("t36", "european_walnut_veneer_04", box=True, rough=0.5, coat=0.4))
slot("metal", paint("t37", (0.02, 0.02, 0.02), 0.35, 1.0), paint("t38", (0.75, 0.75, 0.73), 0.3, 1.0),
     paint("t39", (0.95, 0.72, 0.38), 0.2, 1.0))
slot("rug", pbr("t40", "poly_wool_herringbone", box=True, tint=(0.55, 0.55, 0.55), hue_sat=(0.5, 0.0, 1.1), sheen=0.8),
     pbr("t41", "curly_teddy_natural", box=True, tint=(1.0, 0.97, 0.92), hue_sat=(0.5, 0.0, 1.1), sheen=0.8),
     pbr("t42", "caban", box=True, tint=(0.85, 0.7, 0.55), hue_sat=(0.5, 0.0, 1.1), sheen=0.8))
slot("feature", pbr("t43", "granite_tile_04", box=True, rough=0.3, coat=0.4), pbr("t44", "oak_veneer_01", box=True, rough=0.8, scale=0.5),
     pbr("t45", "marble_01", box=True, rough=0.12, coat=0.8, scale=2.0, tint=(1.0, 0.95, 0.88)))
slot("tread", pbr("t46", "granite_tile_04", box=True, rough=0.35, coat=0.3), pbr("t47", "oak_veneer_01", box=True, rough=0.8, scale=0.5),
     pbr("t48", "marble_01", box=True, rough=0.2, coat=0.6))
slot("bathtile", pbr("t49", "long_white_tiles", box=True, rough=0.3), pbr("t50", "square_tiles_02", box=True, rough=0.4),
     pbr("t51", "marble_tiles", box=True, rough=0.2, coat=0.5))
slot("curtain", pbr("t52", "rough_linen", box=True, tint=(0.5, 0.5, 0.5), hue_sat=(0.5, 0.0, 1.1), sheen=0.4), pbr("t53", "rough_linen", box=True, tint=(0.97, 0.95, 0.9), hue_sat=(0.5, 0.0, 1.1), sheen=0.4),
     pbr("t54", "velour_velvet", box=True, tint=(0.85, 0.72, 0.55), hue_sat=(0.5, 0.0, 1.1), sheen=1.0))
slot("art", art("t55", [(0.93, 0.91, 0.87), (0.08, 0.08, 0.08), (0.78, 0.55, 0.22), (0.55, 0.55, 0.53)], 1.3),
     art("t56", [(0.95, 0.93, 0.88), (0.72, 0.62, 0.5), (0.62, 0.7, 0.6), (0.86, 0.8, 0.7)], 4.1),
     art("t57", [(0.93, 0.86, 0.74), (0.12, 0.3, 0.27), (0.78, 0.5, 0.2), (0.45, 0.2, 0.12)], 7.7))
slot("door", pbr("t58", "black_oak_veneer", box=True, rough=0.7), pbr("t59", "white_oak_veneer", box=True, rough=0.8),
     pbr("t60", "european_walnut_veneer_04", box=True, rough=0.4, coat=0.5))

M_WHITE = paint("Ceramic_White", (0.92, 0.92, 0.9), 0.08, coat=0.6)
M_STEEL = paint("Steel", (0.8, 0.8, 0.78), 0.25, 1.0)
M_BLACKGLASS = paint("BlackGlass", (0.01, 0.01, 0.012), 0.05, coat=1.0)
M_MIRROR = paint("Mirror", (0.95, 0.95, 0.95), 0.01, 1.0)
M_CONC = pbr("Concrete_Slab", "patio_tiles", rough=0.9, box=True)
M_PAVER = pbr("Paver", "herringbone_pavement_02", rough=0.9)
M_ROAD = paint("Asphalt", (0.07, 0.07, 0.075), 0.9)
M_GRASS = paint("Lawn", (0.16, 0.24, 0.09), 0.95)
M_EXT = wall_finish("ExteriorPlaster", (0.9, 0.86, 0.8), "painted_plaster_wall", vary=0.8, bump=0.8, rough=(0.75, 0.95))
M_EXTWALL = wall_finish("ExteriorPlaster_Plinth", (0.9, 0.86, 0.8), "painted_plaster_wall", vary=0.8, bump=0.8,
                        rough=(0.75, 0.95), base=(1.0, 0.95, 0.9), base_h=0.9, base_tex="sandstone_blocks_08")
M_WOODCHOP = pbr("Wood_Light", "oak_veneer_01", box=True, scale=0.5, rough=0.7)
M_PLATE = paint("Porcelain", (0.95, 0.95, 0.93), 0.1, coat=0.8)
M_CRYSTAL = paint("Crystal", (1, 1, 1), 0.0, trans=1.0)
M_GOLD = paint("Brass", (0.95, 0.7, 0.35), 0.2, 1.0)
M_MARIGOLD = paint("Marigold", (1.0, 0.42, 0.02), 0.7, sheen=0.5)
M_TV = paint("TVScreen", (0.005, 0.005, 0.006), 0.04, coat=1.0)
M_RATTAN = paint("Rattan", (0.55, 0.38, 0.2), 0.75, sheen=0.3)
GL_WARM = glow("Glow_Bulb", (1.0, 0.78, 0.5), 12.0, base=(1, 1, 1))
GL_SHADE = glow("Glow_Shade", (1.0, 0.72, 0.42), 3.0, base=(0.95, 0.9, 0.82), temp_shade=True)
GL_STRIP = glow("Glow_Strip", (1.0, 0.75, 0.45), 18.0, base=(0.9, 0.9, 0.9))
GL_DIYA = glow("Glow_Diya", (1.0, 0.55, 0.18), 30.0, base=(1, 0.8, 0.5))
GL_JAALI = glow("Glow_Jaali", (1.0, 0.7, 0.35), 6.0, base=(0.95, 0.85, 0.7))
GL_LABEL = None

# glass that lets sunlight through (shadow rays pass) but still reflects
g = bpy.data.materials["FP_Glass"]
g.node_tree.nodes.clear()
nt = g.node_tree
o = nt.nodes.new("ShaderNodeOutputMaterial")
lp = nt.nodes.new("ShaderNodeLightPath")
tr = nt.nodes.new("ShaderNodeBsdfTransparent")
tr.inputs[0].default_value = (0.96, 0.98, 0.98, 1)
gl = nt.nodes.new("ShaderNodeBsdfGlossy")
gl.inputs["Roughness"].default_value = 0.0
fr = nt.nodes.new("ShaderNodeLayerWeight")
fr.inputs["Blend"].default_value = 0.12
mx = nt.nodes.new("ShaderNodeMixShader")
mx2 = nt.nodes.new("ShaderNodeMixShader")
nt.links.new(fr.outputs["Fresnel"], mx.inputs[0])
nt.links.new(tr.outputs[0], mx.inputs[1])
nt.links.new(gl.outputs[0], mx.inputs[2])
nt.links.new(lp.outputs["Is Shadow Ray"], mx2.inputs[0])
nt.links.new(mx.outputs[0], mx2.inputs[1])
nt.links.new(tr.outputs[0], mx2.inputs[2])
nt.links.new(mx2.outputs[0], o.inputs["Surface"])
g.surface_render_method = "BLENDED"
M_GLASS = g


def styled(ob, *slots):
    """Make an object's material slots follow the style switch."""
    me = ob.data
    if me is None:
        return ob
    me.materials.clear()
    for s_ in slots:
        me.materials.append(S[s_]["modern"])
    ob["style_slots"] = ",".join(slots)
    return ob


# ------------------------------------------------------------- geometry ---
def _mesh_box(name, sx, sy, sz):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bm.to_mesh(me)
    bm.free()
    return me


def _finish(ob, mat, bevel, sub, c):
    c.objects.link(ob)
    if isinstance(mat, str):
        styled(ob, mat)
    elif mat is not None:
        ob.data.materials.append(mat)
    if bevel:
        md = ob.modifiers.new("bevel", "BEVEL")
        md.width = bevel * FT
        md.segments = 3 if bevel > 0.04 else 2
        md.limit_method = "NONE"
    if sub:
        ob.modifiers.new("sub", "SUBSURF").levels = sub
        ob.modifiers["sub"].render_levels = sub
    for p in ob.data.polygons:
        p.use_smooth = bool(bevel or sub)
    return ob


def wbox(name, x0, t0, x1, t1, z0, z1, mat, c=C_COMMON, bevel=0.0, sub=0):
    """Axis-aligned box in plan feet (x0..x1, t0..t1, z0..z1)."""
    sx, st = abs(x1 - x0), abs(t1 - t0)
    ob = bpy.data.objects.new(name, _mesh_box(name, sx * FT, st * FT, (z1 - z0) * FT))
    ob.location = W((x0 + x1) / 2, (t0 + t1) / 2, (z0 + z1) / 2)
    return _finish(ob, mat, bevel, sub, c)


def wcyl(name, x, t, z0, z1, r, mat, c=C_COMMON, verts=32, r2=None, cap=True):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, segments=verts, radius1=r * FT, radius2=(r if r2 is None else r2) * FT,
                          depth=(z1 - z0) * FT)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    ob.location = W(x, t, (z0 + z1) / 2)
    _finish(ob, mat, 0, 0, c)
    for p in me.polygons:
        p.use_smooth = True
    return ob


class It:
    """A movable piece: an empty at (x, t, z) turned to face a direction; parts in local feet
    (x right, y back, z up; the front is -y, like Poly Haven models)."""

    def __init__(self, name, x, t, face="S", c=C_COMMON, z=0.0, rot=None):
        self.c = c
        self.e = bpy.data.objects.new(name, None)
        self.e.empty_display_size = 0.2
        self.e.location = W(x, t, z)
        self.e.rotation_euler = (0, 0, math.radians(rot if rot is not None else FACE[face]))
        c.objects.link(self.e)
        self.name = name

    def box(self, part, lx, ly, lz0, sx, sy, sz, mat, bevel=0.0, sub=0, rx=0.0, rz=0.0):
        n = f"{self.name}_{part}"
        ob = bpy.data.objects.new(n, _mesh_box(n, sx * FT, sy * FT, sz * FT))
        ob.parent = self.e
        ob.location = (lx * FT, ly * FT, (lz0 + sz / 2) * FT)
        ob.rotation_euler = (math.radians(rx), 0, math.radians(rz))
        return _finish(ob, mat, bevel, sub, self.c)

    def cyl(self, part, lx, ly, lz0, h, r, mat, r2=None, verts=24, rx=0.0, cap=True):
        n = f"{self.name}_{part}"
        me = bpy.data.meshes.new(n)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=cap, segments=verts, radius1=r * FT,
                              radius2=(r if r2 is None else r2) * FT, depth=h * FT)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(n, me)
        ob.parent = self.e
        ob.location = (lx * FT, ly * FT, (lz0 + h / 2) * FT)
        ob.rotation_euler = (math.radians(rx), 0, 0)
        _finish(ob, mat, 0, 0, self.c)
        for p in me.polygons:
            p.use_smooth = True
        return ob


# ------------------------------------------------------- Poly Haven models ---
LIB = {}


# Poliigon (free) furniture and decor: key -> (asset id, turn in degrees so the front faces -Y)
PG = {
    "pg_sofa_reversi": (4291, -90), "pg_sofa_formentera": (7877, 0), "pg_chair_leya": (4266, -90),
    "pg_chair_zion": (4277, -90), "pg_table_nimbus": (4285, 0), "pg_rug_shoreline": (4048, 0),
    "pg_basin": (4064, 0), "pg_toilet": (4075, 0), "pg_faucet": (7663, 0), "pg_shower": (7765, 0),
    "pg_kitchen_sink": (4057, 0), "pg_microwave": (7780, 0), "pg_teapot": (3322, 0),
    "pg_utensils": (3441, 0), "pg_mortar": (3431, 0), "pg_platter": (3502, 0), "pg_tray": (7605, 0),
    "pg_glasses": (7634, 0), "pg_jug": (5415, 0), "pg_cups": (5431, 0), "pg_vase": (7286, 0),
    "pg_board": (7054, 0), "pg_candles": (7852, 0), "pg_pot": (5423, 0), "pg_fig": (5258, 0),
    "pg_monstera": (4452, 0), "pg_zz": (4468, 0), "pg_agave": (4430, 0), "pg_echeveria": (4464, 0),
    "pg_orchid": (5294, 0),
}


# The client's own models (uploaded .blend files, textures packed inside): key -> (file, turn)
USER = {
    "user_bed_tufted": ("bed_tufted.blend", 0), "user_bed_wood": ("bed_wood.blend", 0),
    "user_mirror_arch": ("mirror_arch.blend", 0), "user_console_wave": ("console_wave.blend", 0),
}


def have_user(aid):
    return os.path.exists(os.path.join(A, "user", USER[aid][0]))


def _load_poliigon(aid):
    """Append every object of a Poliigon asset's (or a user model's) .blend, fixing texture paths."""
    import glob as _g
    import re as _re
    if aid in USER:
        blend, turn = os.path.join(A, "user", USER[aid][0]), USER[aid][1]
        d = os.path.dirname(blend)
    else:
        pid, turn = PG[aid]
        d = _g.glob(os.path.join(A, "poliigon", f"{pid}_*"))[0]
        blend = _g.glob(os.path.join(d, "*.blend"))[0]
    imgs_before = set(bpy.data.images)
    with bpy.data.libraries.load(blend) as (src, dst):
        dst.objects = src.objects
    new = [o for o in dst.objects if o]
    for o in new:
        sc.collection.objects.link(o)
    norm = lambda b: _re.sub(r"_\d+k(?=[_.]|$)", "", os.path.splitext(os.path.basename(b).lower())[0])
    files = {norm(f): f for f in _g.glob(os.path.join(d, "*")) if f.lower().endswith((".jpg", ".png"))}
    for im in set(bpy.data.images) - imgs_before:
        fp = im.filepath
        fp = os.path.join(d, fp[2:]) if fp.startswith("//") else fp
        if im.source == "FILE" and not os.path.exists(fp):
            f = files.get(norm(fp))
            if f:
                im.filepath = f
                im.reload()
    bpy.context.view_layer.update()          # bake parent empties into the meshes, drop the empties
    for o in new:
        if o.parent is not None:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
    for o in [o for o in new if o.type == "EMPTY"]:
        new.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)
    if turn:
        R = Matrix.Rotation(math.radians(turn), 4, "Z")
        bpy.context.view_layer.update()
        for o in new:
            if o.parent is None:
                o.matrix_world = R @ o.matrix_world
    return new


def lib(aid, variant=None):
    key = (aid, variant)
    if key in LIB:
        return LIB[key]
    lc = bpy.data.collections.new(f"lib_{aid}_{variant}")
    C_LIB.children.link(lc)
    before = set(bpy.data.objects)
    alc = bpy.context.view_layer.layer_collection
    if aid in PG or aid in USER:
        pg_new = _load_poliigon(aid)
        if variant is None and any("_VAR" in o.name for o in pg_new if o.parent is None):
            variant = 0          # multi-variant packs (vases, cups...) place one variant at a time
    else:
        bpy.ops.import_scene.gltf(filepath=os.path.join(A, "models", aid, f"{aid}.gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    cap, target = (60000, 45000) if aid in PG else (250000, 120000)
    if aid in USER:
        cap, target = (250000, 120000)
    done_me = {}
    for o in new:   # decimate huge meshes while still visible (hidden collections are not evaluated)
        if o.type == "MESH" and o.data in done_me:
            o.data = done_me[o.data]
            continue
        if o.type == "MESH" and len(o.data.vertices) > cap:
            src_me = o.data
            md = o.modifiers.new("dec", "DECIMATE")
            md.ratio = target / len(o.data.vertices)
            bpy.context.view_layer.update()
            ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
            nm = bpy.data.meshes.new_from_object(ev)
            o.modifiers.clear()
            o.data = nm
            done_me[src_me] = nm
    for me_ in list(done_me):
        if me_.users == 0:
            bpy.data.meshes.remove(me_)
    for o in new:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        lc.objects.link(o)
    roots = sorted([o for o in new if o.parent is None], key=lambda o: o.name)
    if variant is not None and len(roots) > 1:
        keep = roots[variant % len(roots)]
        for r in roots:
            if r is not keep:
                for o in [r] + list(r.children_recursive):
                    bpy.data.objects.remove(o, do_unlink=True)
        roots = [keep]
        new = [keep] + list(keep.children_recursive)
    for o in new:
        if o.type == "MESH":
            for ms in o.material_slots:
                if ms.material and ms.material.node_tree:
                    for nd in ms.material.node_tree.nodes:
                        if nd.type == "TEX_IMAGE" and nd.image and nd.image.packed_file and nd.image.filepath:
                            try:
                                nd.image.unpack(method="USE_ORIGINAL")
                            except Exception:
                                pass
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == "MESH" for c in o.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)])
    mx = Vector([max(p[i] for p in pts) for i in range(3)])
    LIB[key] = (roots, new, mn, mx)
    return LIB[key]


def place(aid, x, t, face="S", z=0.0, c=C_COMMON, w=None, h=None, d=None, s=None, variant=None, rot=None, name=None):
    """Instance a Poly Haven or Poliigon (pg_*) model, bottom-centre at (x, t, z); optional target width/height/depth (ft)."""
    roots, objs, mn, mx = lib(aid, variant)
    size = (mx - mn) / FT
    if s is None:
        s = 1.0
        if w:
            s = w / size.x
        elif h:
            s = h / size.z
        elif d:
            s = d / size.y
    e = bpy.data.objects.new(name or f"PH_{aid}", None)
    e.empty_display_size = 0.3
    e.location = W(x, t, z)
    e.rotation_euler = (0, 0, math.radians(rot if rot is not None else FACE[face]))
    e.scale = (s, s, s)
    c.objects.link(e)
    off = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    mapping = {}
    for o in objs:
        n = o.copy()
        mapping[o] = n
        c.objects.link(n)
    for o, n in mapping.items():
        if o.parent in mapping:
            n.parent = mapping[o.parent]
        else:
            n.parent = e
            n.matrix_parent_inverse = Matrix.Identity(4)
            n.location = o.location - off
    return e


# ------------------------------------------------------------- lighting ---
def light(name, kind, x, t, z, day, night, color=(1.0, 0.8, 0.6), size=0.3, spot=None, c=C_LIGHT, rot=(0, 0, 0)):
    ld = bpy.data.lights.new(name, kind)
    ld.color = color
    if kind in ("POINT", "SPOT"):
        ld.shadow_soft_size = size * FT
    if kind == "AREA":
        ld.size = size * FT
    if kind == "SPOT":
        ld.spot_size = math.radians(spot or 110)
        ld.spot_blend = 0.9
    ob = bpy.data.objects.new(name, ld)
    ob.location = W(x, t, z)
    ob.rotation_euler = rot
    ob["day_power"] = float(day)
    ob["night_power"] = float(night)
    ld.energy = night
    c.objects.link(ob)
    try:
        ob.visible_camera = False
    except AttributeError:
        pass
    return ob


def downlight(x, t, night=40):
    wcyl(f"DL_{x:.1f}_{t:.1f}", x, t, H - 0.04, H - 0.005, 0.22, GL_WARM, C_FIX, verts=20)
    light(f"DLs_{x:.1f}_{t:.1f}", "SPOT", x, t, H - 0.08, 0, night, (1.0, 0.82, 0.62), 0.25, 115)


def table_lamp(name, x, t, z, c=C_COMMON, style_base=None, h=1.9):
    it = It(name, x, t, "S", c, z)
    it.cyl("base", 0, 0, 0, h * 0.55, 0.28, style_base or "metal", r2=0.12)
    it.cyl("stem", 0, 0, h * 0.55, h * 0.12, 0.04, "metal")
    it.cyl("shade", 0, 0, h * 0.62, h * 0.38, 0.55, GL_SHADE, r2=0.42, verts=32, cap=False)
    light(f"{name}_L", "POINT", x, t, z + h * 0.8, 0, 22, (1.0, 0.72, 0.45), 0.25)
    return it


def floor_lamp(name, x, t, c=C_COMMON):
    it = It(name, x, t, "S", c)
    it.cyl("base", 0, 0, 0, 0.08, 0.6, "metal")
    it.cyl("pole", 0, 0, 0.08, 4.6, 0.04, "metal")
    it.cyl("shade", 0, 0, 4.6, 1.0, 0.8, GL_SHADE, r2=0.65, verts=32, cap=False)
    light(f"{name}_L", "POINT", x, t, 5.1, 0, 30, (1.0, 0.72, 0.45), 0.3)


def rug(name, x0, t0, x1, t1, c=C_COMMON):
    return wbox(name, x0, t0, x1, t1, 0.0, 0.04, "rug", c, bevel=0.03)


def frame_art(name, x, t, face, w_, h_, z_center, c=C_COMMON):
    it = It(name, x, t, face, c, z_center - h_ / 2)
    it.box("frame", 0, 0.06, 0, w_ + 0.2, 0.1, h_ + 0.2, "metal", bevel=0.01)
    it.box("canvas", 0, 0.0, 0.1, w_, 0.05, h_, "art")
    return it


def curtain(name, x0, t0, x1, t1, c=C_COMMON, top=9.4, depth=0.18, pleat=0.35):
    """Pleated drape hanging along a line in plan feet (x0,t0)-(x1,t1)."""
    a, b = W(x0, t0, 0), W(x1, t1, 0)
    L = (b - a).length
    n = max(8, int(L / FT / pleat * 6))
    dirv = (b - a).normalized()
    nrm = Vector((-dirv.y, dirv.x, 0))
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    cols = []
    for i in range(n + 1):
        u = i / n
        off = math.sin(u * L / (pleat * FT) * math.pi) * depth * FT * 0.5
        p = a + dirv * (u * L) + nrm * off
        cols.append((bm.verts.new((p.x, p.y, 0.15 * FT)), bm.verts.new((p.x, p.y, top * FT))))
    for i in range(n):
        bm.faces.new((cols[i][0], cols[i + 1][0], cols[i + 1][1], cols[i][1]))
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    _finish(ob, "curtain", 0, 0, c)
    ob.modifiers.new("solid", "SOLIDIFY").thickness = 0.01
    for p in me.polygons:
        p.use_smooth = True
    return ob


def window_drapes(name, x0, t0, x1, t1, along="t"):
    """Two drapes stacked beside a window plus a rod; window from (x0,t0) to (x1,t1) on a wall face."""
    if along == "t":
        curtain(f"{name}_A", x0, t0 - 1.4, x0, t0 + 0.1)
        curtain(f"{name}_B", x1, t1 - 0.1, x1, t1 + 1.4)
        rx = x0
        wbox(f"{name}_rod", rx - 0.05, t0 - 1.6, rx + 0.05, t1 + 1.6, 9.45, 9.55, "metal", C_FIX)
    else:
        curtain(f"{name}_A", x0 - 1.4, t0, x0 + 0.1, t0)
        curtain(f"{name}_B", x1 - 0.1, t1, x1 + 1.4, t1)
        wbox(f"{name}_rod", x0 - 1.6, t0 - 0.05, x1 + 1.6, t0 + 0.05, 9.45, 9.55, "metal", C_FIX)


# ======================================================== architecture ===
for ob in list(bpy.data.collections["FP_Floors"].objects):
    n = ob.name
    if n in ("Floor_Hall", "Floor_Passage", "Floor_Foyer", "Floor_Staircase"):
        styled(ob, "floor_living")
    elif n.startswith("Floor_Bedroom"):
        styled(ob, "floor_bed")
    elif n in ("Floor_Kitchen", "Floor_Store"):
        styled(ob, "floor_kitchen")
    elif n.startswith("Floor_Toilet"):
        styled(ob, "floor_bath")
    elif n == "Floor_Pooja":
        styled(ob, "stone")
    else:
        ob.data.materials.clear()
        ob.data.materials.append(M_PAVER)
def outside_faces(ob, mat_index):
    """Give the faces that look out of the house the exterior finish: a face is outside when
    most rays from it, fanned around its normal, leave without hitting another wall."""
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    me = ob.data
    mw = ob.matrix_world
    bvh = BVHTree.FromPolygons([mw @ v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])
    n_out = 0
    for p in me.polygons:
        if abs(p.normal.z) > 0.7:
            continue
        nrm = (mw.to_3x3() @ p.normal).normalized()
        side = nrm.cross(Vector((0, 0, 1))).normalized()
        c = mw @ p.center
        free = 0
        for a in (-0.5, -0.25, 0, 0.25, 0.5):
            for up in (0.0, 0.15):
                d = (nrm + side * a + Vector((0, 0, up))).normalized()
                hit = bvh.ray_cast(c + nrm * 0.01, d, 25.0)
                free += hit[0] is None
        if free >= 8:
            p.material_index = mat_index
            n_out += 1
    print("outside faces", ob.name, n_out)


styled(bpy.data.objects["Walls"], "wall")
bpy.data.objects["Walls"].data.materials.append(M_EXTWALL)
outside_faces(bpy.data.objects["Walls"], 1)
cut = bpy.data.objects["Walls_Cutaway"]
styled(cut, "wall")
for p_ in cut.data.polygons:          # the cut caps move up one slot, after the exterior finish
    if p_.material_index == 1:
        p_.material_index = 2
cut.data.materials.append(M_EXTWALL)
outside_faces(cut, 1)
cut.data.materials.append(bpy.data.materials["FP_WallCap"])
for ob in bpy.data.collections["FP_Openings"].objects:
    if "_leaf" in ob.name:
        styled(ob, "door")
bpy.data.objects.remove(bpy.data.objects["Ceiling_Staircase"], do_unlink=True)   # open stair well
bpy.data.collections["FP_Labels"].hide_render = bpy.data.collections["FP_Labels"].hide_viewport = True
gr = bpy.data.objects["Ground"]
gr.scale = (4, 4, 1)
gr.data.materials.clear()
gr.data.materials.append(M_GRASS)
for ob in bpy.data.collections["FP_InteriorLights"].objects:   # soft room fill
    ob["fill"] = ob.data.energy
    ob.data.color = (1.0, 0.86, 0.7)
    ob.visible_camera = False

# roof slab + parapet + stair head room + water tank
R = C_ROOF
for i, (x0, t0, x1, t1) in enumerate([(0, 0, 29, 17.125), (10.0, 17.125, 29, 28.5), (0, 28.5, 29, D)]):
    wbox(f"RoofSlab{i}", x0, t0, x1, t1, 10.4, 10.9, M_CONC, R)
for i, (x0, t0, x1, t1) in enumerate([(0, 0, 29, 0.375), (0, D - 0.375, 16.0, D), (0, 0, 0.375, D), (28.625, 0, 29, D)]):
    wbox(f"Parapet{i}", x0, t0, x1, t1, 10.9, 13.9, M_EXT, R)
for i, (x0, t0, x1, t1) in enumerate([(0, 17.125, 10.0, 17.5), (0, 28.125, 10.0, 28.5), (0, 17.125, 0.375, 28.5),
                                      (9.625, 17.125, 10.0, 24.6), (9.625, 27.6, 10.0, 28.5)]):
    wbox(f"HeadRoom{i}", x0, t0, x1, t1, 10.4, 18.0, M_EXT, R)
wbox("HeadRoomLintel", 9.625, 24.6, 10.0, 27.6, 17.2, 18.0, M_EXT, R)
wbox("HeadRoomRoof", -0.3, 16.8, 10.3, 28.8, 18.0, 18.5, M_CONC, R)
wcyl("WaterTank", 5.0, 22.8, 18.5, 22.0, 2.0, paint("TankBlack", (0.03, 0.03, 0.03), 0.5), R)

# outside: road, verge, side passages, gates
wbox("Road", -14, 41.0, 44, 64.5, -0.27, -0.12, M_ROAD)
wbox("Footpath", -14, 39.95, 44, 41.0, -0.27, 0.2, M_CONC)
wbox("WestPassage", -2.25, 0, 0, D, -0.15, 0.0, M_PAVER)
wbox("EastPassage", 29.0, 0, 30.25, D, -0.15, 0.0, M_PAVER)
# ------------------------------------------------- front elevation ---
# Modelled on the client's reference photo: ochre plaster with dark brown grooves, charcoal
# split-stone cladding inside a brown box frame, a grey textured fascia over the porch with
# a glass railing on the roof, grey/beige compound wall and a slatted gate with white jaali.
M_OCHRE = wall_finish("Facade_Ochre", (0.52, 0.19, 0.035), "painted_plaster_wall", vary=0.6, bump=0.6, rough=(0.6, 0.85))
M_GREYTEX = wall_finish("Facade_GreyTexture", (0.15, 0.155, 0.165), "painted_plaster_wall", vary=1.0, bump=2.0, rough=(0.8, 1.0))
M_BEIGE = wall_finish("Facade_Beige", (0.64, 0.48, 0.25), "painted_plaster_wall", vary=0.6, bump=0.6, rough=(0.7, 0.9))
M_BROWN = paint("Facade_Brown", (0.12, 0.075, 0.05), 0.55)
M_WHITEPLASTER = wall_finish("Facade_White", (0.92, 0.92, 0.9), "painted_plaster_wall", vary=0.4, bump=0.4, rough=(0.6, 0.85))
M_LEDGE = pbr("Facade_StoneCladding", "exterior_wall_cladding_02", box=True, scale=0.55, rough=0.9,
              hue_sat=(0.5, 0.12, 0.42), normal=1.6)
M_RAILGLASS = paint("RailGlass", (0.9, 0.95, 0.95), 0.02, trans=1.0)
M_BLACKMETAL = paint("BlackMetal", (0.02, 0.02, 0.02), 0.4, 0.8)


def jaali_mat(name, seed, aspect=2.0):
    """White laser-cut panel: clusters of leaf-shaped cut-outs (dark) drawn with numpy."""
    import numpy as np
    w, h = 256, int(256 * aspect)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cut = np.zeros((h, w), bool)
    rng = np.random.default_rng(seed)
    for _ in range(int(16 * aspect)):
        cx, cy = rng.uniform(0, w), rng.uniform(0, h)
        n, base = int(rng.integers(5, 9)), rng.uniform(0, math.pi)
        L_, W_ = rng.uniform(22, 36), rng.uniform(4, 6.5)
        for k in range(n):
            a = base + k * 2 * math.pi / n
            mx, my = cx + math.cos(a) * L_ * 0.62, cy + math.sin(a) * L_ * 0.62
            dx, dy = xx - mx, yy - my
            u = dx * math.cos(a) + dy * math.sin(a)
            v = -dx * math.sin(a) + dy * math.cos(a)
            leaf = (u / (L_ * 0.5)) ** 2 + (v / W_) ** 2 < 1
            vein = np.abs(v) < 1.1
            cut |= leaf & ~vein
    m_ = 10                                   # solid border
    cut[:m_, :] = cut[-m_:, :] = False
    cut[:, :m_] = cut[:, -m_:] = False
    img = bpy.data.images.new(name + "_img", w, h)
    px = np.ones((h, w, 4), np.float32)
    px[cut, :3] = 0.03
    img.pixels.foreach_set(px.ravel())
    img.pack()
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    tx_ = nt.nodes.new("ShaderNodeTexImage")
    tx_.image = img
    tx_.interpolation = "Closest"
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    com = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs[0], com.inputs[0])
    nt.links.new(sep.outputs[2], com.inputs[1])
    nt.links.new(com.outputs[0], tx_.inputs["Vector"])
    b = nt.nodes["Principled BSDF"]
    nt.links.new(tx_.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.35
    b.inputs["Coat Weight"].default_value = 0.3
    return m


FR = D + 0.0          # face of the front wall (t)
# kitchen front, west half: ochre panel with brown grooves, up to the parapet top
wbox("Fac_Ochre", 0.0, FR, 8.7, FR + 0.08, 0.0, 13.9, M_OCHRE)
for k, zz in enumerate([2.2, 3.9, 5.6, 7.3, 9.0, 10.7, 12.4]):
    wbox(f"Fac_Groove{k}", 0.0, FR + 0.08, 8.7, FR + 0.11, zz, zz + 0.16, M_BROWN)
# store front: charcoal split-stone cladding round the high window, inside a brown box frame
WX0, WX1, WZ0, WZ1 = 11.5, 14.5, 6.0, 7.5
for i, (x0, x1, z0, z1) in enumerate([(9.2, 16.0, 0.0, WZ0), (9.2, 16.0, WZ1, 10.4),
                                      (9.2, WX0, WZ0, WZ1), (WX1, 16.0, WZ0, WZ1)]):
    wbox(f"Fac_Stone{i}", x0, FR, x1, FR + 0.1, z0, z1, M_LEDGE)
wbox("Fac_FrameTop", 8.7, FR - 0.02, 16.3, FR + 1.5, 10.4, 11.3, M_BROWN, bevel=0.02)
wbox("Fac_FrameSide", 8.7, FR - 0.02, 9.2, FR + 1.5, 0.0, 10.4, M_BROWN, bevel=0.02)
for i, (x0, x1, z0, z1) in enumerate([(WX0 - 0.3, WX1 + 0.3, WZ0 - 0.3, WZ0), (WX0 - 0.3, WX1 + 0.3, WZ1, WZ1 + 0.3),
                                      (WX0 - 0.3, WX0, WZ0, WZ1), (WX1, WX1 + 0.3, WZ0, WZ1)]):
    wbox(f"Fac_WinSurround{i}", x0, FR, x1, FR + 0.2, z0, z1, M_WHITEPLASTER)
wbox("Fac_ParapetStone", 9.2, FR, 16.0, FR + 0.1, 11.3, 13.9, M_LEDGE)
# porch front: deep grey textured fascia and corner column, white soffit
wbox("Fac_Fascia", 16.0, FR - 1.0, 29.0, FR + 0.6, 9.9, 10.9, M_GREYTEX)
wbox("Fac_FasciaSoffit", 16.0, FR - 1.0, 29.0, FR + 0.6, 9.88, 9.9, M_WHITEPLASTER)
wbox("Fac_Column", 28.35, FR - 1.0, 29.0, FR + 0.6, 0.0, 9.9, M_GREYTEX)
# roof over the porch: stone-clad upstand + frameless glass railing on steel posts
wbox("Fac_RailWall", 16.0, D - 0.375, 29.0, FR + 0.1, 10.9, 11.9, M_LEDGE, R)
wbox("Fac_RailGlass", 16.1, D - 0.25, 28.9, D - 0.2, 11.9, 14.6, M_RAILGLASS, R)
for k, xx in enumerate([16.3, 19.4, 22.5, 25.6, 28.7]):
    wcyl(f"Fac_RailPost{k}", xx, D - 0.1, 11.9, 14.8, 0.06, M_STEEL, R)
wbox("Fac_RailTop", 16.1, D - 0.16, 28.9, D - 0.04, 14.6, 14.75, M_STEEL, R)
# white coping along the front parapet
wbox("Fac_Coping", -0.1, D - 0.5, 16.1, FR + 0.25, 13.9, 14.15, M_WHITEPLASTER, R)

# compound wall: grey west piece, beige with a brown band elsewhere, grey gate pillars
CW = D + 0.75          # outer face of the front compound wall
wbox("CW_FaceA", -2.625, CW, 0.0, CW + 0.05, -0.15, 4.0, M_GREYTEX)
for i, (x0, x1) in enumerate([(16.0, 16.5), (19.5, 21.3), (27.5, 30.625)]):
    wbox(f"CW_Face{i}", x0, CW, x1, CW + 0.05, -0.15, 4.0, M_BEIGE)
    wbox(f"CW_Band{i}", x0, CW + 0.05, x1, CW + 0.08, 3.35, 3.5, M_BROWN)
for i, x in enumerate([16.2, 21.0, 27.9]):
    wbox(f"CW_Pillar{i}", x - 0.45, D - 0.05, x + 0.45, CW + 0.15, -0.15, 4.0, M_GREYTEX)
    wbox(f"PierLampBase{i}", x - 0.32, 39.68, x + 0.32, 40.32, 4.0, 4.08, M_BLACKMETAL)
    wbox(f"PierLamp{i}", x - 0.26, 39.74, x + 0.26, 40.26, 4.08, 4.62, GL_WARM)
    wbox(f"PierLampCap{i}", x - 0.34, 39.66, x + 0.34, 40.34, 4.62, 4.72, M_BLACKMETAL)
    light(f"PierLampL{i}", "POINT", x, 40.0, 4.35, 0, 15, (1.0, 0.75, 0.45), 0.2)

# main gate: dark brown horizontal slats, white jaali panels each side, white kick panel
J1, J2 = jaali_mat("Jaali_A", 7), jaali_mat("Jaali_B", 11)
gate = It("MainGate", 24.4, 40.0, "S")
gw = 5.9
gate.box("frameL", -gw / 2 + 0.06, 0, 0.15, 0.12, 0.14, 5.0, M_BROWN)
gate.box("frameR", gw / 2 - 0.06, 0, 0.15, 0.12, 0.14, 5.0, M_BROWN)
gate.box("frameT", 0, 0, 5.03, gw, 0.14, 0.12, M_BROWN)
gate.box("kick", 0, 0, 0.15, gw - 0.24, 0.1, 1.0, M_WHITE)
gate.box("kickrail", 0, 0, 1.15, gw - 0.24, 0.12, 0.1, M_BROWN)
for k in range(8):
    gate.box(f"slat{k}", 0, 0, 1.4 + k * 0.45, 2.6, 0.08, 0.3, M_BROWN)
for side, mj in ((-1, J1), (1, J2)):
    cx_ = side * (gw / 2 - 0.12 - 0.85)
    gate.box(f"jaali{side}", cx_, 0, 1.3, 1.6, 0.05, 3.6, mj)
    gate.box(f"jaaliframe{side}", cx_, 0, 1.25, 1.75, 0.03, 3.7, M_BROWN)
gate.box("handle", 0.2, 0.1, 2.6, 0.06, 0.06, 1.2, M_GOLD)
wick = It("WicketGate", 16.6, 38.5, "E")      # stands open: the tour walks in here
ww = 2.9
wick.box("frameL", -ww / 2 + 0.06, 0, 0.15, 0.12, 0.14, 5.0, M_BROWN)
wick.box("frameR", ww / 2 - 0.06, 0, 0.15, 0.12, 0.14, 5.0, M_BROWN)
wick.box("frameT", 0, 0, 5.03, ww, 0.14, 0.12, M_BROWN)
wick.box("kick", 0, 0, 0.15, ww - 0.24, 0.1, 1.0, M_WHITE)
wick.box("jaali", 0, 0, 1.3, ww - 0.4, 0.05, 3.6, jaali_mat("Jaali_C", 3, 1.5))
# ------------------------------------------------------------ staircase ---
r = 10.5 / 20
def tread(name, x0, t0, x1, t1, top, solid=False, thick=0.55):
    wbox(name + "_body", x0, t0, x1, t1, 0.0 if solid else top - thick, top - 0.12, M_EXT)
    wbox(name + "_tread", x0 - 0.04, t0 - 0.02, x1 + 0.04, t1 + 0.02, top - 0.12, top, "tread", bevel=0.01)
for i in range(7):                                   # flight 1: from the hall, going west
    x1 = 9.6 - i * 0.8
    tread(f"F1_{i}", x1 - 0.8, 17.55, x1, 20.8, (i + 1) * r, solid=True)
tread("LandingA", 0.75, 17.55, 4.0, 20.8, 8 * r, solid=True)
for i in range(4):                                   # flight 2: south along the west wall
    tread(f"F2_{i}", 0.8, 20.8 + i * 0.9, 4.0, 20.8 + (i + 1) * 0.9, (9 + i) * r)
tread("LandingB", 0.8, 24.4, 4.0, 27.7, 13 * r)
for i in range(7):                                   # flight 3: east, up to the head room
    tread(f"F3_{i}", 4.0 + i * 0.8, 24.4, 4.8 + i * 0.8, 27.7, (14 + i) * r)


def rail(name, a, b, h=3.0):
    """Sloped glass balustrade with a handrail between plan points a=(x,t,z) and b."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    pa, pb = W(*a), W(*b)
    up = Vector((0, 0, h * FT))
    vs = [bm.verts.new(v) for v in (pa, pb, pb + up, pa + up)]
    bm.faces.new(vs)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    _finish(ob, M_GLASS, 0, 0, C_COMMON)
    ob.modifiers.new("s", "SOLIDIFY").thickness = 0.012
    hr = bpy.data.meshes.new(name + "_hr")
    bm = bmesh.new()
    d_ = Vector((0, 0, 0.12 * FT))
    vs = [bm.verts.new(v) for v in (pa + up, pb + up, pb + up + d_, pa + up + d_)]
    bm.faces.new(vs)
    bm.to_mesh(hr)
    bm.free()
    o2 = bpy.data.objects.new(name + "_hr", hr)
    _finish(o2, "metal", 0, 0, C_COMMON)
    o2.modifiers.new("s", "SOLIDIFY").thickness = 0.04
rail("RailF1", (9.6, 20.75, r), (4.0, 20.75, 8 * r))
rail("RailF2", (4.05, 20.8, 8 * r), (4.05, 24.4, 13 * r))
rail("RailF3", (4.0, 24.45, 13 * r), (9.6, 24.45, 20 * r))
rail("RailF3out", (4.0, 27.75, 13 * r), (9.6, 27.75, 20 * r))

# ============================================================== rooms ===
def sofa_proc(name, x, t, face, width, c, legs="metal", depth=3.2, round_=0.1):
    it = It(name, x, t, face, c)
    for sx in (-1, 1):
        for sy in (-1, 1):
            it.box(f"leg{sx}{sy}", sx * (width / 2 - 0.3), sy * (depth / 2 - 0.3), 0, 0.12, 0.12, 0.45, legs)
    it.box("base", 0, 0, 0.45, width, depth, 0.55, "fabric", bevel=0.06)
    it.box("back", 0, depth / 2 - 0.35, 0.95, width, 0.7, 1.55, "fabric", bevel=round_)
    for sx in (-1, 1):
        it.box(f"arm{sx}", sx * (width / 2 - 0.3), 0, 0.95, 0.6, depth, 0.95, "fabric", bevel=round_ + 0.05)
    n = 3
    cw = (width - 1.2) / n
    for k in range(n):
        lx = -width / 2 + 0.6 + cw * (k + 0.5)
        it.box(f"seat{k}", lx, -0.25, 0.95, cw - 0.04, depth - 0.85, 0.55, "fabric", bevel=0.15, sub=1)
        it.box(f"backc{k}", lx, depth / 2 - 0.85, 1.3, cw - 0.06, 0.55, 1.55, "fabric", bevel=0.18, sub=1, rx=-10)
    for k, (lx, rz) in enumerate([(-width / 2 + 1.1, 12), (-width / 2 + 1.9, -8), (width / 2 - 1.2, -14)]):
        it.box(f"pillow{k}", lx, depth / 2 - 1.15, 1.45, 1.4, 0.45, 1.3, "fabric2", bevel=0.2, sub=2, rx=-14, rz=rz)
    return it


def chair_proc(name, x, t, face, c):
    it = It(name, x, t, face, c)
    for sx in (-1, 1):
        for sy in (-1, 1):
            it.box(f"leg{sx}{sy}", sx * 0.58, sy * 0.58, 0, 0.07, 0.07, 1.45, "metal")
    it.box("seat", 0, 0, 1.45, 1.4, 1.45, 0.22, "fabric", bevel=0.06, sub=1)
    it.box("back", 0, 0.66, 2.0, 1.3, 0.14, 1.0, "fabric", bevel=0.05, sub=1, rx=-8)
    for sx in (-1, 1):
        it.box(f"post{sx}", sx * 0.6, 0.66, 1.6, 0.06, 0.06, 0.9, "metal")
    return it


def bed(name, cx, ct, width, kind, c, length=6.8):
    """Bed against the north wall, foot to the south; kind = modern / scandinavian / luxury."""
    it = It(name, cx, ct, "S", c)
    L = length
    hb = {"modern": 4.0, "scandinavian": 3.3, "luxury": 5.2}[kind]
    if kind == "scandinavian":
        it.box("frame", 0, 0, 0.6, width + 0.35, L + 0.3, 0.55, "wood", bevel=0.04)
        for sx in (-1, 1):
            for sy in (-1, 1):
                it.box(f"leg{sx}{sy}", sx * (width / 2), sy * (L / 2), 0, 0.22, 0.22, 0.65, "wood", bevel=0.03)
        it.box("headboard", 0, L / 2 + 0.2, 0.6, width + 0.4, 0.18, hb, "wood", bevel=0.05)
    else:
        it.box("plinth", 0, 0, 0, width - 0.4, L - 0.6, 0.35, "metal")
        it.box("frame", 0, 0, 0.35, width + 0.35, L + 0.3, 0.75, "fabric", bevel=0.08)
        if kind == "luxury":
            for k in range(7):
                it.box(f"panel{k}", -(width + 1.0) / 2 + (width + 1.0) / 7 * (k + 0.5), L / 2 + 0.25, 0.35,
                       (width + 1.0) / 7 - 0.05, 0.4, hb, "fabric", bevel=0.18, sub=1)
            for sx in (-1, 1):
                it.box(f"wing{sx}", sx * (width / 2 + 0.6), L / 2 + 0.25, 0.35, 0.12, 0.45, hb + 0.1, "metal")
        else:
            it.box("headboard", 0, L / 2 + 0.25, 0.35, width + 0.6, 0.45, hb, "fabric", bevel=0.15, sub=1)
    top = 1.1
    it.box("mattress", 0, 0, top, width, L - 0.1, 0.75, "sheet", bevel=0.12, sub=1)
    it.box("duvet", 0, -0.75, top + 0.55, width + 0.3, L - 1.6, 0.32, "duvet", bevel=0.14, sub=2)
    it.box("fold", 0, L / 2 - 2.45, top + 0.6, width + 0.32, 0.7, 0.34, "sheet", bevel=0.14, sub=2)
    it.box("throw", 0, -L / 2 + 1.0, top + 0.82, width + 0.45, 1.3, 0.1, "fabric2", bevel=0.05, sub=2)
    n = 2 if width < 5.5 else 3
    pw = (width - 0.4) / n
    for k in range(n):
        lx = -width / 2 + 0.2 + pw * (k + 0.5)
        it.box(f"pillowA{k}", lx, L / 2 - 0.6, top + 0.75, pw - 0.1, 0.5, 1.25, "sheet", bevel=0.22, sub=2, rx=-18)
    for k, lx in enumerate([-0.8, 0.8] if n == 2 else [-1.3, 0, 1.3]):
        it.box(f"pillowB{k}", lx, L / 2 - 1.15, top + 0.75, 1.15, 0.4, 1.05, "fabric2", bevel=0.2, sub=2, rx=-12)
    return it


def nightstand(name, x, t, c, w_=1.4, h_=1.9):
    it = It(name, x, t, "S", c)
    it.box("body", 0, 0, 0.5, w_, 1.3, h_ - 0.5, "wood", bevel=0.02)
    it.box("drawer_line", 0, -0.66, 1.2, w_ - 0.15, 0.02, 0.02, "metal")
    for sx in (-1, 1):
        it.box(f"leg{sx}", sx * (w_ / 2 - 0.1), 0, 0, 0.08, 1.1, 0.5, "metal")
    return it


def dresser(name, x, t, face, w_, c):
    it = It(name, x, t, face, c)
    it.box("body", 0, 0, 0.35, w_, 1.5, 2.2, "wood", bevel=0.02)
    it.box("plinth", 0, 0.05, 0, w_ - 0.3, 1.3, 0.35, "metal")
    for k in range(1, 3):
        it.box(f"groove{k}", -w_ / 2 + w_ / 3 * k, -0.76, 0.4, 0.03, 0.02, 2.1, "metal")
    return it


# ---- modelled pieces (where Poliigon's free library has no match) ----------
def side_table(name, x, t, c, kind, h_=2.0):
    it = It(name, x, t, "S", c)
    if kind == "modern":          # stone disc on a slim metal pedestal
        it.cyl("top", 0, 0, h_ - 0.1, 0.1, 0.8, "stone", verts=40)
        it.cyl("stem", 0, 0, 0.06, h_ - 0.16, 0.06, "metal", verts=16)
        it.cyl("foot", 0, 0, 0, 0.06, 0.5, "metal", verts=32)
    elif kind == "scandinavian":  # round oak top, three splayed legs
        it.cyl("top", 0, 0, h_ - 0.1, 0.1, 0.75, "wood", verts=40)
        for k in range(3):
            a = 2 * math.pi * k / 3
            leg = it.box(f"leg{k}", 0.42 * math.cos(a), 0.42 * math.sin(a), 0, 0.09, 0.09, h_ - 0.1, "wood", bevel=0.02)
            leg.rotation_euler = (math.radians(8) * math.sin(a), -math.radians(8) * math.cos(a), 0)
    else:                         # luxury drum: wood shell, brass bands
        it.cyl("drum", 0, 0, 0, h_, 0.8, "wood", verts=48)
        for z_ in (0.15, h_ - 0.2):
            it.cyl(f"band{z_}", 0, 0, z_, 0.06, 0.81, "metal", verts=48)
    return it


def coffee_round(name, x, t, c, r_=1.7, h_=1.25):
    it = It(name, x, t, "S", c)
    it.cyl("top", 0, 0, h_ - 0.14, 0.14, r_, "wood", verts=64)
    it.cyl("shelf", 0, 0, 0.35, 0.08, r_ - 0.3, "wood", verts=64)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        it.cyl(f"leg{k}", (r_ - 0.4) * math.cos(a), (r_ - 0.4) * math.sin(a), 0, h_ - 0.14, 0.08, "wood", verts=16)
    return it


def dining_chair(name, x, t, face, c, kind):
    it = It(name, x, t, face, c)
    if kind == "scandinavian":    # wishbone-like oak chair with a woven seat
        for sx in (-1, 1):
            it.cyl(f"legF{sx}", sx * 0.62, -0.55, 0, 1.5, 0.06, "wood", verts=12)
            it.cyl(f"legB{sx}", sx * 0.62, 0.62, 0, 2.6, 0.06, "wood", verts=12)
        it.box("seat", 0, 0, 1.45, 1.45, 1.45, 0.14, "fabric2", bevel=0.04, sub=1)
        it.box("rail", 0, 0.62, 2.45, 1.4, 0.16, 0.22, "wood", bevel=0.05, sub=1)
        for k in range(5):
            it.box(f"spindle{k}", -0.5 + k * 0.25, 0.62, 1.6, 0.04, 0.04, 0.85, "wood")
    else:                         # luxury: upholstered high back, tapered legs
        for sx in (-1, 1):
            for sy in (-1, 1):
                it.cyl(f"leg{sx}{sy}", sx * 0.6, sy * 0.6, 0, 1.4, 0.07, "wood", r2=0.05, verts=12)
        it.box("seat", 0, 0, 1.4, 1.55, 1.55, 0.32, "fabric", bevel=0.1, sub=2)
        it.box("back", 0, 0.7, 1.7, 1.5, 0.22, 1.75, "fabric", bevel=0.12, sub=2, rx=-6)
        it.box("cap", 0, 0.76, 3.42, 1.45, 0.08, 0.06, "metal")
    return it


def bar_stool(name, x, t, c=C_COMMON, h_=2.55):
    it = It(name, x, t, "S", c)
    it.cyl("seat", 0, 0, h_ - 0.18, 0.18, 0.62, "fabric", verts=40)
    it.cyl("ring", 0, 0, 0.75, 0.05, 0.5, "metal", verts=40, cap=False)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        it.cyl(f"leg{k}", 0.48 * math.cos(a), 0.48 * math.sin(a), 0, h_ - 0.18, 0.05, "metal", verts=12)
    return it


def books(name, x, t, z, face, c=C_COMMON, n=6, seed=1):
    import random as _r
    rnd = _r.Random(seed)
    it = It(name, x, t, face, c, z=z)
    cols = [(0.55, 0.42, 0.3), (0.18, 0.24, 0.3), (0.75, 0.7, 0.6), (0.35, 0.15, 0.12), (0.3, 0.35, 0.28)]
    px = -0.07 * n
    for k in range(n):
        th = rnd.uniform(0.1, 0.17)
        hh = rnd.uniform(0.75, 0.95)
        it.box(f"b{k}", px + th / 2, 0, 0, th, 0.6, hh, paint(f"Book{seed}_{k}", rnd.choice(cols), 0.6), bevel=0.01)
        px += th + 0.01
    return it


def fruit(name, x, t, z, kind="apple", c=C_COMMON):
    col = {"apple": (0.55, 0.06, 0.04), "lemon": (0.85, 0.65, 0.08), "orange": (0.9, 0.42, 0.05)}[kind]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=0.13 * FT, location=W(x, t, z + 0.12))
    b_ = bpy.context.active_object
    for cc in list(b_.users_collection):
        cc.objects.unlink(b_)
    b_.scale = (1, 1, 0.92) if kind != "lemon" else (1.25, 1, 1)
    bpy.ops.object.shade_smooth() if False else None
    for p in b_.data.polygons:
        p.use_smooth = True
    _finish(b_, paint(f"Fruit_{kind}", col, 0.35, coat=0.3), 0, 0, c)
    b_.name = name
    return b_


def brass_vessel(name, x, t, z, h_, c=C_COMMON, kind="lota"):
    it = It(name, x, t, "S", c, z=z)
    if kind == "lota":      # round-bellied kalash
        it.cyl("foot", 0, 0, 0, 0.08 * h_, 0.22 * h_, M_GOLD, r2=0.18 * h_, verts=32)
        it.cyl("belly_lo", 0, 0, 0.08 * h_, 0.3 * h_, 0.2 * h_, M_GOLD, r2=0.42 * h_, verts=40)
        it.cyl("belly_hi", 0, 0, 0.38 * h_, 0.3 * h_, 0.42 * h_, M_GOLD, r2=0.18 * h_, verts=40)
        it.cyl("neck", 0, 0, 0.68 * h_, 0.2 * h_, 0.16 * h_, M_GOLD, r2=0.24 * h_, verts=32)
        it.cyl("lip", 0, 0, 0.88 * h_, 0.06 * h_, 0.27 * h_, M_GOLD, verts=32)
    else:                   # tall flower vase
        it.cyl("base", 0, 0, 0, 0.3 * h_, 0.17 * h_, M_GOLD, r2=0.24 * h_, verts=32)
        it.cyl("waist", 0, 0, 0.3 * h_, 0.45 * h_, 0.24 * h_, M_GOLD, r2=0.1 * h_, verts=32)
        it.cyl("mouth", 0, 0, 0.75 * h_, 0.25 * h_, 0.1 * h_, M_GOLD, r2=0.2 * h_, verts=32)
    return it


def basket(name, x, t, w_, c=C_COMMON):
    it = It(name, x, t, "S", c)
    it.cyl("body", 0, 0, 0, 0.75 * w_, w_ / 2, M_RATTAN, r2=w_ / 2 * 1.08, verts=40)
    it.cyl("rim", 0, 0, 0.72 * w_, 0.06, w_ / 2 * 1.1, "wood", verts=40, cap=False)
    return it


def console(name, x, t, face, w_, c):
    it = It(name, x, t, face, c)
    it.box("top", 0, 0, 2.6, w_, 1.1, 0.14, "stone", bevel=0.02)
    it.box("shelf", 0, 0, 0.5, w_ - 0.3, 0.95, 0.08, "wood")
    for sx in (-1, 1):
        it.box(f"side{sx}", sx * (w_ / 2 - 0.12), 0, 0, 0.1, 1.0, 2.6, "metal")
    return it


def wall_mirror(name, x, t, face, z_center, w_, h_, c):
    it = It(name, x, t, face, c, z=z_center - h_ / 2)
    it.box("frame", 0, 0.03, 0, w_, 0.12, h_, "metal", bevel=0.04)
    it.box("glass", 0, -0.04, 0.15, w_ - 0.3, 0.02, h_ - 0.3, M_MIRROR)
    return it


def standing_frame(name, x, t, z, face, w_, h_, c, seed):
    it = It(name, x, t, face, c, z=z)
    it.box("frame", 0, 0, 0, w_, 0.08, h_, "metal", rx=-10)
    pic = it.box("pic", 0, -0.05, 0.08, w_ - 0.16, 0.01, h_ - 0.16, art(f"FrameArt{seed}", [(0.93, 0.9, 0.84), (0.75, 0.45, 0.28), (0.2, 0.3, 0.32), (0.85, 0.66, 0.4)], seed), rx=-10)
    return it


def shelves(name, x, t, face, w_, c=C_COMMON, levels=5, h_=7.0, d_=1.2):
    it = It(name, x, t, face, c)
    for k in range(levels):
        it.box(f"shelf{k}", 0, 0, 0.3 + k * (h_ - 0.5) / (levels - 1), w_, d_, 0.06, M_STEEL)
    for sx in (-1, 1):
        for sy in (-1, 1):
            it.box(f"post{sx}{sy}", sx * (w_ / 2 - 0.04), sy * (d_ / 2 - 0.04), 0, 0.06, 0.06, h_, "metal")
    return it


def planter_box(name, x, t, face, w_, c=C_COMMON):
    it = It(name, x, t, face, c)
    it.box("box", 0, 0, 0, w_, 1.0, 1.4, "wood", bevel=0.03)
    it.box("soil", 0, 0, 1.38, w_ - 0.15, 0.85, 0.03, paint("Soil", (0.08, 0.05, 0.03), 0.9))
    return it


# ---- LIVING HALL ----------------------------------------------------
rug("Rug_Living", 19.0, 16.3, 27.0, 23.3)
frame_art("Art_Sofa", 23.0, 13.2, "S", 5.0, 3.0, 6.4)
wbox("TVFeature", 20.0, 28.45, 27.6, 28.625, 0.0, 10.0, "feature")
wbox("TVUnit", 20.6, 27.1, 27.0, 28.45, 0.55, 1.9, "cabinet", bevel=0.02)
wbox("TVUnitTop", 20.55, 27.05, 27.05, 28.45, 1.9, 1.98, "wood")
wbox("TVUnitGlow", 20.8, 28.3, 26.8, 28.44, 0.5, 0.55, GL_STRIP)
wbox("TV", 21.25, 28.28, 26.25, 28.42, 3.3, 6.1, M_TV, bevel=0.02)
wbox("TVBacklight", 21.35, 28.42, 26.15, 28.44, 3.4, 6.0, GL_STRIP)
place("pg_vase", 21.3, 27.8, z=1.98, h=1.2, variant=0)
place("pg_jug", 26.2, 27.8, z=1.98, h=0.8, variant=1)
books("Books_TV", 25.1, 27.75, 1.98, "S", n=7, seed=3)
place("pg_fig", 27.55, 26.3, h=5.2)
place("pg_monstera", 13.8, 13.8, h=3.0)
floor_lamp("FloorLamp_Living", 27.6, 23.4)
window_drapes = None
curtain("Drape_HallA", 28.0, 14.3, 28.0, 15.7)
curtain("Drape_HallB", 28.0, 25.1, 28.0, 26.5)
wbox("Rod_Hall", 27.95, 14.1, 28.05, 26.7, 9.45, 9.55, "metal", C_FIX)
for x, t in [(20, 16), (26, 16), (20, 25.5), (26, 25.5), (11.5, 15.5), (11.5, 27.6), (17.2, 27.3)]:
    downlight(x, t)
for sname in ("modern", "scandinavian"):
    c = C_STYLE[sname]
    if sname == "scandinavian":
        sofa_proc(f"Sofa_{sname}", 23.0, 14.85, "S", 8.4, c, legs="wood", round_=0.14)
    place("ceiling_fan", 23.0, 19.6, z=H - 1.69, c=c)
for sname, ht in {"modern": 1.8, "scandinavian": 2.0, "luxury": 2.0}.items():
    c = C_STYLE[sname]
    for k, x in enumerate((18.2, 27.75)):
        side_table(f"Side_{sname}{k}", x, 14.3, c, sname, ht)
for k, x in enumerate((18.2, 27.75)):
    table_lamp(f"Lamp_Sofa{k}", x, 14.3, 2.0, h=1.9)
# modern
c = C_STYLE["modern"]
place("pg_sofa_reversi", 23.0, 14.9, c=c, s=1.0)
place("pg_chair_leya", 26.4, 19.8, "W", c=c, s=1.0, variant=0)
place("pg_table_nimbus", 23.0, 19.4, c=c, s=1.2)
place("pg_vase", 22.6, 19.2, z=1.19, c=c, h=0.9, variant=2)
place("pg_rug_shoreline", 22.6, 19.6, c=c, d=7.8, rot=90)
# scandinavian
c = C_STYLE["scandinavian"]
place("pg_chair_zion", 26.4, 19.8, "W", c=c, s=1.0)
coffee_round("CoffeeScandi", 23.0, 19.4, c)
basket("Basket_Living", 18.6, 16.6, 1.2, c)
place("pg_tray", 23.0, 19.4, z=1.25, c=c, w=1.2)
place("pg_echeveria", 23.0, 19.4, z=1.3, c=c, h=0.5)
# warm luxury
c = C_STYLE["luxury"]
place("pg_sofa_formentera", 23.0, 14.95, c=c, s=1.0)
place("pg_chair_leya", 26.4, 18.0, "W", c=c, s=1.0, variant=0)
place("pg_chair_leya", 26.4, 21.5, "W", c=c, s=1.0, variant=0)
it = It("CoffeeLux", 23.0, 19.4, "S", c)
it.cyl("top", 0, 0, 1.25, 0.12, 2.0, "stone", verts=48)
it.cyl("base", 0, 0, 0.0, 1.25, 1.2, "metal", r2=0.9, verts=48)
brass_vessel("BrassVase_Living", 22.6, 19.2, 1.37, 1.1, c, kind="vase")
place("Chandelier_02", 23.0, 19.6, z=H - 2.6, c=c, h=2.6)
light("Chand_Living", "POINT", 23.0, 19.6, H - 1.9, 0, 60, (1.0, 0.75, 0.45), 0.5, c=c)
place("pg_orchid", 26.2, 27.75, z=1.98, c=c, h=1.3)

# ---- DINING (in the hall) -------------------------------------------
dt = It("DiningTable", 15.0, 21.0, "E")
dt.box("top", 0, 0, 2.38, 6.0, 3.2, 0.14, "stone", bevel=0.02)
for sx in (-1, 1):
    dt.box(f"legs{sx}", sx * 2.2, 0, 0, 0.25, 2.4, 2.38, "metal")
setting = []
for side, fx in ((-1, "E"), (1, "W")):
    for k, t in enumerate((19.1, 21.0, 22.9)):
        x = 15.0 + side * 2.05
        setting.append((x, t, fx))
for (x, t, fx) in setting:
    px = 15.0 + (x - 15.0) * 0.55
    wcyl(f"Charger_{x}_{t}", px, t, 2.52, 2.54, 0.55, "metal")
    wcyl(f"Plate_{x}_{t}", px, t, 2.54, 2.58, 0.45, M_PLATE)
    wcyl(f"Glass_{x}_{t}", px + (0.0 if x < 15 else 0.0), t - 0.62, 2.52, 2.98, 0.11, M_CRYSTAL, r2=0.13, cap=False)
    wbox(f"Napkin_{x}_{t}", px - 0.2, t + 0.5, px + 0.2, t + 0.72, 2.52, 2.56, "fabric2", bevel=0.02)
    wbox(f"Fork_{x}_{t}", px - 0.02, t - 0.62, px + 0.02, t - 0.5, 2.52, 2.535, M_STEEL)
    wbox(f"Knife_{x}_{t}", px - 0.25, t + 0.45, px + 0.25, t + 0.48, 2.52, 2.535, M_STEEL)
place("pg_tray", 15.0, 21.0, z=2.52, w=1.3)
for k, (dx, dt_) in enumerate([(-0.15, -0.1), (0.15, 0.05), (0.0, 0.2), (-0.1, -0.25)]):
    fruit(f"Fruit_D{k}", 15.0 + dx, 21.0 + dt_, 2.58, "apple" if k % 2 == 0 else "lemon")
for k, t in enumerate((19.9, 22.1)):
    wcyl(f"CandleBase{k}", 15.0, t, 2.52, 3.25, 0.12, M_GOLD, r2=0.07)
    wcyl(f"Candle{k}", 15.0, t, 3.25, 3.75, 0.07, M_PLATE)
    wcyl(f"Flame{k}", 15.0, t, 3.78, 3.88, 0.025, GL_DIYA)
c = C_STYLE["modern"]
for k, (x, t, fx) in enumerate(setting):
    chair_proc(f"DChairM{k}", x, t, fx, c)
it = It("Pendant_DiningM", 15.0, 21.0, "E", c, z=6.9)
it.box("bar", 0, 0, 0, 4.6, 0.3, 0.18, "metal", bevel=0.02)
it.box("strip", 0, 0, -0.01, 4.4, 0.2, 0.02, GL_STRIP)
for sx in (-1, 1):
    it.box(f"wire{sx}", sx * 2.0, 0, 0.18, 0.01, 0.01, 2.9, "metal")
light("Pend_DiningM", "AREA", 15.0, 21.0, 6.85, 0, 60, (1.0, 0.8, 0.55), 1.2, c=c, rot=(0, 0, 0))
c = C_STYLE["scandinavian"]
for k, (x, t, fx) in enumerate(setting):
    dining_chair(f"DChairS{k}", x, t, fx, c, "scandinavian")
for k, t in enumerate((19.8, 22.2)):
    place("modern_ceiling_lamp_01", 15.0, t, z=H - 3.12, c=c, h=3.12)
    light(f"Pend_DiningS{k}", "POINT", 15.0, t, 6.6, 0, 35, (1.0, 0.75, 0.5), 0.4, c=c)
c = C_STYLE["luxury"]
for k, (x, t, fx) in enumerate(setting):
    dining_chair(f"DChairL{k}", x, t, fx, c, "luxury")
place("Chandelier_01", 15.0, 21.0, z=H - 2.62, c=c, h=2.62)
light("Pend_DiningL", "POINT", 15.0, 21.0, 7.9, 0, 60, (1.0, 0.75, 0.45), 0.5, c=c)
place("brass_candleholders", 15.0, 21.0, z=2.52, c=c, w=1.6, rot=90)

# ---- FOYER -------------------------------------------------------------
wbox("FoyerBench", 19.65, 29.5, 20.7, 32.9, 0.0, 1.45, "wood", bevel=0.02)
wbox("FoyerCushion", 19.7, 29.55, 20.65, 32.85, 1.45, 1.75, "fabric2", bevel=0.08, sub=1)
wbox("ShoeCabinet", 16.0, 30.0, 17.15, 33.0, 0.35, 3.0, "cabinet", bevel=0.02)
wbox("ShoeTop", 16.0, 29.95, 17.2, 33.05, 3.0, 3.1, "stone")
place("pg_agave", 16.6, 30.5, z=3.1, h=0.9)
place("pg_vase", 16.6, 32.4, z=3.1, h=1.0, variant=3)
place("pg_monstera", 19.0, 33.4, h=2.4)
downlight(18.3, 31.4)
for sname in ("modern", "scandinavian"):
    c = C_STYLE[sname]
    m = wcyl(f"FoyerMirror_{sname}", 16.05, 31.5, 5.5, 5.55, 1.1, M_MIRROR, c, verts=48)
    m.rotation_euler = (math.radians(90), 0, math.radians(90))
    m.location = W(16.06, 31.5, 5.4)
    f_ = wcyl(f"FoyerMirrorFrame_{sname}", 16.04, 31.5, 5.5, 5.53, 1.18, "metal", c, verts=48)
    f_.rotation_euler = (math.radians(90), 0, math.radians(90))
    f_.location = W(16.035, 31.5, 5.4)
wall_mirror("FoyerMirror_lux", 16.1, 31.5, "E", 5.4, 2.2, 3.0, C_STYLE["luxury"])
console("FoyerConsole_lux", 18.0, 33.4, "N", 2.6, C_STYLE["luxury"])

# ---- POOJA -------------------------------------------------------------
wbox("Mandir_Base", 11.4, 32.6, 14.85, 34.0, 0.0, 2.6, "wood", bevel=0.02)
wbox("Mandir_Top", 11.35, 32.5, 14.9, 34.0, 2.6, 2.75, "stone")
wbox("Mandir_Jaali", 11.2, 33.92, 15.05, 34.0, 2.75, 8.0, GL_JAALI)
for k, (x0, x1) in enumerate([(10.95, 11.4), (14.85, 15.3)]):
    wbox(f"Mandir_Pillar{k}", x0, 33.3, x1, 34.0, 0.0, 8.3, "wood", bevel=0.03)
wbox("Mandir_Lintel", 10.95, 33.3, 15.3, 34.0, 8.0, 8.6, "wood", bevel=0.03)
wbox("Mandir_Shelf", 11.4, 33.4, 14.85, 34.0, 5.0, 5.12, "stone")
for k, x in enumerate((11.9, 14.35)):
    place("brass_diya_lantern", x, 33.2, z=2.75, h=1.1)
    wcyl(f"DiyaFlame{k}", x, 33.2, 3.05, 3.2, 0.04, GL_DIYA)
    light(f"DiyaL{k}", "POINT", x, 33.2, 3.3, 3, 12, (1.0, 0.55, 0.2), 0.1)
brass_vessel("Kalash", 13.1, 33.25, 2.75, 0.8)
brass_vessel("BrassVaseA", 12.6, 33.6, 5.12, 0.9, kind="vase")
brass_vessel("BrassVaseB", 13.6, 33.6, 5.12, 0.9, kind="vase")
for k in range(26):                                  # marigold garland swag across the arch
    u = k / 25
    x = 11.3 + u * 3.65
    z = 7.85 - 0.9 * math.sin(math.pi * u)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.085 * FT, location=W(x, 33.25, z))
    b_ = bpy.context.active_object
    for cc in list(b_.users_collection):
        cc.objects.unlink(b_)
    _finish(b_, M_MARIGOLD, 0, 0, C_COMMON)
    b_.name = f"Marigold{k}"
wbox("PoojaMat", 12.3, 30.6, 13.9, 31.8, 0.0, 0.22, "fabric2", bevel=0.06, sub=1)
place("lantern_chandelier_01", 13.1, 31.3, z=H - 2.2, c=C_FIX, h=2.2)
light("PoojaPend", "POINT", 13.1, 31.3, 8.0, 0, 25, (1.0, 0.7, 0.4), 0.3)

# ---- STORE -------------------------------------------------------------
shelves("StoreShelves", 13.1, 38.15, "N", 4.6)
basket("Basket_Store", 11.4, 35.4, 1.0)
downlight(13.1, 36.4, 25)

# ---- KITCHEN -----------------------------------------------------------
wbox("K_PlinthW", 0.75, 31.2, 2.6, 38.875, 0.0, 0.33, "metal")
wbox("K_PlinthS", 2.6, 37.0, 10.25, 38.875, 0.0, 0.33, "metal")
wbox("K_BaseW", 0.75, 31.2, 2.75, 31.6, 0.33, 2.75, "cabinet", bevel=0.01)
wbox("K_BaseW2", 0.75, 34.0, 2.75, 38.875, 0.33, 2.75, "cabinet", bevel=0.01)
wbox("K_BaseSink", 0.75, 31.6, 2.75, 34.0, 0.33, 2.15, "cabinet", bevel=0.01)
wbox("K_SinkFront", 2.55, 31.6, 2.75, 34.0, 2.15, 2.75, "cabinet", bevel=0.01)
wbox("K_BaseS", 2.75, 36.875, 10.25, 38.875, 0.33, 2.75, "cabinet", bevel=0.01)
wbox("K_TopW", 0.75, 31.05, 2.9, 31.62, 2.75, 2.9, "stone", bevel=0.01)
wbox("K_TopW2", 0.75, 33.98, 2.9, 38.875, 2.75, 2.9, "stone", bevel=0.01)
wbox("K_TopWb", 0.75, 31.6, 1.14, 34.0, 2.75, 2.9, "stone")
wbox("K_TopWf", 2.46, 31.6, 2.9, 34.0, 2.75, 2.9, "stone")
wbox("K_TopS", 2.75, 36.72, 10.25, 38.875, 2.75, 2.9, "stone", bevel=0.01)
for t in (33.0, 35.0):
    wbox(f"K_GrooveW{t}", 2.74, t - 0.015, 2.77, t + 0.015, 0.35, 2.73, "metal")
for t in (31.6, 33.4, 35.4, 37.4):
    wbox(f"K_HandleW{t}", 2.76, t - 0.4, 2.8, t + 0.4, 2.5, 2.55, "metal")
for x in (4.75, 6.75, 8.75):
    wbox(f"K_GrooveS{x}", x - 0.015, 36.86, x + 0.015, 36.89, 0.35, 2.73, "metal")
for x in (3.75, 5.75, 7.75, 9.5):
    wbox(f"K_HandleS{x}", x - 0.4, 36.83, x + 0.4, 36.86, 2.5, 2.55, "metal")
wbox("K_SplashW1", 0.75, 31.05, 0.8, 32.0, 2.9, 4.6, "stone")
wbox("K_SplashW2", 0.75, 36.0, 0.8, 38.875, 2.9, 4.6, "stone")
wbox("K_SplashS", 0.75, 38.82, 10.25, 38.875, 2.9, 4.6, "stone")
for x0, x1 in ((0.75, 4.95), (7.45, 10.25)):
    wbox(f"K_Wall{x0}", x0, 37.6, x1, 38.875, 4.75, 7.2, "cabinet", bevel=0.01)
    wbox(f"K_UnderGlow{x0}", x0 + 0.1, 37.62, x1 - 0.1, 37.7, 4.71, 4.75, GL_STRIP)
wbox("K_Hob", 5.0, 37.25, 7.4, 38.55, 2.9, 2.93, M_BLACKGLASS)
for k, (x, t) in enumerate([(5.55, 37.6), (6.85, 37.6), (5.55, 38.2), (6.85, 38.2)]):
    wcyl(f"K_Burner{k}", x, t, 2.93, 2.935, 0.28, paint("BurnerRing", (0.15, 0.15, 0.15), 0.4), verts=32)
wbox("K_Hood", 5.0, 37.35, 7.4, 38.875, 5.6, 6.0, M_STEEL, bevel=0.02)
wbox("K_Chimney", 5.75, 38.0, 6.65, 38.875, 6.0, 10.0, M_STEEL)
wbox("K_Fridge", 8.25, 28.7, 10.2, 31.0, 0.0, 6.2, M_STEEL, bevel=0.03)
for zz in ((3.6, 5.8), (0.6, 3.3)):
    wbox(f"K_FridgeHandle{zz[0]}", 8.17, 29.0, 8.22, 29.1, zz[0], zz[1], "metal")
wbox("K_FridgeLine", 8.22, 28.75, 8.25, 30.95, 3.45, 3.48, "metal")
wbox("K_Pantry", 8.25, 28.7, 10.2, 31.0, 6.3, 8.3, "cabinet", bevel=0.01)
wbox("K_Breakfast", 0.75, 27.15, 5.0, 28.1, 0.0, 3.4, "cabinet", bevel=0.01)
wbox("K_BreakfastTop", 0.75, 26.85, 5.25, 28.15, 3.4, 3.55, "stone", bevel=0.01)
for x in (1.9, 3.9):
    bar_stool(f"Stool{x}", x, 26.25)
place("pg_platter", 1.75, 35.6, "E", z=2.9, w=0.75)
place("pg_board", 1.0, 36.6, "E", z=2.9, w=0.9, variant=1)
place("pg_tray", 3.0, 27.6, z=3.55, w=1.0)
for k, (dx, dt_) in enumerate([(-0.12, -0.05), (0.12, 0.08), (0.0, -0.18)]):
    fruit(f"Fruit_K{k}", 3.0 + dx, 27.6 + dt_, 3.6, ("apple", "orange", "lemon")[k])
place("pg_jug", 8.6, 37.5, z=2.9, h=0.65, variant=0)
place("pg_teapot", 9.85, 37.9, "N", z=2.9, w=0.8)
for k, x in enumerate((3.3, 3.6)):
    place("pg_cups", x, 38.3, z=2.9, h=0.25, variant=k)
place("pg_orchid", 1.3, 35.0, z=2.9, h=1.2)
place("pg_glasses", 4.3, 38.35, z=2.9, h=0.85)
place("pg_utensils", 1.3, 37.9, z=2.9, h=1.0)
place("pg_mortar", 1.45, 37.2, z=2.9, h=0.4)
place("pg_microwave", 8.5, 38.05, "N", z=2.9, w=1.8)
place("pg_kitchen_sink", 1.8, 32.8, "E", z=2.24, w=2.4)
place("pg_pot", 4.0, 37.4, z=4.75, h=0.45, variant=1)
for x, t in [(4.5, 31.0), (4.5, 34.8), (8.0, 34.2), (6.0, 28.6)]:
    downlight(x, t, 30)

# ---- STAIR & passages ---------------------------------------------------
light("StairLight", "POINT", 5.0, 22.6, 15.5, 0, 60, (1.0, 0.78, 0.55), 0.6)
place("pg_fig", 2.0, 19.0, z=8 * r, h=4.0)
frame_art("Art_Stair", 0.8, 22.6, "E", 2.6, 3.4, 10.0)

# ---- BATHS ---------------------------------------------------------------
def tiles(n, x0, t0, x1, t1, h=6.9):
    wbox(n, x0, t0, x1, t1, 0.0, h, "bathtile")


def wc(name, x, t, face):
    place("pg_toilet", x, t, face, d=2.2, name=name)


def vanity(name, x0, t0, x1, t1, bx, bt, tap):
    wbox(name + "_body", x0, t0, x1, t1, 1.2, 2.75, "wood", bevel=0.02)
    wbox(name + "_top", x0, t0, x1, t1, 2.75, 2.85, "stone", bevel=0.01)
    place("pg_basin", bx, bt, tap, z=2.85, w=1.9, name=name + "_basin")


# Bath 1
tiles("T1_N", 3.2, 13.125, 9.25, 13.175)
tiles("T1_S", 0.75, 17.075, 9.25, 17.125)
tiles("T1_W", 0.75, 13.125, 0.8, 17.125, 6.0)
tiles("T1_E", 9.2, 13.125, 9.25, 17.125)
vanity("V1", 0.8, 15.6, 3.0, 17.075, 1.9, 16.3, "N")
wbox("V1_mirrorglow", 0.95, 17.05, 2.85, 17.075, 3.95, 6.55, GL_STRIP)
wbox("V1_mirror", 1.0, 17.0, 2.8, 17.05, 4.0, 6.5, M_MIRROR)
wc("WC1", 4.4, 15.95, "N")
wbox("Shower1_glass", 6.4, 13.4, 6.45, 16.2, 0.1, 6.8, M_GLASS)
wbox("Shower1_profile", 6.38, 13.4, 6.47, 16.2, 6.8, 6.85, "metal")
place("pg_shower", 7.85, 16.2, "N", z=6.6, d=1.75, name="Shower1_head")
wbox("Towel1_rail", 4.0, 13.2, 5.6, 13.25, 4.6, 4.65, "metal")
wbox("Towel1", 4.2, 13.2, 5.4, 13.32, 3.0, 4.65, "fabric2", bevel=0.03)
downlight(4.6, 15.1, 25)
# Bath 2
tiles("T2_N", 24.25, 0.75, 28.25, 0.8)
tiles("T2_S", 26.9, 7.7, 28.25, 7.75)
tiles("T2_W", 24.25, 0.75, 24.3, 7.75)
tiles("T2_E", 28.2, 0.75, 28.25, 7.75, 6.0)
wc("WC2", 27.1, 1.85, "W")
vanity("V2", 26.95, 4.6, 28.2, 6.9, 27.55, 5.75, "W")
wbox("V2_mirrorglow", 28.175, 4.75, 28.2, 6.75, 3.95, 5.95, GL_STRIP)
wbox("V2_mirror", 28.13, 4.8, 28.18, 6.7, 4.0, 5.9, M_MIRROR)
wbox("Shower2_glass", 24.3, 3.55, 25.6, 3.6, 0.1, 6.8, M_GLASS)
place("pg_shower", 25.1, 1.61, "S", z=6.6, d=1.72, name="Shower2_head")
downlight(26.2, 4.4, 25)

# ---- BEDROOM 1 ------------------------------------------------------------
rug("Rug_Bed1", 2.0, 5.0, 9.0, 11.0)
wbox("Accent_Bed1", 0.75, 0.75, 13.5, 0.79, 0.0, 10.0, "accent")
frame_art("Art_Bed1", 5.5, 0.8, "S", 4.4, 2.2, 6.6)
wbox("Wardrobe1", 11.5, 0.75, 13.5, 6.75, 0.0, 8.0, "wood", bevel=0.01)
for t in (2.25, 3.75, 5.25):
    wbox(f"Wardrobe1_g{t}", 11.48, t - 0.015, 11.51, t + 0.015, 0.1, 7.9, "metal")
for t in (2.05, 2.45, 5.05, 5.45):
    wbox(f"Wardrobe1_h{t}", 11.44, t - 0.03, 11.48, t + 0.03, 3.0, 5.0, "metal")
wbox("Bench1", 3.5, 8.45, 7.5, 9.75, 0.4, 1.55, "fabric2", bevel=0.1, sub=1)
wbox("Bench1_legs", 3.7, 8.6, 7.3, 9.6, 0.0, 0.4, "metal")
place("pg_monstera", 12.9, 7.6, h=3.2)
curtain("Drape_B1A", 0.95, 2.45, 0.95, 3.25)
curtain("Drape_B1B", 0.95, 9.05, 0.95, 10.3)
wbox("Rod_B1", 0.9, 2.3, 1.0, 10.45, 9.45, 9.55, "metal", C_FIX)
for k, x in enumerate((1.5, 9.6)):
    table_lamp(f"Lamp_B1{k}", x, 1.6, 1.9, h=1.7)
floor_lamp("FloorLamp_B1", 1.3, 11.9)
for x, t in [(3.5, 3.5), (9.5, 3.5), (3.5, 10.2), (9.5, 10.2)]:
    downlight(x, t, 30)

# ---- BEDROOM 2 ------------------------------------------------------------
rug("Rug_Bed2", 15.6, 5.0, 22.2, 10.2)
wbox("Accent_Bed2", 13.875, 0.75, 23.875, 0.79, 0.0, 10.0, "accent")
frame_art("Art_Bed2", 18.875, 0.8, "S", 3.6, 2.0, 6.6)
wbox("Wardrobe2", 18.2, 10.75, 24.2, 12.75, 0.0, 8.0, "wood", bevel=0.01)
for x in (19.7, 21.2, 22.7):
    wbox(f"Wardrobe2_g{x}", x - 0.015, 10.73, x + 0.015, 10.76, 0.1, 7.9, "metal")
for x in (19.5, 19.9, 22.5, 22.9):
    wbox(f"Wardrobe2_h{x}", x - 0.03, 10.69, x + 0.03, 10.73, 3.0, 5.0, "metal")
wbox("Bench2", 16.9, 8.2, 20.9, 9.4, 0.4, 1.55, "fabric2", bevel=0.1, sub=1)
wbox("Bench2_legs", 17.1, 8.35, 20.7, 9.25, 0.0, 0.4, "metal")
wbox("Desk2", 26.65, 8.7, 28.25, 12.4, 2.4, 2.55, "wood", bevel=0.01)
for t in (8.85, 12.25):
    wbox(f"Desk2_leg{t}", 26.75, t - 0.05, 28.15, t + 0.05, 0.0, 2.4, "metal")
table_lamp("Lamp_Desk2", 27.7, 9.3, 2.55, h=1.5)
books("Books_Desk", 27.85, 11.5, 2.55, "W", n=6, seed=9)
place("pg_echeveria", 27.6, 12.1, z=2.55, h=0.5)
wbox("Blind_B2", 28.05, 8.0, 28.15, 12.0, 8.0, 9.6, "curtain", bevel=0.02)
floor_lamp("FloorLamp_B2", 14.4, 8.4)
for k, x in enumerate((14.75, 23.0) if have_user("user_bed_wood") else (14.95, 22.8)):
    table_lamp(f"Lamp_B2{k}", x, 1.6, 1.9, h=1.7)
for x, t in [(16, 3), (22, 3), (16, 9.8), (22, 9.8), (26.0, 10.4)]:
    downlight(x, t, 30)

# style-specific bedroom pieces
USER_BEDS = have_user("user_bed_tufted") and have_user("user_bed_wood")
USER_VANITY = have_user("user_console_wave") and have_user("user_mirror_arch")
if USER_BEDS:      # the client's beds: tufted king in Bedroom 1, wooden queen in Bedroom 2
    place("user_bed_tufted", 5.5, 4.5, "S", w=6.6, name="Bed1_user")
    place("user_bed_wood", 18.875, 4.3, "S", d=6.9, name="Bed2_user")
if USER_VANITY:    # the client's wave console with the arched mirror above: Bedroom 1 dressing nook
    place("user_console_wave", 6.5, 12.15, "N", w=4.6, name="Console_B1")
    place("user_mirror_arch", 6.5, 12.68, "N", z=3.3, h=4.0, name="Mirror_B1")
for sname in CORE["STYLES"]:
    c = C_STYLE[sname]
    if not USER_BEDS:
        bed(f"Bed1_{sname}", 5.5, 4.4, 6.0, sname, c)
        bed(f"Bed2_{sname}", 18.875, 4.4, 5.0, sname, c)
    place("ceiling_fan", 6.6, 6.75, z=H - 1.69, c=c)
    place("ceiling_fan", 19.5, 6.4, z=H - 1.69, c=c)
for sname in ("modern", "scandinavian"):
    c = C_STYLE[sname]
    if not USER_VANITY:
        dresser(f"Dresser1_{sname}", 6.5, 12.0, "N", 4.2, c)
NS_B2 = (14.75, 23.0) if USER_BEDS else (14.95, 22.8)
for k, (x, t) in enumerate([(1.5, 1.6), (9.6, 1.6), (NS_B2[0], 1.6), (NS_B2[1], 1.6)]):
    nightstand(f"NS_M{k}", x, t, C_STYLE["modern"])
    nightstand(f"NS_S{k}", x, t, C_STYLE["scandinavian"], w_=1.5)
    nightstand(f"NS_L{k}", x, t, C_STYLE["luxury"], w_=1.6, h_=2.0)
c = C_STYLE["modern"]
place("pg_chair_leya", 2.4, 10.4, "E", c=c, s=1.0, variant=0)
chair_proc("DeskChairM", 25.9, 10.5, "E", c)
if not USER_VANITY:
    place("pg_vase", 5.2, 12.1, z=2.55, c=c, h=1.0, variant=1)
c = C_STYLE["scandinavian"]
place("pg_chair_zion", 2.4, 10.4, "E", c=c, s=1.0)
dining_chair("DeskChairS", 25.9, 10.5, "E", c, "scandinavian")
if not USER_VANITY:
    standing_frame("Frame_B1", 7.8, 12.1, 2.55, "N", 0.6, 0.8, c, 2.2)
c = C_STYLE["luxury"]
place("pg_chair_leya", 2.4, 10.2, "E", c=c, s=1.0, variant=0)
place("pg_chair_leya", 3.6, 11.0, "E", c=c, s=1.0, variant=1)
dining_chair("DeskChairL", 25.9, 10.5, "E", c, "luxury")
if not USER_VANITY:
    dresser("Dresser1_luxury", 6.5, 12.0, "N", 4.4, c)
    place("pg_jug", 5.2, 11.9, z=2.55, c=c, h=0.9, variant=2)
    wall_mirror("Mirror_B1L", 6.5, 12.7, "N", 5.6, 2.6, 2.0, c)

# ---- PARKING / PORCH ------------------------------------------------------
planter_box("PlanterBox", 20.2, 39.2, "N", 1.9)
place("pg_agave", 20.2, 39.2, "N", z=1.4, h=1.6)
place("pg_fig", 26.9, 29.95, h=4.5)
for k in range(17):                                   # slatted teak feature wall along the parking bay
    t0 = 30.2 + k * 0.52
    wbox(f"ParkSlat{k}", 28.05, t0, 28.25, t0 + 0.32, 0.0, 8.0, M_WOODCHOP, bevel=0.01)
wbox("ParkPlanter", 27.3, 30.2, 28.05, 39.0, 0.0, 1.3, "stone", bevel=0.02)
for k, t_ in enumerate((31.5, 34.0, 36.5, 38.4)):
    place("pg_agave", 27.7, t_, z=1.3, h=1.5)
place("pg_agave", 16.8, 34.8, h=2.0)
wbox("ParkLamp", 27.95, 34.0, 28.05, 34.6, 6.4, 7.0, GL_WARM)
light("ParkLampL", "POINT", 27.8, 34.3, 6.7, 0, 25, (1.0, 0.75, 0.45), 0.2)
downlight(24.6, 33.5, 25)
place("tree_small_02", -7.0, 48.0, h=15)
place("tree_small_02", 36.0, 47.0, h=13, rot=140)

# ================================================================ world ===
w = sc.world
nt = w.node_tree
nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputWorld")
bg = nt.nodes.new("ShaderNodeBackground")
bg.name = "SkyStrength"
tc = nt.nodes.new("ShaderNodeTexCoord")
skies = {}
for key, hdr in (("SkyM", "qwantani_morning_puresky"), ("SkyN", "qwantani_noon_puresky"),
                 ("SkyS", "qwantani_sunset_puresky"), ("SkyX", "qwantani_night_puresky")):
    im = bpy.data.images.load(os.path.join(A, "hdri", f"{hdr}_2k.hdr"), check_existing=True)
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.name = key + "_map"
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    en = nt.nodes.new("ShaderNodeTexEnvironment")
    en.name = key
    en.image = im
    nt.links.new(mp.outputs["Vector"], en.inputs["Vector"])
    skies[key] = en
    # where is the sun in this HDRI? brightest column -> azimuth (Blender equirect: u = atan2(y,-x)/2pi + .5)
    try:
        import numpy as np
        px = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)
        lum = px[..., :3].sum(-1)
        yy, xx = np.unravel_index(np.argmax(lum), lum.shape)
        w[key + "_az"] = (xx / im.size[0] - 0.5) * 2 * math.pi
    except Exception as e:
        print("hdri az", e)


def mix(name, a, b):
    m = nt.nodes.new("ShaderNodeMix")
    m.name = name
    m.data_type = "RGBA"
    nt.links.new(a, m.inputs[6])
    nt.links.new(b, m.inputs[7])
    return m
m1 = mix("MixMN", skies["SkyM"].outputs["Color"], skies["SkyN"].outputs["Color"])
m2 = mix("MixS", m1.outputs[2], skies["SkyS"].outputs["Color"])
m3 = mix("MixX", m2.outputs[2], skies["SkyX"].outputs["Color"])
nt.links.new(m3.outputs[2], bg.inputs["Color"])
nt.links.new(bg.outputs[0], out.inputs["Surface"])

# ============================================================== cameras ===
def cam(name, pos, tgt, lens=18, c=C_TOUR):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.clip_start = 0.03
    cd.clip_end = 400
    co = bpy.data.objects.new(name, cd)
    co.location = W(*pos)
    co.rotation_euler = (W(*tgt) - co.location).to_track_quat("-Z", "Y").to_euler()
    c.objects.link(co)
    return co

HERO = {
    "living": ((15.5, 25.8, 5.0), (25.0, 15.5, 3.6), 16),
    "dining": ((21.0, 24.4, 5.2), (13.0, 19.5, 2.6), 17),
    "kitchen": ((7.3, 29.0, 5.3), (2.5, 37.5, 3.0), 15),
    "bedroom1": ((11.0, 11.6, 5.2), (4.0, 2.5, 3.0), 15),
    "bedroom2": ((25.6, 10.3, 5.2), (17.0, 3.2, 3.0), 15),
    "pooja": ((12.9, 26.0, 5.0), (13.0, 34.0, 4.2), 22),
    "foyer": ((21.8, 37.6, 5.0), (17.2, 29.8, 4.2), 17),
    "bath1": ((8.9, 13.6, 5.4), (2.0, 16.5, 3.6), 14),
    "stair": ((13.5, 25.0, 5.0), (4.0, 21.0, 5.5), 16),
    "front": ((22.0, 70.0, 6.0), (14.0, 25.0, 8.0), 26),
}
for k, (p, t_, l) in HERO.items():
    cam(f"Cam_{k}", p, t_, l)
DOLL = ((40.0, 72.0, 56.0), (14.5, 21.0, 0.0), 30)
cam("Cam_Dollhouse", *DOLL)
ws = bpy.data.objects.new("Walk_Start", None)
ws.location = W(18.0, 45.0, 5.25)
ws.rotation_euler = (math.radians(90), 0, 0)
C_TOUR.objects.link(ws)

# ----------------------------------------------------------------- tour ---
FPS = 24
TOUR = [  # camera (x,t,z), look-at (x,t,z), move seconds, hold seconds, label
    ((18.0, 54.0, 5.4), (18.0, 30.0, 6.0), 0, 3.0, "start"),
    ((18.0, 37.4, 5.2), (25.0, 35.0, 3.4), 6.5, 3.2, "parking"),
    ((18.2, 33.3, 5.2), (18.1, 26.0, 5.2), 3.5, 3.0, "foyer"),
    ((17.0, 25.0, 5.2), (25.0, 16.0, 3.8), 4.5, 3.5, "hall"),
    ((19.4, 23.6, 5.2), (13.5, 20.6, 2.8), 3.0, 3.0, "dining"),
    ((12.9, 26.3, 5.0), (13.0, 34.0, 4.0), 4.0, 3.2, "pooja"),
    ((7.3, 29.2, 5.2), (2.5, 37.2, 3.0), 3.8, 3.5, "kitchen"),
    ((8.2, 34.6, 5.0), (13.8, 36.6, 3.4), 3.2, 2.8, "store"),
    ((7.0, 30.0, 5.0), (3.5, 21.5, 5.6), 3.2, 3.2, "stair"),
    ((11.25, 16.2, 5.2), (11.25, 9.0, 5.0), 5.0, 0.0, None),
    ((10.8, 10.8, 5.2), (4.5, 2.8, 2.8), 2.8, 3.5, "bed1"),
    ((10.4, 7.4, 5.0), (6.3, 12.7, 3.5), 2.6, 2.2, None),     # turn to the dressing nook
    ((2.6, 11.3, 5.2), (5.2, 16.6, 3.4), 3.2, 3.0, "bath1"),
    ((11.25, 12.0, 5.2), (11.25, 18.0, 5.2), 4.0, 0.0, None),
    ((14.6, 15.0, 5.2), (16.3, 9.0, 5.0), 2.4, 0.0, None),
    ((16.6, 11.4, 5.2), (20.5, 2.5, 2.8), 2.6, 3.5, "bed2"),
    ((24.2, 10.6, 5.2), (26.4, 4.2, 3.8), 3.2, 3.0, "bath2"),
    ((16.3, 14.0, 5.2), (22.0, 20.0, 5.0), 4.6, 0.0, None),
    ((20.6, 21.5, 5.2), (28.0, 20.4, 5.0), 3.2, 1.6, None),
    (DOLL[0], DOLL[1], 8.0, 4.0, "end"),
]
LABELS = {
    "start": ("Samrat City  ·  Plot 54(S) & 55", "East-facing home on a 23'6\" road", "2 bedrooms  ·  2 baths  ·  pooja  ·  1,131 sq ft plinth"),
    "parking": ("Bike Parking & Porch", "105 sq ft  ·  7'3\" x 10'7\" + porch", "Covered, gated parking for two bikes"),
    "foyer": ("Foyer", "24 sq ft  ·  4'9\" x 5'0\"", "Built-in sitting bench to greet guests"),
    "hall": ("Living Hall", "289 sq ft  ·  18'6\" wide", "9'6\" picture window catches the morning sun"),
    "dining": ("Dining", "In the hall, steps from the kitchen", "Six-seat table, set for dinner"),
    "pooja": ("Pooja Room", "25 sq ft  ·  5'0\" x 5'0\"", "Dedicated prayer room with a backlit mandir"),
    "kitchen": ("Kitchen", "102 sq ft  ·  9'6\" x 10'9\"", "L-shaped stone counter, window over the sink"),
    "store": ("Store", "22 sq ft  ·  5'0\" x 4'6\"", "Walk-in pantry right off the kitchen"),
    "stair": ("Staircase & Breakfast Bar", "94 sq ft", "U-shaped stair to the terrace and head room"),
    "bed1": ("Bedroom 1", "153 sq ft  ·  12'9\" x 12'0\"", "Tufted king bed, dressing nook with arched mirror"),
    "bath1": ("Bath 1  (attached)", "34 sq ft  ·  8'6\" x 4'0\"", "Glass walk-in shower with a rain head"),
    "bed2": ("Bedroom 2", "140 sq ft  ·  10'0\" x 12'0\" + study bay", "Oak queen bed, study desk by the east window"),
    "bath2": ("Bath 2  (attached)", "28 sq ft  ·  4'0\" x 7'0\"", "Compact shower room with a ventilator"),
    "end": ("The whole home", "29' x 39'7\" ground floor", "Ready for a future first floor"),
}
tour_cam = cam("Cam_Tour", TOUR[0][0], TOUR[0][1], 20)
tour_cam.data.sensor_width = 36
target = bpy.data.objects.new("Tour_Target", None)
C_TOUR.objects.link(target)
tour_cam.rotation_euler = (0, 0, 0)
tc_ = tour_cam.constraints.new("TRACK_TO")
tc_.target = target
tc_.track_axis = "TRACK_NEGATIVE_Z"
tc_.up_axis = "UP_Y"

f = 1
holds = []
rise_frame = None
for i, (p, t_, mv, hold, lab) in enumerate(TOUR):
    f += int(mv * FPS)
    if lab == "end":
        rise_frame = f - int(mv * FPS)
    for fr in ([f, f + int(hold * FPS)] if hold else [f]):
        tour_cam.location = W(*p)
        target.location = W(*t_)
        tour_cam.keyframe_insert("location", frame=fr)
        target.keyframe_insert("location", frame=fr)
    if lab:
        holds.append((lab, f, f + int(hold * FPS)))
    f += int(hold * FPS)
END = f + 12
sc.frame_start, sc.frame_end = 1, END
sc.render.fps = FPS
for ob in (tour_cam, target):
    for fc in ob.animation_data.action.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"

# labels: lower-left card parented to the camera
M_LTXT = bpy.data.materials.new("LabelText")
M_LTXT.use_nodes = True
ntl = M_LTXT.node_tree
ntl.nodes.clear()
e_ = ntl.nodes.new("ShaderNodeEmission")
e_.inputs[0].default_value = (1, 1, 1, 1)
e_.inputs[1].default_value = 1.6
o_ = ntl.nodes.new("ShaderNodeOutputMaterial")
ntl.links.new(e_.outputs[0], o_.inputs["Surface"])
M_LACC = paint("LabelAccent", (0.95, 0.7, 0.35), 0.5)
M_LACC.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (0.95, 0.65, 0.3, 1)
M_LACC.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 1.5
M_LBG = bpy.data.materials.new("LabelCard")
M_LBG.use_nodes = True
ntb = M_LBG.node_tree
ntb.nodes.clear()
tb = ntb.nodes.new("ShaderNodeBsdfTransparent")
eb = ntb.nodes.new("ShaderNodeEmission")
eb.inputs[0].default_value = (0.02, 0.025, 0.03, 1)
eb.inputs[1].default_value = 1.0
mb = ntb.nodes.new("ShaderNodeMixShader")
mb.inputs[0].default_value = 0.68
ob_ = ntb.nodes.new("ShaderNodeOutputMaterial")
ntb.links.new(tb.outputs[0], mb.inputs[1])
ntb.links.new(eb.outputs[0], mb.inputs[2])
ntb.links.new(mb.outputs[0], ob_.inputs["Surface"])
M_LBG.surface_render_method = "BLENDED"

dist = 0.5
half_w = dist * 18 / tour_cam.data.lens        # sensor 36 mm
half_h = half_w * 9 / 16


def cam_only(ob):
    for a in ("visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter", "visible_shadow"):
        setattr(ob, a, False)


def hide_key(ob, frames_visible, total_end):
    """Keyframe hide_render/hide_viewport so ob is visible only inside the given frame range."""
    a, b = frames_visible
    for fr, hid in ((1, True), (a, False), (b, True)):
        ob.hide_render = ob.hide_viewport = hid
        ob.keyframe_insert("hide_render", frame=fr)
        ob.keyframe_insert("hide_viewport", frame=fr)


for lab, a, b in holds:
    title, size, point = LABELS[lab]
    group = []
    x0 = -half_w + 0.035
    y0 = -half_h + 0.035
    card_w, card_h = 0.42, 0.115
    me = _mesh_box("card", card_w, card_h, 0.001)
    card = bpy.data.objects.new(f"Label_{lab}_card", me)
    card.data.materials.append(M_LBG)
    card.location = (x0 + card_w / 2, y0 + card_h / 2, -dist - 0.002)
    group.append(card)
    acc = bpy.data.objects.new(f"Label_{lab}_bar", _mesh_box("bar", 0.006, card_h - 0.02, 0.001))
    acc.data.materials.append(M_LACC)
    acc.location = (x0 + 0.012, y0 + card_h / 2, -dist - 0.001)
    group.append(acc)
    for k, (txt, size_, dy) in enumerate(((title, 0.03, 0.073), (size, 0.017, 0.043), (point, 0.017, 0.017))):
        td = bpy.data.curves.new(f"Label_{lab}_{k}", "FONT")
        td.body = txt
        td.size = size_
        td.materials.append(M_LTXT if k != 1 else M_LACC)
        to = bpy.data.objects.new(f"Label_{lab}_{k}", td)
        to.location = (x0 + 0.03, y0 + dy, -dist)
        group.append(to)
    for ob in group:
        C_TOUR.objects.link(ob)
        ob.parent = tour_cam
        cam_only(ob)
        hide_key(ob, (max(2, a - 6), b), END)

# rise to the dollhouse: ceilings, roof and ceiling fixtures go, walls swap to the 8' cut
for cname in ("FP_Ceilings", "Roof", "CeilingFixtures"):
    for ob in list(bpy.data.collections[cname].all_objects):
        if ob.type != "LIGHT":
            hide_key(ob, (1, rise_frame), END)
for sname in CORE["STYLES"]:
    for ob in list(C_STYLE[sname].all_objects):
        if ob.name.startswith(("PH_ceiling_fan", "PH_Chandelier", "PH_modern_ceiling_lamp", "Pendant_")) or \
                (ob.parent and ob.parent.name.startswith(("PH_ceiling_fan", "PH_Chandelier", "PH_modern_ceiling_lamp", "Pendant_"))):
            hide_key(ob, (1, rise_frame), END)
hide_key(bpy.data.objects["Walls"], (1, rise_frame), END)
cutw = bpy.data.objects["Walls_Cutaway"]
bpy.data.collections["FP_PlanWalls"].hide_render = bpy.data.collections["FP_PlanWalls"].hide_viewport = False
for fr, hid in ((1, True), (rise_frame, False)):
    cutw.hide_render = cutw.hide_viewport = hid
    cutw.keyframe_insert("hide_render", frame=fr)
    cutw.keyframe_insert("hide_viewport", frame=fr)
sc["tour_rise_frame"] = rise_frame
os.makedirs(os.path.dirname(opt["out"]), exist_ok=True)
json.dump({"fps": FPS, "end": END, "rise": rise_frame, "holds": holds, "labels": LABELS},
          open(os.path.join(os.path.dirname(opt["out"]), "tour_meta.json"), "w"), indent=1)
sc["tour_holds"] = json.dumps(holds)

# =========================================================== engine / UI ===
sc.render.engine = "BLENDER_EEVEE_NEXT"
ee = sc.eevee
ee.taa_render_samples = 64
ee.use_shadows = True
for k_, v_ in (("shadow_ray_count", 1), ("shadow_step_count", 6), ("use_raytracing", True), ("ray_tracing_method", "SCREEN")):
    try:
        setattr(ee, k_, v_)
    except (AttributeError, TypeError):
        pass
for k_, v_ in (("use_fast_gi", True), ("fast_gi_method", "GLOBAL_ILLUMINATION"), ("use_shadow_jitter_viewport", True)):
    try:
        setattr(ee, k_, v_)
    except (AttributeError, TypeError):
        pass
sc.cycles.samples = 64
sc.cycles.use_denoising = True
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Base Contrast"
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.camera = tour_cam
sc.render.image_settings.file_format = "PNG"
sc.sync_mode = "AUDIO_SYNC"

code = open(os.path.join(HERE, "home_core.py")).read()
tx = bpy.data.texts.new("home_tour_core.py")
tx.from_string(code)
tx.use_module = True
readme = bpy.data.texts.new("READ_ME_home_tour.txt")
readme.from_string(
    "HOME TOUR\n=========\nAllow Python auto-run when opening (or Text editor > home_tour_core.py > Run Script).\n"
    "3D Viewport > N sidebar > 'Home Tour' tab:\n"
    "  Style buttons   Modern / Scandinavian / Warm Luxury\n"
    "  Time of day     6 = sunrise, 17.5 = sunset, 21 = night (lamps and ceiling lights come on)\n"
    "  Walk (WASD)     first person from the gate: WASD move, mouse look, E/Q up/down, Shift fast, click/Enter to stop\n"
    "  Dollhouse       roof off, top-down cutaway\n"
    "  Start Tour      camera walks room by room with labels and code-generated music; Mute toggles it\n"
    "Viewport: set Viewport Shading to 'Rendered' (Eevee) for lighting; Cycles for final stills.\n")
for scr in bpy.data.screens:
    for area in scr.areas:
        if area.type == "VIEW_3D":
            sp = area.spaces.active
            sp.shading.type = "MATERIAL"
            sp.shading.use_scene_world = True
            sp.shading.use_scene_lights = True
            sp.clip_start = 0.02
            sp.lens = 24

CORE["apply_style"]("modern")
CORE["apply_time"](10.0)
sc.home_time_slider = 10.0
bpy.context.view_layer.update()
os.makedirs(os.path.dirname(opt["out"]), exist_ok=True)
bpy.ops.file.make_paths_relative()
bpy.ops.wm.save_as_mainfile(filepath=opt["out"], relative_remap=True)
print("SAVED", opt["out"], "frames", END, "rise", rise_frame, "holds", holds)
