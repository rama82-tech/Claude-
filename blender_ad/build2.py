import bpy, math, random, sys, os
from math import pi
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
a = sys.argv[sys.argv.index('--')+1:]
OUT, RES, SPP = a[0], int(a[1]), int(a[2])
FR = [int(x) for x in a[3].split(',')] if len(a) > 3 and a[3] != 'all' else None
SAVE = a[4] if len(a) > 4 else None
bpy.ops.wm.read_factory_settings(use_empty=True)
import models as M
from models import box, prim, text, mat, link, PINK, PUR, INK, ORG, WHITE, YEL
random.seed(4)
sc = bpy.context.scene

def fcurves(o):
    ac = o.animation_data.action
    return [fc for l in ac.layers for st in l.strips for cb in st.channelbags for fc in cb.fcurves]
def key(o, path, f, v, interp=None):
    setattr(o, path, v); o.keyframe_insert(path, frame=f)
    if interp:
        for fc in fcurves(o):
            if fc.data_path == path:
                for kp in fc.keyframe_points:
                    if kp.co[0] == f: kp.interpolation = interp
def pop(o, f, d=7):
    s = tuple(o.scale); key(o, 'scale', f, (0, 0, 0)); key(o, 'scale', f+d, s, 'BACK')
def spin(o, f0, f1, axis=2, turns=1.0):
    r = list(o.rotation_euler); key(o, 'rotation_euler', f0, tuple(r), 'LINEAR'); r[axis] += 2*pi*turns
    key(o, 'rotation_euler', f1, tuple(r), 'LINEAR')
def move(o, f0, f1, a, b, interp='BEZIER'):
    key(o, 'location', f0, a, interp); key(o, 'location', f1, b, interp)
def wall(ox, c, y=8, w=16):
    return prim('plane', (ox, y, 0), (w, w, w), c, rot=(pi/2, 0, 0), emit=1)
def lights(ox, rim=PINK, rim2=PUR, e=900, z=1):
    for loc, c, p, sz in (((ox+2, -7, 6+z), WHITE, e, 7), ((ox-6, -2, 3+z), rim, e*.6, 4), ((ox+6, 0, 4+z), rim2, e*.6, 4)):
        bpy.ops.object.light_add(type='AREA', location=loc); l = bpy.context.object
        l.data.energy = p; l.data.size = sz; l.data.color = M.hexc(c)[:3]
        l.rotation_euler = (Vector((ox, 0, z)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
def cam(name, f0, f1, ox, p0, p1, t0, t1, lens=35, shake=0):
    cd = bpy.data.cameras.new(name); cd.lens = lens; co = link(bpy.data.objects.new(name, cd))
    tg = link(bpy.data.objects.new(name+'_t', None))
    c = co.constraints.new('TRACK_TO'); c.target = tg; c.track_axis = 'TRACK_NEGATIVE_Z'; c.up_axis = 'UP_Y'
    A = lambda p: (ox+p[0], p[1], p[2])
    key(co, 'location', f0, A(p0)); key(co, 'location', f1, A(p1))
    key(tg, 'location', f0, A(t0)); key(tg, 'location', f1, A(t1))
    if shake:
        for f in range(f0+3, f1, 3):
            co.location = Vector(A(p0)).lerp(Vector(A(p1)), (f-f0)/(f1-f0)) + Vector((random.uniform(-1, 1), 0, random.uniform(-1, 1)))*shake
            co.keyframe_insert('location', frame=f)
    sc.timeline_markers.new(name, frame=f0).camera = co

w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = M.hexc('#f3ecfa'); w.node_tree.nodes['Background'].inputs[1].default_value = .7

# S1 DM pile-up 1-60
ox = 0; lights(ox); wall(ox, '#3a1d66')
dms = ['how did u make this??', 'tutorial pls!!', 'teach me!!', 'is it free??', 'omg HOW',
       'need this skill', 'what software??', 'pls reply', 'drop a course', 'HOW']
for i, t in enumerate(dms):
    g = M.dm_card(t, (ox+random.uniform(-1.3, 1.3), 3-i*.35, random.uniform(-.7, 1.3)), PINK if i % 2 else PUR)
    g.rotation_euler = (0, random.uniform(-.1, .1), random.uniform(-.06, .06)); pop(g, 1+i*5, 6)
cam('C01', 1, 60, ox, (0, -5.5, .4), (0, -3.2, .4), (0, 2, .4), (0, 2, .4), 32)

# S2 the room 61-108
ox = 40; lights(ox, z=1.5); wall(ox, '#cdb4f0', 9, 26)
prim('plane', (ox, 0, -3.1), (26, 26, 1), '#c8b3e6', rough=.8)
M.desk((ox, 1.5, 0)); M.laptop((ox-.3, 1.4, .08), screen=PUR, screen_text='3D')
M.plant((ox+2.1, 2.0, .08)); M.mug((ox+1.6, .7, .08)); M.lamp((ox-2.6, 2.2, .08))
for i, t in enumerate(['how??', 'tutorial pls', 'teach me!!', 'is it free??']):
    g = M.dm_card(t, (ox+(-3.4, 3.4, -2.2, 2.2)[i], -.5-i*.2, (2.2, 1.9, 3.2, 3.3)[i]), PINK)
    g.scale = (.7, .7, .7); g.rotation_euler = (0, 0, (.1, -.1, .07, -.05)[i])
    key(g, 'location', 61, tuple(g.location)); key(g, 'location', 108, (g.location[0], g.location[1], g.location[2]+.3))
cam('C02', 61, 108, ox, (-.3, -2.4, 1.6), (0, -10, 3.4), (-.3, 2.2, 1.3), (0, 1.5, 1.0), 32)

# S3 laptop reveal, lid opens 109-132
ox = 80; lights(ox); wall(ox, '#2a1840', 6)
M.desk((ox, 1.5, -.5))
L = M.laptop((ox, 1.3, -.42), screen=PINK, screen_text='3D')
lid = bpy.data.objects[L['lid']]
key(lid, 'rotation_euler', 109, (pi/2-.02, 0, 0)); key(lid, 'rotation_euler', 128, (-.22, 0, 0), 'BACK')
M.mug((ox+2.3, 1.0, -.42)); M.plant((ox-2.4, 2.0, -.42))
cam('C03', 109, 132, ox, (-3.2, -4.6, 1.6), (1.8, -4.4, 1.2), (0, 1.8, .4), (0, 1.8, .7), 45)

# S4 macro: click Render 133-180
ox = 120; lights(ox); wall(ox, PUR, 4)
box((ox, 3.05, 0), (7, .1, 4.4), '#241238', .1)
B = M.render_button((ox, 2.9, 0)); btn = B
for i, (dx, dz, s) in enumerate(((-2.5, 1.4, .5), (2.4, 1.3, .6), (-2.6, -1.3, .7), (2.7, -1.2, .4))):
    prim('torus', (ox+dx, 2.9, dz), s*.4, PUR if i % 2 else ORG, rot=(pi/2, 0, 0), major_radius=1, minor_radius=.3)
cur = M.cursor((0, 0, 0)); cur.rotation_euler = (0, 0, 0)
move(cur, 133, 160, (ox+2.0, 2.55, -1.4), (ox+.35, 2.55, -.05)); key(cur, 'location', 168, (ox+.35, 2.55, -.05))
key(btn, 'scale', 133, (1, 1, 1)); key(btn, 'scale', 162, (1, 1, 1)); key(btn, 'scale', 166, (.92, 1, .88), 'LINEAR'); key(btn, 'scale', 172, (1, 1, 1))
ring = prim('torus', (ox, 2.7, 0), 1, WHITE, rot=(pi/2, 0, 0), emit=3, major_radius=1.25, minor_radius=.04)
key(ring, 'scale', 133, (0, 0, 0)); key(ring, 'scale', 166, (0, 0, 0)); key(ring, 'scale', 178, (1.6, 1.6, 1.6))
cam('C04', 133, 180, ox, (.6, -1.6, .5), (.1, -.9, .1), (0, 2.9, 0), (0, 2.9, 0), 50)

# S5 burst 181-211
ox = 160; lights(ox); wall(ox, '#2a1840', 9)
cols = [PINK, PUR, ORG, WHITE, YEL, '#3fd0ff']
items = ['cube', 'monkey', 'donut', 'ico', 'cone', 'mug', 'sphere', 'torus', 'monkey', 'plant', 'cone', 'sphere', 'cube', 'mark']
for i, k in enumerate(items):
    ang = i/len(items)*2*pi + random.uniform(-.2, .2); r = random.uniform(3.5, 6)
    end = (ox+math.cos(ang)*r, random.uniform(0, 3), math.sin(ang)*r*.65)
    if k == 'cube': o = box((ox, 1, 0), (.9, .9, .9), cols[i % 6], .08)
    elif k == 'torus': o = prim('torus', (ox, 1, 0), .5, cols[i % 6], major_radius=1, minor_radius=.35)
    elif k == 'donut': o = M.donut((ox, 1, 0), .45)
    elif k == 'mug': o = M.mug((ox, 1, 0)); o.scale = (1.5, 1.5, 1.5)
    elif k == 'plant': o = M.plant((ox, 1, 0)); o.scale = (1.2, 1.2, 1.2)
    elif k == 'mark': o = M.mark3d((ox, 1, 0), .6)
    else: o = prim(k, (ox, 1, 0), .6, cols[i % 6])
    s = tuple(o.scale); key(o, 'scale', 181, (0, 0, 0)); key(o, 'scale', 186, s, 'BACK')
    move(o, 181, 211, (ox, 1, 0), end)
    key(o, 'rotation_euler', 181, tuple(o.rotation_euler))
    key(o, 'rotation_euler', 211, (random.uniform(2, 5), random.uniform(2, 5), random.uniform(1, 3)))
cam('C05', 181, 211, ox, (0, -9, 0), (0, -6, 0), (0, 1, 0), (0, 1, 0), 30, shake=.05)

# S6 sketch world 212-252
ox = 200; lights(ox, PINK, PUR, 700); wall(ox, '#f6efdf', 8)
def sketch(o):
    o.data.materials.clear(); o.data.materials.append(mat('#f6efdf', .9))
    wf = o.modifiers.new('w', 'WIREFRAME'); wf.thickness = .03; wf.use_replace = False; wf.material_offset = 1
    o.data.materials.append(mat(INK, .9)); return o
cb = sketch(box((ox-2.4, 2, 0), (1.8, 1.8, 1.8), '#f6efdf', 0)); spin(cb, 212, 252, 2, .3)
mk = prim('monkey', (ox, 2, .1), 1.1, '#f6efdf'); mk.modifiers.clear(); sketch(mk); spin(mk, 212, 252, 2, .4)
tr = sketch(prim('torus', (ox+2.5, 2, 0), .9, '#f6efdf', major_radius=1, minor_radius=.4)); spin(tr, 212, 252, 0, .4)
text('sketch it', .6, (ox, 0, -1.5), INK, ext=.01)
cam('C06', 212, 252, ox, (-3, -7, .5), (3, -7, .5), (0, 2, 0), (0, 2, 0), 35)

# S7 speed lines + donut 253-281
ox = 240; lights(ox); wall(ox, WHITE, 8)
for i in range(46):
    an = i/46*2*pi + random.uniform(-.03, .03); r0 = random.uniform(2, 3); r1 = r0 + random.uniform(3, 6)
    l = box((ox+math.cos(an)*(r0+r1)/2, 6, math.sin(an)*(r0+r1)/2), (r1-r0, .02, random.uniform(.03, .09)), INK, 0, rot=(0, -an, 0))
    s = tuple(l.scale); key(l, 'scale', 253, (.2, 1, 1)); key(l, 'scale', 262, s, 'BACK')
dn = M.donut((ox, 2, 0), 1.0); dn.rotation_euler = (1.1, 0, 0); spin(dn, 253, 281, 2, 1.0)
cam('C07', 253, 281, ox, (-4, -7, 1), (4, -7, -.2), (0, 2, 0), (0, 2, 0), 38)

# S8 storyboard 282-319
ox = 280; lights(ox); wall(ox, '#d9c9bd', 2)
M.storyboard((ox, 0, -.33))
t8 = text('YOUR LOGO', .8, (ox, -.9, -.15), INK, rot=(0, 0, 0), ext=.02)
pen = prim('cyl', (ox, -.9, .6), (.05, .05, .8), PINK, rot=(0, .7, 0))
move(pen, 282, 319, (ox-2.3, -1.0, .45), (ox+2.3, -.8, .45))
key(t8, 'scale', 282, (.01, .01, .01)); key(t8, 'scale', 305, (1, 1, 1), 'LINEAR')
cam('C08', 282, 319, ox, (-1, -5, 5.5), (1, -3.2, 3.2), (0, 0, -.2), (0, -.3, -.2), 35)

# S9 sticky notes 320-372
ox = 320; lights(ox); wall(ox, '#c9aaf2', 7)
qs = ['Where do I\nstart?', 'Is it\nreally free?', 'Do I need\na GPU?', 'Too hard\nfor me?', 'How long\nto learn?', 'Can I sell\nmy work?']
nc = [YEL, '#ff9ec7', '#9ee0ff', '#b6f2a0', YEL, '#ff9ec7']
for i, q in enumerate(qs):
    g = M.sticky(q, (ox-5+i*2, 3, (.5, -.4, .6, -.3, .5, -.4)[i]), nc[i])
    g.rotation_euler = (0, 0, (.08, -.07, .05, -.09, .06, -.05)[i]); pop(g, 320+i*6, 7)
    key(g, 'rotation_euler', 340, tuple(g.rotation_euler)); r = list(g.rotation_euler); r[2] += .08; key(g, 'rotation_euler', 372, tuple(r))
cam('C09', 320, 372, ox, (-4, -8, .4), (4, -8, .2), (-2, 3, 0), (2, 3, 0), 38)

# S10 sky answers 373-444
ox = 360; lights(ox); wall(ox, '#8fd2ff', 12, 22); wall(ox, '#ffb3d9', 14, 22).location = (ox, 13, -24)
for i in range(9):
    M.cloud((ox+random.uniform(-9, 9), 9, random.uniform(-4, 5)), random.uniform(.8, 1.3), i)
t10 = [text('FREE.', 2.1, (ox, 3, 2.4), INK, ext=.15), text('Easy workflows.', 1.1, (ox, 3, .4), PINK, emit=.6, ext=.1),
       text('Real answers.', 1.1, (ox, 3, -1.4), PUR, ext=.1)]
for t, ff in zip(t10, (375, 392, 410)): pop(t, ff, 8)
cam('C10', 373, 444, ox, (0, -9, -2.2), (0, -9, 2.2), (0, 3, -1.8), (0, 3, 1.6), 35)

# S11 folder in a pink ring 445-475
ox = 400; lights(ox); wall(ox, '#2a1840', 8)
rg = prim('torus', (ox, 2.2, 0), 1, PINK, rot=(pi/2, 0, 0), emit=1.2, major_radius=2.6, minor_radius=.16); spin(rg, 445, 475, 1, .25)
M.folder((ox, 2, 0))
cam('C11', 445, 475, ox, (0, -9, .3), (0, -4.8, .1), (0, 2, 0), (0, 2, 0), 32)

sc.frame_start, sc.frame_end = 1, 475
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SPP; sc.cycles.use_denoising = True
sc.cycles.max_bounces = 3; sc.cycles.use_adaptive_sampling = True
sc.render.resolution_x = RES; sc.render.resolution_y = RES*9//16; sc.render.fps = 24
sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'PNG'
if SAVE: bpy.ops.wm.save_as_mainfile(filepath=SAVE)
os.makedirs(OUT, exist_ok=True)
for f in (FR if FR else list(range(1, 476, 2))):
    p = f'{OUT}/f_{f:04d}.png'
    if os.path.exists(p): continue
    sc.frame_set(f); sc.render.filepath = p; bpy.ops.render.render(write_still=True); print('done', f, flush=True)
