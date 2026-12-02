"""An original stylised character in Blender, built entirely from code:
messy black hair, pale skin, tired eyes, white long-sleeve shirt, baggy jeans,
barefoot and crouched on a wooden chair with a thumb at his lips.

    python3 character.py [--out renders] [--samples 48] [--size 1080] [--engine cycles|eevee] [--save-blend]
"""
import argparse
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector, Matrix

rnd = random.Random(7)


# ------------------------------------------------------------------ helpers
def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough=0.5, sss=0.0, sheen=0.0, noise=None, metal=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    bs = nt.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*color, 1)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    if sss:
        bs.inputs["Subsurface Weight"].default_value = sss
        bs.inputs["Subsurface Radius"].default_value = (1.0, 0.45, 0.3)
        bs.inputs["Subsurface Scale"].default_value = 0.012
    if sheen:
        bs.inputs["Sheen Weight"].default_value = sheen
    if coat:
        bs.inputs["Coat Weight"].default_value = coat
    if noise:
        # subtle tone variation + fine bump (fabric weave, skin pores, wood)
        scale, c2, bump = noise
        tc = nt.nodes.new("ShaderNodeTexCoord")
        nz = nt.nodes.new("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = scale
        nz.inputs["Detail"].default_value = 6
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.inputs["A"].default_value = (*color, 1)
        mix.inputs["B"].default_value = (*c2, 1)
        nt.links.new(nz.outputs["Fac"], mix.inputs["Factor"])
        nt.links.new(mix.outputs["Result"], bs.inputs["Base Color"])
        b = nt.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = bump
        b.inputs["Distance"].default_value = 0.002
        nz2 = nt.nodes.new("ShaderNodeTexNoise")
        nz2.inputs["Scale"].default_value = scale * 8
        nt.links.new(tc.outputs["Object"], nz2.inputs["Vector"])
        nt.links.new(nz2.outputs["Fac"], b.inputs["Height"])
        nt.links.new(b.outputs[0], bs.inputs["Normal"])
    return m


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def skin_body(name, joints, edges, material, subdiv=2):
    """A smooth tube body from joints (pos, radius) joined by edges, via the Skin modifier."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([p for p, r in joints], edges, [])
    o = link(bpy.data.objects.new(name, me))
    md = o.modifiers.new("skin", "SKIN")
    md.use_smooth_shade = True
    for i, (p, r) in enumerate(joints):
        rx, ry = (r, r) if not isinstance(r, tuple) else r
        o.data.skin_vertices[0].data[i].radius = (rx, ry)
    o.data.skin_vertices[0].data[0].use_root = True
    sd = o.modifiers.new("subd", "SUBSURF")
    sd.levels = subdiv
    sd.render_levels = subdiv
    o.data.materials.append(material)
    return o


def sphere(name, loc, scale, material, seg=48, rot=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1.0)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = link(bpy.data.objects.new(name, me))
    o.location = loc
    o.scale = scale
    o.rotation_euler = rot
    o.data.materials.append(material)
    return o


def box(name, c, s, material, bevel=0.004):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.to_mesh(me)
    bm.free()
    o = link(bpy.data.objects.new(name, me))
    o.location = c
    o.scale = s
    o.data.materials.append(material)
    if bevel:
        md = o.modifiers.new("bev", "BEVEL")
        md.width = bevel
        md.segments = 3
        bpy.context.view_layer.objects.active = o
    return o


# ------------------------------------------------------------------ the character
def build():
    skin = mat("skin", (0.70, 0.55, 0.47), 0.45, sss=0.25, noise=(60, (0.74, 0.58, 0.52), 0.05))
    shirt = mat("shirt", (0.86, 0.86, 0.84), 0.9, sheen=0.5, noise=(30, (0.78, 0.78, 0.77), 0.15))
    jeans = mat("jeans", (0.035, 0.06, 0.13), 0.85, sheen=0.2, noise=(40, (0.07, 0.10, 0.19), 0.35))
    hair = mat("hair", (0.012, 0.012, 0.014), 0.55, coat=0.05)
    white = mat("eye_white", (0.80, 0.80, 0.78), 0.15)
    black = mat("pupil", (0.005, 0.005, 0.005), 0.05)
    shadow = mat("eye_bags", (0.30, 0.19, 0.20), 0.6)
    lip = mat("lip", (0.62, 0.42, 0.40), 0.4, sss=0.2)
    wood = mat("wood", (0.20, 0.10, 0.05), 0.45, noise=(4, (0.12, 0.06, 0.03), 0.1), coat=0.3)

    V = Vector
    # torso + arms (shirt): facing -y, hunched forward, crouched on the chair seat (top at z=0.5)
    pel, sp, ch, nk = V((0, 0.14, 0.64)), V((0, 0.11, 0.80)), V((0, 0.04, 0.98)), V((0, -0.02, 1.08))
    shR, shL = V((-0.165, 0.03, 1.03)), V((0.165, 0.03, 1.03))
    elR, wrR = V((-0.17, -0.24, 0.93)), V((-0.07, -0.25, 1.12))      # right arm: elbow on knee, hand to mouth
    elL, wrL = V((0.21, -0.20, 0.86)), V((0.14, -0.27, 0.72))       # left arm: wrapped round the shin
    joints = [(pel, (0.15, 0.12)), (sp, (0.135, 0.105)), (ch, (0.16, 0.11)), (nk, 0.075),
              (shR, 0.058), ((shR + elR) / 2, 0.048), (elR, 0.043), ((elR + wrR) / 2, 0.04), (wrR, 0.036),
              (shL, 0.058), ((shL + elL) / 2, 0.048), (elL, 0.043), ((elL + wrL) / 2, 0.04), (wrL, 0.036)]
    edges = [(0, 1), (1, 2), (2, 3), (2, 4), (4, 5), (5, 6), (6, 7), (7, 8), (2, 9), (9, 10), (10, 11), (11, 12), (12, 13)]
    skin_body("Shirt", joints, edges, shirt)

    # legs (jeans): knees drawn up to the chest, feet on the seat
    legs = []
    for sx in (-1, 1):
        hip = V((0.095 * sx, 0.13, 0.62))
        knee = V((0.12 * sx, -0.17, 0.93))
        ank = V((0.105 * sx, -0.09, 0.565))
        legs += [hip, (hip + knee) / 2, knee, (knee + ank) / 2, ank]
    jl = [(legs[0], 0.10), (legs[1], 0.085), (legs[2], 0.07), (legs[3], 0.068), (legs[4], 0.072),
          (legs[5], 0.10), (legs[6], 0.085), (legs[7], 0.07), (legs[8], 0.068), (legs[9], 0.072),
          (pel + V((0, 0.01, -0.02)), (0.15, 0.12))]
    skin_body("Jeans", jl, [(10, 0), (0, 1), (1, 2), (2, 3), (3, 4), (10, 5), (5, 6), (6, 7), (7, 8), (8, 9)], jeans)

    # bare feet, hands, neck
    for sx in (-1, 1):
        ank = V((0.105 * sx, -0.09, 0.545))
        skin_body("Foot%d" % sx, [(ank + V((0, 0.02, 0.02)), 0.042), (ank + V((0.005 * sx, -0.06, -0.012)), 0.04),
                                  (ank + V((0.01 * sx, -0.15, -0.02)), (0.042, 0.022))], [(0, 1), (1, 2)], skin)
        for k in range(5):     # toes
            sphere("Toe", ank + V((sx * (0.035 - k * 0.017), -0.175, -0.022)), (0.012, 0.016, 0.011), skin, 16)
    # right hand: loose fist, thumb at the lower lip
    skin_body("HandR", [(wrR, 0.04), (wrR + V((0.02, 0.0, 0.05)), (0.045, 0.028)), (wrR + V((0.03, 0.0, 0.08)), 0.03)],
              [(0, 1), (1, 2)], skin)
    skin_body("ThumbR", [(wrR + V((0.03, -0.01, 0.05)), 0.014), (V((-0.012, -0.21, 1.175)), 0.011)], [(0, 1)], skin)
    # left hand round the shin
    skin_body("HandL", [(wrL, 0.04), (wrL + V((-0.03, -0.02, -0.03)), (0.045, 0.026)), (wrL + V((-0.065, -0.01, -0.04)), 0.028)],
              [(0, 1), (1, 2)], skin)
    skin_body("Neck", [(nk + V((0, 0.0, -0.02)), 0.055), (V((0, -0.06, 1.17)), 0.05)], [(0, 1)], skin)

    # head: tilted slightly forward, big tired eyes
    hc = V((0, -0.085, 1.255))
    head = sphere("Head", hc, (0.098, 0.108, 0.122), skin, 64, rot=(math.radians(-8), 0, 0))
    sphere("Jaw", hc + V((0, -0.035, -0.06)), (0.072, 0.07, 0.06), skin, 48)
    sphere("Nose", hc + V((0, -0.112, -0.012)), (0.012, 0.018, 0.022), skin, 24, rot=(math.radians(20), 0, 0))
    sphere("Ear", hc + V((-0.097, 0.0, -0.005)), (0.014, 0.022, 0.03), skin, 24)
    sphere("Ear", hc + V((0.097, 0.0, -0.005)), (0.014, 0.022, 0.03), skin, 24)
    sphere("Mouth", hc + V((0, -0.103, -0.062)), (0.02, 0.006, 0.004), lip, 24)
    for sx in (-1, 1):
        e = hc + V((0.037 * sx, -0.09, 0.006))
        sphere("Eye", e, (0.023, 0.012, 0.021), white, 32)
        sphere("Pupil", e + V((0.0, -0.0115, 0.0)), (0.0105, 0.004, 0.0105), black, 24)
        sphere("Bag", e + V((0, 0.001, -0.019)), (0.026, 0.009, 0.011), shadow, 24)
        sphere("Lid", e + V((0, 0.003, 0.018)), (0.027, 0.012, 0.007), skin, 24)

    # messy black hair: a cap plus ~170 tapered spikes pointing out and down
    sphere("HairCap", hc + V((0, 0.012, 0.02)), (0.108, 0.118, 0.122), hair, 48)
    bm = bmesh.new()
    n = 0
    while n < 230:
        th = rnd.uniform(0, 2 * math.pi)
        ph = rnd.uniform(0, math.radians(118))
        d = V((math.sin(ph) * math.cos(th), math.sin(ph) * math.sin(th), math.cos(ph)))
        if d.y < -0.55 and d.z < 0.55:     # keep the face clear
            continue
        if d.y < 0 and d.z < 0.3 and abs(d.x) < 0.75:
            continue
        base = hc + V((d.x * 0.10, d.y * 0.11 + 0.01, d.z * 0.12 + 0.02))
        if d.z > 0.55:       # crown: tufts sticking up and out every which way
            out = (d * 1.0 + V((rnd.uniform(-0.6, 0.6), rnd.uniform(-0.5, 0.6), rnd.uniform(-0.5, 0.1)))).normalized()
        else:
            out = (d * 0.7 + V((rnd.uniform(-0.35, 0.35), rnd.uniform(-0.25, 0.3), -0.8))).normalized()
        if d.y < -0.2:       # fringe falls over the forehead, stopping above the eyes
            out = (out + V((0, -0.15, -0.9))).normalized()
        ln = rnd.uniform(0.07, 0.13) * (1.3 if d.z < 0.35 else 1.0) * (0.6 if d.y < -0.2 else 1.0)
        r0 = rnd.uniform(0.022, 0.034)
        base = base - d * 0.012
        M = Matrix.Translation(base + out * ln / 2) @ out.to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=7, radius1=r0, radius2=0.002, depth=ln, matrix=M)
        n += 1
    me = bpy.data.meshes.new("HairSpikes")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = link(bpy.data.objects.new("HairSpikes", me))
    o.data.materials.append(hair)
    sd = o.modifiers.new("subd", "SUBSURF")
    sd.levels = sd.render_levels = 1

    # wooden chair
    box("Seat", (0, 0.0, 0.48), (0.48, 0.46, 0.04), wood)
    for x in (-0.21, 0.21):
        for y in (-0.19, 0.19):
            box("Leg", (x, y, 0.23), (0.04, 0.04, 0.46), wood)
    for x in (-0.21, 0.21):
        box("Post", (x, 0.21, 0.78), (0.035, 0.035, 0.58), wood)
    box("Back", (0, 0.21, 0.95), (0.44, 0.03, 0.14), wood)
    box("Rail", (0, 0.21, 0.72), (0.44, 0.025, 0.04), wood)


def stage(engine, size, samples):
    sc = bpy.context.scene
    floor_m = mat("floor", (0.30, 0.25, 0.21), 0.5, noise=(3, (0.22, 0.18, 0.15), 0.05))
    wall_m = mat("wall", (0.16, 0.17, 0.19), 0.9)
    box("Floor", (0, 0.3, -0.01), (8, 8, 0.02), floor_m, 0)
    box("Wall", (0, 1.4, 1.5), (8, 0.05, 3.0), wall_m, 0)

    def area(name, loc, target, power, size_, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = power
        ld.size = size_
        ld.color = color
        o = link(bpy.data.objects.new(name, ld))
        o.location = loc
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        return o

    area("Key", (-1.4, -1.6, 2.0), (0, 0, 0.9), 110, 1.2, (1.0, 0.95, 0.88))
    area("Fill", (1.8, -1.2, 1.2), (0, 0, 0.9), 22, 2.0, (0.85, 0.9, 1.0))
    area("Rim", (0.9, 1.1, 2.2), (0, -0.1, 1.1), 120, 0.8, (0.9, 0.95, 1.0))
    w = bpy.data.worlds.new("World")
    w.color = (0.03, 0.03, 0.035)
    sc.world = w

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 55
    cam_d.dof.use_dof = True
    cam_d.dof.aperture_fstop = 2.8
    cam = link(bpy.data.objects.new("Cam", cam_d))
    cam.location = (-0.95, -2.35, 1.12)
    tgt = Vector((0.0, -0.05, 0.86))
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam_d.dof.focus_distance = (tgt + Vector((0, -0.1, 0.25)) - cam.location).length
    sc.camera = cam

    sc.render.resolution_x = int(size * 0.8)
    sc.render.resolution_y = size
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = -0.3
    if engine == "eevee":
        sc.render.engine = "BLENDER_EEVEE"
        sc.eevee.taa_render_samples = samples
        try:
            sc.eevee.use_raytracing = True
            sc.eevee.use_shadows = True
        except Exception:
            pass
    else:
        sc.render.engine = "CYCLES"
        sc.cycles.samples = samples
        sc.cycles.use_denoising = True


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="renders")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--size", type=int, default=1080)
    ap.add_argument("--engine", default="cycles", choices=["cycles", "eevee"])
    ap.add_argument("--save-blend", action="store_true")
    a = ap.parse_args(argv)
    clear()
    build()
    stage(a.engine, a.size, a.samples)
    os.makedirs(a.out, exist_ok=True)
    fp = os.path.abspath(os.path.join(a.out, "character_%s.png" % a.engine))
    bpy.context.scene.render.filepath = fp
    bpy.ops.render.render(write_still=True)
    print("wrote", fp)
    if a.save_blend:
        bp = os.path.abspath(os.path.join(a.out, "character.blend"))
        bpy.ops.wm.save_as_mainfile(filepath=bp)
        print("saved", bp)


if __name__ == "__main__":
    main()
