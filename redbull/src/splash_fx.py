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


# ------------------------------------------------------------------ splash behind the cans (metaballs)
def splash():
    mb = bpy.data.metaballs.new("MB_Splash")
    mb.resolution = 0.0015
    mb.render_resolution = 0.0007
    mb.threshold = 0.6
    ob = bpy.data.objects.new("MB_Splash", mb)
    COL_FX.objects.link(ob)
    mb.materials.append(MAT_SPLASH)
    spray = MeshBuf()

    def ball(p, rad):
        e = mb.elements.new()
        e.co = p
        e.radius = rad

    def tendril(base, vel, r0, t1=0.18):
        """ballistic arc of liquid, thinning toward the tip, breaking into beads near the end"""
        g = Vector((0, 0, -9.81))
        t, dt = 0.0, 0.002
        r = r0
        while t < t1:
            p = base + vel * t + 0.5 * g * t * t
            frac = t / t1
            r = r0 * (1 - 0.82 * frac)
            if frac < 0.78 or rng.random() < 0.45:
                ball(p, r)
            t += dt * max(0.35, r / r0)
        # breakup droplets beyond the tip
        tip = base + vel * t1 + 0.5 * g * t1 * t1
        for k in range(rng.randint(2, 5)):
            d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0.6, 1))).normalized()
            spray.add(tip + d * rng.uniform(0.004, 0.02), (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))),
                      (rng.uniform(0.0008, 0.0022),) * 3, hi=True)

    # crowns rising behind each gap and behind the hero can
    centers = [(-0.1, 0.085), (-0.034, 0.075), (0.034, 0.075), (0.1, 0.085), (0.0, 0.06),
               (-0.17, 0.10), (0.17, 0.10)]
    for (cx, cy) in centers:
        base = Vector((cx, cy, WATER_Z))
        # crown wall
        nring = 22
        rad0 = rng.uniform(0.010, 0.016)
        for k in range(nring):
            a = 2 * math.pi * k / nring + rng.uniform(-0.05, 0.05)
            d = Vector((math.cos(a), math.sin(a), 0))
            h = rng.uniform(0.012, 0.03)
            for s in range(10):
                f = s / 9
                ball(base + d * (rad0 + 0.008 * f) + Vector((0, 0, h * f)), 0.0032 * (1 - 0.5 * f))
            # crown point droplets
            spray.add(base + d * (rad0 + 0.01) + Vector((0, 0, h + 0.004)),
                      (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))), (0.0016, 0.0016, 0.002), hi=True)
        # central jet + side tendrils
        tendril(base, Vector((rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), rng.uniform(1.6, 2.0))),
                0.0055, t1=rng.uniform(0.11, 0.15))
        for k in range(5):
            a = rng.uniform(0, 2 * math.pi)
            sp = rng.uniform(0.35, 0.7)
            tendril(base, Vector((math.cos(a) * sp, math.sin(a) * sp * 0.5 + 0.1, rng.uniform(1.1, 1.6))),
                    rng.uniform(0.0025, 0.004), t1=rng.uniform(0.12, 0.2))
    # broad sheet arcing up behind the whole lineup
    for k in range(40):
        x = -0.24 + 0.48 * k / 39
        tendril(Vector((x, 0.12, WATER_Z)), Vector((x * 0.6 + rng.uniform(-0.05, 0.05), -0.12, rng.uniform(1.3, 1.75))),
                rng.uniform(0.003, 0.0048), t1=rng.uniform(0.15, 0.22))
    # airborne spray
    for k in range(700):
        p = Vector((rng.uniform(-0.3, 0.3), rng.uniform(0.04, 0.16), rng.uniform(0.01, 0.2) ** 1.0))
        rr = rng.uniform(0.0003, 0.0018) * (1.2 - p.z * 3)
        spray.add(p, (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))), (max(rr, 0.0003),) * 3,
                  hi=rr > 0.001)
    spray.build("SM_Spray", MAT_SPLASH)
    print("metaball elements", len(mb.elements))


pool()
for i, c in enumerate(cans):
    condensation(c, 100 + i)
splash()

# rim lights: strong, high and behind, cool white; light the splash and the can edges
area("LGT_RimL", (-0.40, 0.42, 0.34), 0.10, 70, (0.88, 0.94, 1.0), target=(-0.05, 0.0, 0.09), size_y=0.5)
area("LGT_RimR", (0.40, 0.42, 0.34), 0.10, 70, (0.88, 0.94, 1.0), target=(0.05, 0.0, 0.09), size_y=0.5)
area("LGT_Back", (0.0, 0.55, 0.12), 0.6, 40, (0.55, 0.72, 1.0), target=(0.0, 0.05, 0.12), size_y=0.2)
