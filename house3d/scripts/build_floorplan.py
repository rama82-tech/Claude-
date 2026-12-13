"""Build a 3D house shell in Blender from a floor plan JSON, then render it.

Runs inside Blender. Two ways to call it:

1. Through Blender MCP (execute_blender_code), with settings passed as globals:

    exec(open("/abs/path/build_floorplan.py").read(), {
        "__name__": "__main__",
        "PLAN_PATH": "/abs/path/plan.json",
        "RENDER": ["top", "iso"],          # or "all", "none", or names like "room:Living"
        "OUT_DIR": "/abs/path/renders",
    })

2. Headless from a terminal:

    blender -b -P build_floorplan.py -- plan.json --render top,iso,rooms --out renders/

Optional globals / flags: ENGINE ("cycles" | "eevee"), SAMPLES (int), LONG_SIDE (px),
SAVE_BLEND (path, or True for OUT_DIR/<project>.blend), LABELS (bool).

All plan lengths are feet (numbers, or strings like 12'6"). Blender geometry is
built at real scale in metres and the scene is set to show feet and inches.
Everything goes into a "Floorplan" collection that is rebuilt on each run, so
re-running after fixing the JSON replaces the old model and leaves the rest of
the scene alone.
"""
import bpy
import bmesh
import json
import math
import os
import re
import sys
from mathutils import Vector, Matrix

FT = 0.3048
G = globals()

# ------------------------------------------------------------- settings ---


def _settings():
    s = {
        "plan": G.get("PLAN_PATH") or os.environ.get("FLOORPLAN_JSON"),
        "render": G.get("RENDER", "none"),
        "out": G.get("OUT_DIR"),
        "engine": G.get("ENGINE", "cycles"),
        "samples": G.get("SAMPLES", 96),
        "long_side": G.get("LONG_SIDE", 2400),
        "save": G.get("SAVE_BLEND", None),
        "labels": G.get("LABELS", True),
    }
    if "--" in sys.argv:
        a = sys.argv[sys.argv.index("--") + 1:]
        if a and not a[0].startswith("--"):
            s["plan"] = a.pop(0)
        i = 0
        while i < len(a):
            k = a[i].lstrip("-").replace("-", "_")
            v = a[i + 1] if i + 1 < len(a) else "1"
            if k == "render":
                s["render"] = v.split(",")
            elif k == "out":
                s["out"] = v
            elif k == "engine":
                s["engine"] = v
            elif k == "samples":
                s["samples"] = int(v)
            elif k == "long_side":
                s["long_side"] = int(v)
            elif k == "save":
                s["save"] = v
            elif k == "no_labels":
                s["labels"] = False
                i -= 1
            i += 2
    if not s["plan"]:
        raise SystemExit("PLAN_PATH not set")
    s["plan"] = os.path.abspath(os.path.expanduser(s["plan"]))
    if s["out"]:
        s["out"] = os.path.abspath(os.path.expanduser(s["out"]))
    if isinstance(s["render"], str):
        s["render"] = [s["render"]]
    if s["out"] is None:
        s["out"] = os.path.join(os.path.dirname(os.path.abspath(s["plan"])), "renders")
    if s["save"] is None:
        s["save"] = bool(bpy.app.background)
    return s


# --------------------------------------------------------------- lengths ---

_FT_IN = re.compile(
    r"""^\s*(?:(?P<ft>-?\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*-?\s*)?
         (?:(?P<in>\d+(?:\.\d+)?)?\s*(?:(?P<num>\d+)\s*/\s*(?P<den>\d+))?\s*(?:"|in|inch|inches)?)?\s*$""",
    re.X,
)


def L(v):
    """feet (number or ft-in string) -> float feet"""
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace("’", "'").replace("”", '"').replace("''", '"')
    try:
        return float(s)
    except ValueError:
        pass
    m = _FT_IN.match(s)
    if not m:
        raise ValueError(f"bad length {v!r}")
    inch = float(m.group("in") or 0)
    if m.group("num"):
        inch += float(m.group("num")) / float(m.group("den"))
    return float(m.group("ft") or 0) + inch / 12.0


def P(p):
    return (L(p[0]), L(p[1]))


def fmt_ftin(ft):
    total_in = round(abs(ft) * 12)
    f, i = divmod(total_in, 12)
    return f"{int(f)}'{int(i)}\""


# ------------------------------------------------------------- materials ---


def _principled(mat):
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    return nt, bsdf


def _set(bsdf, name, value):
    for n in ([name] if isinstance(name, str) else name):
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = value
            return


def mat_plain(name, rgb, rough=0.8, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt, b = _principled(m)
    _set(b, "Base Color", (*rgb, 1))
    _set(b, "Roughness", rough)
    _set(b, "Metallic", metal)
    m.diffuse_color = (*rgb, 1)
    return m


def _coords(nt, scale=1.0):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (scale, scale, scale)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    return mp.outputs["Vector"]


def mat_pattern(name, rgb1, rgb2, mortar_rgb, tile_w_ft, tile_h_ft, offset, mortar, rough, noise=0.0):
    """Brick-texture based tiles / planks laid in world-scale feet."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    nt, b = _principled(m)
    vec = _coords(nt)
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.offset = offset
    br.inputs["Scale"].default_value = 1.0
    br.inputs["Brick Width"].default_value = tile_w_ft * FT
    br.inputs["Row Height"].default_value = tile_h_ft * FT
    br.inputs["Mortar Size"].default_value = mortar * FT
    br.inputs["Color1"].default_value = (*rgb1, 1)
    br.inputs["Color2"].default_value = (*rgb2, 1)
    br.inputs["Mortar"].default_value = (*mortar_rgb, 1)
    nt.links.new(vec, br.inputs["Vector"])
    col = br.outputs["Color"]
    if noise:
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = 3.0
        mp = _coords(nt, 1.0)
        mp.node.inputs["Scale"].default_value = (1.0, 12.0, 1.0)
        nt.links.new(mp, nz.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = noise
        nt.links.new(col, mix.inputs[6])
        nt.links.new(nz.outputs["Color"], mix.inputs[7])
        col = mix.outputs[2]
    nt.links.new(col, b.inputs["Base Color"])
    _set(b, "Roughness", rough)
    m.diffuse_color = (*rgb1, 1)
    return m


def mat_glass():
    m = bpy.data.materials.get("FP_Glass") or bpy.data.materials.new("FP_Glass")
    nt, b = _principled(m)
    _set(b, "Base Color", (0.85, 0.92, 0.95, 1))
    _set(b, "Roughness", 0.02)
    _set(b, ["Transmission Weight", "Transmission"], 1.0)
    _set(b, "IOR", 1.45)
    _set(b, "Alpha", 0.35)
    try:
        m.surface_render_method = "BLENDED"
    except Exception:
        pass
    m.diffuse_color = (0.7, 0.85, 0.9, 0.3)
    return m


def floor_material(kind):
    kind = (kind or "tile").lower()
    if kind in ("wood", "laminate", "parquet"):
        return mat_pattern("FP_Floor_Wood", (0.45, 0.27, 0.14), (0.36, 0.2, 0.1), (0.2, 0.12, 0.06),
                           4.0, 0.5, 0.5, 0.01, 0.45, noise=0.35)
    if kind in ("marble", "italian"):
        return mat_pattern("FP_Floor_Marble", (0.9, 0.88, 0.84), (0.84, 0.82, 0.78), (0.7, 0.68, 0.65),
                           2.0, 2.0, 0.0, 0.01, 0.12, noise=0.15)
    if kind in ("granite", "kota", "stone"):
        return mat_pattern("FP_Floor_Stone", (0.42, 0.4, 0.37), (0.36, 0.34, 0.32), (0.25, 0.24, 0.22),
                           2.0, 2.0, 0.0, 0.015, 0.35, noise=0.2)
    if kind in ("antiskid", "bath", "wet"):
        return mat_pattern("FP_Floor_Antiskid", (0.62, 0.64, 0.66), (0.58, 0.6, 0.62), (0.4, 0.4, 0.42),
                           1.0, 1.0, 0.0, 0.012, 0.7)
    if kind in ("carpet",):
        return mat_plain("FP_Floor_Carpet", (0.42, 0.4, 0.38), 1.0)
    if kind in ("concrete", "outdoor", "paver"):
        return mat_pattern("FP_Floor_Paver", (0.55, 0.52, 0.48), (0.5, 0.47, 0.43), (0.35, 0.33, 0.3),
                           1.5, 1.0, 0.5, 0.03, 0.85)
    # default: vitrified tile 2'x2'
    return mat_pattern("FP_Floor_Tile", (0.83, 0.8, 0.75), (0.8, 0.77, 0.72), (0.6, 0.58, 0.55),
                       2.0, 2.0, 0.0, 0.01, 0.2)


# --------------------------------------------------------------- helpers ---


def fresh_collection(name, parent=None, hide_render=False):
    old = bpy.data.collections.get(name)
    if old:
        for ob in list(old.all_objects):
            bpy.data.objects.remove(ob, do_unlink=True)
        for ch in list(old.children_recursive):
            bpy.data.collections.remove(ch)
        bpy.data.collections.remove(old)
    c = bpy.data.collections.new(name)
    (parent.children if parent else bpy.context.scene.collection.children).link(c)
    c.hide_render = hide_render
    return c


def box(name, corners2d, z0, z1, coll, mat=None):
    """corners2d: 4 (x, y) points in feet, counter-clockwise; z in feet."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    lo = [bm.verts.new((x * FT, y * FT, z0 * FT)) for x, y in corners2d]
    hi = [bm.verts.new((x * FT, y * FT, z1 * FT)) for x, y in corners2d]
    bm.faces.new(lo[::-1])
    bm.faces.new(hi)
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def prism(name, poly, z0, z1, coll, mat=None):
    """Extrude a 2D polygon (feet) between z0 and z1 (feet)."""
    if signed_area(poly) < 0:
        poly = poly[::-1]
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    lo = [bm.verts.new((x * FT, y * FT, z0 * FT)) for x, y in poly]
    hi = [bm.verts.new((x * FT, y * FT, z1 * FT)) for x, y in poly]
    bm.faces.new(lo[::-1])
    top = bm.faces.new(hi)
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # triangulate concave caps cleanly
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def signed_area(poly):
    return sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1]
               for i in range(len(poly))) / 2


def inside(p, poly):
    x, y = p
    c = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def label_point(poly):
    """Point inside the polygon farthest from its edges (so L-shaped rooms don't put text on a wall)."""
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    best, best_d = (sum(xs) / len(xs), sum(ys) / len(ys)), -1
    n = 24
    for i in range(1, n):
        for j in range(1, n):
            q = (min(xs) + (max(xs) - min(xs)) * i / n, min(ys) + (max(ys) - min(ys)) * j / n)
            if not inside(q, poly):
                continue
            dist = min(seg_dist(q, poly[k], poly[(k + 1) % len(poly)])[0] for k in range(len(poly)))
            if dist > best_d:
                best, best_d = q, dist
    return best


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t


def bake(ob):
    """Apply all modifiers without bpy.ops (works in MCP and background)."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    new = bpy.data.meshes.new_from_object(ev)
    old = ob.data
    ob.modifiers.clear()
    ob.data = new
    bpy.data.meshes.remove(old)


def boolean(ob, operand_coll, op):
    md = ob.modifiers.new(f"{op}", "BOOLEAN")
    md.operation = op
    md.operand_type = "COLLECTION"
    md.collection = operand_coll
    for solver in ("EXACT", "MANIFOLD", "FAST"):
        try:
            md.solver = solver
            break
        except TypeError:
            continue
    bake(ob)


def tidy(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1), verts=bm.verts, edges=bm.edges)
    bm.to_mesh(ob.data)
    bm.free()


# ----------------------------------------------------------------- build ---

DEFAULTS = {"wall_height": 10.0, "exterior_thickness": 0.75, "interior_thickness": 0.375,
            "door_height": 7.0, "window_sill": 3.0, "window_height": 4.0}


def build(plan, labels=True):
    scene = bpy.context.scene
    us = scene.unit_settings
    us.system = "IMPERIAL"
    us.length_unit = "FEET"

    d = dict(DEFAULTS)
    for k, v in (plan.get("defaults") or {}).items():
        d[k] = L(v)

    root = fresh_collection("Floorplan")
    c_walls = bpy.data.collections.new("FP_Walls")
    c_open = bpy.data.collections.new("FP_Openings")
    c_floor = bpy.data.collections.new("FP_Floors")
    c_ceil = bpy.data.collections.new("FP_Ceilings")
    c_lights = bpy.data.collections.new("FP_InteriorLights")
    c_labels = bpy.data.collections.new("FP_Labels")
    c_cams = bpy.data.collections.new("FP_Cameras")
    c_parts = bpy.data.collections.new("FP_tmp_wallparts")
    c_cut = bpy.data.collections.new("FP_tmp_cutters")
    for c in (c_walls, c_open, c_floor, c_ceil, c_lights, c_labels, c_cams, c_parts, c_cut):
        root.children.link(c)

    m_wall = mat_plain("FP_Wall", (0.8, 0.78, 0.74), 0.85)
    m_wood = mat_pattern("FP_DoorWood", (0.32, 0.18, 0.09), (0.3, 0.17, 0.08), (0.3, 0.17, 0.08),
                         0.5, 7.0, 0.0, 0.0, 0.5, noise=0.3)
    m_frame = mat_plain("FP_Frame", (0.12, 0.12, 0.12), 0.4, 0.6)
    m_glass = mat_glass()
    m_thresh = mat_plain("FP_Threshold", (0.2, 0.19, 0.18), 0.25)
    m_ceil = mat_plain("FP_Ceiling", (0.95, 0.95, 0.94), 0.9)
    m_label = mat_plain("FP_Label", (0.05, 0.05, 0.05), 0.9)
    m_ground = mat_plain("FP_Ground", (0.33, 0.36, 0.3), 1.0)

    # ---- walls
    walls = []
    for i, w in enumerate(plan["walls"]):
        kind = w.get("kind", "interior")
        t = L(w["thickness"]) if w.get("thickness") is not None else (
            d["exterior_thickness"] if kind == "exterior" else d["interior_thickness"])
        walls.append({"id": str(w.get("id", f"w{i + 1}")), "a": P(w["start"]), "b": P(w["end"]), "t": t,
                      "h": L(w["height"]) if w.get("height") is not None else d["wall_height"]})
    by_id = {w["id"]: w for w in walls}
    max_h = max(w["h"] for w in walls)

    for w in walls:
        (ax, ay), (bx, by) = w["a"], w["b"]
        length = math.hypot(bx - ax, by - ay)
        dx, dy = (bx - ax) / length, (by - ay) / length
        nx, ny = -dy, dx
        w.update(dx=dx, dy=dy, nx=nx, ny=ny, len=length)
        # extend ends that meet another wall so corners close
        ext = []
        for p in (w["a"], w["b"]):
            touch = [o for o in walls if o is not w and seg_dist(p, o["a"], o["b"])[0] <= max(w["t"], o["t"]) * 0.75 + 0.05]
            ext.append(max([o["t"] / 2 for o in touch], default=0.0))
        h = w["t"] / 2
        s0 = (ax - dx * ext[0], ay - dy * ext[0])
        s1 = (bx + dx * ext[1], by + dy * ext[1])
        corners = [(s0[0] - nx * h, s0[1] - ny * h), (s1[0] - nx * h, s1[1] - ny * h),
                   (s1[0] + nx * h, s1[1] + ny * h), (s0[0] + nx * h, s0[1] + ny * h)]
        box(f"part_{w['id']}", corners, 0, w["h"], c_parts)

    # ---- openings
    opening_info = []
    for i, o in enumerate(plan.get("openings", [])):
        kind = o.get("kind", "door")
        width = L(o["width"])
        if "center" in o:
            c = P(o["center"])
            w = by_id[str(o["wall"])] if o.get("wall") else min(walls, key=lambda w: seg_dist(c, w["a"], w["b"])[0])
            _, tpar = seg_dist(c, w["a"], w["b"])
            off = tpar * w["len"] - width / 2
        else:
            w = by_id[str(o["wall"])]
            off = L(o["offset"])
        if kind == "window":
            sill = L(o.get("sill", d["window_sill"]))
            height = L(o.get("height", d["window_height"]))
        else:
            sill = L(o.get("sill", 0))
            height = L(o.get("height", d["door_height"]))
        off = max(0.0, min(off, w["len"] - width))
        ax, ay = w["a"]
        p0 = (ax + w["dx"] * off, ay + w["dy"] * off)
        p1 = (p0[0] + w["dx"] * width, p0[1] + w["dy"] * width)
        hd = w["t"] / 2 + 0.1
        nx, ny = w["nx"], w["ny"]
        cut = [(p0[0] - nx * hd, p0[1] - ny * hd), (p1[0] - nx * hd, p1[1] - ny * hd),
               (p1[0] + nx * hd, p1[1] + ny * hd), (p0[0] + nx * hd, p0[1] + ny * hd)]
        z0 = -0.2 if sill <= 0.01 else sill
        box(f"cut_{i + 1}", cut, z0, sill + height, c_cut)
        opening_info.append(dict(kind=kind, w=w, p0=p0, p1=p1, width=width, sill=sill, height=height,
                                 hinge=o.get("hinge", "start"), swing=o.get("swing", "left"),
                                 leaf=o.get("leaf", kind == "door")))

    # union walls, then cut openings
    parts = list(c_parts.objects)
    base = parts[0]
    c_parts.objects.unlink(base)
    c_walls.objects.link(base)
    base.name = "Walls"
    if len(parts) > 1:
        boolean(base, c_parts, "UNION")
    if opening_info:
        boolean(base, c_cut, "DIFFERENCE")
    tidy(base)
    base.data.materials.clear()
    base.data.materials.append(m_wall)

    # cutaway copy for top / iso views: walls sliced at plan_cut_height so doorways
    # read as gaps from above, the way a 3D floor plan is normally presented
    cut_h = L(plan.get("plan_cut_height", d["door_height"]))
    c_plan = bpy.data.collections.new("FP_PlanWalls")
    root.children.link(c_plan)
    plan_walls = bpy.data.objects.new("Walls_Cutaway", base.data.copy())
    c_plan.objects.link(plan_walls)
    if cut_h < max_h:
        c_top = bpy.data.collections.new("FP_tmp_top")
        root.children.link(c_top)
        x0, y0 = min(min(w["a"][0], w["b"][0]) for w in walls) - 5, min(min(w["a"][1], w["b"][1]) for w in walls) - 5
        x1, y1 = max(max(w["a"][0], w["b"][0]) for w in walls) + 5, max(max(w["a"][1], w["b"][1]) for w in walls) + 5
        box("top_cutter", [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], cut_h, max_h + 5, c_top)
        boolean(plan_walls, c_top, "DIFFERENCE")
        tidy(plan_walls)
        for ob in list(c_top.objects):
            me = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            bpy.data.meshes.remove(me)
        bpy.data.collections.remove(c_top)
    m_cap = mat_plain("FP_WallCap", (0.16, 0.16, 0.17), 0.9)
    plan_walls.data.materials.clear()
    plan_walls.data.materials.append(m_wall)
    plan_walls.data.materials.append(m_cap)
    for poly in plan_walls.data.polygons:  # dark caps on the cut, like a drawn plan
        if poly.normal.z > 0.99 and abs(poly.center.z - min(cut_h, max_h) * FT) < 0.01:
            poly.material_index = 1
    # same footprint as Walls, so keep it out of the viewport; it is swapped in for plan renders.
    # (set only now: a viewport-disabled collection is skipped by the depsgraph that bakes booleans)
    c_plan.hide_viewport = True
    c_plan.hide_render = True
    for c in (c_parts, c_cut):
        for ob in list(c.objects):
            me = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            bpy.data.meshes.remove(me)
        bpy.data.collections.remove(c)

    # windows, doors, thresholds
    for k, info in enumerate(opening_info, 1):
        w, p0, p1 = info["w"], info["p0"], info["p1"]
        nx, ny, dx, dy = w["nx"], w["ny"], w["dx"], w["dy"]

        def rect(a, b, depth, centre=0.0):
            h = depth / 2
            return [(a[0] + nx * (centre - h), a[1] + ny * (centre - h)),
                    (b[0] + nx * (centre - h), b[1] + ny * (centre - h)),
                    (b[0] + nx * (centre + h), b[1] + ny * (centre + h)),
                    (a[0] + nx * (centre + h), a[1] + ny * (centre + h))]

        if info["kind"] == "window":
            s, top = info["sill"], info["sill"] + info["height"]
            fd = min(w["t"] * 0.6, 0.35)
            bar = 2 / 12
            box(f"Window{k}_glass", rect(p0, p1, 0.02), s + bar, top - bar, c_open, m_glass)
            box(f"Window{k}_sill", rect(p0, p1, fd), s, s + bar, c_open, m_frame)
            box(f"Window{k}_head", rect(p0, p1, fd), top - bar, top, c_open, m_frame)
            j0 = (p0[0] + dx * bar, p0[1] + dy * bar)
            j1 = (p1[0] - dx * bar, p1[1] - dy * bar)
            box(f"Window{k}_jambA", rect(p0, j0, fd), s, top, c_open, m_frame)
            box(f"Window{k}_jambB", rect(j1, p1, fd), s, top, c_open, m_frame)
            mid0 = ((p0[0] + p1[0]) / 2 - dx * bar / 2, (p0[1] + p1[1]) / 2 - dy * bar / 2)
            mid1 = (mid0[0] + dx * bar, mid0[1] + dy * bar)
            if info["width"] > 3.0:
                box(f"Window{k}_mullion", rect(mid0, mid1, fd * 0.8), s, top, c_open, m_frame)
        else:
            # threshold strip under every door / opening so the floor has no gap
            box(f"Threshold{k}", rect(p0, p1, w["t"]), -0.15, 0.03, c_open, m_thresh)
            if info["kind"] == "door" and info["leaf"]:
                side = 1 if info["swing"] == "left" else -1
                lt = 1.5 / 12
                if info["hinge"] == "end":
                    hp, along = p1, (-dx, -dy)
                else:
                    hp, along = p0, (dx, dy)
                hp = (hp[0] + nx * side * w["t"] / 2, hp[1] + ny * side * w["t"] / 2)
                out = (nx * side, ny * side)
                lw = info["width"] - 0.1
                a = (hp[0] + along[0] * 0.05, hp[1] + along[1] * 0.05)
                b = (a[0] + along[0] * lt, a[1] + along[1] * lt)
                corners = [a, b, (b[0] + out[0] * lw, b[1] + out[1] * lw), (a[0] + out[0] * lw, a[1] + out[1] * lw)]
                if signed_area(corners) < 0:
                    corners = corners[::-1]
                box(f"Door{k}_leaf", corners, 0.05, info["height"] - 0.05, c_open, m_wood)

    # ---- floors, ceilings, lights, labels
    rooms = []
    for r in plan.get("rooms", []):
        poly = [P(p) for p in r["polygon"]]
        name = r.get("name", "Room")
        safe = re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_") or "Room"
        prism(f"Floor_{safe}", poly, -0.15, 0.0, c_floor, floor_material(r.get("floor")))
        prism(f"Ceiling_{safe}", poly, max_h, max_h + 0.4, c_ceil, m_ceil)
        xs, ys = [p[0] for p in poly], [p[1] for p in poly]
        cx = sum(xs) / len(xs)
        cy = sum(ys) / len(ys)
        area = abs(signed_area(poly))
        ld = bpy.data.lights.new(f"Light_{safe}", "AREA")
        ld.shape = "RECTANGLE"
        ld.size = max(1.0, (max(xs) - min(xs)) * 0.5) * FT
        ld.size_y = max(1.0, (max(ys) - min(ys)) * 0.5) * FT
        ld.energy = max(25.0, area * FT * FT * 6)
        ld.color = (1.0, 0.93, 0.84)
        lo = bpy.data.objects.new(f"Light_{safe}", ld)
        lo.location = (cx * FT, cy * FT, (max_h - 0.3) * FT)
        c_lights.objects.link(lo)
        if labels:
            td = bpy.data.curves.new(f"Label_{safe}", "FONT")
            dims = f"{fmt_ftin(max(xs) - min(xs))} x {fmt_ftin(max(ys) - min(ys))}"
            td.body = f"{name.upper()}\n{r.get('label_dims') or dims}"
            td.align_x = "CENTER"
            td.align_y = "CENTER"
            td.size = min(1.0, max(0.45, math.sqrt(area) / 14)) * FT
            to = bpy.data.objects.new(f"Label_{safe}", td)
            lx, ly = P(r["label_at"]) if r.get("label_at") else label_point(poly)
            to.location = (lx * FT, ly * FT, 0.05 * FT)
            td.materials.append(m_label)
            c_labels.objects.link(to)
        rooms.append(dict(name=name, safe=safe, poly=poly, cx=cx, cy=cy))

    # ---- ground, sky, sun
    xs = [p[0] for w in walls for p in (w["a"], w["b"])]
    ys = [p[1] for w in walls for p in (w["a"], w["b"])]
    bbox = (min(xs), min(ys), max(xs), max(ys))
    gx, gy = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
    span = max(bbox[2] - bbox[0], bbox[3] - bbox[1])
    g = span * 3
    box("Ground", [(gx - g, gy - g), (gx + g, gy - g), (gx + g, gy + g), (gx - g, gy + g)], -0.3, -0.16, root, m_ground)

    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = next((n for n in nt.nodes if n.type == "BACKGROUND"), None) or nt.nodes.new("ShaderNodeBackground")
    if not any(n.type == "ENVIRONMENT" for n in nt.nodes):  # keep an HDRI the user already set up
        for l in list(bg.inputs["Color"].links):
            nt.links.remove(l)
        bg.inputs["Color"].default_value = (0.9, 0.92, 0.95, 1)
        bg.inputs["Strength"].default_value = 0.7
    out = next((n for n in nt.nodes if n.type == "OUTPUT_WORLD"), None) or nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    sd = bpy.data.lights.new("FP_Sun", "SUN")
    sd.energy = 3.0
    sd.angle = math.radians(2.0)
    so = bpy.data.objects.new("FP_Sun", sd)
    so.rotation_euler = (math.radians(38), 0, math.radians(35))
    root.objects.link(so)

    # ---- cameras
    cams = {}
    centre = Vector((gx * FT, gy * FT, 0))
    w_ft, h_ft = bbox[2] - bbox[0] + 4, bbox[3] - bbox[1] + 4
    cd = bpy.data.cameras.new("Cam_Top")
    cd.type = "ORTHO"
    cd.ortho_scale = max(w_ft, h_ft) * FT
    cd.clip_end = 1000
    co = bpy.data.objects.new("Cam_Top", cd)
    co.location = (gx * FT, gy * FT, (max_h + 60) * FT)
    c_cams.objects.link(co)
    cams["top"] = dict(obj=co, aspect=w_ft / h_ft, kind="plan")

    cd = bpy.data.cameras.new("Cam_Iso")
    cd.type = "ORTHO"
    cd.clip_end = 1000
    co = bpy.data.objects.new("Cam_Iso", cd)
    rot = Matrix.Rotation(math.radians(45), 4, "Z") @ Matrix.Rotation(math.radians(55), 4, "X")
    dirv = rot @ Vector((0, 0, 1))
    co.matrix_world = Matrix.Translation(centre + dirv.to_3d() * span * FT * 2) @ rot
    c_cams.objects.link(co)
    # fit ortho scale to the projected bounding box
    inv = co.matrix_world.inverted()
    pts = [inv @ Vector((x * FT, y * FT, z * FT)) for x in bbox[0::2] for y in bbox[1::2] for z in (0, max_h)]
    pw = max(p.x for p in pts) - min(p.x for p in pts)
    ph = max(p.y for p in pts) - min(p.y for p in pts)
    cd.ortho_scale = max(pw, ph * 16 / 9) * 1.12
    mid = Vector(((max(p.x for p in pts) + min(p.x for p in pts)) / 2, (max(p.y for p in pts) + min(p.y for p in pts)) / 2, 0))
    co.matrix_world = co.matrix_world @ Matrix.Translation(mid)
    cams["iso"] = dict(obj=co, aspect=16 / 9, kind="plan")

    for r in rooms:
        poly = r["poly"]
        # stand in the corner with the longest view across the room
        reach = {p: max(math.dist(p, q) for q in poly) for p in poly}
        top = max(reach.values())
        doors = [((o["p0"][0] + o["p1"][0]) / 2, (o["p0"][1] + o["p1"][1]) / 2) for o in opening_info if o["kind"] != "window"]
        cands = [p for p in poly if reach[p] >= top * 0.85]
        best = max(cands, key=lambda p: min([math.dist(p, dpt) for dpt in doors], default=0))
        far = max(poly, key=lambda q: math.dist(best, q))
        vx, vy = r["cx"] - best[0], r["cy"] - best[1]
        n = math.hypot(vx, vy) or 1
        pos = (best[0] + vx / n * 1.2, best[1] + vy / n * 1.2)
        cd = bpy.data.cameras.new(f"Cam_{r['safe']}")
        cd.lens = 16
        cd.clip_start = 0.05
        co = bpy.data.objects.new(f"Cam_{r['safe']}", cd)
        co.location = (pos[0] * FT, pos[1] * FT, 5.0 * FT)
        target = Vector((((far[0] + r["cx"]) / 2) * FT, ((far[1] + r["cy"]) / 2) * FT, 4.2 * FT))
        co.rotation_euler = (target - co.location).to_track_quat("-Z", "Y").to_euler()
        c_cams.objects.link(co)
        cams[f"room:{r['name']}"] = dict(obj=co, aspect=16 / 9, kind="room")

    return dict(cams=cams, max_h=max_h, rooms=rooms, bbox=bbox)


# ---------------------------------------------------------------- render ---


def set_engine(scene, engine, samples):
    if engine.lower().startswith("eevee"):
        for e in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
            try:
                scene.render.engine = e
                break
            except TypeError:
                continue
        try:
            scene.eevee.taa_render_samples = samples
        except AttributeError:
            pass
    else:
        scene.render.engine = "CYCLES"
        scene.cycles.samples = samples
        scene.cycles.use_denoising = True
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            for dev in ("OPTIX", "CUDA", "METAL", "HIP", "ONEAPI"):
                try:
                    prefs.compute_device_type = dev
                    prefs.get_devices()
                    if any(d.use for d in prefs.devices if d.type != "CPU"):
                        scene.cycles.device = "GPU"
                        break
                except TypeError:
                    continue
        except Exception:
            pass
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"


def render(info, views, out_dir, engine, samples, long_side, project):
    scene = bpy.context.scene
    os.makedirs(out_dir, exist_ok=True)
    set_engine(scene, engine, samples)
    cams = info["cams"]
    if "all" in views:
        views = list(cams)
    expanded = []
    for v in views:
        if v == "rooms":
            expanded += [k for k in cams if k.startswith("room:")]
        elif v != "none":
            expanded.append(v)
    written = []
    colls = bpy.data.collections
    for v in expanded:
        c = cams.get(v)
        if c is None:
            print(f"skip unknown view {v!r}; have {list(cams)}")
            continue
        room = c["kind"] == "room"
        colls["FP_Ceilings"].hide_render = not room
        colls["FP_InteriorLights"].hide_render = not room
        colls["FP_Labels"].hide_render = room
        colls["FP_Walls"].hide_render = not room
        colls["FP_PlanWalls"].hide_render = room
        a = c["aspect"]
        if a >= 1:
            scene.render.resolution_x, scene.render.resolution_y = long_side, int(long_side / a)
        else:
            scene.render.resolution_x, scene.render.resolution_y = int(long_side * a), long_side
        scene.render.resolution_percentage = 100
        scene.camera = c["obj"]
        name = re.sub(r"[^A-Za-z0-9]+", "_", v).strip("_")
        scene.render.filepath = os.path.join(out_dir, f"{project}_{name}.png")
        scene.render.image_settings.file_format = "PNG"
        bpy.ops.render.render(write_still=True)
        written.append(scene.render.filepath)
    for n in ("FP_Ceilings", "FP_InteriorLights", "FP_Walls"):
        colls[n].hide_render = False
    colls["FP_PlanWalls"].hide_render = True
    return written


def main():
    s = _settings()
    plan = json.load(open(s["plan"]))
    project = re.sub(r"[^A-Za-z0-9_-]+", "_", plan.get("project", "floorplan"))
    if bpy.app.background and not bpy.data.filepath:
        bpy.ops.wm.read_factory_settings(use_empty=True)  # no default cube / camera / light
    info = build(plan, labels=s["labels"])
    print(f"built {project}: {len(plan['walls'])} walls, {len(plan.get('openings', []))} openings, "
          f"{len(info['rooms'])} rooms; cameras: {', '.join(info['cams'])}")
    files = []
    if s["render"] and s["render"] != ["none"]:
        files = render(info, s["render"], s["out"], s["engine"], s["samples"], s["long_side"], project)
        for f in files:
            print("rendered", f)
    if s["save"]:
        path = s["save"] if isinstance(s["save"], str) else os.path.join(s["out"], f"{project}.blend")
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))
        print("saved", path)
    return files


if __name__ == "__main__":
    main()
