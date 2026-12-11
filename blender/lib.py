"""Shared helpers for the headless-Blender asset scripts (run with a Python that has `bpy`).

Game space is Y-up (x right, y up, z forward). Blender is Z-up, so a game point (x, y, z) is the
Blender point (x, -z, y); the glTF exporter converts back to Y-up.
"""
import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'build', 'blender')


_GAME_AXES = False


def use_game_axes(flag=True):
    """With flag=True, geometry is authored directly in game axes (Y up). The caller must then put the
    objects under a parent rotated +90 degrees about X so the glTF exporter's Y-up conversion cancels out."""
    global _GAME_AXES
    _GAME_AXES = flag


def g(x, y, z):
    """Game-space point -> Blender point."""
    return (x, y, z) if _GAME_AXES else (x, -z, y)


def gs(x, y, z):
    """Game-space size -> Blender size."""
    return (x, y, z) if _GAME_AXES else (x, z, y)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_rgb(c):
    return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]


def material(name, rgb, roughness=0.6, metallic=0.0, emissive=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emissive:
        bsdf.inputs['Emission Color'].default_value = (*emissive, 1)
        bsdf.inputs['Emission Strength'].default_value = 1.0
    return m


def box(name, center, size, mat, bevel=0.0, parent=None):
    """Axis-aligned box. center/size are in game space. A bevel rounds the edges."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=g(*center))
    o = bpy.context.active_object
    o.name = name
    o.scale = gs(*size)
    bpy.ops.object.transform_apply(scale=True)
    o.data.materials.append(mat)
    if bevel > 0:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier='bevel')
    if bevel > 0:
        bpy.ops.object.shade_smooth()
    if parent is not None:
        o.parent = parent
    return o


def cylinder_x(name, radius, width, mat, verts=20):
    """Cylinder whose axis is the game X axis, centred on the origin."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=width, location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(rotation=True)
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    return o


def export_glb(path, **kw):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    opts = dict(filepath=path, export_format='GLB', export_yup=True, export_apply=True, export_image_format='JPEG',
                export_jpeg_quality=80, export_cameras=False, export_lights=False)
    opts.update(kw)
    bpy.ops.export_scene.gltf(**opts)
    print(f'wrote {os.path.relpath(path, ROOT)} ({os.path.getsize(path) / 1024:.0f} KB)')


def load_json(rel):
    with open(os.path.join(ROOT, rel)) as f:
        return json.load(f)
