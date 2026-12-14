"""
Waste-material rockets - Class 9 space + maths model, for Blender 4.x.

Builds the same two rockets as the Fusion 360 script, at real size:
  Rocket A: Falcon-style display model (paper rolls, 9 engines, 4 legs, grid fins)
  Rocket B: flying waste rocket - cardboard body tube, rolled-paper nose cone,
            corrugated-cardboard fins, grocery-bag octagon parachute, on a
            stomp launcher made from a 2 L bottle.

Run inside Blender: Scripting tab -> Open this file -> Run Script.
Or from a terminal (also renders and exports):
  blender --background --python waste_rockets.py -- --render out.png --glb out.glb --blend out.blend
Add --camera close for a close-up of Rocket B, --samples 128 for a cleaner render.

All sizes below are in cm (the script converts to metres, Blender's unit).
"""

import bpy
import bmesh
import json
import math
import os
import sys
import tempfile
import urllib.request
from mathutils import Matrix, Vector

# --------------------------- Poly Haven (CC0) -----------------------------
# Textures and lighting are downloaded once from polyhaven.com and cached.
# Set USE_POLYHAVEN = False to work offline with plain colours.
USE_POLYHAVEN = True
TEX_RES = '1k'                       # '1k', '2k' or '4k'
HDRI, HDRI_RES = 'brown_photostudio_02', '2k'

# ------------------------------- layout ----------------------------------
ROCKET_A_X, ROCKET_B_X = -22.0, 2.0
PAD_L, PAD_W, PAD_T, PAD_X = 84.0, 32.0, 1.0, 7.0

# ------------------ Rocket A: Falcon-style display (cm) ------------------
R_BODY, H_STAGE1, H_INTER, H_STAGE2 = 2.0, 42.0, 3.0, 11.0
R_FAIR, H_FAIR, H_CONE = 2.8, 7.0, 9.6
ENGINE_R, ENGINE_H, ENGINE_RING = 0.5, 1.0, 1.4
LEG_DROP, LEG_OUT, LEG_W, LEG_T = 8.0, 6.0, 1.0, 0.2
GRID, GRID_T, GRID_Z = 1.0, 0.15, 38.0

# --------------------- Rocket B: flying waste rocket ---------------------
TUBE_R, TUBE_WALL, TUBE_L = 2.0, 0.15, 40.0
NOSE_H, SHOULDER = 8.0, 2.0
FIN_COUNT, FIN_ROOT, FIN_TIP, FIN_SPAN, FIN_T = 4, 8.0, 4.0, 5.0, 0.4
CHUTE, CHUTE_DOME, CHUTE_DROP, LINE_R = 30.0, 5.0, 25.0, 0.04
PIPE_R, PIPE_TOP, LAUNCH_Z = 1.67, 30.0, 12.0
BOTTLE_R, BOTTLE_L, HOSE_R = 5.25, 24.0, 1.0

CM = 0.01   # 1 cm in metres


def v(x, y, z):
    return Vector((x * CM, y * CM, z * CM))


# ------------------------------ materials --------------------------------
_mats = {}


def material(name, rgb, rough=0.7, metal=0.0, transmission=0.0, ior=1.45):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*[(c / 255) ** 2.2 for c in rgb], 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Transmission Weight'].default_value = transmission
    b.inputs['IOR'].default_value = ior
    m.diffuse_color = (*[(c / 255) ** 2.2 for c in rgb], 1)
    _mats[name] = m
    return m


def mats():
    m = dict(
        white=material('Painted paper roll', (238, 238, 232), 0.55),
        black=material('Black paper band', (28, 28, 30), 0.6),
        cap=material('Bottle cap plastic', (80, 84, 90), 0.35),
        stick=material('Ice-cream stick wood', (214, 178, 120), 0.75),
        mesh=material('Fruit-net mesh', (232, 120, 40), 0.6),
        kraft=material('Cardboard tube', (168, 124, 80), 0.8),
        paper=material('Rolled paper', (236, 232, 220), 0.7),
        corr=material('Corrugated cardboard', (190, 150, 105), 0.85),
        bag=material('Grocery bag plastic', (200, 30, 28), 0.45),
        string=material('String', (250, 250, 250), 0.8),
        pipe=material('Pipe', (205, 208, 210), 0.4),
        hose=material('Hose', (60, 64, 70), 0.5),
        bottle=material('Bottle plastic', (205, 232, 245), 0.12, transmission=1.0, ior=1.03),
        board=material('Cardboard base', (176, 140, 98), 0.85),
        table=material('Table', (226, 230, 232), 0.5),
        floor=material('Studio floor', (150, 152, 156), 0.9),
    )
    if USE_POLYHAVEN:
        realistic(m)
    return m


# ---------------------- Poly Haven textures (CC0) ------------------------
def cache_dir():
    try:
        base = os.path.dirname(os.path.abspath(__file__))
    except NameError:
        base = ''
    if not base or not os.path.isdir(base) or not os.access(base, os.W_OK):
        base = tempfile.gettempdir()
    path = os.path.join(base, 'polyhaven_cache')
    os.makedirs(path, exist_ok=True)
    return path


def download(url):
    path = os.path.join(cache_dir(), os.path.basename(url))
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={'User-Agent': 'WasteRocketsBlenderScript/1.0'})
        with urllib.request.urlopen(req, timeout=120) as r, open(path + '.part', 'wb') as f:
            f.write(r.read())
        os.replace(path + '.part', path)
    return path


def polyhaven_files(asset):
    with urllib.request.urlopen(urllib.request.Request(
            'https://api.polyhaven.com/files/' + asset,
            headers={'User-Agent': 'WasteRocketsBlenderScript/1.0'}), timeout=60) as r:
        return json.loads(r.read())


def texture_maps(asset):
    names = {k: '%s_%s_%s.jpg' % (asset, k, TEX_RES) for k in ('diff', 'rough', 'nor_gl')}
    cached = {k: os.path.join(cache_dir(), n) for k, n in names.items()}
    if all(os.path.exists(p) for p in cached.values()):
        return cached
    info = polyhaven_files(asset)
    keys = {'diff': 'Diffuse', 'rough': 'Rough', 'nor_gl': 'nor_gl'}
    return {k: download(info[keys[k]][TEX_RES]['jpg']['url']) for k in names}


def scanned(mat, asset, tile_cm, tint=None, bump=1.0, rough_add=0.0, detail=1.0):
    """Put a Poly Haven texture on a material, box-projected so no UVs are needed."""
    try:
        maps = texture_maps(asset)
    except Exception as e:                       # offline: keep the plain colour
        print('Poly Haven texture %s not available (%s); plain colour kept' % (asset, e))
        return
    nt, N, L = mat.node_tree, mat.node_tree.nodes, mat.node_tree.links
    bsdf = N['Principled BSDF']
    coord, mapping = N.new('ShaderNodeTexCoord'), N.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (1 / (tile_cm * CM),) * 3
    L.new(coord.outputs['Object'], mapping.inputs['Vector'])

    def image(path, colour):
        n = N.new('ShaderNodeTexImage')
        n.image = bpy.data.images.load(path, check_existing=True)
        n.image.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
        n.projection, n.projection_blend = 'BOX', 0.35
        L.new(mapping.outputs['Vector'], n.inputs['Vector'])
        return n

    diff = image(maps['diff'], True)
    if detail < 1.0:                             # keep only some of the scan's colour variation
        soften = N.new('ShaderNodeMix')
        soften.data_type = 'RGBA'
        soften.inputs['Factor'].default_value = detail
        soften.inputs['A'].default_value = (0.8, 0.8, 0.8, 1)
        L.new(diff.outputs['Color'], soften.inputs['B'])
        diff = soften
    if tint:
        mix = N.new('ShaderNodeMix')
        mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs['B'].default_value = (*[(c / 255) ** 2.2 for c in tint], 1)
        L.new(diff.outputs[0], mix.inputs['A'])
        L.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
    else:
        L.new(diff.outputs[0], bsdf.inputs['Base Color'])
    rough = image(maps['rough'], False)
    add = N.new('ShaderNodeMath')
    add.operation, add.use_clamp = 'ADD', True
    add.inputs[1].default_value = rough_add
    L.new(rough.outputs['Color'], add.inputs[0])
    L.new(add.outputs['Value'], bsdf.inputs['Roughness'])
    nmap = N.new('ShaderNodeNormalMap')
    nmap.inputs['Strength'].default_value = bump
    L.new(image(maps['nor_gl'], False).outputs['Color'], nmap.inputs['Color'])
    L.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])


def crinkle(mat, scale, strength):
    """Procedural creases, for the plastic bag and bottle."""
    N, L = mat.node_tree.nodes, mat.node_tree.links
    noise, bump = N.new('ShaderNodeTexNoise'), N.new('ShaderNodeBump')
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 6
    bump.inputs['Strength'].default_value = strength
    L.new(noise.outputs['Fac'], bump.inputs['Height'])
    L.new(bump.outputs['Normal'], N['Principled BSDF'].inputs['Normal'])


def realistic(m):
    # Poly Haven has no cardboard or paper scans, so fibrous plaster is used
    # for the paper/cardboard surface detail and coloured to match.
    scanned(m['table'], 'wood_table_worn', 120)
    scanned(m['stick'], 'ash_veneer', 25)
    scanned(m['white'], 'painted_plaster_wall', 30, tint=(255, 255, 252), bump=0.3, detail=0.25)
    scanned(m['paper'], 'white_rough_plaster', 20, tint=(255, 252, 240), bump=0.2, detail=0.2)
    scanned(m['kraft'], 'white_rough_plaster', 12, tint=(205, 150, 98), bump=0.35, detail=0.3)
    scanned(m['board'], 'white_rough_plaster', 25, tint=(214, 170, 120), bump=0.45, detail=0.3)
    scanned(m['corr'], 'white_rough_plaster', 10, tint=(222, 178, 128), bump=0.5, detail=0.3)
    crinkle(m['bag'], 7, 0.06)
    crinkle(m['bottle'], 6, 0.05)


# ------------------------------ geometry ---------------------------------
def collection(name):
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def finish(name, bm, mat, coll, smooth_sides=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth_sides:
        for p in me.polygons:
            p.use_smooth = abs(p.normal.z) < 0.5
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    me.materials.append(mat)
    return ob


def axis_matrix(p1, p2):
    """Matrix that maps local Z (centred at origin) onto the segment p1 -> p2."""
    d = p2 - p1
    rot = d.normalized().to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return Matrix.Translation((p1 + p2) / 2) @ rot, d.length


def frustum(name, r1, p1, r2, p2, mat, coll, segs=64, caps=True):
    """Cylinder or cone from point p1 (radius r1) to point p2 (radius r2), cm."""
    a, b = v(*p1), v(*p2)
    M, length = axis_matrix(a, b)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=segs,
                          radius1=r1 * CM, radius2=r2 * CM, depth=length)
    for p in bm.faces:
        p.smooth = abs(p.normal.z) < 0.5
    bm.transform(M)
    return finish(name, bm, mat, coll)


def bevel(ob, width_cm):
    b = ob.modifiers.new('Rounded edges', 'BEVEL')
    b.width, b.segments, b.limit_method = width_cm * CM, 2, 'ANGLE'
    return ob


def box(name, centre, ldir, wdir, l, w, h, mat, coll):
    ld, wd = Vector(ldir).normalized(), Vector(wdir).normalized()
    hd = ld.cross(wd)
    M = Matrix((ld, wd, hd)).transposed().to_4x4()
    M.translation = v(*centre)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.transform(M @ Matrix.Diagonal((l * CM, w * CM, h * CM, 1)))
    return bevel(finish(name, bm, mat, coll), min(l, w, h) * 0.25)


def prism(name, profile, thickness, angle, dx, z0, mat, coll):
    """Flat part from a (radius, height) outline, standing out from the rocket axis."""
    bm = bmesh.new()
    t = thickness * CM / 2
    front = [bm.verts.new((r * CM, -t, z * CM)) for r, z in profile]
    back = [bm.verts.new((r * CM, t, z * CM)) for r, z in profile]
    bm.faces.new(front[::-1])
    bm.faces.new(back)
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bm.normal_update()
    bm.transform(Matrix.Translation(v(dx, 0, z0)) @ Matrix.Rotation(angle, 4, 'Z'))
    return bevel(finish(name, bm, mat, coll), thickness * 0.3)


# ------------------------------- rockets ---------------------------------
def build_falcon(M, coll, dx):
    z_body, f = ENGINE_H, frustum
    z_inter = z_body + H_STAGE1
    z_stage2 = z_inter + H_INTER
    z_fair = z_stage2 + H_STAGE2
    z_cone = z_fair + H_FAIR
    f('A First stage', R_BODY, (dx, 0, z_body), R_BODY, (dx, 0, z_inter), M['white'], coll)
    f('A Interstage band', R_BODY + 0.02, (dx, 0, z_inter), R_BODY + 0.02, (dx, 0, z_stage2), M['black'], coll)
    f('A Second stage', R_BODY, (dx, 0, z_stage2), R_BODY, (dx, 0, z_fair), M['white'], coll)
    f('A Fairing', R_FAIR, (dx, 0, z_fair), R_FAIR, (dx, 0, z_cone), M['white'], coll)
    f('A Nose cone', R_FAIR, (dx, 0, z_cone), 0.0, (dx, 0, z_cone + H_CONE), M['white'], coll)
    f('A Engine 1', ENGINE_R, (dx, 0, 0), ENGINE_R, (dx, 0, ENGINE_H), M['cap'], coll, 24)
    for k in range(8):
        a = math.radians(45 * k)
        x, y = dx + ENGINE_RING * math.cos(a), ENGINE_RING * math.sin(a)
        f('A Engine %d' % (k + 2), ENGINE_R, (x, y, 0), ENGINE_R, (x, y, ENGINE_H), M['cap'], coll, 24)
    leg_len = math.hypot(LEG_OUT, LEG_DROP)
    for k in range(4):
        a = math.radians(90 * k)
        c, s = math.cos(a), math.sin(a)
        mid = R_BODY + LEG_OUT / 2
        box('A Leg %d' % (k + 1), (dx + mid * c, mid * s, LEG_DROP / 2),
            (c * LEG_OUT, s * LEG_OUT, -LEG_DROP), (-s, c, 0), leg_len, LEG_W, LEG_T, M['stick'], coll)
    for k in range(4):
        a = math.radians(45 + 90 * k)
        c, s = math.cos(a), math.sin(a)
        rr = R_BODY + GRID / 2
        box('A Grid fin %d' % (k + 1), (dx + rr * c, rr * s, GRID_Z), (c, s, 0), (0, 0, 1),
            GRID, GRID, GRID_T, M['mesh'], coll)


def build_flyer(M, coll, launch_coll, dx):
    z0 = LAUNCH_Z
    top = z0 + TUBE_L
    inner = TUBE_R - TUBE_WALL

    tube = frustum('B Body tube (cardboard)', TUBE_R, (dx, 0, z0), TUBE_R, (dx, 0, top), M['kraft'], coll,
                   caps=False)
    sol = tube.modifiers.new('Wall', 'SOLIDIFY')
    sol.thickness, sol.offset, sol.use_even_offset = TUBE_WALL * CM, -1.0, True

    frustum('B Nose cone (rolled paper)', TUBE_R, (dx, 0, top), 0.0, (dx, 0, top + NOSE_H), M['paper'], coll)
    frustum('B Nose shoulder', inner, (dx, 0, top - SHOULDER), inner, (dx, 0, top), M['paper'], coll)

    profile = [(TUBE_R, 0), (TUBE_R + FIN_SPAN, 0), (TUBE_R + FIN_SPAN, FIN_TIP), (TUBE_R, FIN_ROOT)]
    for k in range(FIN_COUNT):
        prism('B Fin %d (corrugated cardboard)' % (k + 1), profile, FIN_T,
              math.radians(45 + 360.0 * k / FIN_COUNT), dx, z0, M['corr'], coll)

    # parachute: octagon from a grocery bag, slightly domed, with 8 strings
    zc = top + NOSE_H + CHUTE_DROP
    corner = (CHUTE / 2) / math.cos(math.radians(22.5))
    bm = bmesh.new()
    rings, steps = 10, 6                          # octagon outline, smooth dome: z = dome x (1 - t^2)
    centre = bm.verts.new(v(dx, 0, zc + CHUTE_DOME))
    grid = []
    for i in range(1, rings + 1):
        t = i / rings
        ring = []
        for k in range(8):
            a0, a1 = math.radians(22.5 + 45 * k), math.radians(22.5 + 45 * (k + 1))
            for j in range(steps):
                f = j / steps
                x = (1 - f) * math.cos(a0) + f * math.cos(a1)
                y = (1 - f) * math.sin(a0) + f * math.sin(a1)
                ring.append(bm.verts.new(v(dx + corner * t * x, corner * t * y, zc + CHUTE_DOME * (1 - t * t))))
        grid.append(ring)
    n = 8 * steps
    for k in range(n):
        bm.faces.new((centre, grid[0][k], grid[0][(k + 1) % n]))
    for i in range(rings - 1):
        for k in range(n):
            bm.faces.new((grid[i][k], grid[i + 1][k], grid[i + 1][(k + 1) % n], grid[i][(k + 1) % n]))
    for f in bm.faces:
        f.smooth = True
    canopy = finish('B Parachute (grocery bag octagon)', bm, M['bag'], coll)
    canopy.modifiers.new('Plastic', 'SOLIDIFY').thickness = 0.05 * CM
    knot = (dx, 0, top + NOSE_H + 0.5)
    for k in range(8):
        a = math.radians(22.5 + 45 * k)
        frustum('B Shroud line %d (string)' % (k + 1), LINE_R,
                (dx + corner * math.cos(a), corner * math.sin(a), zc), LINE_R, knot, M['string'], coll, 8)

    # stomp launcher
    frustum('Launch pipe', PIPE_R, (dx, 0, 0), PIPE_R, (dx, 0, PIPE_TOP), M['pipe'], launch_coll)
    neck = dx + 12.0
    frustum('Hose', HOSE_R, (dx, 0, BOTTLE_R), HOSE_R, (neck, 0, BOTTLE_R), M['hose'], launch_coll, 32)
    frustum('Bottle neck', 1.4, (neck, 0, BOTTLE_R), 1.4, (neck + 2, 0, BOTTLE_R), M['bottle'], launch_coll)
    frustum('Bottle shoulder', 1.4, (neck + 2, 0, BOTTLE_R), BOTTLE_R, (neck + 6, 0, BOTTLE_R),
            M['bottle'], launch_coll, caps=False)
    frustum('Bottle body (2 L)', BOTTLE_R, (neck + 6, 0, BOTTLE_R), BOTTLE_R,
            (neck + 6 + BOTTLE_L, 0, BOTTLE_R), M['bottle'], launch_coll)


# ------------------------------- staging ---------------------------------
def stage(scene_coll, M):
    box('Base board', (PAD_X, 0, -PAD_T / 2), (1, 0, 0), (0, 1, 0), PAD_L, PAD_W, PAD_T, M['board'], scene_coll)
    box('Table top', (PAD_X, 15, -PAD_T - 2), (1, 0, 0), (0, 1, 0), 240, 140, 4, M['table'], scene_coll)
    box('Floor', (PAD_X, 0, -80), (1, 0, 0), (0, 1, 0), 3000, 3000, 2, M['floor'], scene_coll)

    world = bpy.context.scene.world or bpy.data.worlds.new('World')
    bpy.context.scene.world = world
    world.use_nodes = True
    N, L = world.node_tree.nodes, world.node_tree.links
    bg = N['Background']
    bg.inputs['Color'].default_value = (0.82, 0.86, 0.9, 1)
    bg.inputs['Strength'].default_value = 0.55
    sun_energy = 4.5
    if USE_POLYHAVEN:
        try:
            info = polyhaven_files(HDRI)
            env = N.new('ShaderNodeTexEnvironment')
            env.image = bpy.data.images.load(download(info['hdri'][HDRI_RES]['hdr']['url']), check_existing=True)
            L.new(env.outputs['Color'], bg.inputs['Color'])
            bg.inputs['Strength'].default_value = 1.0
            # the camera sees a soft plain backdrop; light and reflections come from the studio
            plain = N.new('ShaderNodeBackground')
            plain.inputs['Color'].default_value = (0.55, 0.57, 0.6, 1)
            path, mix = N.new('ShaderNodeLightPath'), N.new('ShaderNodeMixShader')
            L.new(path.outputs['Is Camera Ray'], mix.inputs['Fac'])
            L.new(bg.outputs['Background'], mix.inputs[1])
            L.new(plain.outputs['Background'], mix.inputs[2])
            L.new(mix.outputs['Shader'], N['World Output'].inputs['Surface'])
            sun_energy = 2.0
        except Exception as e:
            print('Poly Haven HDRI not available (%s); plain sky kept' % e)

    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    sun.data.energy, sun.data.angle = sun_energy, math.radians(6)
    sun.rotation_euler = (math.radians(42), 0, math.radians(-150))
    scene_coll.objects.link(sun)

    cams = {}
    for name, aim, pos, lens in (('Camera', (5, 0, 42), (100, -215, 80), 50),
                                 ('Close-up camera', (ROCKET_B_X + 8, 0, 30), (70, -120, 42), 50)):
        target = bpy.data.objects.new(name + ' target', None)
        target.location = v(*aim)
        scene_coll.objects.link(target)
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        cam.location = v(*pos)
        cam.data.lens = lens
        cam.data.clip_start, cam.data.clip_end = 0.01, 200
        t = cam.constraints.new('TRACK_TO')
        t.target, t.track_axis, t.up_axis = target, 'TRACK_NEGATIVE_Z', 'UP_Y'
        cam.data.dof.use_dof = True
        cam.data.dof.focus_object = target
        cam.data.dof.aperture_fstop = 4.0
        scene_coll.objects.link(cam)
        cams[name] = cam
    bpy.context.scene.camera = cams['Camera']


def build():
    # start from an empty scene
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.length_unit = 'CENTIMETERS'

    M = mats()
    build_falcon(M, collection('Rocket A - Falcon display'), ROCKET_A_X)
    build_flyer(M, collection('Rocket B - flying waste rocket'), collection('Stomp launcher'), ROCKET_B_X)
    stage(collection('Base and studio'), M)
    return sc


def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    return {a[i].lstrip('-'): a[i + 1] for i in range(0, len(a) - 1, 2)}


if __name__ == '__main__':
    scene = build()
    opts = args()
    if 'render' in opts:
        scene.render.engine = 'CYCLES'
        scene.cycles.device = 'CPU'
        scene.cycles.samples = int(opts.get('samples', 64))
        scene.cycles.use_denoising = True
        scene.render.resolution_x, scene.render.resolution_y = 1600, 1100
        scene.view_settings.view_transform = 'AgX'
        scene.render.filepath = opts['render']
        if opts.get('camera') == 'close':
            scene.camera = bpy.data.objects['Close-up camera']
        bpy.ops.render.render(write_still=True)
    if 'glb' in opts:
        bpy.ops.export_scene.gltf(filepath=opts['glb'], export_format='GLB', export_apply=True)
    if 'blend' in opts:
        bpy.ops.file.pack_all()                  # textures travel inside the .blend
        bpy.ops.wm.save_as_mainfile(filepath=opts['blend'])
