"""An original anime-style character, built entirely from code and rendered with cel shading in EEVEE.

A lanky young detective-type: messy black hair in clumps, pale skin, big dark eyes with heavy
under-eye shadows, loose white long-sleeve shirt, baggy jeans, barefoot, squatting on a wooden
chair with his thumb at his lips.

    python3 anime_character.py [--out renders] [--size 1350] [--samples 16] [--save-blend]
"""
import argparse
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

V = Vector
rnd = random.Random(11)
OUTLINE = None


# ------------------------------------------------------------------ materials
def toon(name, lit, shade, hi=None, hi_at=0.92, edge=0.42):
    """Cel shader: light -> Shader to RGB -> constant ramp (shadow | lit | optional highlight)."""
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    df = nt.nodes.new("ShaderNodeBsdfDiffuse")
    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    el = ramp.color_ramp.elements
    el[0].position, el[0].color = 0.0, (*shade, 1)
    el[1].position, el[1].color = edge, (*lit, 1)
    if hi:
        e = el.new(hi_at)
        e.color = (*hi, 1)
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(df.outputs[0], s2r.inputs[0])
    nt.links.new(s2r.outputs["Color"], bw.inputs[0])
    nt.links.new(bw.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs[0])
    return m


def flat(name, color):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1)
    nt.links.new(em.outputs[0], out.inputs[0])
    return m


def outline_mat():
    m = flat("outline", (0.025, 0.02, 0.03))
    m.use_backface_culling = True
    return m


# ------------------------------------------------------------------ objects
def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def add_outline(o, width=0.0035):
    """Inverted-hull ink line: a slightly larger, inside-out copy whose front faces are culled."""
    o.data.materials.append(OUTLINE)
    md = o.modifiers.new("ink", "SOLIDIFY")
    md.thickness = width
    md.offset = 1.0
    md.use_flip_normals = True
    md.use_rim = False
    md.material_offset = len(o.data.materials) - 1


def mesh_obj(name, bm, material, smooth=True, outline=0.0035, subd=0):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    o = link(bpy.data.objects.new(name, me))
    o.data.materials.append(material)
    if subd:
        s = o.modifiers.new("subd", "SUBSURF")
        s.levels = s.render_levels = subd
    if outline:
        add_outline(o, outline)
    return o


def skin_body(name, joints, edges, material, subdiv=2, outline=0.0035):
    me = bpy.data.meshes.new(name)
    me.from_pydata([p for p, r in joints], edges, [])
    o = link(bpy.data.objects.new(name, me))
    md = o.modifiers.new("skin", "SKIN")
    md.use_smooth_shade = True
    for i, (p, r) in enumerate(joints):
        o.data.skin_vertices[0].data[i].radius = r if isinstance(r, tuple) else (r, r)
    o.data.skin_vertices[0].data[0].use_root = True
    sd = o.modifiers.new("subd", "SUBSURF")
    sd.levels = sd.render_levels = subdiv
    o.data.materials.append(material)
    if outline:
        add_outline(o, outline)
    return o


def ellipsoid(name, M, material, seg=32, outline=0.0, subd=0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(8, seg // 2), radius=1.0, matrix=M)
    return mesh_obj(name, bm, material, outline=outline, subd=subd)


def line(name, pts, radius, material, taper=True):
    """A thin inked stroke through world points (eyelids, brows, mouth, nose)."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 3
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        w = 1.0
        if taper:
            t = i / (len(pts) - 1)
            w = 0.25 + 0.75 * math.sin(math.pi * t)
        sp.points[i].co = (*p, 1)
        sp.points[i].radius = w
    sp.use_endpoint_u = True
    sp.order_u = 3
    o = link(bpy.data.objects.new(name, cu))
    o.data.materials.append(material)
    return o


def box(name, c, s, material, outline=0.003):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*s, 1)))
    o = mesh_obj(name, bm, material, smooth=False, outline=0)
    bv = o.modifiers.new("bev", "BEVEL")
    bv.width = 0.004
    bv.segments = 2
    if outline:
        add_outline(o, outline)
    return o


def strand(bm, pts, w0, flatness=0.45, up_hint=None):
    """A tapered, flattened hair clump swept along pts."""
    n = len(pts)
    rings = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        u = (up_hint or V((0, 0, 1)))
        side = t.cross(u)
        if side.length < 1e-4:
            side = t.cross(V((1, 0, 0)))
        side.normalize()
        nrm = side.cross(t).normalized()
        f = i / (n - 1)
        w = w0 * (1 - f) ** 0.85 + 0.0008
        ring = []
        for k in range(6):
            a = k / 6 * 2 * math.pi
            ring.append(bm.verts.new(p + side * math.cos(a) * w + nrm * math.sin(a) * w * flatness))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(6):
            j = (k + 1) % 6
            bm.faces.new((rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]))
    bm.faces.new(list(reversed(rings[0])))
    tip = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * 0.006)
    for k in range(6):
        bm.faces.new((rings[-1][k], rings[-1][(k + 1) % 6], tip))


# ------------------------------------------------------------------ character
def build():
    global OUTLINE
    OUTLINE = outline_mat()
    skin = toon("skin", (0.97, 0.88, 0.82), (0.80, 0.64, 0.62))
    shirt = toon("shirt", (0.95, 0.95, 0.96), (0.68, 0.70, 0.80))
    jeans = toon("jeans", (0.30, 0.42, 0.62), (0.16, 0.22, 0.38), hi=(0.42, 0.55, 0.75), hi_at=0.9)
    hair = toon("hair", (0.07, 0.07, 0.09), (0.02, 0.02, 0.03), hi=(0.24, 0.27, 0.36), hi_at=0.86, edge=0.35)
    wood = toon("wood", (0.55, 0.33, 0.18), (0.32, 0.18, 0.10))
    ink = flat("ink", (0.03, 0.025, 0.035))
    eye_white = flat("eye_white", (0.97, 0.97, 0.97))
    iris = flat("iris", (0.035, 0.03, 0.045))
    shine = flat("shine", (1.0, 1.0, 1.0))
    bags = flat("bags", (0.55, 0.40, 0.45))
    mouth_m = flat("mouth", (0.55, 0.30, 0.30))

    # ---- body (squatting on the seat, facing -y)
    pel = V((0, 0.08, 0.63))
    lb, ch, sh = V((0, 0.12, 0.76)), V((0, 0.085, 0.93)), V((0, 0.04, 1.045))
    nk = V((0, -0.02, 1.10))
    shR, shL = V((-0.165, 0.045, 1.035)), V((0.165, 0.045, 1.035))
    elR, wrR = V((-0.185, -0.22, 0.87)), V((-0.075, -0.255, 1.075))
    elL, wrL = V((0.215, -0.15, 0.84)), V((0.135, -0.315, 0.965))
    J = [(pel, (0.13, 0.10)), (lb, (0.115, 0.085)), (ch, (0.135, 0.09)), (sh, (0.12, 0.075)), (nk, 0.055),
         (shR, 0.05), (shR.lerp(elR, 0.5), 0.042), (elR, 0.038), (elR.lerp(wrR, 0.5), 0.036), (wrR, 0.034),
         (shL, 0.05), (shL.lerp(elL, 0.5), 0.042), (elL, 0.038), (elL.lerp(wrL, 0.5), 0.036), (wrL, 0.034)]
    E = [(0, 1), (1, 2), (2, 3), (3, 4), (3, 5), (5, 6), (6, 7), (7, 8), (8, 9), (3, 10), (10, 11), (11, 12), (12, 13), (13, 14)]
    skin_body("Shirt", J, E, shirt)

    legs = []
    for sx in (-1, 1):
        hip, knee, ank = V((0.085 * sx, 0.08, 0.62)), V((0.115 * sx, -0.25, 0.93)), V((0.09 * sx, -0.06, 0.545))
        legs.append((hip, knee, ank))
    J = [(pel + V((0, -0.01, -0.01)), (0.105, 0.08))]
    E = []
    for hip, knee, ank in legs:
        b = len(J)
        J += [(hip, 0.075), (hip.lerp(knee, 0.5), 0.062), (knee, 0.052), (knee.lerp(ank, 0.5), 0.05), (ank, 0.055)]
        E += [(0, b), (b, b + 1), (b + 1, b + 2), (b + 2, b + 3), (b + 3, b + 4)]
    skin_body("Jeans", J, E, jeans)

    # bare feet, flat on the seat, toes pointing forward
    for sx in (-1, 1):
        a = V((0.09 * sx, -0.055, 0.53))
        skin_body("Foot", [(a + V((0, 0.035, -0.01)), 0.03), (a, 0.033), (a + V((0.006 * sx, -0.07, -0.025)), (0.035, 0.02)),
                           (a + V((0.01 * sx, -0.115, -0.033)), (0.034, 0.014))], [(0, 1), (1, 2), (2, 3)], skin, outline=0.0025)
        for k in range(5):
            ellipsoid("Toe", Matrix.Translation(a + V((sx * (0.026 - k * 0.0125), -0.13 + k * 0.004 * (1 if k > 1 else 0), -0.036)))
                      @ Matrix.Diagonal((0.0075 - k * 0.0005, 0.011, 0.007, 1)), skin, 12, outline=0.0015)

    # right hand: loose fist rising to the mouth, thumb at the lower lip
    fist = wrR + V((0.012, -0.01, 0.042))
    FR = Matrix.Translation(fist) @ Euler((0.15, -0.35, 0.25)).to_matrix().to_4x4()
    ellipsoid("FistR", FR @ Matrix.Diagonal((0.026, 0.024, 0.036, 1)), skin, 32, outline=0.002)
    for k in range(3):   # finger creases drawn as ink on the front of the fist
        zz = 0.012 - k * 0.012
        line("Crease", [FR @ V((-0.012, -0.022, zz)), FR @ V((0.0, -0.025, zz - 0.001)), FR @ V((0.014, -0.021, zz))], 0.0006, ink, taper=True)
    skin_body("ThumbR", [(fist + V((-0.012, -0.012, 0.022)), 0.0105), (fist + V((-0.012, -0.022, 0.05)), 0.0095),
                         (V((-0.010, -0.176, 1.168)), 0.0085)], [(0, 1), (1, 2)], skin, 1, outline=0.0015)
    # left hand: draped over the knee, fingers hanging down
    palmL = wrL + V((-0.01, -0.03, 0.002))
    ellipsoid("PalmL", Matrix.Translation(palmL) @ Euler((-0.45, 0, -0.2)).to_matrix().to_4x4() @ Matrix.Diagonal((0.026, 0.034, 0.013, 1)),
              skin, 24, outline=0.002)
    for k in range(4):
        b = palmL + V((0.02 - k * 0.013, -0.03, -0.012))
        skin_body("FingerL", [(b, 0.0075), (b + V((0, -0.014, -0.024)), 0.007), (b + V((0, -0.01, -0.048)), 0.0065)],
                  [(0, 1), (1, 2)], skin, 1, outline=0.0015)
    skin_body("ThumbL", [(palmL + V((0.022, 0.0, 0.0)), 0.009), (palmL + V((0.03, -0.02, -0.02)), 0.008)], [(0, 1)], skin, 1, outline=0.0015)

    skin_body("Neck", [(nk + V((0, 0.01, -0.03)), 0.04), (V((0, -0.05, 1.16)), 0.036)], [(0, 1)], skin)

    # ---- head: anime proportions, pointed chin, tilted forward and a little toward the hand
    hc = V((0, -0.085, 1.235))
    HR = Euler((math.radians(-12), math.radians(-6), math.radians(4))).to_matrix().to_4x4()
    HM = Matrix.Translation(hc) @ HR

    def H(p):
        return HM @ V(p)

    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=40, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co
        if z < -0.05:                         # taper toward a narrow chin
            t = min(1.0, (-z - 0.05) / 0.95)
            x *= 1 - 0.55 * t ** 1.3
            y *= 1 - 0.30 * t
            if y < 0:
                y -= 0.12 * t                 # chin forward
            z *= 1.18
        if y < -0.5 and abs(x) < 0.6 and -0.2 < z < 0.4:
            y *= 0.97                         # slightly flatter face
        v.co = V((x * 0.083, y * 0.093, z * 0.1))
    bm.transform(HM)
    mesh_obj("Head", bm, skin, outline=0.003)
    for sx in (-1, 1):   # ears (mostly under the hair)
        ellipsoid("Ear", HM @ Matrix.Translation((0.082 * sx, 0.005, -0.005)) @ Matrix.Diagonal((0.01, 0.018, 0.026, 1)), skin, 16, outline=0.0015)

    # eyes: large, round, almost all iris, set in a thin white rim; heavy shadows underneath
    for sx in (-1, 1):
        ex, ez = 0.034 * sx, -0.002
        ey = -0.0835
        rot = Matrix.Rotation(math.radians(24 * sx), 4, "Z")
        base = HM @ Matrix.Translation((ex, ey, ez)) @ rot
        ellipsoid("EyeWhite", base @ Matrix.Diagonal((0.0215, 0.004, 0.02, 1)), eye_white, 32)
        ellipsoid("Iris", base @ Matrix.Translation((0, -0.0028, -0.001)) @ Matrix.Diagonal((0.0155, 0.003, 0.016, 1)), iris, 32)
        ellipsoid("Shine", base @ Matrix.Translation((-0.005 * sx, -0.0055, 0.006)) @ Matrix.Diagonal((0.0035, 0.0015, 0.0035, 1)), shine, 12)
        # thick upper lid line, thin lower line, two shadow strokes beneath
        up = [base @ V((math.cos(a) * 0.024, -0.006, math.sin(a) * 0.02 + 0.001)) for a in [math.radians(d) for d in (195, 160, 125, 90, 55, 20, -5)]]
        line("LidUp", up[::sx] if sx < 0 else up, 0.0022, ink)
        lo = [base @ V((math.cos(a) * 0.023, -0.0055, math.sin(a) * 0.021)) for a in [math.radians(d) for d in (205, 240, 270, 300, 335)]]
        line("LidLo", lo, 0.0009, ink)
        for k, (r, dz) in enumerate(((0.025, -0.006), (0.024, -0.0105))):
            arc = [base @ V((math.cos(a) * r, -0.004, math.sin(a) * r * 0.75 + dz)) for a in [math.radians(d) for d in (215, 245, 270, 295, 325)]]
            line("Bag", arc, 0.0011 - 0.0003 * k, bags)
        line("Brow", [base @ V((-0.018, -0.003, 0.033)), base @ V((0.0, -0.004, 0.037)), base @ V((0.018, -0.003, 0.034))], 0.0012, ink)
    # nose and mouth as simple ink strokes
    line("Nose", [H((0.002, -0.096, -0.018)), H((0.004, -0.101, -0.03)), H((0.0, -0.099, -0.036))], 0.0008, ink)
    line("Mouth", [H((-0.012, -0.093, -0.058)), H((-0.004, -0.0955, -0.0595)), H((0.004, -0.0955, -0.059)), H((0.011, -0.093, -0.057))], 0.0009, mouth_m)

    # ---- hair: a scalp cap plus ~120 clumps, messy on top, bangs to the eyes, covering ears and nape
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=1.0)
    dead = [v for v in bm.verts if (v.co.y < -0.25 and v.co.z < 0.5) or v.co.z < -0.45 or (abs(v.co.x) > 0.6 and v.co.z < -0.1 and v.co.y < 0.2)]
    bmesh.ops.delete(bm, geom=dead, context="VERTS")
    bm.transform(HM @ Matrix.Translation((0, 0.004, 0.006)) @ Matrix.Diagonal((0.087, 0.097, 0.104, 1)))
    mesh_obj("HairCap", bm, hair, outline=0)

    bm = bmesh.new()
    N = 105
    for i in range(N):
        # fibonacci directions over the head
        zf = 1 - (i + 0.5) / N * 1.55
        r = math.sqrt(max(0.0, 1 - zf * zf))
        th = i * math.pi * (3 - math.sqrt(5)) + rnd.uniform(-0.1, 0.1)
        d = V((r * math.cos(th), r * math.sin(th), zf))
        if d.y < -0.25 and d.z < 0.45:
            continue                                   # face
        root = V((d.x * 0.08, d.y * 0.09 + 0.004, d.z * 0.097 + 0.006))
        front = d.y < -0.15 and d.z >= 0.45
        if front:
            # bangs: fall over the forehead, ragged tips stopping around the brows
            L = rnd.uniform(0.065, 0.09)
            out, drop = 0.012, V((rnd.uniform(-0.2, 0.2) + d.x * 0.6, -0.35, -1.0)).normalized()
            w0 = rnd.uniform(0.022, 0.03)
        elif d.z > 0.62:
            # crown: messy tufts sticking up and out
            L = rnd.uniform(0.06, 0.095)
            out, drop = 0.025, (d + V((rnd.uniform(-0.35, 0.35), rnd.uniform(-0.2, 0.45), rnd.uniform(-0.75, -0.2)))).normalized()
            w0 = rnd.uniform(0.026, 0.036)
        else:
            # sides and back: hang down past the ears to the jaw and nape, flicking out at the tips
            L = rnd.uniform(0.09, 0.14) * (1.15 if d.y > 0.2 else 1.0)
            out = 0.014
            drop = (d * 0.4 + V((rnd.uniform(-0.15, 0.15), rnd.uniform(-0.05, 0.2), -1.0))).normalized()
            w0 = rnd.uniform(0.03, 0.04)
        pts = []
        for k in range(7):
            f = k / 6
            p = root + d * out * min(1, f * 3) + drop * L * f ** 1.15
            if not front and d.z <= 0.62:
                p += d * 0.012 * f ** 2              # tips flick outward
            p += V((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.003 * f
            pts.append(HM @ p)
        strand(bm, pts, w0, 0.38, up_hint=(HM.to_3x3() @ d))
    mesh_obj("HairClumps", bm, hair, outline=0.0025)

    # ---- chair
    box("Seat", (0, 0.0, 0.455), (0.46, 0.44, 0.035), wood)
    for x in (-0.2, 0.2):
        for y in (-0.18, 0.18):
            box("Leg", (x, y, 0.22), (0.035, 0.035, 0.44), wood)
        box("Post", (x, 0.2, 0.76), (0.032, 0.032, 0.6), wood)
    box("Back", (0, 0.2, 0.96), (0.42, 0.025, 0.12), wood)
    box("Rail", (0, 0.2, 0.72), (0.42, 0.022, 0.035), wood)
    return hc


def stage(size, samples, hc):
    sc = bpy.context.scene
    floor = toon("floor", (0.78, 0.74, 0.70), (0.58, 0.54, 0.52))
    wall = toon("wall", (0.83, 0.85, 0.88), (0.62, 0.65, 0.72))
    box("Floor", (0, 0.3, -0.01), (8, 8, 0.02), floor, outline=0)
    box("Wall", (0, 1.2, 1.5), (8, 0.05, 3.0), wall, outline=0)

    sun_d = bpy.data.lights.new("Sun", "SUN")
    sun_d.energy = 3.0
    sun_d.angle = math.radians(3)
    sun = link(bpy.data.objects.new("Sun", sun_d))
    sun.rotation_euler = (V((0.55, 0.85, -0.7))).to_track_quat("-Z", "Y").to_euler()
    w = bpy.data.worlds.new("World")
    w.color = (0.05, 0.05, 0.06)
    sc.world = w

    cd = bpy.data.cameras.new("Cam")
    cd.lens = 50
    cam = link(bpy.data.objects.new("Cam", cd))
    cam.location = (-0.85, -2.25, 1.12)
    tgt = V((0.0, -0.08, 0.84))
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam

    sc.render.resolution_x = int(size * 0.8)
    sc.render.resolution_y = size
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = samples
    sc.render.film_transparent = False


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="renders")
    ap.add_argument("--size", type=int, default=1350)
    ap.add_argument("--samples", type=int, default=16)
    ap.add_argument("--save-blend", action="store_true")
    a = ap.parse_args(argv)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hc = build()
    stage(a.size, a.samples, hc)
    os.makedirs(a.out, exist_ok=True)
    fp = os.path.abspath(os.path.join(a.out, "anime_character.png"))
    bpy.context.scene.render.filepath = fp
    bpy.ops.render.render(write_still=True)
    print("wrote", fp)
    if a.save_blend:
        bp = os.path.abspath(os.path.join(a.out, "anime_character.blend"))
        bpy.ops.wm.save_as_mainfile(filepath=bp)
        print("saved", bp)


if __name__ == "__main__":
    main()
