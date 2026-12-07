"""Luminous restyle of the Blender ad (style from OpenMotion 'Luminous product announcement' motion.md):
near-black blue base, offset glass panes with thin bright edges, a horizontal green light sweep that reveals,
slow aurora, white light type. Palette #020608 #f2fff4 #53e278 #14352d #3a5360."""
import os, sys, colorsys
HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, 'build2.py')).read()
head, tail = src.split("sc.frame_start, sc.frame_end = 1, 475", 1)
exec(compile(head, 'build2.py', 'exec'))
import bpy
from math import pi

BLACK, MINT, GREEN, DEEP, SLATE = '#020608', '#f2fff4', '#53e278', '#14352d', '#3a5360'
def lin(h): return M.hexc(h)
def srgb(c): return [((x*12.92) if x <= .0031308 else 1.055*x**(1/2.4)-.055) for x in c[:3]]

# ---------- 1. world
w.node_tree.nodes['Background'].inputs[0].default_value = lin('#03090b'); w.node_tree.nodes['Background'].inputs[1].default_value = .35

# ---------- 2. remap every material to the luminous palette
def setp(b, name, v):
    if name in b.inputs: b.inputs[name].default_value = v
wall_mat = bpy.data.materials.new('wall'); wall_mat.use_nodes = True
wb = wall_mat.node_tree.nodes['Principled BSDF']; setp(wb, 'Base Color', lin(BLACK)); setp(wb, 'Roughness', .9)
for o in list(sc.objects):
    if o.type == 'MESH' and o.name.startswith('Plane') and max(o.dimensions) > 20:
        o.data.materials.clear(); o.data.materials.append(wall_mat)
for m in bpy.data.materials:
    if m is wall_mat or not m.use_nodes: continue
    b = m.node_tree.nodes.get('Principled BSDF')
    if not b: continue
    r, g, bl = srgb(b.inputs['Base Color'].default_value)
    h, sat, v = colorsys.rgb_to_hsv(r, g, bl)
    metal = b.inputs['Metallic'].default_value; emit = b.inputs['Emission Strength'].default_value
    def glass(c, rough=.2, glow=0):
        setp(b, 'Base Color', lin(c)); setp(b, 'Roughness', rough); setp(b, 'Transmission Weight', 1.0); setp(b, 'IOR', 1.35)
        setp(b, 'Emission Color', lin(GREEN)); setp(b, 'Emission Strength', glow)
    if metal > .5:                                   # aluminium -> graphite
        setp(b, 'Base Color', lin('#2a3a42')); setp(b, 'Roughness', .3)
    elif v < .25:                                     # ink, keys, bezel
        setp(b, 'Base Color', lin('#0b1416')); setp(b, 'Roughness', .35)
    elif sat < .15 and v > .8:                        # whites / paper -> frosted glass
        glass('#cfe6dc', .25)
    elif emit > 1.5:                                  # screens -> green light, not white
        setp(b, 'Base Color', lin('#06140c')); setp(b, 'Emission Color', lin('#1f9a4c')); setp(b, 'Emission Strength', .45)
    elif (h > .85 or h < .02) and sat > .5 and v > .8:   # hot pink -> the green accent (button, ring, avatars)
        setp(b, 'Base Color', lin(GREEN)); setp(b, 'Roughness', .3)
        setp(b, 'Emission Color', lin(GREEN)); setp(b, 'Emission Strength', .25 if emit < .4 else .7)
    elif h < .17 and v < .75:                         # wood / brown -> graphite
        setp(b, 'Base Color', lin('#161e22')); setp(b, 'Roughness', .45)
    elif h < .2:                                      # orange, yellow, beige -> deep green glass
        glass('#2f6a52', .18, .05)
    elif h < .55:                                     # greens / cyans -> deep green
        setp(b, 'Base Color', lin(DEEP)); setp(b, 'Roughness', .4)
    else:                                             # purples, blues, pastels -> slate glass
        glass('#6f8a96', .2)
txt = mat('#f2fff4', .5, 1.6)                          # all type: light white
for o in sc.objects:
    if o.type == 'FONT':
        o.data.materials.clear(); o.data.materials.append(txt)
# sketch world: green wire on black
for o in sc.objects:
    if any(md.type == 'WIREFRAME' for md in getattr(o, 'modifiers', [])) and o.type == 'MESH':
        o.data.materials.clear(); o.data.materials.append(mat('#0a1214', .9)); o.data.materials.append(mat(GREEN, .5, 4))

# ---------- 3. lights: cool key, green + teal rims
for l in [o for o in sc.objects if o.type == 'LIGHT']:
    c = l.data.color
    if min(c) > .9: l.data.color = lin(MINT)[:3]; l.data.energy *= .55
    elif c[0] > c[2]: l.data.color = lin(GREEN)[:3]; l.data.energy *= .9
    else: l.data.color = lin('#5fb8c8')[:3]; l.data.energy *= .8

# ---------- 4. glass panes with thin bright edges, drifting in depth
def pane(ox, x, y, z, wdt, hgt, f0, f1, dy=.8):
    g = M.box((ox+x, y, z), (wdt, .05, hgt), MINT, .12)
    gm = bpy.data.materials.new('pane'); gm.use_nodes = True; pb = gm.node_tree.nodes['Principled BSDF']
    setp(pb, 'Base Color', lin('#9fc8c0')); setp(pb, 'Roughness', .15); setp(pb, 'Transmission Weight', 1); setp(pb, 'IOR', 1.25)
    g.data.materials.clear(); g.data.materials.append(gm)
    bpy.ops.mesh.primitive_plane_add(location=(ox+x, y-.03, z), rotation=(pi/2, 0, 0)); e = bpy.context.object
    e.scale = (wdt/2, hgt/2, 1); bpy.ops.object.transform_apply(scale=True)
    wf = e.modifiers.new('w', 'WIREFRAME'); wf.thickness = .012; wf.use_replace = True
    e.data.materials.append(mat('#f2fff4', .3, 2.2)); e.parent = g; e.location = (0, -.03, 0)
    move(g, f0, f1, (ox+x, y, z), (ox+x, y-dy, z))
    return g
SHOTS = [(0, 1, 60, 4.5), (40, 61, 108, 6.5), (80, 109, 132, 4.2), (120, 133, 180, 3.6), (160, 181, 211, 6.0),
         (200, 212, 252, 5.0), (240, 253, 281, 5.0), (320, 320, 372, 5.0), (360, 373, 444, 6.0), (400, 445, 475, 5.0)]
random.seed(11)
for ox, f0, f1, py in SHOTS:
    for k in range(3):
        pane(ox, random.uniform(-4, 4), py+k*.5, random.uniform(-1.5, 2.2), random.uniform(2.2, 4.2), random.uniform(1.6, 3.4), f0, f1)

# ---------- 5. the green light sweep
def sweep(ox, y, z, f0, f1, x0=-14, x1=14, length=16):
    R = M.root('sweep', (ox+x0, y, z))
    for wd, h, e in ((length, .035, 60), (length*.7, .16, 8), (length*.5, .7, 1.2)):
        bpy.ops.mesh.primitive_plane_add(rotation=(pi/2, 0, 0)); p = bpy.context.object
        p.scale = (wd/2, h/2, 1); p.parent = R
        sm = bpy.data.materials.new('sw'); sm.use_nodes = True; nt = sm.node_tree
        for n in list(nt.nodes): nt.nodes.remove(n)
        out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission'); tr = nt.nodes.new('ShaderNodeBsdfTransparent')
        mx = nt.nodes.new('ShaderNodeMixShader'); gr = nt.nodes.new('ShaderNodeTexGradient'); gr.gradient_type = 'QUADRATIC_SPHERE'
        tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 1, 1)
        em.inputs['Color'].default_value = lin('#7dff9c'); em.inputs['Strength'].default_value = e
        nt.links.new(tc.outputs['Generated'], mp.inputs['Vector'])
        mp.inputs['Location'].default_value = (-.5, -.5, 0); mp.inputs['Scale'].default_value = (2, 2, 1)
        nt.links.new(tc.outputs['Generated'], gr.inputs['Vector']); nt.links.new(mp.outputs['Vector'], gr.inputs['Vector'])
        nt.links.new(gr.outputs['Fac'], mx.inputs['Fac']); nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(em.outputs[0], mx.inputs[2])
        nt.links.new(mx.outputs[0], out.inputs['Surface']); p.data.materials.append(sm)
        p.visible_shadow = False
    key(R, 'location', f0, (ox+x0, y, z), 'LINEAR'); key(R, 'location', f1, (ox+x1, y, z), 'LINEAR')
    return R
sweep(80, .2, .9, 112, 132)            # laptop opening
sweep(120, 2.4, 0, 160, 176, -6, 6, 8)  # the click
sweep(160, .2, .6, 181, 200)           # burst
sweep(240, 1.0, 0, 253, 275)           # donut
sweep(360, 2.4, 2.4, 373, 392)         # FREE.
sweep(400, 1.2, 0, 447, 470)           # folder

for o in sc.objects:
    if o.parent and o.parent.name.startswith('Cloud'): o.hide_render = True
# ---------- 6. slow aurora on the S10 sky: replace bright sky walls
for o in sc.objects:
    if o.type == 'MESH' and o.name.startswith('Plane') and abs(o.location.x-360) < 1 and o.location.y > 11:
        am = bpy.data.materials.new('aurora'); am.use_nodes = True; nt = am.node_tree
        for n in list(nt.nodes): nt.nodes.remove(n)
        out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
        wv = nt.nodes.new('ShaderNodeTexWave'); wv.wave_type = 'BANDS'; wv.inputs['Scale'].default_value = 2.5
        wv.inputs['Distortion'].default_value = 6; wv.inputs['Detail'].default_value = 3
        cr = nt.nodes.new('ShaderNodeValToRGB'); e0, e1 = cr.color_ramp.elements
        e0.position, e0.color = .35, lin(BLACK); e1.position, e1.color = 1.0, lin(GREEN)
        nt.links.new(wv.outputs['Fac'], cr.inputs['Fac']); nt.links.new(cr.outputs['Color'], em.inputs['Color'])
        em.inputs['Strength'].default_value = .35; nt.links.new(em.outputs[0], out.inputs['Surface'])
        wv.inputs['Phase Offset'].default_value = 0; wv.inputs['Phase Offset'].keyframe_insert('default_value', frame=373)
        wv.inputs['Phase Offset'].default_value = 3; wv.inputs['Phase Offset'].keyframe_insert('default_value', frame=444)
        o.data.materials.clear(); o.data.materials.append(am)


# ---------- 7. FAST MOVEMENT: bigger camera travel, expo ease-out snaps, motion blur, every frame
AMP = {'C01': 1.2, 'C02': 1.6, 'C03': 1.4, 'C04': 1.4, 'C05': 1.6, 'C06': 1.4, 'C07': 1.6, 'C08': 1.15, 'C09': 1.3, 'C10': 1.3, 'C11': 1.5}
for o in sc.objects:
    nm = o.name.replace('_t', '')
    if nm not in AMP or not o.animation_data: continue
    for fc in fcurves(o):
        if fc.data_path != 'location': continue
        kps = sorted(fc.keyframe_points, key=lambda k: k.co[0])
        if len(kps) < 2: continue
        v0 = kps[0].co[1]; v1 = kps[-1].co[1]; amp = 1.0 if o.name.endswith('_t') else AMP[nm]
        for k in kps:
            k.co[1] = v0 + (k.co[1]-v0)*amp; k.handle_left[1] = v0+(k.handle_left[1]-v0)*amp; k.handle_right[1] = v0+(k.handle_right[1]-v0)*amp
        if nm != 'C09': kps[0].interpolation = 'EXPO'; kps[0].easing = 'EASE_OUT'
        fc.update()
sc.render.use_motion_blur = True; sc.render.motion_blur_shutter = .5
if os.environ.get('FULL'): FR = list(range(1, 476))

exec(compile("sc.frame_start, sc.frame_end = 1, 475" + tail, 'build2.py', 'exec'))
