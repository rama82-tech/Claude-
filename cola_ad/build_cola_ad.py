"""
Cola bottle commercial (8 s, 16:9, 30 fps), built entirely with bpy.

Hero effect   : a wave of cola sweeps in from the left and crashes behind the bottle (Mantaflow).
Support effect: cold condensation drops on the bottle and label (Geometry Nodes).
End card      : brand name + tagline, held on the product for the last second.

"NOVA COLA" is a placeholder brand. To show a real product, pass label
artwork you have the rights to with --label (a flat, wrap-around label image,
about 4:1); this script does not recreate any real brand's logo or packaging.

Run (Blender 4.2 LTS or newer from blender.org):
    blender -b -P build_cola_ad.py -- [options]

Options:
    --out DIR          output folder (default ./cola_ad_out)
    --preview          low resolution / samples / fluid resolution
    --bake             bake the wave (do this before rendering it)
    --stills F,F,..    render single frames after building/baking
    --render           render the animation to PNGs, then MP4 (needs ffmpeg)
    --label PNG        your own wrap-around label image (replaces the placeholder label + text)
    --brand TEXT       end-card brand name (default NOVA COLA)
    --tagline TEXT     end-card tagline (default "Ice-cold. Pure fizz.")
    --cap HEX          cap colour, e.g. 1f4fd1 (default black)
    --weather NAME     sky/lighting from Poly Haven: sunset (default), sunny, cloudy, night,
                       or studio (the dark teal set, no download)
    --surface NAME     Poly Haven PBR surface under the bottle: wood (default), marble, concrete, none
    --hdri SLUG        any Poly Haven HDRI slug (overrides --weather), e.g. venice_sunset
    --texture SLUG     any Poly Haven texture slug (overrides --surface), e.g. wood_table_worn
    --ph-res RES       Poly Haven download size: 1k, 2k (default), 4k  (preview uses 1k)

Poly Haven assets are CC0 (polyhaven.com). They download once into <out>/polyhaven/.
    --res N  --samples N  --scale PCT   overrides
"""

import math
import os
import shutil
import subprocess
import sys

import bpy  # noqa: I001  (load before bmesh/mathutils)
import bmesh
from mathutils import Vector

FPS = 30
FRAME_END = 240
WAVE_START, WAVE_END = 40, 100

# 20x real size: a 500 ml PET bottle is about 65 mm wide and 220 mm tall.
BOT_R = 0.65
LABEL_Z0, LABEL_Z1 = 1.35, 2.55
FILL_Z = 3.55
CAP_Z0, CAP_Z1 = 4.10, 4.46

INK = (0.012, 0.012, 0.014, 1.0)
SILVER = (0.80, 0.82, 0.86, 1.0)
CYAN = (0.0, 0.55, 0.75, 1.0)
WHITE = (0.95, 0.95, 0.95, 1.0)

FONT_PATHS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
]

# Poly Haven assets (CC0). Each weather preset is a real HDRI; the sun is found
# automatically and the sky turned so it backlights the bottle.
WEATHER = {
    "sunset": "kloppenheim_06_puresky",
    "sunny": "kloofendal_48d_partly_cloudy_puresky",
    "cloudy": "overcast_soil_puresky",
    "night": "moonless_golf",
}
SURFACES = {"wood": "wood_table_001", "marble": "marble_01", "concrete": "concrete_floor_worn_001"}
PH_API = "https://api.polyhaven.com"
PH_UA = {"User-Agent": "blender-ad-builder/1.0"}   # Poly Haven refuses the default urllib agent

# Bottle outer profile (radius, z), bottom to top.
PROFILE = [
    (0.0, 0.07), (0.30, 0.05), (0.50, 0.0), (0.60, 0.05), (0.645, 0.22), (BOT_R, 0.40),
    (BOT_R, LABEL_Z0), (BOT_R, LABEL_Z1), (BOT_R, 2.62), (0.61, 2.76), (BOT_R, 2.92),
    (0.64, 3.10), (0.58, 3.35), (0.47, 3.62), (0.36, 3.86), (0.285, 4.0), (0.275, 4.04),
    (0.335, 4.06), (0.335, 4.09), (0.275, 4.10), (0.275, 4.20),
]


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    o = {"out": None, "preview": False, "bake": False, "stills": [], "render": False, "label": None,
         "brand": "NOVA COLA", "tagline": "Ice-cold. Pure fizz.", "cap": None,
         "res": None, "samples": None, "scale": None,
         "weather": "sunset", "surface": "wood", "hdri": None, "texture": None, "ph_res": None}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ("--preview", "--bake", "--render"):
            o[a[2:]] = True
        elif a == "--stills":
            o["stills"] = [int(f) for f in argv[i + 1].split(",") if f]; i += 1
        elif a in ("--res", "--samples", "--scale"):
            o[a[2:]] = int(argv[i + 1]); i += 1
        elif a in ("--out", "--label", "--brand", "--tagline", "--cap", "--weather", "--surface",
                   "--hdri", "--texture", "--ph-res"):
            o[a[2:].replace("-", "_")] = argv[i + 1]; i += 1
        i += 1
    here = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else os.getcwd()
    o["out"] = os.path.abspath(o["out"] or os.path.join(here, "cola_ad_out"))
    if o["label"]:
        o["label"] = os.path.abspath(o["label"])
    o["ph_res"] = o["ph_res"] or ("1k" if o["preview"] else "2k")
    if not o["hdri"] and o["weather"] != "studio":
        o["hdri"] = WEATHER[o["weather"]]
    if not o["texture"] and o["surface"] != "none":
        o["texture"] = SURFACES[o["surface"]]
    return o


# --------------------------------------------------------------------------- Poly Haven
def ph_json(path):
    import json
    import urllib.request
    req = urllib.request.Request(PH_API + path, headers=PH_UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def ph_download(url, cache):
    import urllib.request
    os.makedirs(cache, exist_ok=True)
    dest = os.path.join(cache, url.rsplit("/", 1)[-1])
    if not os.path.exists(dest):
        print("downloading", url)
        req = urllib.request.Request(url, headers=PH_UA)
        with urllib.request.urlopen(req, timeout=300) as r, open(dest + ".part", "wb") as f:
            shutil.copyfileobj(r, f)
        os.replace(dest + ".part", dest)
    return dest


def ph_hdri(slug, res, cache):
    files = ph_json(f"/files/{slug}")["hdri"]
    res = res if res in files else sorted(files)[0]
    return ph_download(files[res]["hdr"]["url"], cache)


def ph_texture(slug, res, cache):
    """Returns ({'diff','rough','nor'} -> path, tile size in metres)."""
    files = ph_json(f"/files/{slug}")
    info = ph_json(f"/info/{slug}")
    want = {"diff": "Diffuse", "rough": "Rough", "nor": "nor_gl"}
    maps = {}
    for key, name in want.items():
        if name in files:
            r = res if res in files[name] else sorted(files[name])[0]
            maps[key] = ph_download(files[name][r]["jpg"]["url"], cache)
    dims = info.get("dimensions") or [2000, 2000]
    return maps, dims[0] / 1000.0


def hex_rgba(h):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


# --------------------------------------------------------------------------- helpers
def link(obj, scene):
    scene.collection.objects.link(obj)
    return obj


def iter_fcurves(action):
    if hasattr(action, "layers"):
        try:
            for layer in action.layers:
                for strip in layer.strips:
                    for bag in strip.channelbags:
                        yield from bag.fcurves
            return
        except AttributeError:
            pass
    yield from action.fcurves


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


def keys(id_data, path, kv, index=-1, interp="BEZIER"):
    for frame, value in kv:
        if index >= 0:
            getattr(id_data, path)[index] = value
        else:
            setattr(id_data, path, value)
        id_data.keyframe_insert(data_path=path, frame=frame, index=index)
    set_interp(id_data, interp)


def principled(name, color, metallic=0.0, roughness=0.4, transmission=0.0, ior=1.45, coat=0.0,
               emission=None, emission_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = color
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    b.inputs["Transmission Weight"].default_value = transmission
    b.inputs["IOR"].default_value = ior
    b.inputs["Coat Weight"].default_value = coat
    if emission:
        b.inputs["Emission Color"].default_value = emission
        b.inputs["Emission Strength"].default_value = emission_strength
    return m


def load_font():
    for p in FONT_PATHS:
        if os.path.exists(p):
            try:
                return bpy.data.fonts.load(p)
            except RuntimeError:
                pass
    return None


def lathe(name, profile, steps=128):
    bm = bmesh.new()
    vs = [bm.verts.new((r, 0.0, z)) for r, z in profile]
    es = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
    bmesh.ops.spin(bm, geom=vs + es, cent=(0, 0, 0), axis=(0, 0, 1), angle=math.tau, steps=steps,
                   use_merge=True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return me


# --------------------------------------------------------------------------- materials
def make_materials(o):
    m = {}
    m["pet"] = principled("PET", (1, 1, 1, 1), roughness=0.03, transmission=1.0, ior=1.45)
    cola = principled("Cola", (1.0, 0.9, 0.8, 1), roughness=0.0, transmission=1.0, ior=1.34)
    nt = cola.node_tree
    ab = nt.nodes.new("ShaderNodeVolumeAbsorption")
    ab.inputs["Color"].default_value = (0.5, 0.13, 0.02, 1)
    ab.inputs["Density"].default_value = 9.0
    nt.links.new(ab.outputs[0], nt.nodes["Material Output"].inputs["Volume"])
    m["cola"] = cola
    splash = cola.copy(); splash.name = "ColaSplash"   # thin sheets: lighter so they glow amber
    for nd in splash.node_tree.nodes:
        if nd.type == "VOLUME_ABSORPTION":
            nd.inputs["Density"].default_value = 2.8
    m["splash"] = splash
    m["cap"] = principled("Cap", hex_rgba(o["cap"]) if o["cap"] else (0.02, 0.02, 0.022, 1), roughness=0.35)
    m["drop"] = principled("Droplet", (1, 1, 1, 1), roughness=0.05, transmission=1.0, ior=1.33)
    m["title"] = principled("LabelWhite", WHITE, roughness=0.35, coat=0.5)
    m["accent"] = principled("LabelCyan", CYAN, roughness=0.3, coat=0.5)

    lab = principled("Label", INK, roughness=0.35, coat=0.6)
    nt = lab.node_tree
    n, l = nt.nodes, nt.links
    bsdf = n["Principled BSDF"]
    if o["label"]:
        tex = n.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(o["label"])
        tex.extension = "REPEAT"
        l.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        # Placeholder: black label, silver bands top and bottom, cyan swoosh.
        uv = n.new("ShaderNodeTexCoord")
        sep = n.new("ShaderNodeSeparateXYZ")
        l.new(uv.outputs["UV"], sep.inputs[0])
        # silver bands: v < 0.07 or v > 0.93
        lo = n.new("ShaderNodeMath"); lo.operation = "LESS_THAN"; lo.inputs[1].default_value = 0.07
        hi = n.new("ShaderNodeMath"); hi.operation = "GREATER_THAN"; hi.inputs[1].default_value = 0.93
        l.new(sep.outputs["Y"], lo.inputs[0]); l.new(sep.outputs["Y"], hi.inputs[0])
        band = n.new("ShaderNodeMath"); band.operation = "MAXIMUM"
        l.new(lo.outputs[0], band.inputs[0]); l.new(hi.outputs[0], band.inputs[1])
        # swoosh centre v = 0.25 + 0.08*sin(4*pi*u)
        s1 = n.new("ShaderNodeMath"); s1.operation = "MULTIPLY"; s1.inputs[1].default_value = 4 * math.pi
        l.new(sep.outputs["X"], s1.inputs[0])
        s2 = n.new("ShaderNodeMath"); s2.operation = "SINE"; l.new(s1.outputs[0], s2.inputs[0])
        s3 = n.new("ShaderNodeMath"); s3.operation = "MULTIPLY_ADD"
        s3.inputs[1].default_value = 0.08; s3.inputs[2].default_value = 0.22
        l.new(s2.outputs[0], s3.inputs[0])
        d = n.new("ShaderNodeMath"); d.operation = "SUBTRACT"
        l.new(sep.outputs["Y"], d.inputs[0]); l.new(s3.outputs[0], d.inputs[1])
        a = n.new("ShaderNodeMath"); a.operation = "ABSOLUTE"; l.new(d.outputs[0], a.inputs[0])
        sw = n.new("ShaderNodeMath"); sw.operation = "LESS_THAN"; sw.inputs[1].default_value = 0.035
        l.new(a.outputs[0], sw.inputs[0])
        mix1 = n.new("ShaderNodeMix"); mix1.data_type = "RGBA"
        l.new(sw.outputs[0], mix1.inputs["Factor"])
        mix1.inputs["A"].default_value = INK
        mix1.inputs["B"].default_value = CYAN
        mix2 = n.new("ShaderNodeMix"); mix2.data_type = "RGBA"
        l.new(band.outputs[0], mix2.inputs["Factor"])
        l.new(mix1.outputs["Result"], mix2.inputs["A"])
        mix2.inputs["B"].default_value = SILVER
        l.new(mix2.outputs["Result"], bsdf.inputs["Base Color"])
        met = n.new("ShaderNodeMath"); met.operation = "MULTIPLY"; met.inputs[1].default_value = 1.0
        l.new(band.outputs[0], met.inputs[0])
        l.new(met.outputs[0], bsdf.inputs["Metallic"])
    m["label"] = lab

    bg = bpy.data.materials.new("Backdrop"); bg.use_nodes = True
    nt = bg.node_tree; n, l = nt.nodes, nt.links
    n.remove(n["Principled BSDF"])
    tc = n.new("ShaderNodeTexCoord")
    mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (4.2, 2.8, 1)
    l.new(tc.outputs["Object"], mp.inputs["Vector"])
    gr = n.new("ShaderNodeTexGradient"); gr.gradient_type = "SPHERICAL"
    l.new(mp.outputs[0], gr.inputs["Vector"])
    rp = n.new("ShaderNodeValToRGB")
    rp.color_ramp.elements[0].color = (0.004, 0.006, 0.01, 1)
    rp.color_ramp.elements[1].color = (0.02, 0.12, 0.16, 1)
    rp.color_ramp.interpolation = "EASE"
    l.new(gr.outputs["Fac"], rp.inputs["Fac"])
    em = n.new("ShaderNodeEmission")
    l.new(rp.outputs["Color"], em.inputs["Color"])
    l.new(em.outputs[0], n["Material Output"].inputs["Surface"])
    m["bg"] = bg
    m["end_title"] = principled("EndTitle", WHITE, emission=WHITE, emission_strength=1.6)
    m["end_tag"] = principled("EndTag", (0.2, 0.8, 1.0, 1), emission=(0.2, 0.8, 1.0, 1), emission_strength=2.0)
    return m


# --------------------------------------------------------------------------- geometry
def build_bottle(scene, mats, o, font):
    rig = link(bpy.data.objects.new("Bottle", None), scene)   # animated parent

    shell = link(bpy.data.objects.new("BottleShell", lathe("BottleShell", PROFILE)), scene)
    shell.data.materials.append(mats["pet"])
    sol = shell.modifiers.new("Solidify", "SOLIDIFY"); sol.thickness = 0.02; sol.offset = -1
    shell.parent = rig

    # Cola: inner profile up to the fill line, closed with a flat surface.
    inner = []
    for (r0, z0), (r1, z1) in zip(PROFILE, PROFILE[1:]):
        if z0 <= FILL_Z:
            inner.append((max(r0 - 0.03, 0.0), z0 + 0.02))
        if z0 <= FILL_Z < z1:
            t = (FILL_Z - z0) / (z1 - z0)
            inner.append((r0 + (r1 - r0) * t - 0.03, FILL_Z))
            break
    inner.append((0.0, FILL_Z))
    cola = link(bpy.data.objects.new("ColaInside", lathe("ColaInside", inner)), scene)
    cola.data.materials.append(mats["cola"])
    cola.parent = rig

    # Ridged cap.
    bm = bmesh.new()
    seg = 96
    for zi, z in enumerate((CAP_Z0, CAP_Z1 - 0.03)):
        for i in range(seg):
            a = i / seg * math.tau
            r = 0.315 if i % 2 == 0 else 0.300
            bm.verts.new((r * math.cos(a), r * math.sin(a), z))
    bm.verts.ensure_lookup_table()
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((bm.verts[i], bm.verts[j], bm.verts[seg + j], bm.verts[seg + i]))
    top = bm.faces.new([bm.verts[seg + i] for i in range(seg)])
    bmesh.ops.extrude_face_region(bm, geom=[top])
    for v in top.verts:
        v.co.z += 0.03
        v.co.x *= 0.95; v.co.y *= 0.95
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("Cap"); bm.to_mesh(me); bm.free()
    cap = link(bpy.data.objects.new("Cap", me), scene)
    cap.data.materials.append(mats["cap"])
    bev = cap.modifiers.new("Bevel", "BEVEL"); bev.width = 0.01; bev.segments = 2
    cap.parent = rig

    # Label band with cylindrical UVs, u = 0.5 facing the camera (-Y).
    bm = bmesh.new()
    seg = 160
    rings = []
    for z in (LABEL_Z0, LABEL_Z1):
        ring = []
        for i in range(seg + 1):
            u = i / seg
            phi = -math.pi / 2 + (u - 0.5) * math.tau
            ring.append(bm.verts.new((0.658 * math.cos(phi), 0.658 * math.sin(phi), z)))
        rings.append(ring)
    uvl = bm.loops.layers.uv.new("UVMap")
    for i in range(seg):
        f = bm.faces.new((rings[0][i], rings[0][i + 1], rings[1][i + 1], rings[1][i]))
        f.smooth = True
        for loop, (u, v) in zip(f.loops, ((i / seg, 0), ((i + 1) / seg, 0), ((i + 1) / seg, 1), (i / seg, 1))):
            loop[uvl].uv = (u, v)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    me = bpy.data.meshes.new("Label"); bm.to_mesh(me); bm.free()
    label = link(bpy.data.objects.new("Label", me), scene)
    label.data.materials.append(mats["label"])
    label.parent = rig

    if not o["label"]:
        wrap_text(scene, "LabelBrand", "NOVA", 0.52, 2.0, mats["title"], font, rig, 0.66)
        wrap_text(scene, "LabelSub", "COLA", 0.27, 1.6, mats["accent"], font, rig, 0.66, spacing=1.4)

    add_condensation(shell, mats, outward_only=True)
    add_condensation(label, mats, outward_only=False)
    return rig


def wrap_text(scene, name, body, size, zc, mat, font, parent, radius, spacing=1.0, extrude=0.004):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body; cu.size = size; cu.align_x = "CENTER"; cu.align_y = "CENTER"
    cu.extrude = extrude; cu.space_character = spacing
    if font:
        cu.font = font
    tmp = link(bpy.data.objects.new(name + "_tmp", cu), scene)
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp); bpy.data.curves.remove(cu)
    base = radius + 0.003 + extrude
    for v in me.vertices:
        x, y, z = v.co
        r = base + z
        phi = -math.pi / 2 + x / base
        v.co = (r * math.cos(phi), r * math.sin(phi), zc + y)
    ob = link(bpy.data.objects.new(name, me), scene)
    ob.data.materials.append(mat)
    ob.parent = parent
    return ob


def add_condensation(obj, mats, outward_only):
    name = "CondensationOut" if outward_only else "Condensation"
    ng = bpy.data.node_groups.get(name)
    if ng is None:
        ng = bpy.data.node_groups.new(name, "GeometryNodeTree")
        ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
        ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
        n, l = ng.nodes, ng.links
        gi = n.new("NodeGroupInput"); go = n.new("NodeGroupOutput")
        pos = n.new("GeometryNodeInputPosition")
        sep = n.new("ShaderNodeSeparateXYZ"); l.new(pos.outputs[0], sep.inputs[0])
        lo = n.new("ShaderNodeMath"); lo.operation = "GREATER_THAN"; lo.inputs[1].default_value = 0.3
        hi = n.new("ShaderNodeMath"); hi.operation = "LESS_THAN"; hi.inputs[1].default_value = FILL_Z - 0.1
        l.new(sep.outputs["Z"], lo.inputs[0]); l.new(sep.outputs["Z"], hi.inputs[0])
        sel = n.new("ShaderNodeMath"); sel.operation = "MULTIPLY"
        l.new(lo.outputs[0], sel.inputs[0]); l.new(hi.outputs[0], sel.inputs[1])
        if outward_only:   # skip the inner wall that Solidify adds
            comb = n.new("ShaderNodeCombineXYZ")
            l.new(sep.outputs["X"], comb.inputs["X"]); l.new(sep.outputs["Y"], comb.inputs["Y"])
            nrm = n.new("ShaderNodeVectorMath"); nrm.operation = "NORMALIZE"; l.new(comb.outputs[0], nrm.inputs[0])
            fn = n.new("GeometryNodeInputNormal")
            dot = n.new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"
            l.new(nrm.outputs[0], dot.inputs[0]); l.new(fn.outputs[0], dot.inputs[1])
            out = n.new("ShaderNodeMath"); out.operation = "GREATER_THAN"; out.inputs[1].default_value = 0.3
            l.new(dot.outputs["Value"], out.inputs[0])
            sel2 = n.new("ShaderNodeMath"); sel2.operation = "MULTIPLY"
            l.new(sel.outputs[0], sel2.inputs[0]); l.new(out.outputs[0], sel2.inputs[1])
            sel = sel2
        join = n.new("GeometryNodeJoinGeometry")
        l.new(gi.outputs[0], join.inputs[0])
        for i, (density, radius, flat) in enumerate([(7.0, 0.032, 0.45), (110.0, 0.010, 0.5)]):
            dist = n.new("GeometryNodeDistributePointsOnFaces")
            dist.inputs["Density"].default_value = density
            dist.inputs["Seed"].default_value = 11 + i
            l.new(gi.outputs[0], dist.inputs["Mesh"])
            l.new(sel.outputs[0], dist.inputs["Selection"])
            ico = n.new("GeometryNodeMeshIcoSphere")
            ico.inputs["Radius"].default_value = radius
            ico.inputs["Subdivisions"].default_value = 2
            sm = n.new("GeometryNodeSetShadeSmooth"); l.new(ico.outputs["Mesh"], sm.inputs["Geometry"])
            sm_ = n.new("GeometryNodeSetMaterial"); sm_.inputs["Material"].default_value = mats["drop"]
            l.new(sm.outputs[0], sm_.inputs["Geometry"])
            rnd = n.new("FunctionNodeRandomValue"); rnd.data_type = "FLOAT"
            rnd.inputs["Min"].default_value = 0.45; rnd.inputs["Max"].default_value = 1.35
            vs = n.new("ShaderNodeVectorMath"); vs.operation = "SCALE"
            vs.inputs[0].default_value = (1.0, 1.0, flat)
            l.new(rnd.outputs["Value"], vs.inputs["Scale"])
            inst = n.new("GeometryNodeInstanceOnPoints")
            l.new(dist.outputs["Points"], inst.inputs["Points"])
            l.new(sm_.outputs[0], inst.inputs["Instance"])
            l.new(dist.outputs["Rotation"], inst.inputs["Rotation"])
            l.new(vs.outputs["Vector"], inst.inputs["Scale"])
            l.new(inst.outputs["Instances"], join.inputs[0])
        l.new(join.outputs[0], go.inputs[0])
    obj.modifiers.new("Condensation", "NODES").node_group = ng


def build_world(scene, mats, o):
    bpy.ops.mesh.primitive_plane_add(size=1, rotation=(math.radians(90), 0, 0))
    bg = bpy.context.active_object
    bg.name = "Backdrop"; bg.scale = (70, 40, 1)
    bg.data.materials.append(mats["bg"])
    bg.visible_shadow = False
    w = bpy.data.worlds.new("World"); scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    back = nt.nodes["Background"]
    if not o["hdri"]:
        back.inputs["Color"].default_value = (0.01, 0.012, 0.016, 1)
        back.inputs["Strength"].default_value = 0.5
        return bg
    # Poly Haven sky: lights the scene, shows in reflections and (blurred) behind the bottle.
    bg.hide_render = True
    bg.hide_viewport = True
    path = ph_hdri(o["hdri"], o["ph_res"], os.path.join(o["out"], "polyhaven"))
    img = bpy.data.images.load(path)
    env = nt.nodes.new("ShaderNodeTexEnvironment"); env.image = img
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], back.inputs["Color"])
    back.inputs["Strength"].default_value = 1.0
    # Find the sun (brightest pixel) and turn the sky so it sits behind the bottle, to the right,
    # just outside the frame: a warm backlight through the cola.
    wpx, hpx = img.size
    px = [0.0] * (wpx * hpx * 4)
    img.pixels.foreach_get(px)
    best, bi, total, count = -1.0, 0, 0.0, 0
    for i in range(0, len(px), 4 * 3):        # every third pixel is plenty
        lum = px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722
        total += min(lum, 4.0); count += 1     # clamp so the sun doesn't dominate the average
        if lum > best:
            best, bi = lum, i // 4
    o["sky_bright"] = total / count > 0.15
    u = (bi % wpx + 0.5) / wpx
    sun_angle = (0.5 - u) * math.tau            # atan2(y, x) of the sun in the image
    target = math.atan2(1.0, 0.6)               # behind (+Y) and right (+X) of the bottle
    mp.inputs["Rotation"].default_value[2] = sun_angle - target
    print(f"HDRI {o['hdri']}: sun at u={u:.3f}, sky rotated {math.degrees(sun_angle - target):.1f} deg")
    return bg


def build_surface(scene, o):
    if not o["texture"]:
        return None
    maps, tile_m = ph_texture(o["texture"], o["ph_res"], os.path.join(o["out"], "polyhaven"))
    size = 40.0
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 10, 0))
    tbl = bpy.context.active_object
    tbl.name = "Surface"
    mat = bpy.data.materials.new("Surface_" + o["texture"]); mat.use_nodes = True
    nt = mat.node_tree; n, l = nt.nodes, nt.links
    bsdf = n["Principled BSDF"]
    tc = n.new("ShaderNodeTexCoord")
    mp = n.new("ShaderNodeMapping")
    rep = size / (tile_m * 20.0)                # real-world texture size at the scene's 20x scale
    mp.inputs["Scale"].default_value = (rep, rep, 1)
    l.new(tc.outputs["UV"], mp.inputs["Vector"])

    def tex(path, non_color):
        t = n.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(path)
        if non_color:
            t.image.colorspace_settings.name = "Non-Color"
        l.new(mp.outputs["Vector"], t.inputs["Vector"])
        return t
    if "diff" in maps:
        l.new(tex(maps["diff"], False).outputs["Color"], bsdf.inputs["Base Color"])
    if "rough" in maps:
        l.new(tex(maps["rough"], True).outputs["Color"], bsdf.inputs["Roughness"])
    if "nor" in maps:
        nm = n.new("ShaderNodeNormalMap")
        l.new(tex(maps["nor"], True).outputs["Color"], nm.inputs["Color"])
        l.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Coat Weight"].default_value = 0.25      # a light varnish catches the sky
    tbl.data.materials.append(mat)
    return tbl


def area(scene, name, loc, target, sx, sy, energy, color):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"; ld.size = sx; ld.size_y = sy; ld.energy = energy; ld.color = color
    ob = link(bpy.data.objects.new(name, ld), scene)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def build_lights(scene, hdri=False, bottle=None):
    t = (0, 0, 2.0)
    # Rim strips light only the bottle (light linking), so they don't streak across the table.
    bottle_parts = None
    if bottle is not None:
        bottle_parts = bpy.data.collections.new("BottleParts")
        for ch in bottle.children:
            bottle_parts.objects.link(ch)
    spec = [
        ("Key", (-5.0, -6.0, 5.0), 4.0, 4.0, 1100, (1.0, 0.97, 0.94)),
        ("Fill", (6.0, -7.0, 2.0), 5.0, 5.0, 180, (0.85, 0.92, 1.0)),
        ("RimLeft", (-3.4, 2.2, 2.2), 0.35, 8.0, 3000, (0.75, 0.9, 1.0)),
        ("RimRight", (3.4, 2.2, 2.2), 0.35, 8.0, 3000, (0.75, 0.9, 1.0)),
        ("Top", (0.0, -1.0, 8.0), 2.0, 2.0, 500, (1, 1, 1)),
    ]
    for name, loc, sx, sy, e, c in spec:
        if hdri and name in ("Key", "Fill", "Top"):
            e *= 0.45                           # the sky does most of the lighting now
        ob = area(scene, name, loc, t, sx, sy, e, c)
        if bottle_parts and name.startswith("Rim") and hasattr(ob, "light_linking"):
            ob.light_linking.receiver_collection = bottle_parts
        start = e * 0.25 if name.startswith("Rim") else 0.0
        keys(ob.data, "energy", [(1, start), (24, e)])


def build_wave(scene, mats, res, preview, cache_dir, bottle, surface=None):
    wave_end = FRAME_END if surface else WAVE_END   # with a surface the cola lands and stays
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.15, 0.9, 2.45))
    dom = bpy.context.active_object
    dom.name = "WaveDomain"
    dom.scale = (5.7, 3.6, 5.5)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    m = dom.modifiers.new("Fluid", "FLUID"); m.fluid_type = "DOMAIN"
    ds = m.domain_settings
    ds.domain_type = "LIQUID"
    ds.resolution_max = res
    ds.use_mesh = True
    ds.mesh_scale = 1 if preview else 3
    ds.particle_radius = 1.6
    ds.cache_type = "ALL"
    ds.cache_directory = cache_dir
    ds.cache_frame_start = WAVE_START - 4
    ds.cache_frame_end = wave_end
    for side in ("front", "back", "right", "left", "top", "bottom"):
        setattr(ds, "use_collision_border_" + side, False)
    dom.data.materials.append(mats["splash"])
    sm = dom.modifiers.new("Smooth", "SMOOTH"); sm.factor = 1.0; sm.iterations = 4
    for f, hide in ((1, True), (WAVE_START - 1, True), (WAVE_START, False), (wave_end, False), (wave_end + 1, True)):
        dom.hide_render = hide
        dom.keyframe_insert("hide_render", frame=f)
    set_interp(dom, "CONSTANT")

    # A tall thin "paddle" on the left, behind the bottle. It swings right about its
    # base, so its top moves faster than its bottom and the thrown sheet curls over.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-2.5, 1.4, 0.2))
    fl = bpy.context.active_object
    fl.name = "WaveEmitter"
    for v in fl.data.vertices:          # origin at the bottom of the paddle
        v.co.z += 0.5
    fl.scale = (0.4, 0.9, 2.4)
    keys(fl, "rotation_euler", [(WAVE_START - 2, math.radians(-30)), (WAVE_START + 18, math.radians(40))],
         index=1)
    fm = fl.modifiers.new("Fluid", "FLUID"); fm.fluid_type = "FLOW"
    fs = fm.flow_settings
    fs.flow_type = "LIQUID"; fs.flow_behavior = "INFLOW"
    fs.use_initial_velocity = True
    fs.velocity_coord = (2.4, 0.0, 5.0)
    fs.velocity_factor = 0.8             # add the paddle's own motion
    for f, on in ((WAVE_START - 1, False), (WAVE_START, True), (WAVE_START + 16, True), (WAVE_START + 17, False)):
        fs.use_inflow = on
        fs.keyframe_insert("use_inflow", frame=f)
    fl.hide_render = True; fl.display_type = "WIRE"

    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=BOT_R, depth=CAP_Z1, location=(0, 0, CAP_Z1 / 2))
    col = bpy.context.active_object
    col.name = "BottleCollider"
    em = col.modifiers.new("Fluid", "FLUID"); em.fluid_type = "EFFECTOR"
    em.effector_settings.surface_distance = 0.08
    em.effector_settings.subframes = 2
    # Once the wave has passed, switch the collider off so no cola stays stuck to it.
    for f, on in ((WAVE_START + 40, True), (WAVE_START + 41, False)):
        em.effector_settings.use_effector = on
        em.effector_settings.keyframe_insert("use_effector", frame=f)
    col.hide_render = True; col.display_type = "WIRE"
    col.parent = bottle
    if surface:   # the cola lands and splashes on the table
        sm2 = surface.modifiers.new("Fluid", "FLUID"); sm2.fluid_type = "EFFECTOR"
        sm2.effector_settings.use_plane_init = True
        sm2.effector_settings.surface_distance = 0.05
    return dom


def build_camera(scene, backdrop, sky=False):
    rig = link(bpy.data.objects.new("CamRig", None), scene)
    rig.location = (0, 0, 2.25)
    cd = bpy.data.cameras.new("Camera")
    cd.lens = 70
    cd.dof.use_dof = True
    cd.dof.aperture_fstop = 0.6 if sky else 2.8   # wide open: soft sky and table bokeh
    cam = link(bpy.data.objects.new("Camera", cd), scene)
    cam.parent = rig
    cam.location = (0, -21.0, 0.3)
    cam.rotation_euler = (math.radians(89.2), 0, 0)
    scene.camera = cam
    focus = link(bpy.data.objects.new("Focus", None), scene)
    focus.location = (0, -BOT_R, 2.0)
    cd.dof.focus_object = focus
    keys(rig, "rotation_euler", [(1, math.radians(16)), (170, 0.0)], index=2)
    keys(cam, "location", [(1, -23.5), (170, -19.0), (240, -18.6)], index=1)
    keys(rig, "location", [(1, 0.0), (180, 0.0), (214, 2.0)], index=0)
    backdrop.parent = rig
    backdrop.location = (0, 16, -0.1)


def animate_bottle(bottle, standing=False):
    keys(bottle, "rotation_euler",
         [(1, math.radians(160)), (70, math.radians(10)), (180, math.radians(-4)), (240, 0.0)], index=2)
    if not standing:   # floating set: rise into frame; on a table it just turns in place
        keys(bottle, "location", [(1, -0.5), (60, 0.0)], index=2)


def build_end_card(scene, mats, font, brand, tagline):
    obs = []
    for name, body, size, z, mat in (("EndTitle", brand, 0.62, 2.55, mats["end_title"]),
                                     ("EndTag", tagline, 0.3, 1.85, mats["end_tag"])):
        cu = bpy.data.curves.new(name, "FONT")
        cu.body = body; cu.size = size; cu.align_x = "CENTER"; cu.align_y = "CENTER"
        cu.extrude = 0.02; cu.bevel_depth = 0.004
        if font:
            cu.font = font
        ob = link(bpy.data.objects.new(name, cu), scene)
        ob.data.materials.append(mat)
        ob.location = (3.9, 0, z)
        ob.rotation_euler = (math.radians(90), 0, 0)
        obs.append(ob)
    for ob, start in ((obs[0], 196), (obs[1], 206)):
        for f, s in ((start, 0.0), (start + 9, 1.08), (start + 15, 1.0)):
            ob.scale = (s, s, s)
            ob.keyframe_insert("scale", frame=f)
        set_interp(ob, "BEZIER")


def setup_render(scene, o):
    r = scene.render
    r.engine = "CYCLES"
    r.fps = FPS
    scene.frame_start, scene.frame_end = 1, FRAME_END
    r.resolution_x, r.resolution_y = 1920, 1080
    r.resolution_percentage = o["scale"] or (34 if o["preview"] else 100)
    r.use_motion_blur = True
    r.motion_blur_shutter = 0.5
    c = scene.cycles
    c.samples = o["samples"] or (24 if o["preview"] else 256)
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.05 if o["preview"] else 0.01
    c.use_denoising = True
    c.max_bounces = 16
    c.transmission_bounces = 16
    c.transparent_max_bounces = 16
    c.volume_bounces = 2
    c.caustics_reflective = c.caustics_refractive = False
    c.blur_glossy = 1.0
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"):
            try:
                prefs.compute_device_type = kind
                prefs.get_devices()
            except TypeError:
                continue
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = True
                c.device = "GPU"
                break
    except Exception:
        pass
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    r.image_settings.file_format = "PNG"
    r.filepath = os.path.join(o["out"], "frames", "frame_")


def build(o):
    os.makedirs(o["out"], exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "ColaAd"
    mats = make_materials(o)
    font = load_font()
    bottle = build_bottle(scene, mats, o, font)
    surface = build_surface(scene, o)
    animate_bottle(bottle, standing=surface is not None)
    backdrop = build_world(scene, mats, o)
    build_lights(scene, hdri=bool(o["hdri"]), bottle=bottle if surface else None)
    res = o["res"] or (64 if o["preview"] else 160)
    dom = build_wave(scene, mats, res, o["preview"], os.path.join(o["out"], "cache"), bottle, surface)
    build_camera(scene, backdrop, sky=bool(o["hdri"]))
    if o.get("sky_bright"):   # dark type reads better against a bright sky (white stays for night)
        for key, col in (("end_title", (0.015, 0.015, 0.018, 1)), ("end_tag", (0.0, 0.16, 0.24, 1))):
            b = mats[key].node_tree.nodes["Principled BSDF"]
            b.inputs["Base Color"].default_value = col
            b.inputs["Emission Strength"].default_value = 0.0
            b.inputs["Coat Weight"].default_value = 0.6
    build_end_card(scene, mats, font, o["brand"], o["tagline"])
    setup_render(scene, o)
    scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(o["out"], "cola_ad.blend"))
    return scene, dom


def bake(dom):
    bpy.context.view_layer.objects.active = dom
    with bpy.context.temp_override(object=dom, active_object=dom, selected_objects=[dom]):
        print("bake:", bpy.ops.fluid.bake_all())


def render_stills(scene, frames, out):
    for f in frames:
        scene.frame_set(f)
        scene.render.filepath = os.path.join(out, "stills", f"still_{f:04d}.png")
        bpy.ops.render.render(write_still=True)


def render_movie(scene, out, preview):
    scene.render.filepath = os.path.join(out, "frames", "frame_")
    bpy.ops.render.render(animation=True)
    if shutil.which("ffmpeg"):
        mp4 = os.path.join(out, "cola_ad_preview.mp4" if preview else "cola_ad.mp4")
        subprocess.run(["ffmpeg", "-y", "-framerate", str(FPS), "-i", os.path.join(out, "frames", "frame_%04d.png"),
                        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                        "-crf", "18", mp4], check=True)
        print("movie", mp4)


if __name__ == "__main__":
    opts = parse_args()
    sc, domain = build(opts)
    if opts["bake"]:
        bake(domain)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(opts["out"], "cola_ad.blend"))
    if opts["stills"]:
        render_stills(sc, opts["stills"], opts["out"])
    if opts["render"]:
        render_movie(sc, opts["out"], opts["preview"])
