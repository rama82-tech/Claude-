"""Procedural low-poly park tree authored in Blender (Poly Haven has no game-ready trees: its trees are 0.3 to 17 million
triangles). A tapered trunk, a few branches and jittered foliage clumps, about 1.5k triangles, ~8 m tall.
Output: build/blender/props/park_tree.glb"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import bmesh
from mathutils import Vector
from lib import reset, material, export_glb, join, OUT

random.seed(7)
reset()
bark = material('bark', [0.24, 0.17, 0.12], 0.95)
leaf_a = material('leaf_a', [0.18, 0.36, 0.12], 0.85)
leaf_b = material('leaf_b', [0.27, 0.45, 0.14], 0.85)


def tapered(name, base, tip, r0, r1, mat, verts=8):
    d = Vector(tip) - Vector(base)
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r0, radius2=r1, depth=d.length, location=(Vector(base) + d / 2), end_fill_type='NGON')
    o = bpy.context.active_object
    o.name = name
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bpy.ops.object.transform_apply(rotation=True)
    o.data.materials.append(mat)
    return o


def clump(name, centre, radius, mat):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=radius, location=centre)
    o = bpy.context.active_object
    o.name = name
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for v in bm.verts:  # lumpy silhouette
        v.co *= 1 + random.uniform(-0.1, 0.1)
        v.co.z *= 0.8
    bm.to_mesh(o.data)
    bm.free()
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o


parts = [tapered('trunk', (0, 0, 0), (0, 0, 3.6), 0.26, 0.14, bark)]
tips = []
for i in range(5):
    a = i / 5 * math.tau + random.uniform(-0.3, 0.3)
    z0 = 2.4 + random.uniform(0, 0.9)
    tip = (math.cos(a) * 1.7, math.sin(a) * 1.7, z0 + 1.6 + random.uniform(0, 0.8))
    parts.append(tapered(f'branch{i}', (0, 0, z0), tip, 0.1, 0.04, bark, 6))
    tips.append(tip)
for i, t in enumerate(tips):
    parts.append(clump(f'leaf{i}', (t[0] * 1.05, t[1] * 1.05, t[2] + 0.7), 1.55 + random.uniform(0, 0.4), leaf_a if i % 2 else leaf_b))
parts.append(clump('leafTop', (0, 0, 6.3), 1.9, leaf_b))
join(parts, 'park_tree')
export_glb(os.path.join(OUT, 'props', 'park_tree.glb'))
