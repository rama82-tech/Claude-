"""Skinned low-poly person with a 7-bone armature and six animation clips, authored in Blender.

Bones keep the identity orientation (head->tail along +Y, no roll), so a pose-bone rotation about X is a
rotation about the game's X axis. Output: build/blender/character.glb (mesh + skin + all clips).
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, Quaternion
from lib import reset, material, box, export_glb, g, join, OUT, use_game_axes

HIPS_Y = 0.92
JOINTS = ['root', 'hips', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg']
LOCAL = {'root': (0, 0, 0), 'hips': (0, HIPS_Y, 0), 'head': (0, 0.62, 0), 'leftArm': (-0.27, 0.56, 0),
         'rightArm': (0.27, 0.56, 0), 'leftLeg': (-0.11, 0, 0), 'rightLeg': (0.11, 0, 0)}
PARENT = {'hips': 'root', 'head': 'hips', 'leftArm': 'hips', 'rightArm': 'hips', 'leftLeg': 'hips', 'rightLeg': 'hips'}


def world(name):
    p = list(LOCAL[name])
    q = PARENT.get(name)
    while q:
        p = [a + b for a, b in zip(p, LOCAL[q])]
        q = PARENT.get(q)
    return p


def build_mesh():
    shirt = material('shirt', [0.85, 0.63, 0.1], 0.8)
    pants = material('pants', [0.16, 0.23, 0.35], 0.8)
    skin = material('skin', [0.88, 0.69, 0.56], 0.7)
    hair = material('hair', [0.12, 0.09, 0.07], 0.9)
    shoes = material('shoes', [0.08, 0.08, 0.1], 0.7)
    h = HIPS_Y
    parts = [  # (name, center, size, material, bone, bevel)
        ('torso', (0, h + 0.3, 0), (0.42, 0.6, 0.22), shirt, 'hips', 0.03),
        ('head', (0, h + 0.62 + 0.13, 0), (0.22, 0.26, 0.22), skin, 'head', 0.03),
        ('hair', (0, h + 0.62 + 0.25, -0.01), (0.235, 0.09, 0.235), hair, 'head', 0.02),
        ('lArm', (-0.27, h + 0.56 - 0.27, 0), (0.1, 0.55, 0.1), shirt, 'leftArm', 0.02),
        ('rArm', (0.27, h + 0.56 - 0.27, 0), (0.1, 0.55, 0.1), shirt, 'rightArm', 0.02),
        ('lHand', (-0.27, h + 0.56 - 0.58, 0), (0.09, 0.1, 0.09), skin, 'leftArm', 0.015),
        ('rHand', (0.27, h + 0.56 - 0.58, 0), (0.09, 0.1, 0.09), skin, 'rightArm', 0.015),
        ('lLeg', (-0.11, h - 0.45, 0), (0.16, 0.9, 0.16), pants, 'leftLeg', 0.02),
        ('rLeg', (0.11, h - 0.45, 0), (0.16, 0.9, 0.16), pants, 'rightLeg', 0.02),
        ('lShoe', (-0.11, 0.05, 0.04), (0.17, 0.1, 0.26), shoes, 'leftLeg', 0.02),
        ('rShoe', (0.11, 0.05, 0.04), (0.17, 0.1, 0.26), shoes, 'rightLeg', 0.02),
    ]
    objs, bones = [], []
    for name, c, s, m, bone, bev in parts:
        o = box(name, c, s, m, bevel=bev)
        objs.append(o)
        bones.append(bone)
    # vertex groups before joining: one bone per part, weight 1
    for o, bone in zip(objs, bones):
        vg = o.vertex_groups.new(name=bone)
        vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    mesh = join(objs, 'person')
    return mesh


def build_armature():
    arm_data = bpy.data.armatures.new('skeleton')
    arm = bpy.data.objects.new('skeleton', arm_data)
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for j in JOINTS:
        b = arm_data.edit_bones.new(j)
        head = Vector(g(*world(j)))
        b.head = head
        b.tail = head + Vector((0, 0.1, 0))  # +Y: identity orientation, roll 0
        b.roll = 0
        eb[j] = b
    for c, p in PARENT.items():
        eb[c].parent = eb[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def qx(angle):
    return Quaternion((math.cos(angle / 2), math.sin(angle / 2), 0, 0))


def clip_defs():
    def swing(amp, ph=1):
        return [amp * ph, -amp * ph, amp * ph]

    def cycle(amp, period):
        return dict(duration=period, times=[0, period / 2, period], rot={
            'leftLeg': swing(amp, 1), 'rightLeg': swing(amp, -1), 'leftArm': swing(amp * 0.8, -1), 'rightArm': swing(amp * 0.8, 1)})

    def pose(rot, hips_y=None):
        d = dict(duration=1, times=[0, 1], rot={k: [v, v] for k, v in rot.items()})
        if hips_y is not None:
            d['hips_y'] = [hips_y, hips_y]
        return d
    return {
        'idle': dict(duration=2, times=[0, 1, 2], rot={'leftArm': swing(0.04, 1), 'rightArm': swing(0.04, -1)}, hips_y=[0.92, 0.935, 0.92]),
        'walk': cycle(0.55, 1.0),
        'run': cycle(1.0, 0.6),
        'aim': pose({'rightArm': -1.5, 'leftArm': -1.35, 'leftLeg': 0.1, 'rightLeg': -0.1}),
        'drive': pose({'leftLeg': -1.4, 'rightLeg': -1.4, 'leftArm': -0.9, 'rightArm': -0.9}, 0.55),
        'death': dict(duration=0.7, times=[0, 0.7], rot={'root': [0, -math.pi / 2]}),
    }


def animate(arm):
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    fps = bpy.context.scene.render.fps
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    arm.animation_data_create()
    for name, c in clip_defs().items():
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        action.use_frame_range = True
        action.frame_start = 0
        action.frame_end = round(c['duration'] * fps)
        arm.animation_data.action = action
        for pb in arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        for t_i, t in enumerate(c['times']):
            frame = round(t * fps)
            for bone, angles in c['rot'].items():
                pb = arm.pose.bones[bone]
                pb.rotation_quaternion = qx(angles[t_i])
                pb.keyframe_insert('rotation_quaternion', frame=frame)
            if 'hips_y' in c:
                pb = arm.pose.bones['hips']
                pb.location = (0, c['hips_y'][t_i] - HIPS_Y, 0)
                pb.keyframe_insert('location', frame=frame)
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.animation_data.action = None


reset()
use_game_axes()  # authored in Y-up; the armature object is turned 90 degrees below so the exporter emits identity frames
bpy.context.scene.render.fps = 60
mesh = build_mesh()
arm = build_armature()
mesh.parent = arm
mod = mesh.modifiers.new('Armature', 'ARMATURE')
mod.object = arm
animate(arm)
arm.rotation_euler = (math.pi / 2, 0, 0)
export_glb(os.path.join(OUT, 'character.glb'), export_animations=True, export_animation_mode='ACTIONS',
           export_skins=True, export_def_bones=False, export_force_sampling=True, export_optimize_animation_size=False,
           export_apply=False)
