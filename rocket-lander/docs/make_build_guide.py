"""Builds Waste_Rocket_Build_Guide.pdf: what you need to make the rockets.

Run:  python3 make_build_guide.py
Needs: reportlab (pip install reportlab). Uses the Blender renders in ../blender.
All sizes match fusion360/WasteRocket/WasteRocket.py and blender/waste_rockets.py.
"""
import math
import os

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm, mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (Flowable, Image, KeepTogether, PageBreak, Paragraph,
                                SimpleDocTemplate, Spacer, Table, TableStyle)

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'Waste_Rocket_Build_Guide.pdf')
RENDER = os.path.join(HERE, '..', 'blender', 'waste_rockets_render.png')
CLOSEUP = os.path.join(HERE, '..', 'blender', 'rocket_b_closeup.png')

# ---- numbers (same as the Fusion 360 / Blender scripts) -------------------
TUBE_R, TUBE_L = 2.0, 40.0
NOSE_H, SHOULDER = 8.0, 2.0
FIN_ROOT, FIN_TIP, FIN_SPAN = 8.0, 4.0, 5.0
CHUTE = 30.0
R_FAIR, H_FAIR, H_CONE = 2.8, 7.0, 9.6
H_STAGE1, H_INTER, H_STAGE2, ENGINE_H = 42.0, 3.0, 11.0, 1.0

nose_slant = math.hypot(TUBE_R, NOSE_H)                 # 8.25
nose_angle = 360 * TUBE_R / nose_slant                  # 87.3 deg
cone_slant = math.hypot(R_FAIR, H_CONE)                 # 10.0
cone_angle = 360 * R_FAIR / cone_slant                  # 100.8 deg
oct_side = CHUTE * math.tan(math.radians(22.5))         # 12.43
oct_corner = (CHUTE - oct_side) / 2                     # 8.79
falcon_h = ENGINE_H + H_STAGE1 + H_INTER + H_STAGE2 + H_FAIR + H_CONE

# ---- fonts and styles -----------------------------------------------------
FONT_DIR = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('DV', FONT_DIR + 'DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('DVB', FONT_DIR + 'DejaVuSans-Bold.ttf'))
pdfmetrics.registerFontFamily('DV', normal='DV', bold='DVB', italic='DV', boldItalic='DVB')

INK = colors.HexColor('#1d2433')
ACCENT = colors.HexColor('#c2571a')
KRAFT = colors.HexColor('#f4ebdd')
LINE = colors.HexColor('#c9b99f')
SOFT = colors.HexColor('#5b6475')

base = ParagraphStyle('base', fontName='DV', fontSize=10, leading=14, textColor=INK)
small = ParagraphStyle('small', parent=base, fontSize=8.5, leading=11.5, textColor=SOFT)
cell = ParagraphStyle('cell', parent=base, fontSize=9, leading=12)
cellb = ParagraphStyle('cellb', parent=cell, fontName='DVB')
h1 = ParagraphStyle('h1', parent=base, fontName='DVB', fontSize=18, leading=23,
                    spaceBefore=4, spaceAfter=6)
h2 = ParagraphStyle('h2', parent=base, fontName='DVB', fontSize=12.5, leading=16,
                    spaceBefore=10, spaceAfter=4, textColor=ACCENT)
title = ParagraphStyle('title', parent=base, fontName='DVB', fontSize=28, leading=33,
                       alignment=TA_CENTER)
sub = ParagraphStyle('sub', parent=base, fontSize=12, leading=17, alignment=TA_CENTER,
                     textColor=SOFT)
step = ParagraphStyle('step', parent=base, leftIndent=14, bulletIndent=0, spaceAfter=3)


def P(t, s=base):
    return Paragraph(t, s)


def steps(items):
    return [Paragraph(t, step, bulletText='%d.' % (i + 1)) for i, t in enumerate(items)]


def table(rows, widths, head=True, tick=False):
    data = []
    for r, row in enumerate(rows):
        st = cellb if (head and r == 0) else cell
        cells = [P(str(c), st) for c in row]
        if tick:
            cells = [P('☐', cell) if r or not head else P('', cell)] + cells
        data.append(cells)
    if tick:
        widths = [0.6 * cm] + widths
    t = Table(data, colWidths=widths, repeatRows=1 if head else 0)
    style = [('VALIGN', (0, 0), (-1, -1), 'TOP'),
             ('LINEBELOW', (0, 0), (-1, -1), 0.4, LINE),
             ('TOPPADDING', (0, 0), (-1, -1), 3), ('BOTTOMPADDING', (0, 0), (-1, -1), 3)]
    if head:
        style += [('BACKGROUND', (0, 0), (-1, 0), KRAFT), ('LINEBELOW', (0, 0), (-1, 0), 0.8, INK)]
    t.setStyle(TableStyle(style))
    return t


def note(text):
    t = Table([[P(text, cell)]], colWidths=[17 * cm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), KRAFT),
                           ('LINEBEFORE', (0, 0), (0, -1), 3, ACCENT),
                           ('LEFTPADDING', (0, 0), (-1, -1), 8),
                           ('TOPPADDING', (0, 0), (-1, -1), 6),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]))
    return t


def picture(path, width):
    from PIL import Image as PI
    w, h = PI.open(path).size
    return Image(path, width=width, height=width * h / w)


# ---- true-size templates --------------------------------------------------
class Templates(Flowable):
    """Fin, paper nose cone and Falcon nose cone drawn at real size (1 cm = 1 cm)."""
    W, H = 17 * cm, 21 * cm

    def wrap(self, aw, ah):
        return self.W, self.H

    def label(self, c, x, y, text, size=8, font='DV', col=INK):
        c.setFont(font, size)
        c.setFillColor(col)
        c.drawString(x, y, text)

    def sector(self, c, cx, cy, r, ang, tab, name, info):
        c.setStrokeColor(INK)
        c.setLineWidth(0.8)
        start = 90 - ang / 2
        p = c.beginPath()
        p.moveTo(cx, cy)
        p.arcTo(cx - r, cy - r, cx + r, cy + r, start, ang)
        p.close()
        c.setFillColor(colors.white)
        c.drawPath(p, stroke=1, fill=1)
        # glue tab along one straight edge (dashed)
        a0 = math.radians(start)
        a1 = math.radians(start - tab)
        c.setDash(3, 2)
        c.setStrokeColor(SOFT)
        p = c.beginPath()
        p.moveTo(cx, cy)
        p.lineTo(cx + r * math.cos(a1), cy + r * math.sin(a1))
        p.arcTo(cx - r, cy - r, cx + r, cy + r, start - tab, tab)
        c.drawPath(p, stroke=1, fill=0)
        c.setDash()
        self.label(c, cx - 2.2 * cm, cy + 0.8 * r, name, 9, 'DVB')
        for i, line in enumerate(info):
            self.label(c, cx - 2.2 * cm, cy + 0.8 * r - (i + 1) * 11, line, 7.5, col=SOFT)
        self.label(c, cx + r * math.cos(a1) + 3, cy + r * math.sin(a1) - 10, 'glue tab', 7, col=SOFT)

    def draw(self):
        c = self.canv
        # 1 cm check square
        c.setStrokeColor(INK)
        c.setLineWidth(0.8)
        c.rect(0, self.H - 1 * cm, 1 * cm, 1 * cm)
        self.label(c, 1.3 * cm, self.H - 0.65 * cm,
                   'Check: this square must measure exactly 1 cm. Print at 100% / "Actual size".', 8)

        # fin: right-angled trapezium, root along the tube
        ox, oy = 0.3 * cm, self.H - 10 * cm
        pts = [(0, 0), (0, FIN_ROOT), (FIN_SPAN, FIN_TIP), (FIN_SPAN, 0)]
        c.setFillColor(colors.white)
        p = c.beginPath()
        p.moveTo(ox + pts[0][0] * cm, oy + pts[0][1] * cm)
        for x, y in pts[1:]:
            p.lineTo(ox + x * cm, oy + y * cm)
        p.close()
        c.drawPath(p, stroke=1, fill=1)
        self.label(c, ox + 0.15 * cm, oy + 3.6 * cm, 'FIN  × 4', 9, 'DVB')
        self.label(c, ox + 0.15 * cm, oy + 3.1 * cm, 'root 8 · tip 4', 7.5, col=SOFT)
        self.label(c, ox + 0.15 * cm, oy + 2.7 * cm, 'span 5 cm', 7.5, col=SOFT)
        c.saveState()
        c.translate(ox - 0.1 * cm, oy + 1.2 * cm)
        c.rotate(90)
        self.label(c, 0, 0, 'glue this edge to the tube', 7, col=ACCENT)
        c.restoreState()
        self.label(c, ox, oy - 0.45 * cm, 'tail end (flush with tube bottom)', 7, col=SOFT)
        # flute direction arrows
        c.setStrokeColor(SOFT)
        for yy in (1.0, 2.0):
            c.line(ox + 0.8 * cm, oy + yy * cm, ox + 4.4 * cm, oy + yy * cm)
            c.line(ox + 4.4 * cm, oy + yy * cm, ox + 4.15 * cm, oy + (yy + 0.12) * cm)
            c.line(ox + 4.4 * cm, oy + yy * cm, ox + 4.15 * cm, oy + (yy - 0.12) * cm)
        self.label(c, ox + 0.8 * cm, oy + 0.4 * cm, 'flutes run this way', 7, col=SOFT)

        # Rocket B paper nose cone sector (r = slant 8.25, angle 87.3) + 10 deg tab
        self.sector(c, 10.5 * cm, self.H - 9.75 * cm, nose_slant * cm, nose_angle, 8,
                    'ROCKET B NOSE CONE', ['radius %.2f cm, angle %.1f°' % (nose_slant, nose_angle),
                                           'rolls into a cone 4 cm wide, 8 cm tall'])

        # Falcon fairing nose cone (r = 10, angle 100.8), drawn lower
        self.sector(c, 8.0 * cm, 0.3 * cm, cone_slant * cm, cone_angle, 8,
                    'ROCKET A FAIRING CONE', ['radius %.1f cm, angle %.1f°' % (cone_slant, cone_angle),
                                              'rolls into a cone 5.6 cm wide, 9.6 cm tall'])


# ---- page decoration ------------------------------------------------------
def on_page(c, doc):
    c.saveState()
    c.setFont('DV', 8)
    c.setFillColor(SOFT)
    c.drawString(2 * cm, 1.2 * cm, 'Waste-material rockets · build guide')
    c.drawRightString(A4[0] - 2 * cm, 1.2 * cm, 'page %d' % doc.page)
    c.setStrokeColor(LINE)
    c.line(2 * cm, 1.5 * cm, A4[0] - 2 * cm, 1.5 * cm)
    c.restoreState()


def build():
    s = []
    W = 17 * cm

    # ---------------- cover
    s += [Spacer(1, 1.2 * cm), P('Waste-Material Rockets', title), Spacer(1, 4),
          P('What you need and how to make them', sub), Spacer(1, 0.6 * cm),
          picture(RENDER, W), Spacer(1, 0.5 * cm)]
    s.append(table([
        ['Model', 'What it is', 'Size'],
        ['<b>Rocket A</b>: Falcon 9 display', 'A 1:100 scale model of a real Falcon 9 for the table display',
         '%.1f cm tall, 4 cm wide' % falcon_h],
        ['<b>Rocket B</b>: flying waste rocket', 'A light paper rocket that really flies off a stomp launcher and comes down on a parachute',
         '48 cm tall, about 70 g'],
        ['<b>Stomp launcher</b>', 'A 2 L bottle, a hose and a pipe. Stamping on the bottle pushes air up the pipe.',
         'Pipe stands 30 cm high'],
        ['<b>Self-landing model</b> (optional)', 'Arduino + sensors keep a hanging rocket upright and open its legs before touchdown',
         'See page 7'],
    ], [4.2 * cm, 9 * cm, 3.8 * cm]))
    s += [Spacer(1, 6), P('All sizes in this guide come from the Fusion 360 and Blender models, '
                          'so the real build will match the 3D pictures.', small), PageBreak()]

    # ---------------- shopping / collecting list
    s += [P('1. Collect these waste materials', h1),
          P('Start collecting a week early. Everything here is free from home waste.'), Spacer(1, 4)]
    s.append(table([
        ['Item', 'How many', 'Used for'],
        ['Thick cardboard tube (wrapping-paper or foil roll), about 4 cm wide', '2 long tubes (or 4 paper-towel rolls)',
         'Rocket B body (40 cm) and Rocket A first stage (42 cm) + second stage (11 cm)'],
        ['Corrugated cardboard from a shipping box', '1 box side, about 30 × 40 cm',
         '4 fins (or use milk-jug plastic), launcher base'],
        ['Plain paper or used A4 sheets (one side blank)', '6 sheets',
         'Nose cones, fairing, white covering for Rocket A'],
        ['Thin card (cereal box)', '1 box', 'Fairing tube for Rocket A, legs base, bulkhead disc'],
        ['Plastic grocery bag', '1 bag (at least 32 × 32 cm when cut open)', 'Octagon parachute'],
        ['Scrap string or dental floss', 'About 4 m', '8 parachute shroud lines + shock cord'],
        ['Plastic bottle caps or straws / pen caps', '9 small pieces about 1 cm wide', 'Rocket A engines (octaweb)'],
        ['Ice-cream sticks', '4', 'Rocket A landing legs (10 cm each)'],
        ['2 litre plastic bottle (soft drink)', '1', 'Stomp launcher air bag'],
        ['Old garden hose or pipe (about 2 cm wide)', '1 to 1.5 m', 'Stomp launcher'],
        ['1-inch PVC pipe (3.3 cm outside)', '30 cm + an elbow if you have one', 'Launch rod: must slide easily inside the rocket tube'],
        ['Modelling clay', 'A small lump (10–20 g)', 'Nose weight if the rocket is not stable'],
        ['Egg carton', '1 cup (optional)', 'Alternative round nose cone'],
    ], [6.4 * cm, 4.6 * cm, 6 * cm], tick=True))

    s += [P('Tools and things from the stationery box', h2)]
    s.append(table([
        ['Tool', 'Note'],
        ['Scissors and a craft knife', 'Craft knife only with an adult'],
        ['Ruler (30 cm), measuring tape, pencil, compass, protractor', 'For the cone and octagon shapes'],
        ['White glue (Fevicol) and glue stick; hot glue gun', 'Hot glue only with an adult'],
        ['Masking tape / cello tape / strong packing tape', 'Packing tape makes the launcher air-tight'],
        ['Paints: white, black, a little silver; brush', 'Rocket A colours'],
        ['Hole punch or a thick needle', 'Holes for the shroud lines'],
        ['Safety glasses', 'Wear them at every launch'],
    ], [8 * cm, 9 * cm], tick=True))
    s.append(PageBreak())

    # ---------------- Rocket B
    s += [P('2. Rocket B: the flying waste rocket', h1)]
    s.append(picture(CLOSEUP, 8.5 * cm))
    s += [Spacer(1, 4), P('Cut list', h2)]
    s.append(table([
        ['Part', 'Material', 'Size'],
        ['Body tube', 'Cardboard tube', '40 cm long, 4 cm across (radius 2 cm)'],
        ['Nose cone', 'Paper, rolled and glued (template on page 6)', '8 cm tall + 2 cm shoulder that pushes into the tube'],
        ['Fins × 4', 'Corrugated cardboard (4 mm) or milk-jug plastic (0.8 mm)',
         'Root 8 cm, tip 4 cm, span 5 cm (template on page 6)'],
        ['Bulkhead disc', 'Cereal-box card', 'Circle 3.7 cm across, glued inside the tube 25 cm from the bottom'],
        ['Parachute', 'Grocery bag', 'Octagon 30 cm across the flats; each side %.1f cm' % oct_side],
        ['Shroud lines × 8', 'String or dental floss', '40 cm each (gives 25 cm hang + knots)'],
    ], [3.3 * cm, 6 * cm, 7.7 * cm]))
    s += [P('Steps', h2)]
    s += steps([
        'Cut the tube to <b>40 cm</b>. Check the launch pipe slides in and out easily.',
        'Cut a 3.7 cm card disc and glue it inside the tube <b>25 cm from the bottom</b>. '
        'This is the bulkhead: the air from the launcher pushes on it. Seal its edge with glue so no air leaks.',
        'Draw 4 lines down the tube, 90° apart (wrap a paper strip round the tube, mark its length, '
        'fold it in 4). Glue one fin on each line, tail edge level with the tube bottom. Hold each fin until it sets. '
        'Look down the tube from behind to check the fins are straight.',
        'Cut out the nose-cone template, roll it into a cone and glue the tab. Glue a 2 cm paper collar '
        'inside its base as a shoulder so it plugs into the tube with a snug (not tight) fit.',
        'Parachute: cut the bag open flat. Mark a 30 × 30 cm square, then mark <b>%.1f cm</b> from each corner '
        'along both edges and cut the corners off. You now have an octagon with 8 equal sides of %.1f cm.' % (oct_corner, oct_side),
        'Put a small square of tape on each corner, punch a hole through it and tie one 40 cm line to each. '
        'Tie all 8 line ends together and tie them to a 40 cm string glued inside the tube top (the shock cord).',
        'Fold the parachute in a thin roll, wrap the lines loosely around it and slide it into the tube above the bulkhead. '
        'Push the nose cone on lightly.',
    ])
    s += [P('Will it fly straight? The stability check', h2)]
    s.append(table([
        ['Quantity', 'From the 3D model', 'How to find it on your rocket'],
        ['Mass', 'about 69 g', 'Kitchen scale'],
        ['Centre of gravity (CG)', '21.6 cm above the tube bottom', 'Balance the finished rocket (parachute packed) on one finger. Mark the balance point.'],
        ['Centre of pressure (CP)', '17.2 cm above the tube bottom', 'Trace the rocket’s side shape on card, cut it out and balance the cut-out. Mark that point.'],
        ['Stability margin', '(21.6 − 17.2) ÷ 4 = <b>1.08</b> tube widths', 'Needs to be at least 1. The CG must be above (nearer the nose than) the CP.'],
    ], [3.6 * cm, 5 * cm, 8.4 * cm]))
    s += [Spacer(1, 4),
          note('<b>Not stable?</b> Press clay into the nose cone, a few grams at a time, and check again. '
               'Fin area maths: (8 + 4) ÷ 2 × 5 = 30 cm² per fin. Bigger fins move the CP down, which also helps.'),
          PageBreak()]

    # ---------------- launcher + Rocket A
    s += [P('3. The stomp launcher', h1)]
    s += steps([
        'Tape the hose tightly onto the bottle neck with packing tape. It must be air-tight.',
        'Fix the other hose end to the bottom of the PVC pipe (use an elbow, or bend the hose and tape it).',
        'Stand the pipe up on a 84 × 32 cm cardboard base. The pipe top is <b>30 cm</b> high. '
        'Tape it to a stick or a box so it stays upright.',
        'Slide Rocket B over the pipe. The pipe goes about 18 cm into the tube, and the rocket’s bottom sits about 12 cm above the board.',
        'Everyone stands back 3 m. Check the sky is clear, count down, and stamp hard on the bottle.',
        'To reload, pull the bottle back into shape by blowing into the pipe.',
    ])
    s += [Spacer(1, 4), note('<b>Safety:</b> launch outdoors, never at people, animals or windows. '
                            'Wear safety glasses. Only one person near the launcher. Stomp rockets fly 5–15 m, '
                            'so the parachute may not open every time; that is fine for a demo.')]

    s += [P('4. Rocket A: Falcon 9 display model (1:100)', h1)]
    s.append(table([
        ['Part', 'Material', 'Size (real Falcon 9 ÷ 100)'],
        ['9 engines', 'Bottle-cap rings, straws or pen caps', '1 cm wide, 1 cm tall. One in the middle, 8 on a ring 1.4 cm out, 45° apart'],
        ['First stage', 'Cardboard tube, covered in white paper', '42 cm tall, 4 cm wide. White paper strip 12.6 cm wide (= 2πr)'],
        ['Interstage', 'Black paper band', '3 cm tall'],
        ['Second stage', 'Cardboard tube, white', '11 cm tall, 4 cm wide'],
        ['Fairing (payload)', 'Cereal-box card rolled into a tube', '7 cm tall, 5.6 cm wide. Card strip 17.6 cm + 1 cm glue tab'],
        ['Fairing nose cone', 'Paper (template on page 6)', '9.6 cm tall, slant 10 cm'],
        ['4 landing legs', 'Ice-cream sticks', '10 cm long: 6 cm out and 8 cm down (a 6-8-10 right triangle)'],
        ['Stand', 'Corrugated cardboard square', 'About 20 × 20 cm'],
    ], [3.2 * cm, 5.6 * cm, 8.2 * cm]))
    s += [Spacer(1, 4),
          P('<b>Total height:</b> 1 + 42 + 3 + 11 + 7 + 9.6 = <b>%.1f cm</b>. '
            'Glue in this order: engines → first stage → interstage → second stage → fairing → cone. '
            'The fairing is wider (5.6 cm) than the body (4 cm), so glue a ring of card inside its bottom to fit '
            'it on the tube. Paint the legs black and glue them at 90° spacing at the bottom.' % falcon_h),
          PageBreak()]

    # ---------------- templates
    s += [P('5. Cut-out templates (real size)', h1),
          P('Print this page at 100% (turn off "Fit to page"). Trace onto paper or card, then cut. '
            'Dashed areas are glue tabs.', small),
          P('Cone maths: the paper is a circle sector. Its radius is the cone’s slant height '
            '√(r² + h²), and its angle is 360° × r ÷ slant. '
            'Rocket B: √(2² + 8²) = %.2f cm, 360 × 2 ÷ %.2f = %.1f°. '
            'Rocket A: √(2.8² + 9.6²) = %.1f cm, 360 × 2.8 ÷ 10 = %.1f°.'
            % (nose_slant, nose_slant, nose_angle, cone_slant, cone_angle), small),
          Spacer(1, 4), Templates(),
          PageBreak()]

    # ---------------- Arduino
    s += [P('6. Optional: the self-landing model (Arduino)', h1),
          P('The rocket hangs from a string. As you lower it, servos keep it upright, the legs spring open at '
            '25 cm and an LED and buzzer mark touchdown. Code and full steps are on the simulator web page '
            '(rocket-lander/index.html).'), Spacer(1, 4)]
    s.append(table([
        ['Part', 'Job', 'About'],
        ['Arduino Uno or Nano', 'The flight computer', '₹350–500'],
        ['MPU6050 gyro + accelerometer', 'Senses tilt', '₹150'],
        ['2 × SG90 or MG90S servo', 'Gimbal: tilts the rocket in 2 directions', '₹200'],
        ['1 × SG90 servo', 'Releases the legs', '₹100'],
        ['HC-SR04 ultrasonic sensor', 'Measures height above the table', '₹80'],
        ['LED, 220 Ω resistor, buzzer, jumper wires, breadboard', 'Touchdown signal', '₹100'],
        ['4 × AA battery box or USB power bank', 'Power for the servos', '₹100'],
        ['Waste: paper roll, cardboard, 4 ice-cream sticks, rubber bands, thread, empty thread reel', 'Body, base, legs, lowering pulley', 'Free'],
    ], [7 * cm, 6.5 * cm, 3.5 * cm], tick=True))
    s += [Spacer(1, 2), P('Prices are rough local estimates. Total about ₹1,100–1,250.', small),
          P('Wiring', h2)]
    s.append(table([
        ['From', 'To Arduino'],
        ['MPU6050 VCC, GND', '5V, GND'],
        ['MPU6050 SDA, SCL', 'A4, A5'],
        ['Pitch servo signal', 'D9'],
        ['Roll servo signal', 'D10'],
        ['Leg servo signal', 'D11'],
        ['HC-SR04 Trig, Echo', 'D6, D7'],
        ['Buzzer (+)', 'D8'],
        ['LED (+, through the 220 Ω resistor)', 'D13'],
        ['Servo red / brown wires', 'Battery + / −. Join battery − to Arduino GND.'],
    ], [8 * cm, 9 * cm]))
    s += [Spacer(1, 6),
          note('Servos draw too much current for the Arduino’s 5V pin, so power them from the battery box. '
               'Ask an adult to help with soldering and batteries.'),
          PageBreak()]

    # ---------------- checklist
    s += [P('7. Final checklist', h1)]
    s.append(table([
        ['Check', ''],
        ['Tube is 40 cm and slides over the launch pipe easily', ''],
        ['Bulkhead disc glued and sealed 25 cm up', ''],
        ['4 fins straight, 90° apart, tail edges level with the tube bottom', ''],
        ['Nose cone fits snugly, not tight', ''],
        ['Parachute is a true octagon (8 sides of %.1f cm), 8 lines tied, shock cord fixed' % oct_side, ''],
        ['Stability: CG is at least 4 cm (one tube width) above the CP. Clay added if needed.', ''],
        ['Launcher joints are air-tight; pipe stands straight at 30 cm', ''],
        ['Rocket A: %.1f cm tall, 9 engines, 4 legs in a 6-8-10 triangle' % falcon_h, ''],
        ['Safety glasses ready; launch area clear; adult present', ''],
    ], [15.5 * cm, 1.5 * cm], tick=True))
    s += [P('Maths to show on your project chart', h2)]
    s.append(table([
        ['Topic', 'Where it is used'],
        ['Scale and ratio', 'Rocket A is the real Falcon 9 (70 m) divided by 100 (1 cm = 1 m)'],
        ['Circumference 2πr', 'Width of the paper strips that wrap the tubes'],
        ['Pythagoras', 'Nose-cone slant heights; leg length √(6² + 8²) = 10'],
        ['Circle sectors', 'Cone templates: angle = 360° × r ÷ slant'],
        ['Area of a trapezium', 'Fin area (8 + 4) ÷ 2 × 5 = 30 cm²'],
        ['Regular octagon, tan 22.5°', 'Parachute side = 30 × tan 22.5° = %.2f cm' % oct_side],
        ['Centre of mass (weighted average)', 'CG and CP stability check'],
        ['Speed × time', 'Ultrasonic height sensor: distance = 0.0343 × time ÷ 2'],
    ], [5 * cm, 12 * cm]))

    doc = SimpleDocTemplate(OUT, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm,
                            topMargin=1.8 * cm, bottomMargin=2 * cm,
                            title='Waste-Material Rockets: Build Guide',
                            author='Class 9 space + maths project')
    doc.build(s, onFirstPage=on_page, onLaterPages=on_page)
    print('wrote', OUT)


if __name__ == '__main__':
    build()
