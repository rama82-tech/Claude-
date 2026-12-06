"""Build Kavini Villa in Blender from kavini_villa_plan.json (metres) and render views.

Run headless with Blender-as-a-module (pip install bpy):
    python build_villa.py --render front,aerial,plan_ground,plan_first,living --out renders --samples 48
Or inside Blender:  blender -b -P build_villa.py -- --render all --out renders

Plan (x, y) -> Blender (X = x, Y = -y), so north is up in top views. Z is up.
"""
import argparse, json, math, os, sys, random
import bpy, bmesh
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument('--plan', default=os.path.join(HERE, 'kavini_villa_plan.json'))
ap.add_argument('--render', default='')
ap.add_argument('--out', default=os.path.join(HERE, 'renders'))
ap.add_argument('--samples', type=int, default=48)
ap.add_argument('--res', type=int, default=1600)
ap.add_argument('--blend', default=os.path.join(HERE, 'kavini_villa.blend'))
ap.add_argument('--glb', default='')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
A = ap.parse_args(argv)

plan = json.load(open(A.plan))
WALL_T = 0.15
CUT_H = 1.25  # plan-view cut height above each level floor

# ------------------------------------------------------------------ scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'

def new_coll(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or scene.collection).children.link(c)
    return c

COLL = {n: new_coll(n) for n in
        ['Site', 'Trees', 'Lights', 'Cameras', 'Labels0', 'Labels1',
         'L0_Walls', 'L0_Cut', 'L0_Slabs', 'L0_Roofs', 'L1_Walls', 'L1_Cut', 'L1_Slabs', 'L1_Roofs']}

# ------------------------------------------------------------------ materials
def principled(name, color, rough=0.6, metallic=0.0, nodes_fn=None, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metallic
    for k, v in kw.items():
        if k in bsdf.inputs: bsdf.inputs[k].default_value = v
    if nodes_fn: nodes_fn(nt, bsdf)
    return m

def noise_color(nt, bsdf, c1, c2, scale=30, detail=8, bump=0.0, coord='OBJECT'):
    tc = nt.nodes.new('ShaderNodeTexCoord'); n = nt.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (*c1, 1); ramp.color_ramp.elements[1].color = (*c2, 1)
    nt.links.new(tc.outputs[coord.title() if coord != 'OBJECT' else 'Object'], n.inputs['Vector'])
    nt.links.new(n.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
    if bump:
        b = nt.nodes.new('ShaderNodeBump'); b.inputs['Strength'].default_value = bump
        nt.links.new(n.outputs['Fac'], b.inputs['Height']); nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])

def tile_roof(nt, bsdf):
    tc = nt.nodes.new('ShaderNodeTexCoord'); br = nt.nodes.new('ShaderNodeTexBrick')
    br.inputs['Scale'].default_value = 1.0; br.offset = 0.5; br.inputs['Brick Width'].default_value = 0.30
    br.inputs['Row Height'].default_value = 0.20; br.inputs['Mortar Size'].default_value = 0.02
    br.inputs['Color1'].default_value = (0.42, 0.13, 0.06, 1); br.inputs['Color2'].default_value = (0.58, 0.21, 0.09, 1)
    br.inputs['Mortar'].default_value = (0.12, 0.04, 0.02, 1)
    nt.links.new(tc.outputs['UV'], br.inputs['Vector'])
    nt.links.new(br.outputs['Color'], bsdf.inputs['Base Color'])
    b = nt.nodes.new('ShaderNodeBump'); b.inputs['Strength'].default_value = 0.6
    nt.links.new(br.outputs['Fac'], b.inputs['Height']); nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])

MAT = {
    'plaster': principled('Plaster', (0.78, 0.74, 0.66), 0.85),
    'cut': principled('PlanCut', (0.015, 0.015, 0.02), 1.0, specular_ior_level=0.0),
    'paper': principled('Paper', (0.93, 0.92, 0.89), 1.0, specular_ior_level=0.0),
    'lawnflat': principled('LawnFlat', (0.72, 0.80, 0.66), 1.0, specular_ior_level=0.0),
    'frame': principled('TimberFrame', (0.36, 0.20, 0.10), 0.5),
    'glass': principled('Glass', (0.85, 0.95, 1.0), 0.02, transmission_weight=1.0, ior=1.45) if True else None,
    'ceil': principled('Ceiling', (0.93, 0.92, 0.88), 0.9),
    'wood': principled('Wood', (0.30, 0.17, 0.08), 0.5, nodes_fn=lambda nt, b: noise_color(nt, b, (0.20, 0.10, 0.04), (0.38, 0.22, 0.10), 6, 4, 0.1)),
    'brick': principled('Brick', (0.55, 0.22, 0.12), 0.8),
    'stone': principled('Stone', (0.2, 0.2, 0.2), 0.45, nodes_fn=lambda nt, b: noise_color(nt, b, (0.10, 0.10, 0.10), (0.26, 0.25, 0.24), 25, 6, 0.05)),
    'paving': principled('Paving', (0.5, 0.5, 0.48), 0.8, nodes_fn=lambda nt, b: noise_color(nt, b, (0.35, 0.34, 0.32), (0.58, 0.56, 0.52), 40, 6, 0.05)),
    'lawn': principled('Lawn', (0.15, 0.30, 0.10), 0.95, nodes_fn=lambda nt, b: noise_color(nt, b, (0.07, 0.20, 0.05), (0.22, 0.38, 0.12), 80, 8, 0.2)),
    'road': principled('Asphalt', (0.30, 0.30, 0.31), 0.8),
    'water': principled('PoolWater', (0.05, 0.55, 0.55), 0.03, transmission_weight=0.85, ior=1.33),
    'tile': principled('RoofTile', (0.5, 0.18, 0.08), 0.55, nodes_fn=tile_roof),
    'leaf': principled('Leaf', (0.08, 0.25, 0.06), 0.8),
    'trunk': principled('Trunk', (0.2, 0.12, 0.07), 0.9),
    'label': principled('Label', (0.02, 0.02, 0.02), 1.0),
}

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'realism.py')).read())
upgrade_materials()

# ------------------------------------------------------------------ geometry accumulator
ACC = {}  # (collection, material) -> (verts, faces)

def P(x, y, z=0.0):
    return (x, -y, z)

def add_box(coll, mat, cx, cy, cz, sx, sy, sz, rot=0.0):
    """Box centred at plan (cx,cy), height centre cz; sx along rot (about Z), sy across."""
    if sx <= 1e-4 or sy <= 1e-4 or sz <= 1e-4:
        return
    v, f = ACC.setdefault((coll, mat), ([], []))
    o = len(v); c, s = math.cos(rot), math.sin(rot)
    for dz in (-0.5, 0.5):
        for dx, dy in ((-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)):
            lx, ly = dx * sx, dy * sy
            v.append((cx + lx * c - ly * s, cy + lx * s + ly * c, cz + dz * sz))
    f += [(o, o + 3, o + 2, o + 1), (o + 4, o + 5, o + 6, o + 7), (o, o + 1, o + 5, o + 4),
          (o + 1, o + 2, o + 6, o + 5), (o + 2, o + 3, o + 7, o + 6), (o + 3, o, o + 4, o + 7)]

def add_rect(coll, mat, r, y0, y1):
    add_box(coll, mat, (r[0] + r[2]) / 2, -(r[1] + r[3]) / 2, (y0 + y1) / 2, r[2] - r[0], r[3] - r[1], y1 - y0)

def flush():
    for (coll, mat), (v, f) in ACC.items():
        me = bpy.data.meshes.new(f'{coll}_{mat}')
        me.from_pydata(v, [], f); me.update()
        ob = bpy.data.objects.new(f'{coll}_{mat}', me); ob.data.materials.append(MAT[mat])
        COLL[coll].objects.link(ob)
        for p in me.polygons: p.use_smooth = False
    ACC.clear()

# ------------------------------------------------------------------ plan helpers
def winfo(w):
    dx, dy = w['b'][0] - w['a'][0], w['b'][1] - w['a'][1]; L = math.hypot(dx, dy)
    return dx, dy, L

def project(w, px, py):
    dx, dy, L = winfo(w); ux, uy = dx / (L or 1), dy / (L or 1)
    t = (px - w['a'][0]) * ux + (py - w['a'][1]) * uy
    perp = abs(-(px - w['a'][0]) * uy + (py - w['a'][1]) * ux)
    return t, perp, L

OPEN = {'door': (0.95, 0.0, 2.1), 'window': (1.3, 0.95, 1.2)}
def spec(o):
    w, s, h = OPEN['door' if o['type'] == 'gate' else o['type']]
    return o.get('w', w), o.get('sill', s), o.get('h', h)

def openings_for(lv, wi):
    wall, res = lv['walls'][wi], []
    for o in lv['openings']:
        best, bd = -1, 0.2
        for i, ww in enumerate(lv['walls']):
            t, perp, L = project(ww, o['x'], o['y'])
            if -0.01 <= t <= L + 0.01 and perp < bd: bd, best = perp, i
        if best != wi: continue
        w, sill, h = spec(o); t, _, L = project(wall, o['x'], o['y'])
        if L < w + 0.1: continue
        d = min(max(t, w / 2 + 0.05), L - w / 2 - 0.05)
        res.append(dict(type=o['type'], d=d, w=w, sill=sill, h=h))
    return sorted(res, key=lambda r: r['d'])

# ------------------------------------------------------------------ build walls (full + cut versions)
def build_walls(li, lv, cut):
    coll = f'L{li}_Cut' if cut else f'L{li}_Walls'
    hmax = CUT_H if cut else 1e9
    solid_all = []
    for wi, w in enumerate(lv['walls']):
        dx, dy, L = winfo(w)
        if L < 0.05: continue
        T = w.get('t', WALL_T); H = w.get('h', lv['wallH']); base = w.get('base', lv['elev'])
        mw = 'cut' if cut else 'plaster'
        ang = math.atan2(-dy, dx)  # Blender Y flipped
        mx, my = (w['a'][0] + w['b'][0]) / 2, -(w['a'][1] + w['b'][1]) / 2
        ca, sa = math.cos(ang), math.sin(ang)
        def piece(d0, d1, y0, y1, m=None, t=T):
            y1 = min(y1, hmax)
            if y1 - y0 < 1e-3 or d1 - d0 < 1e-3: return
            u = (d0 + d1) / 2 - L / 2
            add_box(coll, m or mw, mx + u * ca, my + u * sa, base + (y0 + y1) / 2, d1 - d0, t, y1 - y0, ang)
        ext = T / 2 + 0.002 + 0.0013 * (wi % 7)  # stagger so end caps are never coplanar with a neighbour's face
        cur = -ext; solid = []
        for o in openings_for(lv, wi):
            lo, hi = o['d'] - o['w'] / 2, o['d'] + o['w'] / 2; top = min(o['sill'] + o['h'], H)
            piece(cur, lo, 0, H); solid.append((cur, lo)); cur = hi
            if o['sill'] > 0:
                piece(lo, hi, 0, o['sill'])
                if o['type'] == 'window': solid.append((lo, hi))
            piece(lo, hi, top, H)
            if cut: continue
            if o['type'] == 'window':
                piece(lo, hi, o['sill'], top, 'glass', 0.02)
                f = 0.05
                e = 0.012  # frames overlap the reveal by 1.2 cm so faces are never coplanar
                piece(lo, hi, o['sill'] - f, o['sill'] + e, 'frame', T + 0.04); piece(lo, hi, top - e, top + f + 0.003, 'frame', T + 0.04)
                piece(lo - f, lo + e, o['sill'] - f, top + f, 'frame', T + 0.04); piece(hi - e, hi + f, o['sill'] - f, top + f, 'frame', T + 0.04)
                piece(o['d'] - 0.02, o['d'] + 0.02, o['sill'], top, 'frame', 0.05)
            elif o['type'] != 'gate':
                f = 0.05
                e = 0.012
                piece(lo - f, lo + e, 0, top + f, 'frame', T + 0.04); piece(hi - e, hi + f, 0, top + f, 'frame', T + 0.04)
                piece(lo - f, hi + f, top - e, top + f + 0.003, 'frame', T + 0.04)
        piece(cur, L + ext, 0, H); solid.append((cur, L + ext))
        # brick cap on the compound wall
        if not cut and w.get('base') == 0 and H >= 1.7:
            for a, b in solid: piece(a, b, H, H + 0.25, 'brick', T + 0.06)

# ------------------------------------------------------------------ hip roof
def hip_roof(coll, r, base, rise, over):
    x0, z0, x1, z1 = r; w, d = x1 - x0, z1 - z0; inset = min(w, d) / 2
    ex0, ex1, ez0, ez1, ey, top = x0 - over, x1 + over, z0 - over, z1 + over, base, base + rise
    E = [(ex0, ez0), (ex1, ez0), (ex1, ez1), (ex0, ez1)]
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    Rg = [(x0 + inset, cz), (x1 - inset, cz)] if w >= d else [(cx, z0 + inset), (cx, z1 - inset)]
    e = lambda i: (E[i][0], -E[i][1], ey); g = lambda i: (Rg[i][0], -Rg[i][1], top)
    faces = ([[e(0), e(1), g(1), g(0)], [e(3), e(2), g(1), g(0)], [e(0), e(3), g(0)], [e(1), e(2), g(1)]] if w >= d
             else [[e(0), e(3), g(1), g(0)], [e(1), e(2), g(1), g(0)], [e(0), e(1), g(0)], [e(3), e(2), g(1)]])
    bm = bmesh.new(); uv_layer = bm.loops.layers.uv.new('UVMap')
    for f in faces:
        vs = [bm.verts.new(p) for p in f]
        try: face = bm.faces.new(vs)
        except ValueError: continue
        a, b = Vector(f[0]), Vector(f[1]); edge = (b - a).normalized(); up = Vector(f[-1]) - a
        slope = (Vector(f[-1]) - a) - edge * (Vector(f[-1]) - a).dot(edge); slope.normalize()
        face.normal_update()
        if face.normal.z < 0: face.normal_flip()
        for loop in face.loops:
            q = loop.vert.co - a
            loop[uv_layer].uv = (q.dot(edge), q.dot(slope))
    me = bpy.data.meshes.new('Roof'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('Roof', me); ob.data.materials.append(MAT['tile']); COLL[coll].objects.link(ob)
    sol = ob.modifiers.new('Thick', 'SOLIDIFY'); sol.thickness = 0.12; sol.offset = -1
    roof_extras(coll, E, Rg, ey, top, w >= d)

# ------------------------------------------------------------------ construct
levels = plan['levels']
for li, lv in enumerate(levels):
    build_walls(li, lv, False); build_walls(li, lv, True)
    for s in lv.get('slabs', []):
        top = lv['elev'] + lv['wallH'] + 0.15
        add_rect(f'L{li}_Slabs', 'ceil' if li == 0 else 'wood', s_ := [s[0], s[1], s[2], s[3]], top - 0.15, top)
    for (x, z) in lv.get('posts', []):
        add_box(f'L{li}_Walls', 'wood', x, -z, lv['elev'] + lv['wallH'] / 2, 0.25, 0.25, lv['wallH'])
        add_box(f'L{li}_Cut', 'cut', x, -z, lv['elev'] + CUT_H / 2, 0.25, 0.25, CUT_H)
    for rf in lv.get('roofs', []): hip_roof(f'L{li}_Roofs', rf['r'], rf['base'], rf['rise'], rf['over'])

# site: lawn, road, plinth, steps, pool, driveway
xs = [p[0] for lv in levels for w in lv['walls'] for p in (w['a'], w['b'])]
ys = [p[1] for lv in levels for w in lv['walls'] for p in (w['a'], w['b'])]
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
add_box('Site', 'lawn', cx, -cy, -0.06, 140, 140, 0.12)
add_box('Site', 'road', cx, -(max(ys) + 5.5), 0.0, 140, 6.0, 0.05)
if plan.get('plinth'):
    add_rect('Site', 'stone', plan['plinth']['r'], 0, plan['plinth']['h'])
for a in plan.get('areas', []):
    add_rect('Site', 'water' if a['kind'] == 'water' else 'paving', a['r'], 0, a['top'])
add_rect('Site', 'paving', [17.7, 17.2, 22.1, 18.5], 0, 0.03)  # car-porch apron in front of the portico
for rp in plan.get('ramps', []):
    n = max(2, round(abs(rp['h1'] - rp['h0']) / 0.17))
    for i in range(n):
        t1 = (i + 1) / n; ya = rp['y0'] + (rp['y1'] - rp['y0']) * i / n; yb = rp['y0'] + (rp['y1'] - rp['y0']) * t1
        h = rp['h0'] + (rp['h1'] - rp['h0']) * t1
        if rp['h0'] == 0:
            add_box('Site', 'ceil', (rp['x0'] + rp['x1']) / 2, -(ya + yb) / 2, h / 2, rp['x1'] - rp['x0'], abs(yb - ya), h)
        else:
            lo = rp['h0']
            add_box('L0_Walls', 'wood', (rp['x0'] + rp['x1']) / 2, -(ya + yb) / 2, (lo + h) / 2, rp['x1'] - rp['x0'], abs(yb - ya), h - lo)
            add_box('L0_Cut', 'cut', (rp['x0'] + rp['x1']) / 2, -(ya + yb) / 2, (lo + h) / 2, rp['x1'] - rp['x0'], abs(yb - ya), h - lo)
columns_all(); beams_and_ceilings(); furniture()
flush()
finish_objects()

# trees (placeholders): simple trunk + canopy
random.seed(7)
def tree(x, y, h=5.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.18, depth=h * 0.55, location=(x, -y, h * 0.275))
    t = bpy.context.object; t.data.materials.append(MAT['trunk'])
    for dz, r in ((h * 0.65, h * 0.32), (h * 0.85, h * 0.24)):
        bpy.ops.mesh.primitive_ico_sphere_add(radius=r, subdivisions=2, location=(x + random.uniform(-.3, .3), -y + random.uniform(-.3, .3), dz))
        b = bpy.context.object; b.data.materials.append(MAT['leaf']); b.scale.z = 0.75
        for o in (b,): COLL['Trees'].objects.link(o); bpy.context.scene.collection.objects.unlink(o)
    COLL['Trees'].objects.link(t); bpy.context.scene.collection.objects.unlink(t)
nature()

# lights
for (x, z, li) in plan.get('lights', []):
    lv = levels[li]
    ld = bpy.data.lights.new(f'Lamp_{x:.0f}_{z:.0f}', 'POINT'); ld.energy = 350; ld.color = (1, 0.82, 0.6); ld.shadow_soft_size = 0.25
    ob = bpy.data.objects.new(ld.name, ld); ob.location = P(x, z, lv['elev'] + lv['wallH'] - 0.5)
    COLL['Lights'].objects.link(ob)

# sun + sky
SUN_E = 3.6
sun_d = bpy.data.lights.new('Sun', 'SUN'); sun_d.energy = SUN_E; sun_d.angle = math.radians(2.5); sun_d.color = (1.0, 0.78, 0.55)
sun = bpy.data.objects.new('Sun', sun_d); COLL['Lights'].objects.link(sun)
sun.rotation_mode = 'QUATERNION'; sun.rotation_quaternion = Vector((0.6, 0.55, -0.36)).to_track_quat('-Z', 'Y')
world = bpy.data.worlds.new('Sky'); scene.world = world; world.use_nodes = True
nt = world.node_tree; bg = nt.nodes['Background']; sky = nt.nodes.new('ShaderNodeTexSky')
sky.sky_type = 'MULTIPLE_SCATTERING'; sky.sun_elevation = math.radians(24); sky.sun_rotation = math.radians(210); sky.sun_disc = False
sky.air_density = 1.0
nt.links.new(sky.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.55

# labels for plan views
K = 51.2
LABELS = [
    (0, 'MASTER BEDROOM', 728, 340), (0, 'TOILET', 910, 290), (0, 'DRESSING', 910, 430), (0, 'TOILET', 1007, 290),
    (0, 'DRESSING', 1007, 430), (0, 'BEDROOM 2', 1139, 340), (0, 'C.TOILET', 1283, 250), (0, 'STAIR', 1285, 390),
    (0, 'DINING', 730, 560), (0, 'COURTYARD', 1000, 530), (0, 'LIVING', 1215, 560), (0, 'KITCHEN', 680, 757),
    (0, 'STORE', 855, 700), (0, 'UTILITY', 855, 805), (0, 'PORTICO', 1020, 740), (0, 'HOME THEATER', 1215, 763),
    (0, 'POOL', 437, 630), (1, 'DECK', 880, 350), (1, 'TOILET', 1011, 280), (1, 'DRESSING', 1011, 420),
    (1, 'BEDROOM 2', 1139, 350), (1, 'STAIR', 1285, 350), (1, 'TERRACE', 940, 600),
]
for li, text, px, py in LABELS:
    cu = bpy.data.curves.new('lbl', 'FONT'); cu.body = text; cu.size = 0.32; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    ob = bpy.data.objects.new('lbl_' + text, cu); ob.data.materials.append(MAT['label'])
    z = (levels[li]['elev'] + 0.03) if li == 0 else levels[1]['elev'] + 0.03
    ob.location = (px / K, -py / K, 0.82 if li == 0 else z); COLL[f'Labels{li}'].objects.link(ob)

# ------------------------------------------------------------------ cameras
def make_cam(name, pos, target, lens=32, ortho=None):
    cd = bpy.data.cameras.new(name); cd.lens = lens; cd.clip_start = 0.05; cd.clip_end = 400
    if ortho: cd.type = 'ORTHO'; cd.ortho_scale = ortho
    ob = bpy.data.objects.new(name, cd); COLL['Cameras'].objects.link(ob); ob.location = pos
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = (Vector(target) - Vector(pos)).to_track_quat('-Z', 'Y')
    return ob
pm = lambda x, y, z: (x / K, -y / K, z)
g0, g1 = levels[0]['elev'], levels[1]['elev']
CAMS = {
    'front': make_cam('Cam_Front', pm(1010, 1860, 4.2), pm(985, 540, 3.4), 26),
    'aerial': make_cam('Cam_Aerial', pm(1900, 1230, 16), pm(960, 520, 2.5), 32),
    'aerial_nw': make_cam('Cam_AerialNW', pm(120, -120, 15), pm(1000, 520, 2.5), 32),
    'plan_ground': make_cam('Cam_PlanGround', pm(1000, 540, 60), pm(1000, 540, 0), ortho=34),
    'plan_first': make_cam('Cam_PlanFirst', pm(1100, 460, 60), pm(1100, 460, 0), ortho=19),
    'living': make_cam('Cam_Living', pm(1300, 610, g0 + 1.55), pm(650, 530, g0 + 1.1), 20),
    'master': make_cam('Cam_Master', pm(840, 445, g0 + 1.5), pm(620, 230, g0 + 1.0), 20),
    'facade': make_cam('Cam_Facade', pm(1090, 1560, 5.6), pm(1060, 230, 6.0), 40),
    'portico': make_cam('Cam_Portico', pm(1020, 930, 1.6), pm(1020, 655, 1.7), 24),
    'terrace': make_cam('Cam_Terrace', pm(1320, 690, g1 + 1.6), pm(850, 330, g1 + 1.3), 22),
}

# ------------------------------------------------------------------ render
def setup_render(samples, long_side):
    scene.render.engine = 'CYCLES'; cy = scene.cycles; cy.device = 'CPU'; cy.samples = samples
    cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.max_bounces = 6
    scene.render.resolution_x = long_side; scene.render.resolution_y = round(long_side * 9 / 16)
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'; scene.view_settings.exposure = -0.3
    try: scene.view_settings.look = 'AgX - Punchy'
    except Exception: pass
    scene.render.threads_mode = 'AUTO'

def vis(show):
    for n, c in COLL.items():
        hide = n not in show
        c.hide_render = hide; c.hide_viewport = hide

EXT_ALL = {'Site', 'Trees', 'Lights', 'Cameras', 'L0_Walls', 'L0_Slabs', 'L0_Roofs', 'L1_Walls', 'L1_Slabs', 'L1_Roofs', 'Furniture', 'Props'}
VIEWS = {
    'front': EXT_ALL, 'aerial': EXT_ALL, 'aerial_nw': EXT_ALL,
    'facade': EXT_ALL, 'living': EXT_ALL, 'master': EXT_ALL, 'portico': EXT_ALL, 'terrace': EXT_ALL,
    'plan_ground': {'Site', 'L0_Cut', 'Labels0'},
    'plan_first': {'Site', 'L0_Slabs', 'L1_Cut', 'Labels1'},
}
want = [s for s in A.render.split(',') if s]
if want == ['all']: want = list(VIEWS)
os.makedirs(A.out, exist_ok=True)
if want:
    setup_render(A.samples, A.res)
    for name in want:
        vis(VIEWS[name]); scene.camera = CAMS[name]
        bgn = world.node_tree.nodes['Background']
        swap = {'Site_stone': 'paper', 'Site_lawn': 'lawnflat', 'Site_paving': 'paper', 'Site_road': 'lawnflat'}
        if name.startswith('plan'):
            for l in list(bgn.inputs['Color'].links): world.node_tree.links.remove(l)
            bgn.inputs['Color'].default_value = (1, 1, 1, 1); bgn.inputs['Strength'].default_value = 1.0
            sun_d.energy = 1.5; scene.render.resolution_y = round(A.res * 0.62)
            for ob in bpy.data.objects:
                if ob.name in swap: ob.material_slots[0].material = MAT[swap[ob.name]]
        else:
            world.node_tree.links.new(sky.outputs['Color'], bgn.inputs['Color']); bgn.inputs['Strength'].default_value = 0.55
            sun_d.energy = SUN_E; scene.render.resolution_y = round(A.res * 9 / 16)
        scene.render.filepath = os.path.join(A.out, f'{name}.png')
        bpy.ops.render.render(write_still=True); print('rendered', name, flush=True)
        orig = {'Site_stone': 'stone', 'Site_lawn': 'lawn', 'Site_paving': 'paving', 'Site_road': 'road'}
        for ob in bpy.data.objects:
            if ob.name in orig: ob.material_slots[0].material = MAT[orig[ob.name]]

# leave a sensible scene state in the saved .blend: full model visible, cut views hidden
vis(EXT_ALL); scene.camera = CAMS['front']
setup_render(A.samples, A.res)
bpy.ops.wm.save_as_mainfile(filepath=A.blend)
print('saved', A.blend)
if A.glb:
    for c in ('L0_Cut', 'L1_Cut', 'Labels0', 'Labels1'): COLL[c].hide_viewport = True
    bpy.ops.export_scene.gltf(filepath=A.glb, export_format='GLB', use_visible=True)
    print('glb', A.glb)
