import bpy, sys, math
from math import pi
from mathutils import Vector
sys.path.insert(0, '.')
bpy.ops.wm.read_factory_settings(use_empty=True)
import models as M
sc = bpy.context.scene
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = M.hexc('#f3ecfa'); w.node_tree.nodes['Background'].inputs[1].default_value = .6
M.prim('plane', (0, 0, 0), (40, 40, 1), '#cdb6ec', rough=.8)
M.prim('plane', (0, 12, 0), (40, 40, 1), '#e9ddf5', rot=(pi/2, 0, 0), rough=.8)
# back row
M.desk((-7.5, 6, 2.0))
L = M.laptop((-8.3, 5.9, 2.08), screen=M.PINK, screen_text='3D')
M.plant((-5.5, 6.6, 2.08)); M.mug((-6.4, 5.1, 2.08)); M.lamp((-10.2, 6.8, 2.08))
M.storyboard((5.5, 7.5, 2.6)).rotation_euler = (1.25, 0, 0)
# middle row
M.render_button((-9, 0, 1.0)); M.cursor((-8.0, -.4, .7))
M.donut((-4.5, 0, .6), .8).rotation_euler = (.9, 0, 0)
M.folder((-.5, 0, 1.1))
M.mark3d((3.2, 0, 1.2), .9)
for i, (q, c) in enumerate((('Where do I\nstart?', M.YEL), ('Is it\nreally free?', '#ff9ec7'), ('Do I need\na GPU?', '#9ee0ff'))):
    M.sticky(q, (6.2+i*1.95, .3, 1.0), c).rotation_euler = (0, 0, (.06, -.05, .07)[i])
# front row
for i, (m, c) in enumerate((('how did u make this??', M.PINK), ('tutorial pls!!', M.PUR), ('is it free??', M.PINK))):
    M.dm_card(m, (-6+i*3.0, -4, .5+i*.15), c)
M.cloud((5.0, -4, .9), .6, 1)
for i, k in enumerate(('monkey', 'ico', 'cone')):
    M.prim(k, (8.0+i*1.4, -4, .55), .5, (M.PUR, M.WHITE, M.YEL)[i])
for loc, c, e, s in (((0, -14, 12), M.WHITE, 2600, 14), ((-14, -4, 6), M.PINK, 1800, 6), ((14, -4, 6), M.PUR, 1800, 6)):
    bpy.ops.object.light_add(type='AREA', location=loc); l = bpy.context.object
    l.data.energy = e; l.data.size = s; l.data.color = M.hexc(c)[:3]
    l.rotation_euler = (Vector((0, 2, 1)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cd = bpy.data.cameras.new('cam'); cd.lens = 30; co = bpy.data.objects.new('Cam', cd); sc.collection.objects.link(co)
co.location = (0, -20, 9.5); co.rotation_euler = (math.radians(68), 0, 0); sc.camera = co
sc.render.engine = 'CYCLES'; sc.cycles.samples = int(sys.argv[-1]); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4
sc.render.resolution_x = 1600; sc.render.resolution_y = 900; sc.view_settings.view_transform = 'Standard'
bpy.ops.wm.save_as_mainfile(filepath='/home/user/Claude-/blender_ad/models.blend')
sc.render.filepath = '/home/user/Claude-/blender_ad/models_lineup.png'; bpy.ops.render.render(write_still=True)

# laptop close-up
co.location = (-8.3-3.2, 5.9-5.4, 2.08+2.6); cd.lens = 50
co.rotation_euler = (Vector((-8.3, 5.9, 2.7)) - co.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = '/home/user/Claude-/blender_ad/laptop_closeup.png'; bpy.ops.render.render(write_still=True)
