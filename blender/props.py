"""Imports the curated Poly Haven (CC0) models, decimates them to their triangle budget, shrinks the textures
to 256 px, puts the origin at the base centre and exports build/blender/props/<id>.glb.
Needs the downloads from `npm run fetch:polyhaven`."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import reset, export_glb, load_json, ROOT, OUT

TEXTURE_SIZE = 256


def import_asset(aid):
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'build', 'polyhaven', aid, f'{aid}_1k.gltf'))
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.active_object
    for other in [x for x in bpy.context.scene.objects if x is not o]:
        bpy.data.objects.remove(other, do_unlink=True)
    return o


def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def decimate(o, budget):
    """Collapse-decimate toward the triangle budget; very dense, disconnected meshes (foliage) need several passes."""
    cur = tri_count(o)
    bpy.context.view_layer.objects.active = o
    for _ in range(4):
        if cur <= budget * 1.25:
            break
        m = o.modifiers.new('decimate', 'DECIMATE')
        m.ratio = max(0.001, budget / cur)
        bpy.ops.object.modifier_apply(modifier='decimate')
        new = tri_count(o)
        if new >= cur * 0.95:
            break
        cur = new
    return cur


def rebase(o):
    """Origin at the base centre (game up is Blender Z at this point)."""
    corners = [o.matrix_world @ Vector(c) for c in o.bound_box]
    cx = sum(c.x for c in corners) / 8
    cy = sum(c.y for c in corners) / 8
    bottom = min(c.z for c in corners)
    o.location = (o.location.x - cx, o.location.y - cy, o.location.z - bottom)
    bpy.ops.object.transform_apply(location=True)
    return max(c.z for c in corners) - bottom


def shrink_textures():
    for img in list(bpy.data.images):
        if img.size[0] > TEXTURE_SIZE:
            img.scale(TEXTURE_SIZE, TEXTURE_SIZE)


assets = load_json('build/blender/polyhaven-assets.json')
only = [a for a in sys.argv[1:] if a in assets]
os.makedirs(os.path.join(OUT, 'props'), exist_ok=True)
for aid, spec in assets.items():
    if only and aid not in only:
        continue
    o = import_asset(aid)
    before = tri_count(o)
    after = decimate(o, spec['tris'])
    height = rebase(o)
    shrink_textures()
    print(f'{aid}: {before} -> {after} tris, {height:.2f} m tall (expected ~{spec["height"]} m)')
    export_glb(os.path.join(OUT, 'props', f'{aid}.glb'), export_apply=True)
