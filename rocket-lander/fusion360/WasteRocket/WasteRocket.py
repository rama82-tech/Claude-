"""
Waste-material Falcon-style rocket - Class 9 space + maths model.

Builds the model from the Class 9 plan in Fusion 360. Every size is in cm,
which is also Fusion's internal unit, so the numbers below are exactly the
ones on your project chart.

How to run (Windows or Mac):
  1. Fusion 360 -> Utilities -> Add-Ins -> Scripts and Add-Ins (Shift+S).
  2. Click "+" next to "My Scripts" and choose this WasteRocket folder.
  3. Select WasteRocket and click Run.
A new design opens with two rockets side by side on one launch pad, and a box
lists each part's volume.
"""

import adsk.core
import adsk.fusion
import math
import traceback

# ---------------- measurements (cm) from the Class 9 plan ----------------
R_BODY = 2.0          # paper roll radius (first and second stage)
H_STAGE1 = 42.0       # first stage: 3 paper rolls
H_INTER = 3.0         # black interstage band
H_STAGE2 = 11.0       # second stage (band + stage = 14 cm upper section)
R_FAIR = 2.8          # fairing is wider than the body, like the real rocket
H_FAIR = 7.0          # fairing cylinder
H_CONE = 9.6          # nose cone height -> slant height exactly 10 cm

ENGINE_R = 0.5        # straw piece or small cap, 1 cm wide
ENGINE_H = 1.0
ENGINE_RING = 1.4     # 8 engines on this circle + 1 in the centre (Octaweb)

LEG_DROP = 8.0        # leg top is 8 cm above the table
LEG_OUT = 6.0         # foot is 6 cm out from the body
LEG_W = 1.0           # ice-cream stick width
LEG_T = 0.2           # ice-cream stick thickness

FIN = 1.0             # grid fin square (fruit-net mesh)
FIN_T = 0.15
FIN_Z = 38.0          # height of the fin centres

# two rockets side by side: (name, x position of its centre in cm)
ROCKETS = [('Rocket A', -12.0), ('Rocket B', 12.0)]   # 24 cm apart, legs need 16 cm

PAD_L = 50.0          # cardboard launch pad, long enough for both rockets
PAD_W = 30.0
PAD_T = 1.0

WHITE = (240, 240, 236)
BLACK = (25, 25, 28)
GREY = (90, 94, 98)
ORANGE = (232, 120, 40)
WOOD = (214, 178, 120)
CARD = (176, 140, 98)

# z = 0 is the top of the launch pad (the table)
Z_BODY = ENGINE_H                      # engines stick out 1 cm below the body
Z_INTER = Z_BODY + H_STAGE1
Z_STAGE2 = Z_INTER + H_INTER
Z_FAIR = Z_STAGE2 + H_STAGE2
Z_CONE = Z_FAIR + H_FAIR
Z_TOP = Z_CONE + H_CONE


def P(x, y, z):
    return adsk.core.Point3D.create(x, y, z)


def V(x, y, z):
    return adsk.core.Vector3D.create(x, y, z)


def build_rocket(tbm, parts, label, dx):
    """Add one rocket, centred at x = dx, to parts as (name, temporary body, colour)."""

    def cyl(name, r1, z1, r2, z2, col, x=0.0, y=0.0):
        parts.append(('%s - %s' % (label, name),
                      tbm.createCylinderOrCone(P(dx + x, y, z1), r1, P(dx + x, y, z2), r2), col))

    def box(name, centre, length_dir, width_dir, length, width, height, col):
        centre = P(centre.x + dx, centre.y, centre.z)
        obb = adsk.core.OrientedBoundingBox3D.create(centre, length_dir, width_dir, length, width, height)
        parts.append(('%s - %s' % (label, name), tbm.createBox(obb), col))

    # stages: cylinders, V = pi r^2 h
    cyl('First stage', R_BODY, Z_BODY, R_BODY, Z_INTER, WHITE)
    cyl('Interstage band', R_BODY, Z_INTER, R_BODY, Z_STAGE2, BLACK)
    cyl('Second stage', R_BODY, Z_STAGE2, R_BODY, Z_FAIR, WHITE)
    cyl('Fairing', R_FAIR, Z_FAIR, R_FAIR, Z_CONE, WHITE)
    # nose cone, V = 1/3 pi r^2 h (tip radius 0.001 cm so the solid stays valid)
    cyl('Nose cone', R_FAIR, Z_CONE, 0.001, Z_TOP, WHITE)

    # 9 engines: 1 in the centre + 8 at 45 degree steps
    cyl('Engine 1', ENGINE_R, 0.0, ENGINE_R, ENGINE_H, GREY)
    for k in range(8):
        a = math.radians(45 * k)
        cyl('Engine %d' % (k + 2), ENGINE_R, 0.0, ENGINE_R, ENGINE_H, GREY,
            ENGINE_RING * math.cos(a), ENGINE_RING * math.sin(a))

    # 4 landing legs at 90 degrees: a 6-8-10 right triangle with the body
    leg_len = math.hypot(LEG_OUT, LEG_DROP)          # = 10 cm (Pythagoras)
    for k in range(4):
        a = math.radians(90 * k)
        c, s = math.cos(a), math.sin(a)
        top_r, foot_r = R_BODY, R_BODY + LEG_OUT
        mid_r, mid_z = (top_r + foot_r) / 2, LEG_DROP / 2
        along = V(c * LEG_OUT / leg_len, s * LEG_OUT / leg_len, -LEG_DROP / leg_len)
        side = V(-s, c, 0)
        box('Leg %d' % (k + 1), P(mid_r * c, mid_r * s, mid_z), along, side,
            leg_len, LEG_W, LEG_T, WOOD)

    # 4 grid fins at 90 degrees, turned 45 degrees from the legs
    for k in range(4):
        a = math.radians(45 + 90 * k)
        c, s = math.cos(a), math.sin(a)
        rr = R_BODY + FIN / 2
        box('Grid fin %d' % (k + 1), P(rr * c, rr * s, FIN_Z), V(c, s, 0), V(0, 0, 1),
            FIN, FIN, FIN_T, ORANGE)



def build_parts(tbm):
    """Return every part of both rockets plus the shared launch pad."""
    parts = []
    for label, dx in ROCKETS:
        build_rocket(tbm, parts, label, dx)
    obb = adsk.core.OrientedBoundingBox3D.create(P(0, 0, -PAD_T / 2), V(1, 0, 0), V(0, 1, 0),
                                                 PAD_L, PAD_W, PAD_T)
    parts.append(('Launch pad', tbm.createBox(obb), CARD))
    return parts


def paint(app, design, name, rgb):
    """Make (or reuse) a coloured appearance. Returns None if the library is missing."""
    try:
        found = design.appearances.itemByName(name)
        if found:
            return found
        base = None
        for lib in app.materialLibraries:
            for want in ('Paint - Enamel Glossy (White)', 'Plastic - Matte (White)'):
                base = lib.appearances.itemByName(want)
                if base:
                    break
            if base:
                break
        if not base:
            return None
        new = design.appearances.addByCopy(base, name)
        for prop in new.appearanceProperties:
            cp = adsk.core.ColorProperty.cast(prop)
            if cp:
                cp.value = adsk.core.Color.create(rgb[0], rgb[1], rgb[2], 0)
                break
        return new
    except Exception:
        return None


def run(context):
    ui = None
    try:
        app = adsk.core.Application.get()
        ui = app.userInterface
        app.documents.add(adsk.core.DocumentTypes.FusionDesignDocumentType)
        design = adsk.fusion.Design.cast(app.activeProduct)
        root = design.rootComponent
        tbm = adsk.fusion.TemporaryBRepManager.get()

        parts = build_parts(tbm)

        # In a parametric (timeline) design, solid bodies go inside a base feature
        base = None
        if design.designType == adsk.fusion.DesignTypes.ParametricDesignType:
            base = root.features.baseFeatures.add()
            base.startEdit()
        for name, tmp, _ in parts:
            body = root.bRepBodies.add(tmp, base) if base else root.bRepBodies.add(tmp)
            body.name = name
        if base:
            base.finishEdit()
            base.name = 'Waste rocket'

        # colours, applied after the base feature is closed
        for name, _, col in parts:
            body = root.bRepBodies.itemByName(name)
            look = paint(app, design, 'Rocket %d-%d-%d' % col, col)
            if body and look:
                body.appearance = look

        # compare the measured volumes with the Class 9 formulas (pi = 22/7)
        def vol(n):
            b = root.bRepBodies.itemByName('%s - %s' % (ROCKETS[0][0], n))
            return b.volume if b else 0.0
        pi = 22 / 7
        rows = [
            ('First stage', pi * R_BODY ** 2 * H_STAGE1),
            ('Fairing', pi * R_FAIR ** 2 * H_FAIR),
            ('Nose cone', pi * R_FAIR ** 2 * H_CONE / 3),
        ]
        lines = ['%d waste rockets built side by side, %.0f cm apart: %.1f cm tall, %d parts.'
                 % (len(ROCKETS), ROCKETS[1][1] - ROCKETS[0][1], Z_TOP, len(parts)), '',
                 'Part (each rocket): Fusion volume / formula (pi = 22/7)']
        for n, f in rows:
            lines.append('%s: %.2f cm3 / %.2f cm3' % (n, vol(n), f))
        lines += ['', 'Leg length: %.1f cm (6-8-10 right triangle)' % math.hypot(LEG_OUT, LEG_DROP),
                  'Cone slant height: %.1f cm' % math.hypot(R_FAIR, H_CONE),
                  '', 'Small differences come from Fusion using the exact value of pi.']

        app.activeViewport.fit()
        ui.messageBox('\n'.join(lines), 'Waste rockets')
    except Exception:
        if ui:
            ui.messageBox('Failed:\n{}'.format(traceback.format_exc()))
