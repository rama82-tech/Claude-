"""Mantaflow liquid splash around product objects (cans): domain + inflow plane + collision effectors, baked headless.

    exec(...) with MANTA_LIB = True, then:
        dom = add_mantaflow_splash(colliders=[can], bounds=((-0.12, -0.10, 0), (0.12, 0.12, 0.26)),
                                   flow_center=(0, 0.07, 0.04), flow_size=(0.10, 0.06),
                                   flow_dir=(0, -0.8, 0.6), speed=2.4, cache_dir="/tmp/splash")
        bake(dom)

1  Domain     cube around the colliders, Fluid > Domain > Liquid, viewport display Bounds
2  Flow       a Plane behind the cans (not a closed volume): Fluid > Flow > Liquid, behaviour Inflow, Is Planar +
              Surface Emission, Initial Velocity along the plane's normal so it shoots at the cans
3  Timing     domain Time Scale 0.2-0.3 (slow motion); the inflow is keyframed on only for a short burst (frames 7-8)
4  Density    Particle Sampling 4 (particles per cell) for a denser, more cohesive body
5  Mesh       Bake Data + Bake Mesh (cache type All); Mesh Particle Radius sets how tightly the surface wraps the
              particles; then shade smooth
"""
import os

import bmesh
import bpy
from mathutils import Vector


def _fluid(ob, kind):
    m = ob.modifiers.new("Fluid", "FLUID")
    m.fluid_type = kind
    return m


def _flow(ob, velocity, inflow_frames, frame_start, planar):
    fs = _fluid(ob, "FLOW").flow_settings
    fs.flow_type = "LIQUID"
    fs.flow_behavior = "INFLOW"                        # continuous, controlled stream rather than falling blobs
    fs.flow_source = "MESH"
    fs.use_plane_init = planar                         # Is Planar: emit from an open plane
    fs.surface_distance = 1.5                          # Surface Emission
    fs.use_initial_velocity = True
    # Blender 4.0 (headless) emitted with zero velocity from the Normal factor, so the direction is given as the
    # explicit initial velocity instead.
    fs.velocity_normal = 0.0
    fs.velocity_coord = velocity
    fs.subframes = 2
    # emit only for a short burst so the scene does not flood
    a, b = inflow_frames
    for f, on in ((frame_start, False), (a - 1, False), (a, True), (b, True), (b + 1, False)):
        fs.use_inflow = on
        fs.keyframe_insert("use_inflow", frame=f)
    ob.hide_render = True
    return fs


def add_mantaflow_splash(colliders, bounds, cache_dir, flow_center=None, flow_size=None, flow_dir=None, speed=2.0,
                         emitters=(), resolution=128, time_scale=0.25, inflow_frames=(7, 8), particle_sampling=4,
                         particle_radius=1.6, mesh_upres=2, frame_start=1, frame_end=48, material=None,
                         open_sides=("front", "back", "left", "right", "top"), collection=None):
    col = collection or bpy.context.scene.collection
    lo, hi = Vector(bounds[0]), Vector(bounds[1])

    # ---------------------------------------------------------------- 1. domain
    me = bpy.data.meshes.new("DOM_Splash")
    me.from_pydata([(x, y, z) for x in (-.5, .5) for y in (-.5, .5) for z in (-.5, .5)], [],
                   [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    dom = bpy.data.objects.new("DOM_Splash", me)
    col.objects.link(dom)
    dom.location = (lo + hi) / 2
    dom.scale = hi - lo
    dom.display_type = "BOUNDS"
    if material:
        me.materials.append(material)
    ds = _fluid(dom, "DOMAIN").domain_settings
    ds.domain_type = "LIQUID"
    ds.resolution_max = resolution
    ds.time_scale = time_scale                         # 0.2-0.3: cinematic slow motion
    ds.use_adaptive_timesteps = True
    ds.cfl_condition = 3.0
    ds.timesteps_max = 8
    ds.particle_number = particle_sampling             # Particle Sampling: denser, more cohesive liquid
    ds.particle_randomness = 0.1
    ds.use_mesh = True
    ds.mesh_scale = mesh_upres
    ds.mesh_particle_radius = particle_radius          # how tightly the mesh wraps the particles
    ds.mesh_smoothen_pos = 2
    ds.mesh_smoothen_neg = 2
    for side in ("front", "back", "left", "right", "top", "bottom"):
        setattr(ds, f"use_collision_border_{side}", side not in open_sides)   # liquid leaves through open sides
    ds.cache_type = "ALL"
    ds.export_manta_script = bool(os.environ.get("MANTA_EXPORT"))   # debug: write the generated script
    ds.cache_directory = cache_dir
    ds.cache_frame_start = frame_start
    ds.cache_frame_end = frame_end

    # ---------------------------------------------------------------- 2. inflow plane behind the products
    if flow_center is not None:
        d = Vector(flow_dir).normalized()
        w, h = flow_size
        pm = bpy.data.meshes.new("FLOW_Splash")
        pm.from_pydata([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], [],
                       [(0, 1, 2, 3)])
        pm.update()
        flow = bpy.data.objects.new("FLOW_Splash", pm)
        col.objects.link(flow)
        flow.location = flow_center
        flow.rotation_euler = d.to_track_quat("Z", "Y").to_euler()     # plane normal (+Z) along flow_dir
        _flow(flow, d * speed, inflow_frames, frame_start, planar=True)
    # extra closed emitters (small spheres), each with its own velocity: several overlapping ones fanned out
    # radially make one burst sheet
    for i, (c, r, vel) in enumerate(emitters):
        em = bpy.data.meshes.new(f"FLOW_Burst_{i}")
        bm_ = bmesh.new()
        bmesh.ops.create_icosphere(bm_, subdivisions=2, radius=r)
        bm_.to_mesh(em)
        bm_.free()
        ob = bpy.data.objects.new(f"FLOW_Burst_{i}", em)
        col.objects.link(ob)
        ob.location = c
        _flow(ob, Vector(vel), inflow_frames, frame_start, planar=False)

    # ---------------------------------------------------------------- collision objects
    for ob in colliders:
        es = _fluid(ob, "EFFECTOR").effector_settings
        es.effector_type = "COLLISION"
        es.use_effector = True
        es.surface_distance = 0.0

    # smooth shading on the generated liquid mesh
    ng = bpy.data.node_groups.get("GN_ShadeSmooth")
    if ng is None:
        ng = bpy.data.node_groups.new("GN_ShadeSmooth", "GeometryNodeTree")
        ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
        ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
        gi = ng.nodes.new("NodeGroupInput")
        go = ng.nodes.new("NodeGroupOutput")
        ss = ng.nodes.new("GeometryNodeSetShadeSmooth")
        ng.links.new(gi.outputs[0], ss.inputs["Geometry"])
        ng.links.new(ss.outputs[0], go.inputs[0])
    dom.modifiers.new("ShadeSmooth", "NODES").node_group = ng
    return dom


def bake(dom):
    """Bake Data + Mesh (cache type All). Synchronous when Blender runs in background mode."""
    os.makedirs(dom.modifiers["Fluid"].domain_settings.cache_directory, exist_ok=True)
    vl = bpy.context.view_layer
    vl.objects.active = dom
    dom.select_set(True)
    with bpy.context.temp_override(object=dom, active_object=dom):
        bpy.ops.fluid.bake_all()


if __name__ == "__main__" and not globals().get("MANTA_LIB"):
    raise SystemExit("library: exec with MANTA_LIB = True and call add_mantaflow_splash()/bake()")
