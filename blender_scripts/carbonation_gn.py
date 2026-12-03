"""Carbonation: Geometry Nodes bubble cloud inside the selected liquid mesh (Blender 4.0+, EEVEE).

Select the liquid mesh (a closed, watertight volume), then in the Text Editor press Run Script.
Headless self-test on a demo liquid column:
    blender -b -P carbonation_gn.py -- --test

What the node tree does
  Liquid mesh -> Mesh to Volume -> Distribute Points in Volume (random, density per m^3)
  -> optional rise: points drift up with time and wrap back to the bottom (seamless loop)
  -> Instance on Points: an icosphere, radius random 0.5-2 mm, skewed toward small bubbles
  -> Set Material (bubble shader) -> joined back with the original liquid.

Sizes are in metres in the object's local space: apply the object's scale first (Ctrl+A > Scale) so
0.5-2 mm stays 0.5-2 mm. In EEVEE the bubbles show through the liquid when the liquid's material uses
refraction (Legacy: Screen Space Refraction on; Next: Raytraced refraction) - the bubble material is
opaque on purpose so it is part of the image the liquid refracts.
"""
import sys

import bpy

TREE_NAME = "GN_Carbonation"
MOD_NAME = "Carbonation"


def new_input(ng, name, socket_type, default=None, min_value=None, max_value=None, subtype=None):
    s = ng.interface.new_socket(name=name, in_out="INPUT", socket_type=socket_type)
    if default is not None:
        s.default_value = default
    if min_value is not None:
        s.min_value = min_value
    if max_value is not None:
        s.max_value = max_value
    if subtype and hasattr(s, "subtype"):
        s.subtype = subtype
    return s


def bubble_material():
    """Air bubble in a drink: clear centre, bright Fresnel rim, crisp specular. Opaque, so liquid refracts it."""
    m = bpy.data.materials.get("MAT_CarbonationBubble") or bpy.data.materials.new("MAT_CarbonationBubble")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    b.inputs["Base Color"].default_value = (0.92, 0.80, 0.55, 1)    # takes the drink's tint through the liquid
    b.inputs["Roughness"].default_value = 0.03
    b.inputs["Specular IOR Level"].default_value = 1.0
    b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Coat Roughness"].default_value = 0.0
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.25
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
    ramp.color_ramp.elements[1].color = (1.0, 0.97, 0.90, 1)
    nt.links.new(lw.outputs["Facing"], ramp.inputs["Fac"])           # glowing edge, dark centre
    nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 0.8
    nt.links.new(b.outputs[0], out.inputs["Surface"])
    if hasattr(m, "blend_method"):
        m.blend_method = "OPAQUE"
    if hasattr(m, "shadow_method"):
        m.shadow_method = "NONE"
    return m


def build_tree():
    ng = bpy.data.node_groups.get(TREE_NAME)
    if ng:
        bpy.data.node_groups.remove(ng)
    ng = bpy.data.node_groups.new(TREE_NAME, "GeometryNodeTree")
    ng.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    new_input(ng, "Density (bubbles/m³)", "NodeSocketFloat", 1.5e6, 0.0, 1e9)
    new_input(ng, "Min Radius", "NodeSocketFloat", 0.0005, 0.00005, 0.05, "DISTANCE")
    new_input(ng, "Max Radius", "NodeSocketFloat", 0.0020, 0.00005, 0.05, "DISTANCE")
    new_input(ng, "Small-Bubble Bias", "NodeSocketFloat", 2.2, 1.0, 6.0)
    new_input(ng, "Seed", "NodeSocketInt", 7, 0, 100000)
    new_input(ng, "Voxel Size", "NodeSocketFloat", 0.001, 0.0002, 0.02, "DISTANCE")
    new_input(ng, "Rise Speed (m/s)", "NodeSocketFloat", 0.04, 0.0, 1.0)
    new_input(ng, "Wobble", "NodeSocketFloat", 0.0006, 0.0, 0.01, "DISTANCE")
    new_input(ng, "Wall Clearance", "NodeSocketFloat", 0.0025, 0.0, 0.02, "DISTANCE")
    new_input(ng, "Clump Scale", "NodeSocketFloat", 45.0, 0.0, 1000.0)
    new_input(ng, "Clump Amount", "NodeSocketFloat", 0.55, 0.0, 1.0, "FACTOR")
    new_input(ng, "Keep Liquid", "NodeSocketBool", True)
    new_input(ng, "Material", "NodeSocketMaterial")
    ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")

    N, L = ng.nodes, ng.links

    def node(kind, loc, **props):
        n = N.new(kind)
        n.location = loc
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def math_node(op, loc, a=None, b=None):
        n = node("ShaderNodeMath", loc, operation=op)
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                L.new(v, n.inputs[i])
        return n

    gi = node("NodeGroupInput", (-1400, 0))
    go = node("NodeGroupOutput", (1400, 0))

    # liquid -> volume -> random points inside
    m2v = node("GeometryNodeMeshToVolume", (-1150, 200))
    if hasattr(m2v, "resolution_mode"):
        m2v.resolution_mode = "VOXEL_SIZE"
    L.new(gi.outputs["Geometry"], m2v.inputs["Mesh"])
    L.new(gi.outputs["Voxel Size"], m2v.inputs["Voxel Size"])
    dist = node("GeometryNodeDistributePointsInVolume", (-920, 200), mode="DENSITY_RANDOM")
    L.new(m2v.outputs["Volume"], dist.inputs["Volume"])
    L.new(gi.outputs["Density (bubbles/m³)"], dist.inputs["Density"])
    L.new(gi.outputs["Seed"], dist.inputs["Seed"])

    # sub-voxel jitter: no point can sit on the volume grid's lattice
    jit = node("FunctionNodeRandomValue", (-920, 420), data_type="FLOAT_VECTOR")
    jit.inputs[0].default_value = (-0.5, -0.5, -0.5)
    jit.inputs[1].default_value = (0.5, 0.5, 0.5)
    L.new(gi.outputs["Seed"], jit.inputs["Seed"])
    jit_s = node("ShaderNodeVectorMath", (-760, 420), operation="SCALE")
    L.new(jit.outputs[0], jit_s.inputs[0])
    L.new(gi.outputs["Voxel Size"], jit_s.inputs["Scale"])
    jitter = node("GeometryNodeSetPosition", (-700, 200))
    L.new(dist.outputs["Points"], jitter.inputs["Geometry"])
    L.new(jit_s.outputs[0], jitter.inputs["Offset"])

    # per-bubble values stored once, so deleting points later cannot reshuffle sizes between frames
    u_r = node("FunctionNodeRandomValue", (-560, 560), data_type="FLOAT")
    L.new(gi.outputs["Seed"], u_r.inputs["Seed"])
    st_u = node("GeometryNodeStoreNamedAttribute", (-520, 200), data_type="FLOAT", domain="POINT")
    st_u.inputs["Name"].default_value = "bubble_u"
    L.new(jitter.outputs[0], st_u.inputs["Geometry"])
    L.new(u_r.outputs[1], st_u.inputs["Value"])
    # clumping: a noise field (plus per-bubble randomness for soft edges) thins the cloud into streams/pockets;
    # sampled at the spawn position so a bubble keeps its verdict while it rises
    nz = node("ShaderNodeTexNoise", (-560, 760))
    nz.inputs["Detail"].default_value = 2.0
    L.new(gi.outputs["Clump Scale"], nz.inputs["Scale"])
    k_r = node("FunctionNodeRandomValue", (-560, 900), data_type="FLOAT")
    seed2 = math_node("ADD", (-720, 900), gi.outputs["Seed"], 9173.0)   # decorrelate from bubble_u
    L.new(seed2.outputs[0], k_r.inputs["Seed"])
    soft = math_node("MULTIPLY_ADD", (-380, 800))
    L.new(k_r.outputs[1], soft.inputs[0])
    soft.inputs[1].default_value = 0.35
    L.new(nz.outputs["Fac"], soft.inputs[2])
    thr = math_node("MULTIPLY_ADD", (-380, 660), gi.outputs["Clump Amount"], 0.55)
    thr.inputs[2].default_value = 0.30                     # threshold 0.30 .. 0.85
    ok = math_node("GREATER_THAN", (-220, 740), soft.outputs[0], thr.outputs[0])
    st_k = node("GeometryNodeStoreNamedAttribute", (-360, 200), data_type="BOOLEAN", domain="POINT")
    st_k.inputs["Name"].default_value = "bubble_keep"
    L.new(st_u.outputs[0], st_k.inputs["Geometry"])
    L.new(ok.outputs[0], st_k.inputs["Value"])

    # rise with seamless wrap: z' = zmin + ((z - zmin + speed * t + phase) mod height)
    bbox = node("GeometryNodeBoundBox", (-1150, -150))
    L.new(gi.outputs["Geometry"], bbox.inputs["Geometry"])
    sep_min = node("ShaderNodeSeparateXYZ", (-920, -120))
    sep_max = node("ShaderNodeSeparateXYZ", (-920, -260))
    L.new(bbox.outputs["Min"], sep_min.inputs[0])
    L.new(bbox.outputs["Max"], sep_max.inputs[0])
    height = math_node("SUBTRACT", (-700, -200), sep_max.outputs["Z"], sep_min.outputs["Z"])
    pos = node("GeometryNodeInputPosition", (-920, -420))
    sep_p = node("ShaderNodeSeparateXYZ", (-700, -420))
    L.new(pos.outputs[0], sep_p.inputs[0])
    time = node("GeometryNodeInputSceneTime", (-920, -580))
    travel = math_node("MULTIPLY", (-700, -580), time.outputs["Seconds"], gi.outputs["Rise Speed (m/s)"])
    # each bubble rises at 60-140% of the base speed
    idx = node("GeometryNodeInputIndex", (-920, -740))
    rspeed = node("FunctionNodeRandomValue", (-700, -740), data_type="FLOAT")
    rspeed.inputs[2].default_value = 0.6
    rspeed.inputs[3].default_value = 1.4
    L.new(idx.outputs[0], rspeed.inputs["ID"])
    L.new(gi.outputs["Seed"], rspeed.inputs["Seed"])
    travel2 = math_node("MULTIPLY", (-500, -620), travel.outputs[0], rspeed.outputs[1])
    rel = math_node("SUBTRACT", (-500, -420), sep_p.outputs["Z"], sep_min.outputs["Z"])
    moved = math_node("ADD", (-330, -460), rel.outputs[0], travel2.outputs[0])
    wrapped = math_node("FLOORED_MODULO", (-160, -420), moved.outputs[0], height.outputs[0])
    znew = math_node("ADD", (10, -400), wrapped.outputs[0], sep_min.outputs["Z"])
    # sideways wobble as they climb
    wob_a = math_node("MULTIPLY", (-160, -620), moved.outputs[0], 180.0)
    wob_s = math_node("SINE", (10, -620), wob_a.outputs[0])
    wob = math_node("MULTIPLY", (180, -620), wob_s.outputs[0], gi.outputs["Wobble"])
    xnew = math_node("ADD", (350, -560), sep_p.outputs["X"], wob.outputs[0])
    comb = node("ShaderNodeCombineXYZ", (520, -420))
    L.new(xnew.outputs[0], comb.inputs["X"])
    L.new(sep_p.outputs["Y"], comb.inputs["Y"])
    L.new(znew.outputs[0], comb.inputs["Z"])
    setpos = node("GeometryNodeSetPosition", (520, 200))
    L.new(st_k.outputs[0], setpos.inputs["Geometry"])
    L.new(comb.outputs[0], setpos.inputs["Position"])

    # wall clearance: drop bubbles closer to the liquid's surface (= glass inner wall) than the clearance
    prox = node("GeometryNodeProximity", (520, 40), target_element="FACES")
    L.new(gi.outputs["Geometry"], prox.inputs["Target"])
    near = math_node("LESS_THAN", (700, 40), prox.outputs["Distance"], gi.outputs["Wall Clearance"])
    keep = node("GeometryNodeInputNamedAttribute", (700, -120), data_type="BOOLEAN")
    keep.inputs["Name"].default_value = "bubble_keep"
    thin = math_node("SUBTRACT", (860, -120), 1.0, keep.outputs["Attribute"])
    drop = math_node("MAXIMUM", (1000, -60), near.outputs[0], thin.outputs[0])
    dele = node("GeometryNodeDeleteGeometry", (1000, 200), domain="POINT")
    L.new(setpos.outputs[0], dele.inputs["Geometry"])
    L.new(drop.outputs[0], dele.inputs["Selection"])

    # random radius 0.5-2 mm, biased toward small: r = min + (max - min) * u^bias
    rnd = node("GeometryNodeInputNamedAttribute", (-160, 520), data_type="FLOAT")
    rnd.inputs["Name"].default_value = "bubble_u"
    powr = math_node("POWER", (10, 520), rnd.outputs["Attribute"], gi.outputs["Small-Bubble Bias"])
    span = math_node("SUBTRACT", (10, 380), gi.outputs["Max Radius"], gi.outputs["Min Radius"])
    sc = math_node("MULTIPLY_ADD", (180, 480))
    L.new(powr.outputs[0], sc.inputs[0])
    L.new(span.outputs[0], sc.inputs[1])
    L.new(gi.outputs["Min Radius"], sc.inputs[2])

    ico = node("GeometryNodeMeshIcoSphere", (520, 420))
    ico.inputs["Radius"].default_value = 1.0          # unit sphere, scaled per instance to its radius
    ico.inputs["Subdivisions"].default_value = 2
    smooth = node("GeometryNodeSetShadeSmooth", (700, 420))
    L.new(ico.outputs["Mesh"], smooth.inputs["Geometry"])
    inst = node("GeometryNodeInstanceOnPoints", (880, 200))
    L.new(dele.outputs[0], inst.inputs["Points"])
    L.new(smooth.outputs[0], inst.inputs["Instance"])
    L.new(sc.outputs[0], inst.inputs["Scale"])
    setmat = node("GeometryNodeSetMaterial", (1060, 200))
    L.new(inst.outputs[0], setmat.inputs["Geometry"])
    L.new(gi.outputs["Material"], setmat.inputs["Material"])

    # keep (or drop) the original liquid
    sw = node("GeometryNodeSwitch", (1060, -60))
    if hasattr(sw, "input_type"):
        sw.input_type = "GEOMETRY"
    # pick sockets by type: Blender < 4.1 keeps one False/True/Output pair per data type
    sw_in = [s for s in sw.inputs if s.type == "GEOMETRY" and s.enabled]
    sw_out = [s for s in sw.outputs if s.type == "GEOMETRY" and s.enabled][0]
    sw_bool = [s for s in sw.inputs if s.name == "Switch" and s.enabled][0]
    L.new(gi.outputs["Keep Liquid"], sw_bool)
    L.new(gi.outputs["Geometry"], [s for s in sw_in if s.name == "True"][0])
    join = node("GeometryNodeJoinGeometry", (1240, 0))
    L.new(sw_out, join.inputs[0])
    L.new(setmat.outputs[0], join.inputs[0])
    L.new(join.outputs[0], go.inputs["Geometry"])
    return ng


def add_carbonation(obj):
    if obj is None or obj.type != "MESH":
        raise RuntimeError("Select the liquid mesh first (a closed mesh object).")
    if any(abs(s - 1.0) > 1e-4 for s in obj.scale):
        print("Note: %s has scale %s; apply scale so bubble sizes stay in real millimetres." % (obj.name, tuple(obj.scale)))
    # one shared tree for every liquid: rebuilding it here would orphan the modifiers already using it
    ng = bpy.data.node_groups.get(TREE_NAME) or build_tree()
    mod = obj.modifiers.get(MOD_NAME) or obj.modifiers.new(MOD_NAME, "NODES")
    mod.node_group = ng
    # set the material input on the modifier
    for item in ng.interface.items_tree:
        if getattr(item, "in_out", "") == "INPUT" and item.name == "Material":
            mod[item.identifier] = bpy.data.materials.get("MAT_CarbonationBubble") or bubble_material()
    obj.update_tag()
    return mod


def demo_liquid():
    """test scene: a 6 cm x 8 cm liquid column"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.03, depth=0.08, location=(0, 0, 0.04))
    ob = bpy.context.object
    ob.name = "SM_Liquid"
    return ob


if __name__ == "__main__" and not globals().get("CARBONATION_LIB"):
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    target = demo_liquid() if "--test" in argv else bpy.context.active_object
    mod = add_carbonation(target)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = target.evaluated_get(dg)
    n_inst = sum(1 for i in dg.object_instances if i.is_instance and i.parent and i.parent.original == target)
    print("Carbonation added to %s: %d bubble instances" % (target.name, n_inst))
    if "--test" in argv:
        radii = [max(i.matrix_world.to_scale()) for i in dg.object_instances
                 if i.is_instance and i.parent and i.parent.original == target]
        if radii:
            print("radius min %.2f mm  max %.2f mm  mean %.2f mm" % (min(radii) * 1000, max(radii) * 1000,
                                                                      sum(radii) / len(radii) * 1000))
        bpy.context.scene.frame_set(48)
        dg = bpy.context.evaluated_depsgraph_get()
        print("frame 48 instances:", sum(1 for i in dg.object_instances if i.is_instance))
