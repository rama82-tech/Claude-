"""Procedural worn-paint "smart material" for Cycles: split two-tone base + three smart masks.

    blender -b file.blend -P smart_worn_material.py            (applies to the active / selected mesh)
    or:  exec(...)  then  build_worn_material(name, top, bottom, split_z, decal_image=None)

Cycles is required: the Pointiness, Bevel and Ambient Occlusion nodes only work properly there.

1  Split base      MixRGB(bottom, top) driven by Gradient -> Color Ramp (Constant), Texture Coordinate + Mapping
                   rotated Y 90 deg so the gradient runs up the object's Z axis; the white stop sits at the split.
2  Smart masks     A curvature  Geometry.Pointiness -> Color Ramp (tight) -> Gamma -> x Noise
                   B edges      dot(Bevel normal, Geometry normal) -> Map Range inverted (1 -> 0);
                                high-detail Noise -> Map Range -> Bevel Radius (organic, uneven wear)
                   C crevices   Noise -> AO Color, AO -> Color Ramp flipped (white left, black right), stops close
3  Combine         per branch: AO dirt (darker brownish tint), then curvature highlight (lighter tint);
                   branches -> split MixRGB -> (optional printed decal) -> edge mask -> bare metal gray
4  Surface         Metallic = edge mask; Roughness = mix(AO ramp mid/light gray, dark for bare edges) +
                   0.25 noise; Bump from the AO ramp, strength 0.25
"""
import bpy

ROT_Y_90 = 1.5707963267948966


def _n(nt, kind, x, y, **props):
    n = nt.nodes.new(kind)
    n.location = (x, y)
    for k, v in props.items():
        setattr(n, k, v)
    return n


def _mix(nt, x, y, fac=None, a=None, b=None, blend="MIX"):
    """MixRGB (Blender 4.x: ShaderNodeMix in RGBA mode). a = top slot, b = bottom slot."""
    m = _n(nt, "ShaderNodeMix", x, y)
    m.data_type = "RGBA"
    m.blend_type = blend
    L = nt.links
    for sock, v in ((0, fac), (6, a), (7, b)):
        if v is None:
            continue
        if isinstance(v, (tuple, list)):
            m.inputs[sock].default_value = tuple(v) + ((1.0,) if len(v) == 3 else ())
        elif isinstance(v, (int, float)):
            m.inputs[sock].default_value = v
        else:
            L.new(v, m.inputs[sock])
    return m


def _ramp(nt, x, y, stops, interp="LINEAR"):
    r = _n(nt, "ShaderNodeValToRGB", x, y)
    r.color_ramp.interpolation = interp
    els = r.color_ramp.elements
    for i, (pos, col) in enumerate(stops):
        e = els[i] if i < len(els) else els.new(pos)
        e.position = pos
        e.color = tuple(col) + ((1.0,) if len(col) == 3 else ())
    return r


def _noise(nt, x, y, scale, detail, w):
    n = _n(nt, "ShaderNodeTexNoise", x, y)
    n.noise_dimensions = "4D"            # the W input reseeds each mask
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["W"].default_value = w
    return n


def _tint(rgb, k):
    return tuple(min(1.0, c * k) for c in rgb)


def build_worn_material(name, top=(0.95, 0.55, 0.12), bottom=(0.32, 0.38, 0.46), split_z=0.5,
                        dirt=(0.16, 0.10, 0.05), bare_metal=(0.30, 0.30, 0.31), edge_width=0.004,
                        decal_image=None, decal_threshold=0.12, seed=0.0, curv_stops=(0.48, 0.56), edge_from=0.985,
                        paint_rough=(0.45, 0.78)):
    """split_z is in the object's own Z units (object coordinates)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    L = nt.links
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.location = (2600, 0)
    nt.nodes["Material Output"].location = (2900, 0)

    # ---------------------------------------------------------------- 1. split base colour
    tc = _n(nt, "ShaderNodeTexCoord", -1600, 600)
    mp = _n(nt, "ShaderNodeMapping", -1400, 600, vector_type="POINT")
    mp.inputs["Rotation"].default_value = (0.0, ROT_Y_90, 0.0)    # gradient (along X) now runs along Z
    L.new(tc.outputs["Object"], mp.inputs["Vector"])
    grad = _n(nt, "ShaderNodeTexGradient", -1200, 600, gradient_type="LINEAR")
    L.new(mp.outputs["Vector"], grad.inputs["Vector"])
    split = _ramp(nt, -1000, 600, [(0.0, (0, 0, 0)), (split_z, (1, 1, 1))], interp="CONSTANT")
    L.new(grad.outputs["Fac"], split.inputs["Fac"])

    # ---------------------------------------------------------------- 2A. curvature (surface highlights)
    geo = _n(nt, "ShaderNodeNewGeometry", -1600, 100)
    curv_r = _ramp(nt, -1400, 100, [(curv_stops[0], (0, 0, 0)), (curv_stops[1], (1, 1, 1))])        # tight stops: contrast
    L.new(geo.outputs["Pointiness"], curv_r.inputs["Fac"])
    gam = _n(nt, "ShaderNodeGamma", -1150, 100)
    gam.inputs["Gamma"].default_value = 1.6
    L.new(curv_r.outputs["Color"], gam.inputs["Color"])
    cn = _noise(nt, -1150, -60, 18.0, 6.0, seed)
    curv = _n(nt, "ShaderNodeMath", -950, 60, operation="MULTIPLY")
    L.new(gam.outputs["Color"], curv.inputs[0])
    L.new(cn.outputs["Fac"], curv.inputs[1])

    # ---------------------------------------------------------------- 2B. edge mask (worn metal edges)
    en = _noise(nt, -1600, -300, 60.0, 15.0, seed + 3.1)          # high detail: ragged, organic wear
    en_mr = _n(nt, "ShaderNodeMapRange", -1400, -300)
    en_mr.inputs["From Min"].default_value = 0.35
    en_mr.inputs["From Max"].default_value = 0.70
    en_mr.inputs["To Min"].default_value = 0.0
    en_mr.inputs["To Max"].default_value = edge_width
    L.new(en.outputs["Fac"], en_mr.inputs["Value"])
    bev = _n(nt, "ShaderNodeBevel", -1200, -300)
    bev.samples = 8
    L.new(en_mr.outputs["Result"], bev.inputs["Radius"])
    dot = _n(nt, "ShaderNodeVectorMath", -1000, -300, operation="DOT_PRODUCT")
    L.new(bev.outputs["Normal"], dot.inputs[0])
    L.new(geo.outputs["Normal"], dot.inputs[1])
    edge = _n(nt, "ShaderNodeMapRange", -800, -300)                # inverted: sharp angles -> 1
    edge.inputs["From Min"].default_value = edge_from
    edge.inputs["From Max"].default_value = 1.0
    edge.inputs["To Min"].default_value = 1.0
    edge.inputs["To Max"].default_value = 0.0
    L.new(dot.outputs["Value"], edge.inputs["Value"])

    # ---------------------------------------------------------------- 2C. ambient-occlusion mask (crevice dirt)
    an = _noise(nt, -1600, -650, 25.0, 8.0, seed + 7.7)
    ao = _n(nt, "ShaderNodeAmbientOcclusion", -1400, -650)
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.01
    L.new(an.outputs["Color"], ao.inputs["Color"])
    ao_r = _ramp(nt, -1200, -650, [(0.30, (1, 1, 1)), (0.42, (0, 0, 0))])          # flipped, close stops
    L.new(ao.outputs["Color"], ao_r.inputs["Fac"])
    aom = ao_r.outputs["Color"]

    # ---------------------------------------------------------------- 3. combine masks into the base colour
    def branch(rgb, x, y):
        d = _mix(nt, x, y, aom, rgb, _tint(dirt, 1.0))                          # crevice dirt
        h = _mix(nt, x + 200, y, curv.outputs[0], d.outputs[2], _tint(rgb, 1.35))   # surface highlights
        return h

    top_b = branch(top, -500, 400)
    bot_b = branch(bottom, -500, 150)
    base = _mix(nt, 0, 300, split.outputs["Color"], bot_b.outputs[2], top_b.outputs[2])
    col = base.outputs[2]
    if decal_image is not None:
        # printed graphics (logo/type) on top of the paint, under the wear: shown where the artwork differs
        # from the flat split colour
        tex = _n(nt, "ShaderNodeTexImage", -400, 900)
        tex.image = decal_image
        uv = _n(nt, "ShaderNodeUVMap", -600, 900)
        L.new(uv.outputs["UV"], tex.inputs["Vector"])
        flat = _mix(nt, -200, 700, split.outputs["Color"], bottom, top)
        dist = _n(nt, "ShaderNodeVectorMath", 0, 800, operation="DISTANCE")
        L.new(tex.outputs["Color"], dist.inputs[0])
        L.new(flat.outputs[2], dist.inputs[1])
        dm = _n(nt, "ShaderNodeMapRange", 200, 800)
        dm.inputs["From Min"].default_value = decal_threshold
        dm.inputs["From Max"].default_value = decal_threshold * 1.6
        L.new(dist.outputs["Value"], dm.inputs["Value"])
        dec = _mix(nt, 400, 400, dm.outputs["Result"], col, tex.outputs["Color"])
        col = dec.outputs[2]
    final = _mix(nt, 700, 300, edge.outputs["Result"], col, bare_metal)                # exposed metal edges
    L.new(final.outputs[2], bsdf.inputs["Base Color"])

    # ---------------------------------------------------------------- 4. metallic, roughness, bump
    L.new(edge.outputs["Result"], bsdf.inputs["Metallic"])                             # only scraped edges
    e_r = _ramp(nt, 900, -200, [(0.0, (0, 0, 0)), (0.25, (1, 1, 1))])                  # white slid left
    L.new(edge.outputs["Result"], e_r.inputs["Fac"])
    ao_rough = _ramp(nt, 900, -450, [(0.0, (paint_rough[0],) * 3), (1.0, (paint_rough[1],) * 3)])
    L.new(aom, ao_rough.inputs["Fac"])
    rmix = _mix(nt, 1200, -300, e_r.outputs["Color"], ao_rough.outputs["Color"], (0.08, 0.08, 0.08))
    rn = _noise(nt, 1200, -550, 120.0, 2.0, seed + 11.0)
    rfin = _mix(nt, 1450, -350, 0.25, rmix.outputs[2], rn.outputs["Color"])            # micro variation
    L.new(rfin.outputs[2], bsdf.inputs["Roughness"])
    bump = _n(nt, "ShaderNodeBump", 1450, -650)
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.0005
    L.new(aom, bump.inputs["Height"])
    L.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return m


if __name__ == "__main__" and not globals().get("SMART_WORN_LIB"):
    ob = bpy.context.active_object
    if ob is None or ob.type != "MESH":
        raise SystemExit("Select a mesh object first.")
    zs = [v.co.z for v in ob.data.vertices]
    mat = build_worn_material("MAT_SmartWorn", split_z=(min(zs) + max(zs)) / 2)
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    bpy.context.scene.render.engine = "CYCLES"
    print("applied", mat.name, "to", ob.name)
