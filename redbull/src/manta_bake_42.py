"""Bake a saved Mantaflow scene with the bpy 4.2 module (Python 3.11) and export the liquid surface per frame.

~/bpy42/bin/python src/manta_bake_42.py <scene.blend> <out_dir>

Adds the domain/flow/effectors from the JSON written next to the .blend (same library), bakes,
writes <out_dir>/<frame>.npz with world-space vertices "v" and faces "f", which blender_can_splash_sim.py loads for
rendering (the distro Blender's Python 3.12 aborts inside Mantaflow, so the bake runs here).
"""
import os
import sys
import time

import json

import bpy
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MF = {"__name__": "lib", "MANTA_LIB": True}
_mp = os.path.join(os.path.dirname(ROOT), "blender_scripts", "mantaflow_splash.py")
exec(compile(open(_mp).read(), _mp, "exec"), MF)

blend, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend))
sc = bpy.context.scene
P = json.load(open(os.path.abspath(blend)[:-6] + ".json"))
cols = [bpy.data.objects[n] for n in P.pop("colliders")]
mat = bpy.data.materials[P.pop("material")]
P = {k: (tuple(map(tuple, v)) if k == "bounds" else tuple(v) if isinstance(v, list) else v) for k, v in P.items()}
dom = MF["add_mantaflow_splash"](colliders=cols, material=mat, **P)
ds = dom.modifiers["Fluid"].domain_settings
os.makedirs(ds.cache_directory, exist_ok=True)
bpy.context.view_layer.objects.active = dom
t = time.time()
with bpy.context.temp_override(object=dom, active_object=dom, scene=sc):
    print(bpy.ops.fluid.bake_all())
print("baked in %.0f s" % (time.time() - t), flush=True)

os.makedirs(out, exist_ok=True)
for f in range(ds.cache_frame_start, ds.cache_frame_end + 1):
    sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = dom.evaluated_get(dg)
    me = ev.to_mesh()
    mw = np.array(ev.matrix_world)
    v = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", v)
    v = v.reshape(-1, 3)
    v = (np.c_[v, np.ones(len(v))] @ mw.T)[:, :3].astype(np.float32)
    fl = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.calc_loop_triangles()
    fl = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", fl)
    np.savez_compressed(os.path.join(out, f"{f:04d}.npz"), v=v, f=fl.reshape(-1, 3))
    ev.to_mesh_clear()
    print("frame", f, len(v), "verts", flush=True)
