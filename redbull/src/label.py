"""Label artwork for the 250 ml slim can (original layout, spec render).

The brand mark is the supplied SVG file, rasterised as is: never redrawn, recoloured or distorted.
Writes three maps that share one UV layout (u = angle around the can, v = height):
  label_color.png   base colour
  label_metal.png   metallic (bare aluminium 1.0, inks over metal 0.88, white base coat 0)
  label_rough.png   roughness
Front centre of the can is u = 0.75 (faces the camera, -Y in Blender).
"""
import io
import os
import sys

import cairosvg
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(ROOT, "assets")
CIRC = 2 * np.pi * 26.5          # mm
H = 134.0                        # mm (v = z / H)
W = 4096
PX = W / CIRC                    # px per mm
HP = int(round(H * PX))
FONT = "/usr/share/fonts/opentype/inter/"

NAVY = (24, 36, 78)
NAVY_D = (14, 22, 52)
RED = (219, 10, 64)
SILVER = (214, 216, 222)
WHITE = (242, 242, 238)

Z_SPLIT = 64.0   # mm: navy below, bare silver above


def y_of(z):
    return int(round((H - z) * PX))


def x_of(u):
    return int(round(u * W))


def font(name, mm):
    return ImageFont.truetype(FONT + name, max(6, int(round(mm * PX))))


def mark(width_px):
    png = cairosvg.svg2png(url=os.path.join(A, "red_bull_mark.svg"), output_width=width_px)
    return Image.open(io.BytesIO(png)).convert("RGBA")


def text_centered(d, u, z, s, f, fill, spacing=0, stroke=0, dx=0, dy=0):
    kw = dict(font=f, fill=fill, stroke_width=stroke, stroke_fill=fill)
    if spacing:
        w = sum(d.textlength(c, font=f) for c in s) + spacing * (len(s) - 1)
        x = x_of(u) - w / 2 + dx
        for c in s:
            d.text((x, y_of(z) + dy), c, anchor="ls", **kw)
            x += d.textlength(c, font=f) + spacing
    else:
        d.text((x_of(u) + dx, y_of(z) + dy), s, anchor="ms", **kw)


# PBR per the soda-can reference guide: printed ink over aluminium metallic 0.85-1.0 (225/255 = 0.88),
# roughness 0.20-0.30; bare aluminium metallic 1.0 / roughness 0.20. White ink stays a non-metallic opaque coat.
INK_M = 225
FLAVORS = {
    # name: (descriptor, band colour, dark foot, text colour, text is white base coat?)
    "energy": ("ENERGY DRINK", NAVY, NAVY_D, WHITE, True),
    "cola": ("SIMPLY COLA", (92, 40, 26), (58, 24, 16), WHITE, True),
    "ginger_ale": ("GINGER ALE", (196, 120, 38), (140, 80, 22), WHITE, True),
    "bitter_lemon": ("BITTER LEMON", (236, 204, 40), (196, 160, 20), NAVY_D, False),
    "tonic": ("TONIC WATER", (24, 128, 132), (14, 88, 92), WHITE, True),
}


def build(flavor="energy"):
    desc, BAND, BAND_D, TXT, TXT_WHITE = FLAVORS[flavor]
    col = Image.new("RGB", (W, HP), SILVER)
    met = Image.new("L", (W, HP), 255)
    rgh = Image.new("L", (W, HP), 52)
    dc, dm, dr = ImageDraw.Draw(col), ImageDraw.Draw(met), ImageDraw.Draw(rgh)

    def band(z0, z1, rgb, m, r):
        y0, y1 = y_of(z1), y_of(z0)
        dc.rectangle([0, y0, W, y1], fill=rgb)
        dm.rectangle([0, y0, W, y1], fill=m)
        dr.rectangle([0, y0, W, y1], fill=r)

    # navy lower body (ink over metal), with a darker foot, and the bottom dome left bare
    band(5.5, Z_SPLIT, BAND, INK_M, 66)
    band(5.5, 14.0, BAND_D, INK_M, 70)
    # pinstripes at the split: red over thin white
    band(Z_SPLIT - 0.2, Z_SPLIT + 1.2, RED, INK_M, 70)
    band(Z_SPLIT - 1.2, Z_SPLIT - 0.2, WHITE, 0, 90)
    band(14.0, 14.5, SILVER, 255, 52)
    # thin navy rule near the shoulder
    band(108.0, 108.6, NAVY, INK_M, 66)

    # vertical facet lines in the navy, an original rhythm that catches light (slightly glossier ink)
    for k in range(48):
        u = k / 48
        x = x_of(u)
        dr.line([x, y_of(Z_SPLIT - 1.2), x, y_of(14.5)], fill=60, width=3)

    def put_mark(u, zc, w_mm):
        m = mark(int(w_mm * PX))
        x = x_of(u) - m.width // 2
        y = y_of(zc) - m.height // 2
        a = m.split()[3]
        col.paste(m.convert("RGB"), (x, y), a)
        met.paste(INK_M, (x, y, x + m.width, y + m.height), a)
        rgh.paste(70, (x, y, x + m.width, y + m.height), a)

    for u in (0.75, 0.25):  # front and back
        put_mark(u, 86.0, 40.0)

        # typed wordmark and descriptor in white base coat (not the brand's lettering)
        def white_text(z, s, f, spacing=0):
            # legibility under a specular streak: a thin dark keyline plus a soft drop shadow,
            # printed as dark ink (non-white, lower gloss) under the light lettering
            if TXT_WHITE:
                nonlocal col
                k = max(2, int(0.16 * PX))
                m = Image.new("L", (W, HP), 0)
                dm_ = ImageDraw.Draw(m)
                sh = Image.new("L", (W, HP), 0)
                ds_ = ImageDraw.Draw(sh)
                text_centered(dm_, u, z, s, f, 255, spacing, stroke=k)
                text_centered(ds_, u, z, s, f, 255, spacing, stroke=k, dx=int(0.30 * PX), dy=int(0.38 * PX))
                sh = sh.filter(ImageFilter.GaussianBlur(0.35 * PX)).point(lambda v: int(v * 0.75))
                a = np.maximum(np.array(m, np.float32), np.array(sh, np.float32))[..., None] / 255.0
                ink = np.array(BAND_D, np.float32) * 0.35
                c = np.array(col, np.float32)
                col = Image.fromarray((c * (1 - a) + ink * a).astype(np.uint8))
                rr = np.array(rgh, np.float32)
                rgh.paste(Image.fromarray((rr * (1 - a[..., 0]) + 72 * a[..., 0]).astype(np.uint8)))
                mm = np.array(met, np.float32)
                met.paste(Image.fromarray((mm * (1 - a[..., 0]) + INK_M * a[..., 0]).astype(np.uint8)))
            tm = 0 if TXT_WHITE else INK_M
            for img, fill in ((col, TXT), (met, tm), (rgh, 72)):
                text_centered(ImageDraw.Draw(img), u, z, s, f, fill, spacing)
            return col

        col = white_text(44.0, "Red Bull", font("Inter-ExtraBold.otf", 9.0))
        dc = ImageDraw.Draw(col)
        col = white_text(34.5, desc, font("Inter-Bold.otf", 3.4), spacing=int(0.9 * PX))
        col = white_text(18.0, "250 ml", font("Inter-Medium.otf", 3.0))
        dc = ImageDraw.Draw(col)

    # side panels (u = 0 / 0.5): small print, all in white over navy
    small = font("Inter-Medium.otf", 1.45)
    tiny = font("Inter-Medium.otf", 1.15)
    lines = ["SPEC RENDER", "NOT AFFILIATED WITH OR ENDORSED BY RED BULL", "",
             "Product artwork for presentation only.", "Model and label layout: original.",
             "", "SERVE WELL CHILLED"]
    for u0 in (0.0, 0.5):
        for i, s in enumerate(lines):
            for img, fill in ((col, TXT), (met, 0 if TXT_WHITE else INK_M), (rgh, 72)):
                d = ImageDraw.Draw(img)
                for uu in (u0, u0 + 1.0, u0 - 1.0):
                    text_centered(d, uu, 56.0 - i * 2.6, s, small if i < 2 else tiny, fill)
    # a generic barcode block on one side (random bars, encodes nothing)
    rng = np.random.default_rng(7)
    bx, bz = x_of(0.5) - int(9 * PX), 30.0
    dc.rectangle([bx - 12, y_of(bz + 9.5), bx + int(18 * PX) + 12, y_of(bz - 1)], fill=WHITE)
    dm.rectangle([bx - 12, y_of(bz + 9.5), bx + int(18 * PX) + 12, y_of(bz - 1)], fill=0)
    x = bx
    while x < bx + int(18 * PX) - 10:
        w = int(rng.integers(1, 4) * PX * 0.25)
        if rng.random() < 0.55:
            dc.rectangle([x, y_of(bz + 8.5), x + w, y_of(bz)], fill=(20, 20, 24))
        x += w + int(PX * 0.25)

    # brushed-aluminium variation in the bare silver: fine horizontal streaks in roughness
    r = np.array(rgh, np.float32)
    streak = rng.normal(0, 1, (HP, 1)).astype(np.float32)
    streak = np.repeat(streak, W, 1)
    streak = streak + 0.4 * rng.normal(0, 1, (HP, W)).astype(np.float32)
    bare = np.array(met) > 250
    r[bare] += 5.0 * streak[bare]
    rgh = Image.fromarray(np.clip(r, 0, 255).astype(np.uint8))

    os.makedirs(A, exist_ok=True)
    out = os.path.join(A, os.environ.get("LABEL_SET", "labels"), flavor)
    os.makedirs(out, exist_ok=True)
    col.save(os.path.join(out, "color.png"))
    met.save(os.path.join(out, "metal.png"))
    rgh.save(os.path.join(out, "rough.png"))
    col.resize((W // 8, HP // 8), Image.LANCZOS).save(os.path.join(out, "preview.png"))
    print("label", flavor, W, HP)


if __name__ == "__main__":
    for f in (sys.argv[1:] or FLAVORS):
        build(f)
