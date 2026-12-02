"""Kerala-style additions for build_house.py: Mangalore-tile hip and skirt roofs, gabled porches with
carved barge boards, carved timber fringes under the eaves, turned teak columns and timber pergolas.

Usage:  python3 kerala_ext.py house.json [build_house.py flags...]
Reads the "kerala" block of house.json; everything else is handled by build_house.py.
"""
import importlib.util
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BH_PATH = os.environ.get("BUILD_HOUSE", os.path.expanduser("~/.blender-house-render/build_house.py"))
spec_ = importlib.util.spec_from_file_location("build_house", BH_PATH)
bh = importlib.util.module_from_spec(spec_)
spec_.loader.exec_module(bh)

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

L, P, G = bh.L, bh.P, bh.G

# ------------------------------------------------------------------ materials
_orig_make_mat = bh.make_mat


# Poly Haven (CC0) textures, fetched by fetch_polyhaven.py: key -> (asset id, metres per tile, bump strength, uv)
TEX_DIR = os.environ.get("KERALA_TEXTURES", os.path.join(HERE, "textures"))
POLYHAVEN = {
    "roof_tile": ("clay_roof_tiles_03", 1.6, 0.0, True),
    "render_white": ("white_plaster_02", 2.5, 0.25, False),
    "render_grey": ("plaster_grey_04", 2.5, 0.3, False),
    "brick": ("large_red_bricks", 1.4, 0.5, False),
    "asphalt": ("asphalt_02", 4.0, 0.3, False),
    "teak": ("teak_veneer", 0.9, 0.1, False),
    "wood_dark": ("black_walnut_veneer_01", 0.9, 0.1, False),
    "soffit_wood": ("roof_planks", 2.0, 0.3, False),
    "coping": ("granite_tile_04", 2.0, 0.2, False),
    "stone": ("granite_wall", 1.5, 0.4, False),
    "paver": ("concrete_pavement", 3.0, 0.3, False),
}


GAIN = {"render_white": 1.45, "render_grey": 1.1}


def polyhaven_mat(key):
    pid, size, bump, use_uv = POLYHAVEN[key]
    d = os.path.join(TEX_DIR, pid)
    m = bpy.data.materials.new("H_" + key)
    nt, bs, out = bh._nodes(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / size, 1 / size, 1 / size)
    nt.links.new(tc.outputs["UV" if use_uv else "Object"], mp.inputs["Vector"])

    def img(name, colour):
        p = os.path.join(d, name + ".jpg")
        if not os.path.exists(p):
            return None
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(p, check_existing=True)
        n.image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        if not use_uv:
            n.projection = "BOX"
            n.projection_blend = 0.3
        nt.links.new(mp.outputs[0], n.inputs["Vector"])
        return n

    diff = img("diff", True)
    gain = GAIN.get(key, 1.0)
    if gain != 1.0:
        nt.links.new(bh._mixc(nt, 1.0, diff.outputs["Color"], (gain, gain, gain), "MULTIPLY"), bs.inputs["Base Color"])
    else:
        nt.links.new(diff.outputs["Color"], bs.inputs["Base Color"])
    r = img("rough", False)
    if r:
        nt.links.new(r.outputs["Color"], bs.inputs["Roughness"])
    if use_uv:
        nm = img("nor", False)
        if nm:
            nn = nt.nodes.new("ShaderNodeNormalMap")
            nn.inputs["Strength"].default_value = 1.0
            nt.links.new(nm.outputs["Color"], nn.inputs["Color"])
            nt.links.new(nn.outputs[0], bs.inputs["Normal"])
    elif bump:
        dp = img("disp", False)
        if dp:
            bh._bump(nt, bs, dp.outputs["Color"], bump, 0.02)
    return m


def make_mat(key):
    if key in POLYHAVEN and os.environ.get("KERALA_POLYHAVEN", "1") != "0" \
            and os.path.exists(os.path.join(TEX_DIR, POLYHAVEN[key][0], "diff.jpg")):
        return polyhaven_mat(key)
    if key != "roof_tile":
        return _orig_make_mat(key)
    m = bpy.data.materials.new("H_" + key)
    nt, bs, out = bh._nodes(m)
    I = bs.inputs
    s = bh._sx(nt, bh._coord(nt))
    z = s.outputs[2]
    xy = bh._math(nt, "ADD", s.outputs[0], s.outputs[1])
    # courses: rows of tiles stacked up the slope (constant z); each row casts a lip shadow on the next
    row = bh._math(nt, "FRACT", bh._math(nt, "DIVIDE", z, 0.135))
    # channels of Mangalore tiles running down the slope
    ch = bh._math(nt, "ABSOLUTE", bh._math(nt, "SINE", bh._math(nt, "MULTIPLY", xy, 2 * math.pi / 0.21)))
    # tile-to-tile colour variation from a coarse cell id
    cell = bh._combine(nt, bh._math(nt, "FLOOR", bh._math(nt, "DIVIDE", xy, 0.21)),
                       bh._math(nt, "FLOOR", bh._math(nt, "DIVIDE", z, 0.135)), 0.0)
    cn = bh._noise(nt, cell, 7.3, 1.0)
    big = bh._noise(nt, bh._coord(nt), 0.6, 3)
    base = bh._ramp4(nt, cn.outputs["Fac"], [(0.35, (0.20, 0.045, 0.018)), (0.65, (0.32, 0.075, 0.032))])
    weather = bh._ramp4(nt, big.outputs["Fac"], [(0.35, (0.78, 0.76, 0.74)), (0.7, (1.05, 1.0, 0.98))])
    col = bh._mixc(nt, 1.0, base, weather, "MULTIPLY")
    lip = bh._ramp4(nt, row, [(0.0, (0.55, 0.55, 0.55)), (0.18, (1.0, 1.0, 1.0))])
    col = bh._mixc(nt, 1.0, col, lip, "MULTIPLY")
    nt.links.new(col, I["Base Color"])
    I["Roughness"].default_value = 0.72
    h = bh._math(nt, "ADD", bh._math(nt, "MULTIPLY", ch, 0.5), row)
    bh._bump(nt, bs, h, 0.55, 0.02)
    return m


bh.make_mat = make_mat

# ------------------------------------------------------------------ geometry helpers
TILE_TH = 0.09


def surf(key, pts3):
    bm = G.bm(key, "roofsurf")
    bm.faces.new([bm.verts.new(p) for p in pts3])


def fringe(p0, p1, z, depth=0.16, step=0.14, outward=None):
    """Carved timber valance hanging under an eave edge from p0 to p1 (2D, metres), top at z."""
    d = p1 - p0
    ln = d.length
    if ln < 0.05:
        return
    u = d / ln
    n = Vector((-u.y, u.x))
    if outward is not None and n.dot(outward) < 0:
        n = -n
    # fascia board and the hanging band
    bh.obox("wood_dark", p0, u, 0, ln, -0.02, 0.025, z - 0.07, z + 0.04)
    band = z - 0.07
    k = 0
    a = step / 2
    while a < ln - step / 2:
        # alternating long and short drops, like a carved fringe
        dd = depth if k % 2 == 0 else depth * 0.55
        bh.obox("wood_dark", p0, u, a - 0.025, a + 0.025, -0.01, 0.015, band - dd, band)
        bh.cyl("wood_dark", *(p0 + u * a), band - dd - 0.035, 0.03, 0.035, 8)
        a += step
        k += 1


def hip_roof(r):
    x0, y0 = P(r["min"])
    x1, y1 = P(r["max"])
    ov = L(r.get("overhang", "3'"))
    pitch = math.radians(r.get("pitch", 26))
    tn = math.tan(pitch)
    zw = L(r["z"])                       # roof surface height over the wall line
    X0, Y0, X1, Y1 = x0 - ov, y0 - ov, x1 + ov, y1 + ov
    ze = zw - ov * tn
    corners = [Vector((X0, Y0)), Vector((X1, Y0)), Vector((X1, Y1)), Vector((X0, Y1))]
    if r.get("inner"):
        # skirt roof: rises from the eaves to the upper storey's walls
        ix0, iy0 = P(r["inner"]["min"])
        ix1, iy1 = P(r["inner"]["max"])
        zi = L(r["inner"]["z"])
        inner = [Vector((ix0, iy0)), Vector((ix1, iy0)), Vector((ix1, iy1)), Vector((ix0, iy1))]
        for i in range(4):
            j = (i + 1) % 4
            surf("roof_tile", [(*corners[i], ze), (*corners[j], ze), (*inner[j], zi), (*inner[i], zi)])
        bh.BUILD_PTS.extend([(c.x, c.y, ze) for c in corners])
    else:
        W, D = X1 - X0, Y1 - Y0
        h = min(W, D) / 2
        zr = ze + h * tn
        if W >= D:
            ra, rb = Vector((X0 + h, (Y0 + Y1) / 2)), Vector((X1 - h, (Y0 + Y1) / 2))
            surf("roof_tile", [(X0, Y0, ze), (X1, Y0, ze), (*rb, zr), (*ra, zr)])
            surf("roof_tile", [(X1, Y0, ze), (X1, Y1, ze), (*rb, zr)])
            surf("roof_tile", [(X1, Y1, ze), (X0, Y1, ze), (*ra, zr), (*rb, zr)])
            surf("roof_tile", [(X0, Y1, ze), (X0, Y0, ze), (*ra, zr)])
        else:
            ra, rb = Vector(((X0 + X1) / 2, Y0 + h)), Vector(((X0 + X1) / 2, Y1 - h))
            surf("roof_tile", [(X0, Y0, ze), (X1, Y0, ze), (*ra, zr)])
            surf("roof_tile", [(X1, Y0, ze), (X1, Y1, ze), (*rb, zr), (*ra, zr)])
            surf("roof_tile", [(X1, Y1, ze), (X0, Y1, ze), (*rb, zr)])
            surf("roof_tile", [(X0, Y1, ze), (X0, Y0, ze), (*ra, zr), (*rb, zr)])
        # ridge capping
        u = (rb - ra)
        if u.length > 0.01:
            bh.obox("roof_tile", ra, u.normalized(), -0.1, u.length + 0.1, -0.1, 0.1, zr, zr + 0.12)
        bh.BUILD_PTS.extend([(c.x, c.y, ze) for c in corners] + [(ra.x, ra.y, zr)])
    if r.get("fringe", True):
        c = Vector(((X0 + X1) / 2, (Y0 + Y1) / 2))
        for i in range(4):
            a, b = corners[i], corners[(i + 1) % 4]
            fringe(a, b, ze - TILE_TH, outward=((a + b) / 2 - c))


def gable_porch(r):
    """Gabled roof with carved barge boards on its open end(s); ridge along x or y."""
    x0, y0 = P(r["min"])
    x1, y1 = P(r["max"])
    ze, zr = L(r["z"]), L(r["ridge_z"])
    ov = L(r.get("overhang", "1'6\""))
    along_y = r.get("ridge", "y") == "y"
    if along_y:
        hw = (x1 - x0) / 2
        c0 = (x0 + x1) / 2
        e = hw + ov
        slope = (zr - ze) / hw
        zl = ze - ov * slope
        # two slopes, front to back
        surf("roof_tile", [(c0 - e, y0, zl), (c0, y0, zr), (c0, y1, zr), (c0 - e, y1, zl)])
        surf("roof_tile", [(c0, y0, zr), (c0 + e, y0, zl), (c0 + e, y1, zl), (c0, y1, zr)])
        bh.obox("roof_tile", Vector((c0, y0)), Vector((0, 1)), -0.05, y1 - y0, -0.1, 0.1, zr, zr + 0.13)
        ends = [(y0, -1)] + ([(y1, 1)] if r.get("both_ends") else [])
        for yy, sgn in ends:
            # barge boards with a carved fringe, in the vertical plane of the gable end
            for side in (-1, 1):
                for k in range(26):
                    t0, t1 = k / 26, (k + 1) / 26
                    pa = Vector((c0 + side * e * (1 - t0), zl + (zr - zl) * t0))
                    pb = Vector((c0 + side * e * (1 - t1), zl + (zr - zl) * t1))
                    thick = 0.34
                    quad = [(pa.x, pa.y - TILE_TH), (pb.x, pb.y - TILE_TH), (pb.x, pb.y - thick), (pa.x, pa.y - thick)]
                    bh.section_prism("wood_dark", [(-(q[0] - c0) if True else 0, q[1]) for q in quad],
                                     Vector((c0, yy - 0.06 * (1 if sgn < 0 else -1))), Vector((0, 1)), 0.06)
                    # scalloped teeth under the board
                    mid = (pa + pb) / 2
                    tooth = [(pa.x, pa.y - thick), (pb.x, pb.y - thick), (mid.x, mid.y - thick - (0.16 if k % 2 else 0.09))]
                    bh.section_prism("wood_dark", [(-(q[0] - c0), q[1]) for q in tooth],
                                     Vector((c0, yy - 0.04 * (1 if sgn < 0 else -1))), Vector((0, 1)), 0.03)
            # tie beam, king post and a small finial
            bh.abox("teak", c0 - hw, yy, ze - 0.22, c0 + hw, yy + 0.18 * (-sgn) * -1, ze)
            bh.abox("teak", c0 - 0.07, yy, ze, c0 + 0.07, yy + 0.14 * (1 if sgn < 0 else -1), zr - 0.1)
            for f in (0.5,):
                for side in (-1, 1):
                    xm = c0 + side * hw * f
                    zt = ze + (zr - ze) * (1 - f)
                    bh.abox("teak", xm - 0.05, yy, ze, xm + 0.05, yy + 0.12 * (1 if sgn < 0 else -1), zt - 0.05)
            bh.cyl("brass", c0, yy - 0.05 * sgn * -1, zr + 0.1, 0.05, 0.35, 10, 0.01)
        # eave fringes along the long sides
        fringe(Vector((c0 - e, y0)), Vector((c0 - e, y1)), zl - TILE_TH, outward=Vector((-1, 0)))
        fringe(Vector((c0 + e, y0)), Vector((c0 + e, y1)), zl - TILE_TH, outward=Vector((1, 0)))
        bh.BUILD_PTS.extend([(c0 - e, y0, zl), (c0 + e, y1, zl), (c0, y0, zr)])
    else:
        raise ValueError("gable_porch: only ridge 'y' is implemented")


def column(c):
    """Turned teak pillar on a granite base."""
    x, y = P(c["at"])
    z0 = L(c.get("z", 0))
    h = L(c["height"])
    s = L(c.get("scale", 1.0)) if isinstance(c.get("scale"), str) else c.get("scale", 1.0)
    bh.abox("stone", x - 0.22 * s, y - 0.22 * s, z0, x + 0.22 * s, y + 0.22 * s, z0 + 0.42)
    bh.abox("stone", x - 0.26 * s, y - 0.26 * s, z0, x + 0.26 * s, y + 0.26 * s, z0 + 0.12)
    z = z0 + 0.42
    top = z0 + h
    hh = top - z
    prof = [  # (fraction of height, radius at start, radius at end)
        (0.04, 0.17, 0.17), (0.03, 0.15, 0.15), (0.10, 0.15, 0.12), (0.08, 0.12, 0.17), (0.07, 0.17, 0.12),
        (0.46, 0.12, 0.105), (0.05, 0.105, 0.145), (0.04, 0.145, 0.105), (0.05, 0.11, 0.11), (0.04, 0.16, 0.16),
    ]
    tot = sum(p[0] for p in prof)
    for f, ra, rb in prof:
        dz = hh * f / tot
        bh.cyl("teak", x, y, z, ra * s, dz, 20, rb * s, tag="furn")
        z += dz
    bh.abox("teak", x - 0.2 * s, y - 0.2 * s, top - 0.08, x + 0.2 * s, y + 0.2 * s, top + 0.02)


def pergola(r):
    x0, y0 = P(r["min"])
    x1, y1 = P(r["max"])
    z = L(r["z"])
    key = r.get("material", "teak")
    post = L(r.get("post", "7\""))
    sp = L(r.get("post_spacing", "10'"))
    nx = max(1, round((x1 - x0) / sp))
    ny = max(1, round((y1 - y0) / sp))
    for i in range(nx + 1):
        for j in (0, ny):
            px, py = x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny
            bh.abox(key, px - post / 2, py - post / 2, 0, px + post / 2, py + post / 2, z - 0.3)
    for j in (0, ny):
        py = y0 + (y1 - y0) * j / ny
        bh.abox(key, x0 - 0.3, py - 0.08, z - 0.3, x1 + 0.3, py + 0.08, z)
    s = L(r.get("slat_spacing", "1'4\""))
    x = x0 - 0.1
    while x <= x1 + 0.1:
        bh.abox(key, x - 0.04, y0 - 0.5, z, x + 0.04, y1 + 0.5, z + 0.18)
        x += s


def build_kerala(spec):
    k = spec.get("kerala", {})
    for r in k.get("hip_roofs", []):
        hip_roof(r)
    for r in k.get("gable_porches", []):
        gable_porch(r)
    for c in k.get("columns", []):
        column(c)
    for r in k.get("pergolas", []):
        pergola(r)


_orig_build_roofs = bh.build_roofs


def build_roofs(spec):
    _orig_build_roofs(spec)
    build_kerala(spec)


bh.build_roofs = build_roofs

_orig_finalize = bh.finalize


def finalize():
    _orig_finalize()
    # give roof surfaces their thickness: tile on top, timber boarding underneath
    for o in bpy.data.collections["House"].all_objects:
        if o.get("h_key") == "roof_tile" and o.name.endswith("_roofsurf"):
            import bmesh
            bm = bmesh.new()
            bm.from_mesh(o.data)
            for f in bm.faces:
                f.normal_update()
                if f.normal.z < 0:
                    f.normal_flip()
                    f.normal_update()
            # UVs: u along the eave, v up the slope, in metres (the material scales them)
            uv = bm.loops.layers.uv.verify()
            for f in bm.faces:
                n = f.normal
                t = Vector((0, 0, 1)).cross(n)
                t = t.normalized() if t.length > 1e-4 else Vector((1, 0, 0))
                v = n.cross(t)
                if v.z < 0:
                    v = -v
                for lp in f.loops:
                    co = lp.vert.co
                    lp[uv].uv = (co.dot(t), co.dot(v))
            bm.to_mesh(o.data)
            bm.free()
            o.data.materials.append(bh.mat("soffit_wood"))
            md = o.modifiers.new("thick", "SOLIDIFY")
            md.thickness = TILE_TH
            md.offset = -1.0
            md.use_even_offset = True
            md.material_offset = 1
            md.material_offset_rim = 0


bh.finalize = finalize




# ------------------------------------------------------------------ EEVEE for stills (KERALA_ENGINE=eevee)
_orig_render_setup = bh.render_setup


def render_setup():
    _orig_render_setup()
    if os.environ.get("KERALA_ENGINE", "cycles").lower() != "eevee":
        return
    sc = bpy.context.scene
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            sc.render.engine = eng
            break
        except Exception:
            continue
    ee = sc.eevee
    ee.taa_render_samples = int(os.environ.get("KERALA_EEVEE_SAMPLES", 128))
    for attr, val in (("use_raytracing", True), ("use_shadows", True), ("use_gtao", True),
                      ("shadow_ray_count", 3), ("shadow_step_count", 12), ("use_volumetric_shadows", False),
                      ("fast_gi_method", "GLOBAL_ILLUMINATION"), ("use_fast_gi", True)):
        try:
            setattr(ee, attr, val)
        except Exception:
            pass
    try:
        ee.ray_tracing_options.resolution_scale = "1"
        ee.ray_tracing_options.use_denoise = True
    except Exception:
        pass
    print("engine:", sc.render.engine)


bh.render_setup = render_setup

if __name__ == "__main__":
    bh._cli()
