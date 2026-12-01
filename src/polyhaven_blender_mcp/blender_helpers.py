"""Blender-side helpers. Runs INSIDE Blender (needs bpy).

Used by the MCP server (via code sent to the bridge add-on) and by scenes/kavini_villa.py,
so there is one implementation of "build a PBR material / set an HDRI / import a model".
"""
import bpy
import math


def make_pbr_material(name, maps, tile_m=2.0, tint=None, tint_strength=1.0,
                      rough_mult=1.0, bump_strength=0.0, normal_strength=1.0, metallic=0.0):
    """Principled material from downloaded maps ({'color','rough','normal','disp','ao'}).

    Uses Object-space box projection scaled in metres (tile_m = real-world size of one tile),
    so textures don't stretch on the scaled cubes / planes without UVs used in the villa scene.
    """
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    s = 1.0 / max(tile_m, 1e-4)
    mapping.inputs["Scale"].default_value = (s, s, s)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])

    def image(path, srgb):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(path, check_existing=True)
        n.image.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
        n.projection = "BOX"
        n.projection_blend = 0.15
        nt.links.new(mapping.outputs["Vector"], n.inputs["Vector"])
        return n

    color = image(maps["color"], True).outputs["Color"]
    if "ao" in maps:
        ao = image(maps["ao"], False).outputs["Color"]
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(color, mix.inputs["A"])
        nt.links.new(ao, mix.inputs["B"])
        color = mix.outputs["Result"]
    if tint:
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
        mix.inputs["Factor"].default_value = tint_strength
        nt.links.new(color, mix.inputs["A"])
        mix.inputs["B"].default_value = (*tint[:3], 1.0)
        color = mix.outputs["Result"]
    nt.links.new(color, bsdf.inputs["Base Color"])

    if "rough" in maps:
        rough = image(maps["rough"], False).outputs["Color"]
        if rough_mult != 1.0:
            m = nt.nodes.new("ShaderNodeMath")
            m.operation = "MULTIPLY"
            m.use_clamp = True
            m.inputs[1].default_value = rough_mult
            nt.links.new(rough, m.inputs[0])
            rough = m.outputs["Value"]
        nt.links.new(rough, bsdf.inputs["Roughness"])

    normal_socket = None
    if "normal" in maps:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(image(maps["normal"], False).outputs["Color"], nm.inputs["Color"])
        normal_socket = nm.outputs["Normal"]
    if "disp" in maps and bump_strength > 0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        nt.links.new(image(maps["disp"], False).outputs["Color"], bump.inputs["Height"])
        if normal_socket:
            nt.links.new(normal_socket, bump.inputs["Normal"])
        normal_socket = bump.outputs["Normal"]
    if normal_socket:
        nt.links.new(normal_socket, bsdf.inputs["Normal"])
    return mat


def set_hdri(path, strength=1.0, rotation_z_deg=0.0):
    """Use an HDRI as the world lighting + background."""
    world = bpy.context.scene.world or bpy.data.worlds.new("Poly Haven HDRI")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(path, check_existing=True)
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Rotation"].default_value[2] = math.radians(rotation_z_deg)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(coord.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return world


def import_gltf(path, location=(0, 0, 0), rotation_z_deg=0.0, scale=1.0, name=None):
    """Import a glTF and group everything under one empty (move/scale that to place it)."""
    bpy.ops.object.select_all(action="DESELECT")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new(name or "PolyHaven_model", None)
    bpy.context.collection.objects.link(root)
    for o in new:
        if o.parent is None or o.parent not in new:
            o.parent = root
    root.location = location
    root.rotation_euler[2] = math.radians(rotation_z_deg)
    root.scale = (scale, scale, scale)
    return root


def apply_material(material, object_names):
    """Replace all material slots on the named objects with `material`."""
    for n in object_names:
        o = bpy.data.objects.get(n)
        if o is None or o.type != "MESH":
            continue
        o.data.materials.clear()
        o.data.materials.append(material)
