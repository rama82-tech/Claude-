"""Chilled splash set for the lineup: shallow rippling pool, condensation on every can, splash behind.

Executed inside blender_cans.py (shares its globals: bpy, math, Vector, cans, COL_STUDIO, area, S).
Everything is procedural and seeded, so the shot is repeatable.
"""
import random

rng = random.Random(11)
COL_FX = bpy.data.collections.new("COL_WaterFX")
bpy.context.scene.collection.children.link(COL_FX)
WATER_Z = 0.0065          # 6.5 mm of water around the cans


def water_mat(name, tint=(0.92, 0.97, 1.0), rough=0.015):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*tint, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["IOR"].default_value = 1.333
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["Specular IOR Level"].default_value = 0.5
    m.use_screen_refraction = True
    m.refraction_depth = 0.004
    m.blend_method = "OPAQUE"
    m.shadow_method = "NONE"
    return m


MAT_WATER = water_mat("MAT_Water_Pool")
MAT_DROP = water_mat("MAT_Water_Droplet", rough=0.0)
MAT_SPLASH = water_mat("MAT_Water_Splash", tint=(0.95, 0.98, 1.0), rough=0.0)

CAN_XY = [(c.location.x, c.location.y) for c in cans]


# ------------------------------------------------------------------ pool surface with ripples
def pool():
    x0, x1, y0, y1 = -0.55, 0.55, -0.42, 0.40
    nx, ny = 560, 420
    verts, faces = [], []
    waves = [(cx, cy, 0.00045, 0.0105, rng.uniform(0, 6.28)) for cx, cy in CAN_XY]
    # a few stray drop impacts in front, and the agitated zone behind (splash landing)
    waves += [(rng.uniform(-0.3, 0.3), rng.uniform(-0.2, -0.08), 0.0003, 0.008, rng.uniform(0, 6.28))
              for _ in range(5)]
    waves += [(rng.uniform(-0.2, 0.2), rng.uniform(0.06, 0.12), 0.0007, 0.013, rng.uniform(0, 6.28))
              for _ in range(6)]
    for j in range(ny + 1):
        y = y0 + (y1 - y0) * j / ny
        for i in range(nx + 1):
            x = x0 + (x1 - x0) * i / nx
            z = WATER_Z
            for cx, cy, amp, lam, ph in waves:
                d = math.hypot(x - cx, y - cy)
                z += amp * math.exp(-d / 0.09) * math.sin(2 * math.pi * d / lam - ph)
            z += 0.00012 * math.sin(x * 210 + y * 90) * math.sin(y * 170 - x * 40)
            verts.append((x, y, z))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    me = bpy.data.meshes.new("SM_WaterPool")
    me.from_pydata(verts, [], faces)
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(MAT_WATER)
    ob = bpy.data.objects.new("SM_WaterPool", me)
    COL_FX.objects.link(ob)


# ------------------------------------------------------------------ droplet geometry helpers
def ico(sub=1):
    t = (1 + 5 ** 0.5) / 2
    vs = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
          (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    vs = [Vector(v).normalized() for v in vs]
    fs = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2),
          (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11),
          (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(sub):
        cache, nf = {}, []

        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache:
                vs.append(((vs[a] + vs[b]) / 2).normalized())
                cache[k] = len(vs) - 1
            return cache[k]
        for a, b, c in fs:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            nf += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        fs = nf
    return vs, fs


SPH_V, SPH_F = ico(1)
SPH_V2, SPH_F2 = ico(2)


class MeshBuf:
    def __init__(self):
        self.v, self.f = [], []

    def add(self, center, axes, scales, hi=False):
        """ellipsoid: axes = 3 orthonormal Vectors, scales = their radii"""
        vv, ff = (SPH_V2, SPH_F2) if hi else (SPH_V, SPH_F)
        o = len(self.v)
        for p in vv:
            self.v.append(center + axes[0] * (p.x * scales[0]) + axes[1] * (p.y * scales[1]) +
                          axes[2] * (p.z * scales[2]))
        self.f += [(a + o, b + o, c + o) for a, b, c in ff]

    def build(self, name, mat, parent=None):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in self.v], [], self.f)
        for p in me.polygons:
            p.use_smooth = True
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        COL_FX.objects.link(ob)
        if parent:
            ob.parent = parent
        return ob


# ------------------------------------------------------------------ condensation on each can
def condensation(can, seed):
    r = random.Random(seed)
    buf = MeshBuf()
    R = 0.0265

    def body_r(z):  # follow the neck taper so drops sit on the metal
        zz = z / U
        if zz < 111:
            return R
        t = min(1, (zz - 111) / 15.0)
        return (26.5 - 2.4 * (3 * t * t - 2 * t * t * t)) * U

    n = 2600
    for k in range(n):
        z = r.uniform(0.008, 0.127)
        if z > 0.111 and r.random() < 0.5:
            continue
        a = r.uniform(0, 2 * math.pi)
        # size distribution: mostly fine mist, some beads, a few big drops
        q = r.random()
        rad = (0.00012 + 0.00025 * r.random()) if q < 0.72 else (
            (0.0004 + 0.0004 * r.random()) if q < 0.95 else (0.0008 + 0.0007 * r.random()))
        nrm = Vector((math.cos(a), math.sin(a), 0))
        up = Vector((0, 0, 1))
        tan = up.cross(nrm)
        rr = body_r(z)
        sag = 1.0 + (0.35 if rad > 0.0006 else 0.1)  # gravity: bigger drops sag downward
        c = Vector((math.cos(a) * rr, math.sin(a) * rr, z)) + nrm * (rad * 0.18)
        buf.add(c, (tan, up, nrm), (rad, rad * sag, rad * 0.42), hi=rad > 0.0006)
    # a few running drips: a trail of shrinking beads below a big drop
    for k in range(9):
        a = r.uniform(0, 2 * math.pi)
        z = r.uniform(0.045, 0.105)
        nrm = Vector((math.cos(a), math.sin(a), 0))
        tan = Vector((0, 0, 1)).cross(nrm)
        rad = 0.0013 + 0.0004 * r.random()
        buf.add(Vector((math.cos(a) * R, math.sin(a) * R, z)) + nrm * rad * 0.2, (tan, Vector((0, 0, 1)), nrm),
                (rad, rad * 1.6, rad * 0.5), hi=True)
        L = r.uniform(0.012, 0.035)
        steps = int(L / 0.0011)
        for s in range(steps):
            zz = z + rad * 1.2 + s * 0.0011
            w = 0.00042 * (1 - 0.6 * s / steps)
            buf.add(Vector((math.cos(a) * R, math.sin(a) * R, zz)) + nrm * w * 0.1,
                    (tan, Vector((0, 0, 1)), nrm), (w, 0.0008, w * 0.35))
    # droplets on the lid rim and lid
    for k in range(80):
        a = r.uniform(0, 2 * math.pi)
        rr = r.uniform(0.004, 0.0215)
        rad = 0.0002 + 0.0005 * r.random()
        buf.add(Vector((math.cos(a) * rr, math.sin(a) * rr, 0.1304 + rad * 0.3)),
                (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))), (rad, rad, rad * 0.45))
    return buf.build("SM_Condensation_" + can.name[7:], MAT_DROP, parent=can)


# ------------------------------------------------------------------ splash behind the cans (tapered curve tendrils)
def splash():
    cu = bpy.data.curves.new("CU_Splash", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 1.0          # radius comes from the per-point radius (metres)
    cu.bevel_resolution = 5
    cu.resolution_u = 4
    cu.use_fill_caps = True
    ob = bpy.data.objects.new("SM_Splash", cu)
    COL_FX.objects.link(ob)
    cu.materials.append(MAT_SPLASH)
    beads = MeshBuf()
    I3 = (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
    g = Vector((0, 0, -9.81))

    def tendril(base, vel, r0, t1):
        pts = []
        t, n = 0.0, 40
        wob = rng.uniform(0, 6.28)
        for k in range(n + 1):
            t = t1 * k / n
            p = base + vel * t + 0.5 * g * t * t
            f = k / n
            # thick root, thinning neck, Plateau-Rayleigh beading toward the tip
            r = r0 * (1.0 - 0.78 * f ** 0.8) * (1 + 0.28 * f * math.sin(30 * f + wob))
            pts.append((p, max(r, 0.0006)))
        sp = cu.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for q, (p, r) in zip(sp.points, pts):
            q.co = (p.x, p.y, p.z, 1)
            q.radius = r
        # breakup: a few beads running off the tip along the trajectory
        tip_t = t1
        for k in range(rng.randint(2, 5)):
            tt = tip_t + 0.006 * (k + 1) + rng.uniform(0, 0.004)
            p = base + vel * tt + 0.5 * g * tt * tt + Vector((rng.gauss(0, 0.002), 0, rng.gauss(0, 0.002)))
            rr = r0 * rng.uniform(0.18, 0.32)
            beads.add(p, I3, (rr, rr, rr * 1.15), hi=True)

    # a fan of jets rising from the pool behind the lineup, opening outward like a crown
    N = 46
    for k in range(N):
        u = (k + rng.uniform(-0.3, 0.3)) / (N - 1) * 2 - 1      # -1..1 across the fan
        base = Vector((u * 0.07, 0.115 + rng.uniform(-0.01, 0.01), WATER_Z - 0.002))
        vel = Vector((u * rng.uniform(0.75, 1.05), rng.uniform(-0.18, -0.05),
                      rng.uniform(1.55, 2.0) * (1 - 0.18 * abs(u))))
        tendril(base, vel, rng.uniform(0.0035, 0.0058), t1=rng.uniform(0.15, 0.2))
    # smaller side splashes rising in the gaps between cans
    for gx in (-0.101, -0.034, 0.034, 0.101):
        for k in range(4):
            base = Vector((gx + rng.uniform(-0.004, 0.004), 0.045, WATER_Z - 0.001))
            vel = Vector((rng.uniform(-0.15, 0.15), rng.uniform(-0.05, 0.05), rng.uniform(1.0, 1.35)))
            tendril(base, vel, rng.uniform(0.0018, 0.0028), t1=rng.uniform(0.09, 0.13))
    # loose airborne droplets, kept to the splash zone above and behind the cans
    for k in range(160):
        p = Vector((rng.gauss(0, 0.11), rng.uniform(0.03, 0.14), rng.uniform(0.12, 0.25)))
        rr = rng.uniform(0.0006, 0.0022)
        beads.add(p, I3, (rr, rr, rr * 1.1), hi=rr > 0.0012)
    beads.build("SM_Spray", MAT_SPLASH)
    print("splash splines", len(cu.splines))


def meniscus():
    """water climbing the can wall where it meets the pool"""
    for c in cans:
        cu = bpy.data.curves.new("CU_Meniscus", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.0011
        cu.bevel_resolution = 4
        sp = cu.splines.new("POLY")
        n = 96
        sp.points.add(n - 1)
        for i, q in enumerate(sp.points):
            a = 2 * math.pi * i / n
            q.co = (math.cos(a) * 0.0268, math.sin(a) * 0.0268, WATER_Z + 0.0002, 1)
        sp.use_cyclic_u = True
        o = bpy.data.objects.new("SM_Meniscus", cu)
        cu.materials.append(MAT_WATER)
        COL_FX.objects.link(o)
        o.parent = c


def back_glow():
    """soft cool glow on the back wall: backlights the clear water so the splash reads"""
    me = bpy.data.meshes.new("SM_BackGlow")
    me.from_pydata([(-.5, 0, -.5), (.5, 0, -.5), (.5, 0, .5), (-.5, 0, .5)], [], [(0, 1, 2, 3)])
    me.uv_layers.new()
    ob = bpy.data.objects.new("SM_BackGlow", me)
    ob.location = (0, 0.40, 0.17)
    ob.scale = (0.62, 1, 0.34)
    COL_FX.objects.link(ob)
    m = bpy.data.materials.new("MAT_BackGlow")
    m.use_nodes = True
    nt = m.node_tree
    for n_ in list(nt.nodes):
        nt.nodes.remove(n_)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    gr = nt.nodes.new("ShaderNodeTexGradient")
    gr.gradient_type = "SPHERICAL"
    mp = nt.nodes.new("ShaderNodeMapping")
    # object space of the card spans -0.5..0.5 in x and z: scale to -1..1 for a radial falloff
    mp.vector_type = "POINT"
    mp.inputs["Scale"].default_value = (2.0, 2.0, 2.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], gr.inputs["Vector"])
    cr = nt.nodes.new("ShaderNodeValToRGB")
    cr.color_ramp.elements[0].position = 0.0
    cr.color_ramp.elements[0].color = (0, 0, 0, 1)
    cr.color_ramp.elements[0].position = 0.35
    cr.color_ramp.elements[1].position = 1.0
    cr.color_ramp.elements[1].color = (0.22, 0.42, 1.0, 1)
    nt.links.new(gr.outputs["Fac"], cr.inputs["Fac"])
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 0.55
    nt.links.new(cr.outputs["Color"], em.inputs["Color"])
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    m.shadow_method = "NONE"
    me.materials.append(m)


# backdrop: matte and near-black in this shot so it cannot mirror the rim softboxes
pbs = bpy.data.materials["MAT_Cyc"].node_tree.nodes["Principled BSDF"]
pbs.inputs["Roughness"].default_value = 0.30 if POOL else 0.2
pbs.inputs["Specular IOR Level"].default_value = 0.12 if POOL else 0.25
pbs.inputs["Base Color"].default_value = (0.002, 0.0025, 0.004, 1)
import time as _t
_t0 = _t.time()
if POOL:
    pool()
print("t pool", round(_t.time() - _t0, 1)); sys.stdout.flush()
for i, c in enumerate(cans):
    condensation(c, 100 + i)
print("t condensation", round(_t.time() - _t0, 1)); sys.stdout.flush()
if FX_SPLASH:
    splash()
print("t splash", round(_t.time() - _t0, 1)); sys.stdout.flush()
if POOL:
    meniscus()
back_glow()

# rim lights: strong, high and behind, cool white; light the splash and the can edges
area("LGT_RimL", (-0.40, 0.42, 0.34), 0.10, 32, (0.88, 0.94, 1.0), target=(-0.05, 0.0, 0.09), size_y=0.5)
area("LGT_RimR", (0.40, 0.42, 0.34), 0.10, 32, (0.88, 0.94, 1.0), target=(0.05, 0.0, 0.09), size_y=0.5)
