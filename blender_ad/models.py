"""Detailed Blender models for the Blender promo ad. Every builder returns a root empty."""
import bpy, bmesh, math, random
from math import pi

def hexc(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    return tuple((x/12.92) if x <= .04045 else ((x+.055)/1.055)**2.4 for x in c) + (1,)

PINK, PUR, INK, BG, ORG, WHITE, YEL = '#e91e8c', '#7c4dff', '#2a1840', '#faf7fc', '#ff8a1f', '#ffffff', '#ffd84d'
ALU, DARK, KEY = '#c9c9d3', '#1c1b22', '#2b2a33'
_m = {}

def mat(c, rough=.55, emit=0, metal=0):
    k = (c, rough, emit, metal)
    if k in _m: return _m[k]
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = hexc(c); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = hexc(c); b.inputs['Emission Strength'].default_value = emit
    _m[k] = m; return m

def sc(): return bpy.context.scene
def link(o): sc().collection.objects.link(o); return o
def root(name, loc=(0, 0, 0)):
    r = link(bpy.data.objects.new(name, None)); r.location = loc; return r
def par(o, p):
    if p is not None: o.parent = p
    return o

def box(loc, size, c, bev=.03, rot=(0, 0, 0), rough=.55, emit=0, metal=0, p=None, seg=3):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot); o = bpy.context.object
    o.scale = (size[0]/2, size[1]/2, size[2]/2); bpy.ops.object.transform_apply(scale=True)
    if bev:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = seg
    o.data.materials.append(mat(c, rough, emit, metal)); return par(o, p)

def prim(kind, loc, s, c, rot=(0, 0, 0), emit=0, p=None, rough=.45, metal=0, smooth=True, **k):
    f = {'sphere': bpy.ops.mesh.primitive_uv_sphere_add, 'torus': bpy.ops.mesh.primitive_torus_add,
         'cone': bpy.ops.mesh.primitive_cone_add, 'monkey': bpy.ops.mesh.primitive_monkey_add,
         'ico': bpy.ops.mesh.primitive_ico_sphere_add, 'cyl': bpy.ops.mesh.primitive_cylinder_add,
         'plane': bpy.ops.mesh.primitive_plane_add}[kind]
    f(location=loc, rotation=rot, **k); o = bpy.context.object
    o.scale = s if isinstance(s, tuple) else (s, s, s)
    if smooth and kind in ('sphere', 'torus', 'monkey', 'ico', 'cyl', 'cone'):
        bpy.ops.object.shade_smooth()
        if kind == 'monkey':
            o.modifiers.new('s', 'SUBSURF').levels = 2
    o.data.materials.append(mat(c, rough, emit, metal)); return par(o, p)

def text(s, size, loc, c, rot=(pi/2, 0, 0), ext=.02, emit=0, p=None, ax='CENTER'):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.align_x = ax; cu.align_y = 'CENTER'
    cu.extrude = ext; cu.bevel_depth = min(ext*.3, .004)
    o = link(bpy.data.objects.new('t', cu)); o.location = loc; o.rotation_euler = rot
    o.data.materials.append(mat(c, .5, emit)); return par(o, p)

def poly(name, pts, depth, c, loc=(0, 0, 0), rot=(pi/2, 0, 0), p=None, bev=.01, emit=0):
    """Extruded 2D outline (pts in XY), stood up to face -Y by default."""
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    vs = [bm.verts.new((x, y, 0)) for x, y in pts]; f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in r['geom']:
        if isinstance(v, bmesh.types.BMVert): v.co.z += depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new(name, me)); o.location = loc; o.rotation_euler = rot
    if bev:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = 2; b.limit_method = 'ANGLE'
    o.data.materials.append(mat(c, .4, emit)); return par(o, p)

# ------------------------------------------------------------------ models
def laptop(loc=(0, 0, 0), screen=PUR, screen_text='', open_x=-.22, name='Laptop'):
    """Aluminium laptop. Lid pivot = laptop['lid'] (rotation_euler.x: 0 upright, +pi/2 closed)."""
    R = root(name, loc)
    W, D, T = 3.2, 2.2, .12
    box((0, 0, T/2), (W, D, T), ALU, .05, rough=.28, metal=.85, p=R)
    box((0, .28, T+.001), (W-.25, 1.15, .012), DARK, .005, rough=.6, p=R)          # keyboard well
    kw, kd, gap = .19, .17, .035
    rows = [13, 13, 12, 12, 9]
    for r, n in enumerate(rows):
        y = .72 - r*(kd+gap)
        widths = [kw]*n
        if r == 4: widths = [kw]*4 + [kw*5.3] + [kw]*4               # space bar row
        total = sum(widths) + gap*(n-1); x = -total/2
        for wdt in widths:
            box((x+wdt/2, y, T+.02), (wdt, kd, .03), KEY, .012, rough=.45, p=R, seg=2); x += wdt + gap
    box((0, -.62, T+.001), (1.15, .66, .006), '#b7b7c2', .02, rough=.22, metal=.6, p=R)  # trackpad
    prim('cyl', (0, D/2-.02, T+.01), (.05, .05, W/2-.1), '#9a9aa6', rot=(0, pi/2, 0), p=R, metal=.8, rough=.3)
    lid = root(name+'_lid'); lid.parent = R; lid.location = (0, D/2-.02, T+.01)
    LH = 2.1
    box((0, 0, LH/2), (W, .07, LH), ALU, .05, rough=.28, metal=.85, p=lid)
    box((0, -.036, LH/2), (W-.06, .005, LH-.06), DARK, .02, rough=.25, p=lid)       # bezel glass
    scr = box((0, -.04, LH/2+.04), (W-.24, .004, LH-.3), screen, 0, emit=2.2, p=lid)
    prim('sphere', (0, -.04, LH-.08), .018, '#000000', p=lid)                        # webcam
    mark3d((0, .055, LH/2), .32, p=lid, back=True)                                    # logo on lid
    if screen_text:
        text(screen_text, .55, (0, -.045, LH/2+.04), WHITE, emit=2, ext=.005, p=lid)
    lid.rotation_euler = (open_x, 0, 0)
    R['lid'] = lid.name; R['screen'] = scr.name
    return R

def mark3d(loc=(0, 0, 0), s=1.0, p=None, back=False, emit=0):
    """Generic 3D mark: orange ring with an ink eye and white pupil."""
    R = root('Mark3D', loc); par(R, p); R.scale = (s, s, s)
    rx = (pi/2, 0, 0)
    prim('torus', (0, 0, 0), 1, ORG, rot=rx, p=R, major_radius=.72, minor_radius=.28, emit=emit)
    prim('cyl', (0, .02 if back else -.02, 0), (.42, .42, .06), INK, rot=rx, p=R)
    prim('sphere', (0, .1 if back else -.1, 0), .22, WHITE, p=R, emit=emit)
    if back: R.scale = (s, s*.25, s)
    return R

def desk(loc=(0, 0, 0)):
    R = root('Desk', loc)
    box((0, 0, 0), (6.5, 3.0, .16), '#9a6440', .04, rough=.65, p=R)
    for sx in (-2.95, 2.95):
        for sy in (-1.25, 1.25):
            prim('cyl', (sx, sy, -1.6), (.08, .08, 1.5), '#3b2a22', p=R, rough=.5)
    box((1.9, -.9, -.35), (2.0, 1.0, .5), '#b07a52', .04, p=R)                      # drawer
    box((1.9, -1.41, -.35), (.5, .05, .07), '#3b2a22', .02, p=R)
    return R

def plant(loc=(0, 0, 0)):
    R = root('Plant', loc)
    prim('cyl', (0, 0, .25), (.32, .32, .25), ORG, p=R, rough=.5, vertices=32)
    prim('cyl', (0, 0, .49), (.29, .29, .01), '#4a3020', p=R, vertices=32)
    random.seed(2)
    for i in range(9):
        a = i/9*2*pi
        lf = prim('sphere', (math.cos(a)*.22, math.sin(a)*.22, .85+random.uniform(0, .25)),
                  (.11, .3, .05), '#2fb37a' if i % 2 else '#3fd08f', p=R)
        lf.rotation_euler = (random.uniform(.4, .8), 0, a+pi/2)
    return R

def lamp(loc=(0, 0, 0)):
    R = root('Lamp', loc)
    prim('cyl', (0, 0, .04), (.38, .38, .04), INK, p=R, vertices=32)
    prim('cyl', (0, 0, .7), (.035, .035, .66), PINK, p=R)
    prim('cyl', (.35, 0, 1.45), (.035, .035, .45), PINK, rot=(0, 1.0, 0), p=R)
    prim('cone', (.75, 0, 1.6), (.34, .34, .3), INK, rot=(0, 2.4, 0), p=R, vertices=32)
    prim('sphere', (.85, 0, 1.5), .12, '#fff1c9', p=R, emit=8)
    return R

def mug(loc=(0, 0, 0)):
    R = root('Mug', loc)
    prim('cyl', (0, 0, .26), (.22, .22, .26), PUR, p=R, vertices=32)
    prim('cyl', (0, 0, .5), (.19, .19, .02), '#4a2a18', p=R, vertices=32)
    prim('torus', (.24, 0, .27), (.6, .6, .6), PUR, rot=(pi/2, 0, 0), p=R, major_radius=.22, minor_radius=.05)
    return R

def dm_card(msg, loc=(0, 0, 0), avatar=PINK, name='DM'):
    R = root(name, loc)
    box((0, 0, 0), (2.6, .12, .6), WHITE, .1, rough=.35, p=R)
    prim('sphere', (-1.05, -.08, 0), .2, avatar, p=R)
    prim('sphere', (-1.05, -.25, .05), .07, WHITE, p=R)                     # avatar highlight eye
    text(msg, .19, (-.75, -.07, 0), INK, ext=.006, p=R, ax='LEFT')
    prim('cyl', (1.2, -.04, .22), (.11, .11, .03), PINK, rot=(pi/2, 0, 0), p=R)  # unread badge
    text('1', .12, (1.2, -.08, .22), WHITE, ext=.004, p=R)
    return R

def cursor(loc=(0, 0, 0), name='Cursor'):
    pts = [(0, 0), (0, -.62), (.15, -.48), (.26, -.73), (.36, -.68), (.25, -.44), (.45, -.44)]
    R = root(name, loc)
    poly('arrow', pts, .06, WHITE, p=R, bev=.008)
    o = poly('arrow_ink', [(x*1.12-.02, y*1.12+.03) for x, y in pts], .03, INK, loc=(0, .035, 0), p=R, bev=0)
    return R

def render_button(loc=(0, 0, 0), label='Render'):
    R = root('RenderButton', loc)
    btn = box((0, 0, 0), (2.0, .25, .72), PINK, .3, emit=.5, rough=.3, p=R, seg=6)
    box((0, .06, -.06), (2.0, .2, .72), '#a3126a', .3, p=R, seg=6)                  # shadow lip
    text(label, .32, (.12, -.14, 0), WHITE, ext=.01, p=R)
    prim('cone', (-.62, -.14, 0), (.14, .14, .14), WHITE, rot=(0, pi/2, -pi/2), p=R, vertices=3)  # play icon
    R['button'] = btn.name
    return R

def donut(loc=(0, 0, 0), s=1.0):
    R = root('Donut', loc); R.scale = (s, s, s)
    prim('torus', (0, 0, 0), 1, '#d9a066', p=R, major_radius=1.0, minor_radius=.48, major_segments=64, minor_segments=24)
    ic = prim('torus', (0, 0, .1), 1, PINK, p=R, major_radius=1.0, minor_radius=.46, major_segments=64, minor_segments=24)
    ic.scale = (1.01, 1.01, .85)
    random.seed(7)
    cols = [WHITE, YEL, '#3fd0ff', PUR, '#3fd08f']
    for i in range(48):
        a = random.uniform(0, 2*pi); r = random.uniform(.65, 1.35)
        sp = prim('cyl', (math.cos(a)*r, math.sin(a)*r, .52), (.025, .025, .07), cols[i % 5], p=R,
                  rot=(pi/2, 0, random.uniform(0, pi)))
    return R

def folder(loc=(0, 0, 0), label='Starter project'):
    R = root('Folder', loc)
    box((0, .12, 0), (2.8, .08, 2.0), '#e07010', .08, p=R)
    box((-.8, .12, 1.08), (1.1, .08, .3), '#e07010', .06, p=R)
    box((0, .04, .18), (2.5, .02, 1.8), WHITE, .01, p=R, rot=(0, .03, 0))           # paper peeking
    box((0, -.04, -.12), (2.9, .08, 1.8), ORG, .08, p=R, rot=(.08, 0, 0))
    text(label, .3, (0, -.12, -.12), WHITE, ext=.01, p=R)
    return R

def sticky(msg, loc=(0, 0, 0), c=YEL, name='Sticky'):
    R = root(name, loc)
    n = box((0, 0, 0), (1.7, .04, 1.7), c, .02, rough=.7, p=R)
    bd = n.modifiers.new('curl', 'SIMPLE_DEFORM'); bd.deform_method = 'BEND'; bd.angle = .25; bd.deform_axis = 'X'
    prim('sphere', (0, -.08, .72), .09, PINK, p=R)                                  # pin
    text(msg, .25, (0, -.05, -.05), INK, ext=.005, p=R)
    return R

def storyboard(loc=(0, 0, 0)):
    R = root('Storyboard', loc)
    box((0, 0, 0), (9, 5, .05), '#fff9ee', .01, p=R)
    shapes = [('sphere', PINK), ('cone', PUR), ('torus', ORG), ('ico', '#3fbf7f')]
    for i, (k, c) in enumerate(shapes):
        x = -3.1 + i*2.05
        box((x, 1.05, .04), (1.8, 1.1, .03), INK, .0, p=R)
        box((x, 1.05, .06), (1.7, 1.0, .02), '#efe6f7', .0, p=R)
        kw = {'major_radius': 1, 'minor_radius': .35} if k == 'torus' else {}
        prim(k, (x, 1.05, .25), .28, c, p=R, **kw)
        box((x, .3, .04), (1.6, .05, .02), '#c8bcd6', 0, p=R)
        box((x-.2, .15, .04), (1.2, .05, .02), '#c8bcd6', 0, p=R)
    prim('cyl', (3.5, -1.4, .1), (.06, .06, .9), PINK, rot=(0, pi/2, .5), p=R)   # pencil
    prim('cone', (2.62, -1.88, .1), (.06, .06, .14), '#f2d0a0', rot=(0, -pi/2, .5), p=R)
    return R

def cloud(loc=(0, 0, 0), s=1.0, seed=0):
    R = root('Cloud', loc); R.scale = (s, s, s); random.seed(seed)
    for j in range(6):
        prim('sphere', (j*.55-1.4, random.uniform(-.2, .2), random.uniform(-.1, .35)),
             random.uniform(.55, 1.0), WHITE, p=R, rough=.9)
    return R
