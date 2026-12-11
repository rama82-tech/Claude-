"""Skinned low-poly person with a 7-bone armature and six animation clips, authored in Blender.

Bones keep the identity orientation (head->tail along +Y, no roll), so a pose-bone rotation about X is a
rotation about the game's X axis. Output: build/blender/character.glb (mesh + skin + all clips).
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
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


def smoothstep(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def loft(name, rings, mat, axis='y', sides=14, cap_start=True, cap_end=True):
    """Smooth tube through elliptical rings. axis 'y': ring = (y, cx, cz, rx, rz); axis 'z': ring = (z, cx, cy, rx, ry)."""
    bm = bmesh.new()
    cols = []
    for ring in rings:
        t, c0, c1, r0, r1 = ring
        col = []
        for k in range(sides):
            a = k / sides * math.tau
            u, v = c0 + r0 * math.cos(a), c1 + r1 * math.sin(a)
            col.append(bm.verts.new((u, t, v) if axis == 'y' else (u, v, t)))
        cols.append(col)
    for i in range(len(cols) - 1):
        for k in range(sides):
            bm.faces.new((cols[i][k], cols[i][(k + 1) % sides], cols[i + 1][(k + 1) % sides], cols[i + 1][k]))
    if cap_start:
        bm.faces.new(cols[0])
    if cap_end:
        bm.faces.new(list(reversed(cols[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return o


def ellipsoid(name, centre, radii, mat, subdiv=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1, location=centre)
    o = bpy.context.active_object
    o.name = name
    o.scale = radii
    bpy.ops.object.transform_apply(scale=True)
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o


def bind(o, weights):
    """weights(vertex_co) -> {bone: weight}; builds the vertex groups before the parts are joined."""
    groups = {}
    for v in o.data.vertices:
        for bone, w in weights(v.co).items():
            if w <= 1e-4:
                continue
            if bone not in groups:
                groups[bone] = o.vertex_groups.new(name=bone)
            groups[bone].add([v.index], w, 'REPLACE')
    return o


def to(bone):
    return lambda co: {bone: 1.0}


def blend(bone, parent, y_hi, y_lo):
    """Rigid to `bone` below y_lo, to `parent` above y_hi, smooth in between (shoulders, hips, neck)."""
    def w(co):
        t = smoothstep(y_hi, y_lo, co.y)
        return {bone: t, parent: 1 - t}
    return w


def build_mesh():
    shirt = material('shirt', [0.85, 0.63, 0.1], 0.85)
    pants = material('pants', [0.16, 0.23, 0.35], 0.8)
    skin = material('skin', [0.88, 0.69, 0.56], 0.55)
    hair = material('hair', [0.1, 0.07, 0.05], 0.7)
    shoes = material('shoes', [0.07, 0.07, 0.09], 0.6)
    eyes = material('eyes', [0.02, 0.02, 0.03], 0.3)
    parts = []

    # torso: hips, waist, chest, shoulders
    parts.append(bind(loft('torso', [
        (0.90, 0, 0, 0.185, 0.115), (1.00, 0, 0, 0.195, 0.12), (1.14, 0, 0, 0.17, 0.105), (1.28, 0, 0, 0.195, 0.115),
        (1.42, 0, 0, 0.215, 0.12), (1.51, 0, 0, 0.19, 0.105), (1.56, 0, 0, 0.085, 0.075)], shirt, sides=16), to('hips')))
    parts.append(bind(loft('neck', [(1.52, 0, 0, 0.058, 0.058), (1.64, 0, 0.005, 0.052, 0.055)], skin, sides=10), blend('head', 'hips', 1.62, 1.52)))
    # head, face, hair
    parts.append(bind(ellipsoid('head', (0, 1.73, 0.01), (0.092, 0.118, 0.105), skin, 3), to('head')))
    parts.append(bind(ellipsoid('nose', (0, 1.715, 0.108), (0.015, 0.025, 0.02), skin, 1), to('head')))
    for sx in (-1, 1):
        parts.append(bind(ellipsoid(f'eye{sx}', (sx * 0.036, 1.745, 0.095), (0.0105, 0.009, 0.007), eyes, 1), to('head')))
        parts.append(bind(ellipsoid(f'ear{sx}', (sx * 0.092, 1.725, 0.0), (0.012, 0.03, 0.02), skin, 1), to('head')))
    cap = ellipsoid('hair', (0, 1.745, -0.008), (0.099, 0.123, 0.112), hair, 3)
    bm = bmesh.new(); bm.from_mesh(cap.data)  # keep the crown and back only: remove the face and underside
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < 1.735 or (v.co.z > 0.035 and v.co.y < 1.79)], context='VERTS')
    bm.to_mesh(cap.data); bm.free()
    parts.append(bind(cap, to('head')))
    # arms: shirt sleeve, bare forearm, hand
    for sx, bone in ((-1, 'leftArm'), (1, 'rightArm')):
        x = sx * 0.262
        parts.append(bind(loft(f'sleeve{sx}', [(1.565, x, 0, 0.03, 0.03), (1.545, x, 0, 0.056, 0.056), (1.51, x, 0, 0.066, 0.066), (1.42, x, 0, 0.06, 0.06), (1.30, x, 0, 0.05, 0.05), (1.24, x, 0, 0.047, 0.047)], shirt, sides=12, cap_end=True), blend(bone, 'hips', 1.50, 1.38)))
        parts.append(bind(loft(f'forearm{sx}', [(1.24, x, 0, 0.044, 0.044), (1.10, x, 0, 0.038, 0.04), (0.92, x, 0, 0.03, 0.032), (0.86, x, 0, 0.028, 0.03)], skin, sides=10), to(bone)))
        parts.append(bind(ellipsoid(f'hand{sx}', (x, 0.80, 0.005), (0.033, 0.065, 0.026), skin, 2), to(bone)))
    # legs: trousers and shoes
    for sx, bone in ((-1, 'leftLeg'), (1, 'rightLeg')):
        x = sx * 0.1
        parts.append(bind(loft(f'trouser{sx}', [
            (0.96, x, 0, 0.1, 0.105), (0.80, x, 0, 0.088, 0.092), (0.58, x, 0, 0.068, 0.072), (0.47, x, 0.004, 0.062, 0.068),
            (0.30, x, 0, 0.056, 0.058), (0.12, x, 0, 0.052, 0.054), (0.08, x, 0, 0.054, 0.056)], pants, sides=14), blend(bone, 'hips', 1.0, 0.84)))
        parts.append(bind(loft(f'shoe{sx}', [(-0.08, x, 0.05, 0.05, 0.04), (-0.02, x, 0.05, 0.058, 0.05), (0.10, x, 0.045, 0.062, 0.045), (0.2, x, 0.035, 0.05, 0.03), (0.25, x, 0.03, 0.03, 0.02)], shoes, axis='z', sides=12), to(bone)))
    return join(parts, 'person')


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
