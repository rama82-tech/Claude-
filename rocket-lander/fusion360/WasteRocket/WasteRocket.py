"""
Waste-material rockets - Class 9 space + maths model.

Builds two rockets side by side in Fusion 360. Every size is in cm, which is
also Fusion's internal unit, so the numbers below match your project chart.

  Rocket A  'falcon'  Falcon-style display model: paper rolls, 9 engines,
                      4 landing legs, grid fins.
  Rocket B  'flyer'   Flying waste rocket on a stomp launcher:
                      - body tube: thick cardboard tube (wrapping paper,
                        aluminium foil or paper towel roll)
                      - nose cone: rolled glued paper, an egg-carton cup or a
                        plastic bottle cap
                      - fins: corrugated cardboard or milk-jug plastic
                      - recovery: octagon parachute from a grocery bag, tied
                        with string or dental floss

How to run (Windows or Mac):
  1. Fusion 360 -> Utilities -> Add-Ins -> Scripts and Add-Ins (Shift+S).
  2. Click "+" next to "My Scripts" and choose this WasteRocket folder.
  3. Select WasteRocket and click Run.
A new design opens, and a box shows the maths, including whether Rocket B
will fly straight.
"""

import adsk.core
import adsk.fusion
import math
import traceback

# ------------------------------- layout ----------------------------------
# (name, style, x position in cm). Style is 'falcon' or 'flyer'.
ROCKETS = [('Rocket A', 'falcon', -22.0), ('Rocket B', 'flyer', 2.0)]

PAD_L, PAD_W, PAD_T = 84.0, 32.0, 1.0      # cardboard base board
PAD_X = 7.0                                # centre of the board

# ------------------ Rocket A: Falcon-style display (cm) ------------------
R_BODY = 2.0
H_STAGE1 = 42.0
H_INTER = 3.0
H_STAGE2 = 11.0
R_FAIR = 2.8
H_FAIR = 7.0
H_CONE = 9.6
ENGINE_R, ENGINE_H, ENGINE_RING = 0.5, 1.0, 1.4
LEG_DROP, LEG_OUT, LEG_W, LEG_T = 8.0, 6.0, 1.0, 0.2
GRID, GRID_T, GRID_Z = 1.0, 0.15, 38.0

# --------------------- Rocket B: flying waste rocket ---------------------
TUBE_R = 2.0          # wrapping-paper tube, 4 cm across (paper towel ~2.3)
TUBE_WALL = 0.15      # thick cardboard wall
TUBE_L = 40.0

NOSE = 'paper_cone'   # 'paper_cone', 'egg_cup' or 'bottle_cap'
NOSE_H = 8.0          # paper cone height -> slant = sqrt(2^2 + 8^2) = 8.25 cm
SHOULDER = 2.0        # part of the nose that pushes into the tube

FIN_MAT = 'corrugated'  # 'corrugated' (box cardboard) or 'milk_jug' (plastic)
FIN_COUNT = 4
FIN_ROOT = 8.0        # chord along the tube
FIN_TIP = 4.0         # chord at the outer edge
FIN_SPAN = 5.0        # how far the fin sticks out
FIN_T = {'corrugated': 0.4, 'milk_jug': 0.08}

CHUTE = 30.0          # grocery-bag octagon, 30 cm across the flats
CHUTE_T = 0.05
CHUTE_DROP = 25.0     # how far the shroud lines hang below the canopy
LINE_R = 0.04         # string / dental floss
CHUTE_SHOWN = 'deployed'   # 'deployed' (floating above) or 'packed' (in the tube)
CHUTE_PACKED_G = 5.0  # bag + strings, packed near the top of the tube

# stomp launcher: rocket slides over an upright pipe; stomp on the bottle
PIPE_R = 1.67         # 1-inch pipe outside radius (fits inside the tube)
PIPE_TOP = 30.0
LAUNCH_Z = 12.0       # rocket's bottom sits 12 cm above the board
BOTTLE_R, BOTTLE_L = 5.25, 24.0
HOSE_R = 1.0

# effective densities in g/cm3 (paper cone and cups are hollow, so low)
DENSITY = {'tube': 0.70, 'paper_cone': 0.12, 'egg_cup': 0.18, 'bottle_cap': 0.15,
           'corrugated': 0.13, 'milk_jug': 0.95}

WHITE, BLACK, GREY = (240, 240, 236), (25, 25, 28), (90, 94, 98)
ORANGE, WOOD, CARD = (232, 120, 40), (214, 178, 120), (176, 140, 98)
KRAFT, PAPER, BAG = (168, 124, 80), (236, 232, 220), (220, 60, 50)
STRING, PIPE, BOTTLE, MILK = (250, 250, 250), (205, 208, 210), (150, 200, 230), (235, 240, 242)


def P(x, y, z):
    return adsk.core.Point3D.create(x, y, z)


def V(x, y, z):
    return adsk.core.Vector3D.create(x, y, z)


class Maker:
    """Small helpers over Fusion's TemporaryBRepManager."""

    def __init__(self, tbm):
        self.tbm = tbm
        self.parts = []   # (name, body, colour, mass tag or None, rocket label)

    def cyl(self, r1, a, r2, b):
        return self.tbm.createCylinderOrCone(P(*a), r1, P(*b), r2)

    def box(self, centre, ldir, wdir, l, w, h):
        return self.tbm.createBox(adsk.core.OrientedBoundingBox3D.create(P(*centre), V(*ldir), V(*wdir), l, w, h))

    def cut(self, body, tool):
        self.tbm.booleanOperation(body, tool, adsk.fusion.BooleanTypes.DifferenceBooleanType)
        return body

    def keep(self, body, tool):
        self.tbm.booleanOperation(body, tool, adsk.fusion.BooleanTypes.IntersectionBooleanType)
        return body

    def join(self, body, tool):
        self.tbm.booleanOperation(body, tool, adsk.fusion.BooleanTypes.UnionBooleanType)
        return body

    def add(self, label, name, body, colour, tag=None):
        self.parts.append(('%s - %s' % (label, name) if label else name, body, colour, tag, label))


def build_falcon(m, label, dx):
    def c(name, r1, z1, r2, z2, col, x=0.0, y=0.0):
        m.add(label, name, m.cyl(r1, (dx + x, y, z1), r2, (dx + x, y, z2)), col)

    z_body = ENGINE_H
    z_inter = z_body + H_STAGE1
    z_stage2 = z_inter + H_INTER
    z_fair = z_stage2 + H_STAGE2
    z_cone = z_fair + H_FAIR
    c('First stage', R_BODY, z_body, R_BODY, z_inter, WHITE)
    c('Interstage band', R_BODY, z_inter, R_BODY, z_stage2, BLACK)
    c('Second stage', R_BODY, z_stage2, R_BODY, z_fair, WHITE)
    c('Fairing', R_FAIR, z_fair, R_FAIR, z_cone, WHITE)
    c('Nose cone', R_FAIR, z_cone, 0.001, z_cone + H_CONE, WHITE)
    c('Engine 1', ENGINE_R, 0.0, ENGINE_R, ENGINE_H, GREY)
    for k in range(8):
        a = math.radians(45 * k)
        c('Engine %d' % (k + 2), ENGINE_R, 0.0, ENGINE_R, ENGINE_H, GREY,
          ENGINE_RING * math.cos(a), ENGINE_RING * math.sin(a))
    leg_len = math.hypot(LEG_OUT, LEG_DROP)          # 6-8-10 triangle
    for k in range(4):
        a = math.radians(90 * k)
        co, si = math.cos(a), math.sin(a)
        mid = R_BODY + LEG_OUT / 2
        m.add(label, 'Leg %d' % (k + 1),
              m.box((dx + mid * co, mid * si, LEG_DROP / 2),
                    (co * LEG_OUT / leg_len, si * LEG_OUT / leg_len, -LEG_DROP / leg_len), (-si, co, 0),
                    leg_len, LEG_W, LEG_T), WOOD)
    for k in range(4):
        a = math.radians(45 + 90 * k)
        co, si = math.cos(a), math.sin(a)
        rr = R_BODY + GRID / 2
        m.add(label, 'Grid fin %d' % (k + 1),
              m.box((dx + rr * co, rr * si, GRID_Z), (co, si, 0), (0, 0, 1), GRID, GRID, GRID_T), ORANGE)


def build_flyer(m, label, dx, z0, launcher):
    top = z0 + TUBE_L
    inner = TUBE_R - TUBE_WALL

    # body tube: hollow cardboard tube (open at the bottom for the launch pipe)
    tube = m.cyl(TUBE_R, (dx, 0, z0), TUBE_R, (dx, 0, top))
    m.cut(tube, m.cyl(inner, (dx, 0, z0 - 1), inner, (dx, 0, top + 1)))
    m.add(label, 'Body tube (cardboard)', tube, KRAFT, 'tube')

    # nose cone with a shoulder that plugs the top of the tube (needed for stomp air)
    shoulder = m.cyl(inner, (dx, 0, top - SHOULDER), inner, (dx, 0, top))
    if NOSE == 'egg_cup':
        nose = m.tbm.createSphere(P(dx, 0, top), TUBE_R)
        m.keep(nose, m.box((dx, 0, top + TUBE_R), (1, 0, 0), (0, 1, 0), 3 * TUBE_R, 3 * TUBE_R, 2 * TUBE_R))
        name, col = 'Nose (egg-carton cup)', CARD
    elif NOSE == 'bottle_cap':
        nose = m.cyl(TUBE_R + 0.15, (dx, 0, top), TUBE_R + 0.15, (dx, 0, top + 1.2))
        name, col = 'Nose (bottle cap)', BAG
    else:
        nose = m.cyl(TUBE_R, (dx, 0, top), 0.001, (dx, 0, top + NOSE_H))
        name, col = 'Nose cone (rolled paper)', PAPER
    m.join(nose, shoulder)
    m.add(label, name, nose, col, NOSE)

    # fins: trapezium, flat bottom edge level with the tube bottom
    t = FIN_T[FIN_MAT]
    sweep = math.hypot(FIN_SPAN, FIN_TIP - FIN_ROOT)
    for k in range(FIN_COUNT):
        a = math.radians(45 + 360.0 * k / FIN_COUNT)
        u = (math.cos(a), math.sin(a), 0)
        tan = (-u[1], u[0], 0)
        at = lambda r, z: (dx + u[0] * r, u[1] * r, z)
        fin = m.box(at(TUBE_R + FIN_SPAN / 2, z0 + FIN_ROOT / 2), (0, 0, 1), u, FIN_ROOT, FIN_SPAN, t)
        # cut off the corner above the line from (root top) to (tip top)
        d = (FIN_SPAN / sweep, (FIN_TIP - FIN_ROOT) / sweep)       # along the slanted edge
        n = (-d[1], d[0])                                          # points to the part we remove
        cr, cz = TUBE_R + d[0] * sweep / 2 + n[0] * 10, z0 + FIN_ROOT + d[1] * sweep / 2 + n[1] * 10
        tool = m.box(at(cr, cz), (u[0] * d[0], u[1] * d[0], d[1]), tan, sweep + 20, t + 2, 20)
        m.cut(fin, tool)
        m.add(label, 'Fin %d (%s)' % (k + 1, 'corrugated cardboard' if FIN_MAT == 'corrugated' else 'milk jug'),
              fin, CARD if FIN_MAT == 'corrugated' else MILK, FIN_MAT)

    # recovery: grocery-bag octagon = square AND the same square turned 45 degrees
    if CHUTE_SHOWN == 'deployed':
        zc = top + NOSE_H + CHUTE_DROP
        canopy = m.box((dx, 0, zc), (1, 0, 0), (0, 1, 0), CHUTE, CHUTE, CHUTE_T)
        s45 = math.sqrt(0.5)
        m.keep(canopy, m.box((dx, 0, zc), (s45, s45, 0), (-s45, s45, 0), CHUTE, CHUTE, CHUTE_T + 1))
        m.add(label, 'Parachute (grocery bag octagon)', canopy, BAG)
        corner = (CHUTE / 2) / math.cos(math.radians(22.5))
        for k in range(8):
            a = math.radians(22.5 + 45 * k)
            m.add(label, 'Shroud line %d (string)' % (k + 1),
                  m.cyl(LINE_R, (dx + corner * math.cos(a), corner * math.sin(a), zc), LINE_R,
                        (dx, 0, top + NOSE_H + 0.5)), STRING)
    else:
        m.add(label, 'Parachute (packed)', m.cyl(inner - 0.05, (dx, 0, top - SHOULDER - 6), inner - 0.05,
                                                 (dx, 0, top - SHOULDER)), BAG)

    if launcher:
        m.add(label, 'Launch pipe', m.cyl(PIPE_R, (dx, 0, 0), PIPE_R, (dx, 0, PIPE_TOP)), PIPE)
        neck_x = dx + 12.0
        m.add(label, 'Hose', m.cyl(HOSE_R, (dx, 0, BOTTLE_R), HOSE_R, (neck_x, 0, BOTTLE_R)), GREY)
        bottle = m.cyl(1.4, (neck_x, 0, BOTTLE_R), 1.4, (neck_x + 2, 0, BOTTLE_R))
        m.join(bottle, m.cyl(1.4, (neck_x + 2, 0, BOTTLE_R), BOTTLE_R, (neck_x + 6, 0, BOTTLE_R)))
        m.join(bottle, m.cyl(BOTTLE_R, (neck_x + 6, 0, BOTTLE_R), BOTTLE_R,
                             (neck_x + 6 + BOTTLE_L, 0, BOTTLE_R)))
        m.add(label, 'Stomp bottle (2 L)', bottle, BOTTLE)
    return top


def stability(root, parts, label, z0, top):
    """Centre of gravity vs centre of pressure (cut-out method). Returns text lines."""
    mass, moment = 0.0, 0.0
    for name, _, _, tag, lab in parts:
        if lab != label or tag is None:
            continue
        b = root.bRepBodies.itemByName(name)
        if not b:
            continue
        pp = b.physicalProperties
        g = pp.volume * DENSITY[tag]
        mass += g
        moment += g * pp.centerOfMass.z
    mass += CHUTE_PACKED_G
    moment += CHUTE_PACKED_G * (top - SHOULDER - 3)
    cg = moment / mass

    # side silhouette: tube rectangle + nose + 2 fins seen side-on
    d = 2 * TUBE_R
    shapes = [(TUBE_L * d, z0 + TUBE_L / 2)]
    if NOSE == 'paper_cone':
        shapes.append((0.5 * d * NOSE_H, top + NOSE_H / 3))
    elif NOSE == 'egg_cup':
        shapes.append((0.5 * math.pi * TUBE_R ** 2, top + 4 * TUBE_R / (3 * math.pi)))
    else:
        shapes.append((1.2 * d, top + 0.6))
    rect, tri = FIN_SPAN * FIN_TIP, FIN_SPAN * (FIN_ROOT - FIN_TIP) / 2
    fin_area = rect + tri                                   # = (root + tip) / 2 x span
    fin_z = (rect * FIN_TIP / 2 + tri * (2 * FIN_TIP + FIN_ROOT) / 3) / fin_area
    shapes.append((2 * fin_area, z0 + fin_z))
    area = sum(a for a, _ in shapes)
    cp = sum(a * z for a, z in shapes) / area
    margin = (cg - cp) / d

    lines = ['%s (flyer): mass about %.0f g' % (label, mass),
             'Fin area = (%.0f + %.0f) / 2 x %.0f = %.0f cm2 each' % (FIN_ROOT, FIN_TIP, FIN_SPAN, fin_area),
             'Centre of gravity: %.1f cm above the tube bottom' % (cg - z0),
             'Centre of pressure: %.1f cm above the tube bottom' % (cp - z0),
             'Stability margin: %.2f tube widths (need at least 1)' % margin]
    if margin >= 1:
        lines.append('Verdict: it should fly straight.')
    else:
        z_clay = top + 1                                    # clay pressed into the nose
        need = mass * (cp + d - cg) / (z_clay - (cp + d))
        lines.append('Verdict: add about %.0f g of clay inside the nose.' % math.ceil(need))
    return lines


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
        m = Maker(adsk.fusion.TemporaryBRepManager.get())

        flyers = [r for r in ROCKETS if r[1] == 'flyer']
        info = []
        for label, style, dx in ROCKETS:
            if style == 'falcon':
                build_falcon(m, label, dx)
            else:
                on_launcher = (label, style, dx) == flyers[-1]
                z0 = LAUNCH_Z if on_launcher else 0.0
                info.append((label, z0, build_flyer(m, label, dx, z0, on_launcher)))
        m.add('', 'Base board', m.box((PAD_X, 0, -PAD_T / 2), (1, 0, 0), (0, 1, 0), PAD_L, PAD_W, PAD_T), CARD)

        base = None
        if design.designType == adsk.fusion.DesignTypes.ParametricDesignType:
            base = root.features.baseFeatures.add()
            base.startEdit()
        for name, tmp, _, _, _ in m.parts:
            body = root.bRepBodies.add(tmp, base) if base else root.bRepBodies.add(tmp)
            body.name = name
        if base:
            base.finishEdit()
            base.name = 'Waste rockets'

        for name, _, col, _, _ in m.parts:
            body = root.bRepBodies.itemByName(name)
            look = paint(app, design, 'Rocket %d-%d-%d' % col, col)
            if body and look:
                body.appearance = look

        lines = ['Built %d rockets and %d parts.' % (len(ROCKETS), len(m.parts)), '']
        for label, z0, top in info:
            lines += stability(root, m.parts, label, z0, top) + ['']
        falcons = [r for r in ROCKETS if r[1] == 'falcon']
        if falcons:
            fs = root.bRepBodies.itemByName('%s - First stage' % falcons[0][0])
            if fs:
                lines.append('Falcon first stage volume: %.1f cm3 (formula 528 with pi = 22/7)'
                             % fs.physicalProperties.volume)
        app.activeViewport.fit()
        ui.messageBox('\n'.join(lines), 'Waste rockets')
    except Exception:
        if ui:
            ui.messageBox('Failed:\n{}'.format(traceback.format_exc()))
