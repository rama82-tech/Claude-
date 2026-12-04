"""15 s burst spot from rendered plates (blender_can_splash_burst.py -> build/plates/): layered 2.5D camera moves with
true depth parallax, animated ripples, arch shimmer, drifting droplets, highlight sweep, surge pulse, end card.

Plates: main (full scene) + clean (same frame, no can) + macro (bull/condensation), each with inverse depth and
can / water / pool masks. The can (and its pool reflection) is a separate layer over the clean plate, so it can slide
in and parallax against the arch without any painted-in background.

python3 src/compose_burst_video.py [9x16|1x1|4x5|all]  ->  out/RedBull_burst_spot_<aspect>.mp4  (with build/audio_burst.wav)

  0-2      black -> fast push into the water arch, droplets drifting, ripples start   (hook, no logo)
  2-6      ripples travel out from the can, arch shimmers, the can slides into frame (slow push-in, parallax)
  6-10     macro: condensation, the bull, a chrome highlight sweeping                  (macro push-in)
  10-12.5  pull back to the full scene, water-surge pulse on the beat (10.5 s)        (pull-out)
  12.5-15  end card: mark, one line, thin bull-pink accent                            (static)
"""
import io
import math
import os
import subprocess
import sys

import cairosvg
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.environ.get("BURST_PLATES", os.path.join(ROOT, "build", "plates"))
FPS = 24
DUR = 15.0
NF = int(DUR * FPS)
T_SURGE = 10.5
FONT = "/usr/share/fonts/opentype/inter/"
PINK = (219, 10, 64)
LINE = "Ice cold. Fully charged."
ASPECTS = {"9x16": (1080, 1920), "1x1": (1080, 1080), "4x5": (1080, 1350)}
rng = np.random.default_rng(23)


def rd(name, flag=cv2.IMREAD_UNCHANGED):
    a = cv2.imread(os.path.join(P, name), flag)
    if a is None:
        raise SystemExit("missing plate " + name)
    return a


def rgb(name):
    a = rd(name)
    return cv2.cvtColor(a, cv2.COLOR_BGR2RGB).astype(np.float32) / (65535.0 if a.dtype == np.uint16 else 255.0)


def gray16(name):
    return rd(name).astype(np.float32) / 65535.0


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    t = t * t * (3 - 2 * t)
    return t.astype(np.float32) if isinstance(t, np.ndarray) and t.ndim else float(t)


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def ease_out(t, p=3):
    t = min(max(t, 0.0), 1.0)
    return 1 - (1 - t) ** p


def ease_in_out(t):
    t = min(max(t, 0.0), 1.0)
    return 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def noise_field(h, w, cells, seed):
    r = np.random.default_rng(seed).normal(0, 1, (cells[1], cells[0])).astype(np.float32)
    f = cv2.resize(r, (w, h), interpolation=cv2.INTER_CUBIC)
    return f / (np.abs(f).max() + 1e-6)


# ---------------------------------------------------------------- plates
main = rgb("main.png")
macro = rgb("macro.png")
Hm, Wm = main.shape[:2]
inv_main = gray16("main/depth_0011.png")
m_can = gray16("main/mask1_0011.png")
# the clean plate (no can) is rendered only inside CLEAN_BORDER (x0, x1, y0, y1, normalised, y from the bottom; must
# match render_burst_plates.sh); outside it, it is identical to the main plate
CLEAN_BORDER = (0.34, 0.66, 0.0, 0.67)
_yy, _xx = np.mgrid[0:Hm, 0:Wm].astype(np.float32)
_bx0, _bx1 = CLEAN_BORDER[0] * Wm, CLEAN_BORDER[1] * Wm
_by0, _by1 = (1 - CLEAN_BORDER[3]) * Hm, (1 - CLEAN_BORDER[2]) * Hm
_fe = 24.0 * Wm / 2160
WB = (np.clip((_xx - _bx0) / _fe, 0, 1) * np.clip((_bx1 - _xx) / _fe, 0, 1) *
      np.clip((_yy - _by0) / _fe, 0, 1) * np.clip((_by1 - _yy) / _fe + (_by1 >= Hm - 1), 0, 1)).astype(np.float32)


def merged(a_main, a_clean):
    w = WB if a_main.ndim == 2 else WB[..., None]
    return a_main * (1 - w) + a_clean * w


clean = merged(main, rgb("clean.png"))
inv_bg = merged(inv_main, gray16("clean/depth_0011.png"))
m_spl = merged(gray16("main/mask2_0011.png"), gray16("clean/mask2_0011.png"))
m_pool = merged(gray16("main/mask3_0011.png"), gray16("clean/mask3_0011.png"))
m_can_macro = gray16("macro/mask1_0011.png")
Hc, Wc = macro.shape[:2]
SC = Wm / 2160.0                                   # pixel constants below are tuned for the 2160-wide master

ys, xs = np.nonzero(m_can > 0.5)
CAN_X, CAN_TOP, CAN_BASE = float(xs.mean()), float(ys.min()), float(ys.max())
CAN_HW = float(xs.max() - xs.min()) / 2
INV_CAN = float(np.median(inv_main[m_can > 0.5]))
BURST = (CAN_X, CAN_BASE - (0.078 / 0.134) * (CAN_BASE - CAN_TOP))
DMAX = float(np.abs(inv_bg - INV_CAN).max())                   # largest inverse-depth difference to the focus
print("can x %.0f top %.0f base %.0f  inv %.3f" % (CAN_X, CAN_TOP, CAN_BASE, INV_CAN))

# can layer = can + its reflection in the pool (where the full render differs from the can-free one)
diff = cv2.GaussianBlur(np.abs(main - clean).max(axis=2), (0, 0), 1.5)
yy, xx = np.mgrid[0:Hm, 0:Wm].astype(np.float32)
refl_zone = (yy > CAN_BASE - 6) & (np.abs(xx - CAN_X) < CAN_HW * 1.7)
a_can = np.maximum(m_can, smooth(0.035, 0.11, diff) * refl_zone)
a_can = cv2.GaussianBlur(a_can, (0, 0), 0.7)
can_pm = np.dstack([main * a_can[..., None], a_can])           # premultiplied RGBA

NZ = [noise_field(Hm, Wm, (18, 32), s) for s in (1, 2, 3, 4)]      # slow refraction / shimmer fields
NZH = [noise_field(Hm, Wm, (90, 160), s) for s in (5, 6)]          # sparkle


def remap(src, x, y, border=cv2.BORDER_REFLECT_101):
    return cv2.remap(src, np.asarray(x, np.float32), np.asarray(y, np.float32), cv2.INTER_LINEAR,
                     borderMode=border, borderValue=0)


def half(a):
    return cv2.resize(a, (a.shape[1] // 2, a.shape[0] // 2), interpolation=cv2.INTER_AREA)


# mip level 1 for strong minification (zoomed-out framings)
L1 = {k: half(v) for k, v in dict(clean=clean, can=can_pm).items()}

# ---------------------------------------------------------------- droplets drifting in front of / around the arch
NDROP = 140
DROP = dict(x=rng.uniform(0, Wm, NDROP), y=rng.uniform(0, Hm * 0.72, NDROP),
            r=SC * (2.0 + 9.0 * rng.random(NDROP) ** 3),
            par=rng.uniform(0.4, 1.8, NDROP), vx=SC * rng.normal(0, 6, NDROP), vy=SC * rng.uniform(10, 45, NDROP),
            ph=rng.uniform(0, 6.28, NDROP))


def draw_drops(out, t, ox, oy, s, cx0, cy0, strength):
    if strength <= 0:
        return out
    h, w = out.shape[:2]
    lay = np.zeros((h, w), np.float32)
    big = np.zeros((h, w), np.float32)
    for i in range(NDROP):
        x = DROP["x"][i] + DROP["vx"][i] * t - ox * DROP["par"][i] * 0.6
        y = DROP["y"][i] + DROP["vy"][i] * t - oy * DROP["par"][i] * 0.6
        u, v = (x - cx0) / s, (y - cy0) / s
        r = DROP["r"][i] / s * (1 + 0.4 * DROP["par"][i])
        if not (-20 < u < w + 20 and -20 < v < h + 20):
            continue
        tw = 0.65 + 0.35 * math.sin(3.0 * t + DROP["ph"][i])
        tgt = big if r > 5 else lay
        cv2.circle(tgt, (int(u * 4), int(v * 4)), max(1, int(r * 4)), 0.35 * tw, -1, cv2.LINE_AA, 2)
        cv2.circle(tgt, (int((u - r * 0.35) * 4), int((v - r * 0.35) * 4)), max(1, int(r * 1.4)), 0.9 * tw, -1,
                   cv2.LINE_AA, 2)
    big = cv2.GaussianBlur(big, (0, 0), 3.0)
    lay = cv2.GaussianBlur(lay, (0, 0), 0.6) + big
    tint = np.array([0.80, 0.90, 1.0], np.float32)
    return out + lay[..., None] * tint * strength


# ---------------------------------------------------------------- camera per frame
def lerp(a, b, k):
    return a + (b - a) * k


def camera(t, aspect):
    """-> zoom (rel. to width), centre (normalised master), parallax offset (px per unit inv-depth), can slide (px),
    ripple amplitude, surge pulse, droplet strength"""
    sq = aspect != "9x16"
    if t < 2.0:                                     # hook: fast push into the arch top, no logo
        k = ease_out(t / 2.0, 3)
        z = lerp(2.0, 2.8, k)
        c = (0.5 + 0.02 * k, lerp(0.235, 0.215, k))
        par = (lerp(-260, 120, k), lerp(-120, 60, k))
        return z, c, par, 0.0, smooth(0.2, 1.6, t), 0.0, 1.0
    if t < 6.0:                                     # can slides in, slow push-in with parallax
        u = (t - 2.0) / 4.0
        z = lerp(1.24, 1.38, ease_in_out(u))
        c = (0.5, lerp(0.53, 0.505, u)) if not sq else (0.5, lerp(0.47, 0.455, u))
        # parallax sized to the window's margin (DMAX * |par| <= margin), so nothing is sampled past the plate
        par = (lerp(-380, 320, ease_in_out(u)), lerp(-60, 30, u))
        slide = lerp(1500.0, 0.0, ease_out((t - 2.0) / 2.6, 3))
        return z, c, par, slide, 1.0, 0.0, 0.8
    if t < 10.0:                                    # macro (separate plate)
        return None
    u = (t - 10.0) / 2.5                            # pull-out to the full scene, surge on the beat
    z = lerp(2.0, 1.0, ease_out(u * 1.15, 3))
    c0 = (0.5, 0.55)
    c1 = (0.5, 0.5) if not sq else (0.5, 0.445)
    c = (lerp(c0[0], c1[0], ease_out(u * 1.15)), lerp(c0[1], c1[1], ease_out(u * 1.15)))
    par = (lerp(300, -150, ease_out(u)), lerp(80, -20, u))
    surge = math.exp(-max(t - T_SURGE, 0) / 0.35) * (t >= T_SURGE - 0.02) * smooth(T_SURGE - 0.04, T_SURGE, t)
    return z, c, par, 0.0, 1.0, float(surge), 1.0


def ripple(mx, my, t, cx, cy, amp, extra_ring_t=None):
    """vertical displacement (master px) of the pool reflection: rings travelling out from the can's base."""
    dx, dy = mx - cx, (my - cy) / 0.11
    r = np.sqrt(dx * dx + dy * dy)
    lam, speed = 150.0 * SC, 260.0 * SC
    ph = 2 * np.pi * (r - speed * t) / lam
    d = amp * 5.0 * SC * np.sin(ph) * np.exp(-r / (1100.0 * SC))
    if extra_ring_t is not None and extra_ring_t >= 0:
        front = speed * 2.2 * extra_ring_t
        d += 14.0 * SC * np.exp(-((r - front) / (90.0 * SC)) ** 2) * np.sin(2 * np.pi * (r - front) / (120.0 * SC)) * \
            math.exp(-extra_ring_t / 1.2)
    return d


def wide_frame(t, aspect, W, H):
    z, c, par, slide, ramp, surge, dropk = camera(t, aspect)
    par, slide = (par[0] * SC, par[1] * SC), slide * SC
    s = Wm / (z * W)                                # master px per output px
    hh = H * s / 2
    cxp = c[0] * Wm
    cyp = min(max(c[1] * Hm, hh), Hm - hh)
    # surge camera shake
    if surge > 0:
        cxp += surge * 10 * SC * math.sin(t * 71)
        cyp += surge * 8 * SC * math.sin(t * 53 + 1)
    u = np.arange(W, dtype=np.float32)
    v = np.arange(H, dtype=np.float32)
    mx = cxp + (u[None, :] - W / 2) * s + np.zeros((H, 1), np.float32)
    my = cyp + (v[:, None] - H / 2) * s + np.zeros((1, W), np.float32)
    S = lambda a: remap(a, mx, my)
    # keep every parallax shift inside the plate: scale the offset down where the window has no margin left
    # (sampling past the plate edge is what smears edge pixels into horizontal streaks)
    mxa, mya = cxp - W / 2 * s, cyp - H / 2 * s
    marg_x = max(0.0, min(mxa, Wm - (mxa + W * s)) - 2)
    marg_y = max(0.0, min(mya, Hm - (mya + H * s)) - 2)
    par = (par[0] * min(1.0, marg_x / max(DMAX * abs(par[0]), 1e-6)),
           par[1] * min(1.0, marg_y / max(DMAX * abs(par[1]), 1e-6)))
    invd = S(inv_bg)
    pool = S(m_pool)
    spl = S(m_spl)
    # background: depth parallax + ripples + arch shimmer (refraction wobble) + surge expansion
    w = 2 * np.pi * t
    n1 = S(NZ[0]) * math.cos(0.35 * w) + S(NZ[1]) * math.sin(0.35 * w)
    n2 = S(NZ[2]) * math.cos(0.3 * w + 1) + S(NZ[3]) * math.sin(0.3 * w + 1)
    dxp = (invd - INV_CAN) * par[0]
    dyp = (invd - INV_CAN) * par[1]
    can_x = CAN_X + slide
    ring_t = (t - T_SURGE) if surge > 0 else None
    rip = ripple(mx, my, t, can_x, CAN_BASE, ramp, ring_t) * pool
    sx = spl * 3.0 * SC * n1
    sy = spl * 3.0 * SC * n2
    if surge > 0:
        bx, by = mx - BURST[0], my - BURST[1]
        sx -= spl * bx * 0.045 * surge
        sy -= spl * by * 0.045 * surge
    bx_ = mx - dxp - sx
    by_ = my - dyp - sy - rip
    lvl = 1 if s > 1.45 else 0
    src = L1["clean"] if lvl else clean
    f = 0.5 if lvl else 1.0
    bg = remap(src, bx_ * f, by_ * f)
    # shimmer / sparkle on the bright parts of the water, brighter on the surge
    lum = bg @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    hl = smooth(0.35, 0.85, lum)
    sp = S(NZH[0]) * math.cos(1.7 * w) + S(NZH[1]) * math.sin(1.7 * w)
    bg = bg * (1 + (spl * hl * (0.28 * np.maximum(sp, 0) + 0.10 * n1 + 0.6 * surge))[..., None])
    bg = bg * (1 + (pool * 0.10 * np.sin(2 * np.pi * (np.sqrt((mx - can_x) ** 2 + ((my - CAN_BASE) / 0.11) ** 2)
                                                        - 260 * SC * t) / (150 * SC)) * ramp))[..., None]
    # can layer (+ reflection, which ripples too); it sits at the focus depth, so parallax 0, plus the slide
    ry = rip * (my > CAN_BASE + 2)
    srcc = L1["can"] if lvl else can_pm
    cl = remap(srcc, (mx - slide) * f, (my - ry) * f, cv2.BORDER_CONSTANT)
    out = cl[..., :3] + bg * (1 - cl[..., 3:4])
    out = draw_drops(out, t, dxp.mean() * 0 + par[0] * 0.02, par[1] * 0.02, s, cxp - W / 2 * s, cyp - H / 2 * s,
                     dropk)
    return out


def macro_frame(t, aspect, W, H):
    u = (t - 6.0) / 4.0
    z = lerp(1.0, 1.17, ease_in_out(u))
    s = Wc / (z * W)
    hh = H * s / 2
    cxp = Wc * lerp(0.5, 0.52, u)
    cyp = min(max(Hc * lerp(0.53, 0.48, u), hh), Hc - hh)
    uu = np.arange(W, dtype=np.float32)
    vv = np.arange(H, dtype=np.float32)
    mx = cxp + (uu[None, :] - W / 2) * s + np.zeros((H, 1), np.float32)
    my = cyp + (vv[:, None] - H / 2) * s + np.zeros((1, W), np.float32)
    img = remap(macro, mx, my)
    mk = remap(m_can_macro, mx, my)
    # chrome highlight: a soft diagonal band sweeping left -> right, sparkling on the beads
    p = lerp(-0.35, 1.35, ease_in_out((t - 6.9) / 2.2))
    band = np.exp(-(((mx / Wc) * 0.85 + (my / Hc) * 0.35 - p) / 0.09) ** 2)
    lum = img @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    spark = smooth(0.45, 0.95, lum)
    add = band * mk * (0.22 + 1.1 * spark)
    img = img + add[..., None] * np.array([0.95, 0.97, 1.0], np.float32)
    return img


def end_card(t, W, H):
    k = (t - 12.5)
    img = np.zeros((H, W, 3), np.float32)
    yy_, xx_ = np.mgrid[0:H, 0:W].astype(np.float32)
    r = np.sqrt(((xx_ - W / 2) / W) ** 2 + ((yy_ - H * 0.47) / H) ** 2 * 1.6)
    img += (np.array([0.020, 0.030, 0.070], np.float32) * np.clip(1.2 - r * 1.6, 0, 1)[..., None])
    pil = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).convert("RGBA")
    a_mark = ease(k / 0.6)
    mw = int(W * 0.46 * lerp(0.96, 1.0, ease_out(k / 0.8)))
    png = cairosvg.svg2png(url=os.path.join(ROOT, "assets", "red_bull_mark.svg"), output_width=mw)
    mark = Image.open(io.BytesIO(png)).convert("RGBA")       # official mark, unmodified
    al = mark.split()[3].point(lambda v: int(v * a_mark))
    mark.putalpha(al)
    cy = int(H * 0.43)
    pil.alpha_composite(mark, (W // 2 - mark.width // 2, cy - mark.height // 2))
    d = ImageDraw.Draw(pil)
    fs = int(W * 0.052)
    f1 = ImageFont.truetype(FONT + "Inter-Bold.otf", fs)
    ty = cy + mark.height // 2 + int(H * 0.05)
    a_txt = ease((k - 0.35) / 0.5)
    d.text((W // 2, ty), LINE, font=f1, fill=(240, 240, 236, int(255 * a_txt)), anchor="mm")
    lw = int(W * 0.30 * ease_out((k - 0.55) / 0.6))
    ly = ty + int(fs * 1.05)
    if lw > 0:
        d.rectangle([W // 2 - lw // 2, ly, W // 2 + lw // 2, ly + max(2, W // 400)], fill=PINK + (255,))
    f2 = ImageFont.truetype(FONT + "Inter-Medium.otf", int(W * 0.017))
    d.text((W // 2, H - int(H * 0.04)), "Spec render  ·  not affiliated with or endorsed by Red Bull", font=f2,
           fill=(150, 152, 160, int(200 * a_txt)), anchor="mm")
    return np.asarray(pil.convert("RGB"), np.float32) / 255.0


def grade(img, W, H):
    img = np.clip(img, 0, None)
    img = img / (1 + 0.12 * img)                                  # gentle highlight roll-off
    img = smooth(-0.02, 1.0, img) * 0.35 + img * 0.65              # a touch of contrast
    yy_, xx_ = np.ogrid[0:H, 0:W]
    vig = 1 - 0.28 * (((xx_ - W / 2) / (W / 2)) ** 2 * 0.6 + ((yy_ - H / 2) / (H / 2)) ** 2 * 0.4)
    img = img * vig[..., None].astype(np.float32)
    img += rng.normal(0, 0.006, img.shape[:2]).astype(np.float32)[..., None]
    return img


def frame(i, aspect):
    W, H = ASPECTS[aspect]
    t = i / FPS
    if t < 6.0 or 10.0 <= t < 12.5:
        img = wide_frame(t, aspect, W, H)
    elif t < 10.0:
        img = macro_frame(t, aspect, W, H)
    else:
        img = end_card(t, W, H)
    if t < 12.5:
        img = grade(img, W, H)
    fade = 1.0
    fade *= ease(t / 0.30)                                         # in from black
    if 12.2 <= t < 12.5:
        fade *= 1 - ease((t - 12.2) / 0.3)                         # dip to black into the end card
    if t >= 14.3:
        fade *= 1 - ease((t - 14.3) / 0.7)
    if t < 2.0 and t > 1.94:
        pass
    return np.clip(img * fade, 0, 1)


def render(aspect):
    W, H = ASPECTS[aspect]
    out = os.path.join(ROOT, "out", f"RedBull_burst_spot_{aspect}.mp4")
    audio = os.path.join(ROOT, "build", "audio_burst.wav")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
           "-r", str(FPS), "-i", "-", "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "libx264",
           "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-shortest",
           "-movflags", "+faststart", out]
    pr = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(NF):
        img = frame(i, aspect)
        pr.stdin.write((img * 255 + 0.5).astype(np.uint8).tobytes())
        if i % 48 == 0:
            print(aspect, i, flush=True)
    pr.stdin.close()
    pr.wait()
    print("wrote", out)


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    if which == "stills":                                          # contact sheet of key moments
        for asp in ("9x16",):
            W, H = ASPECTS[asp]
            ts = [0.6, 1.9, 2.5, 3.6, 5.5, 6.5, 8.0, 9.5, 10.3, 10.6, 12.0, 13.8]
            ims = [cv2.resize((frame(int(tt * FPS), asp) * 255).astype(np.uint8), (W // 4, H // 4)) for tt in ts]
            sheet = np.vstack([np.hstack(ims[r * 6:(r + 1) * 6]) for r in range(2)])
            cv2.imwrite(os.path.join(ROOT, "build", "burst_spot_sheet.png"), cv2.cvtColor(sheet, cv2.COLOR_RGB2BGR))
            print("sheet")
    else:
        for asp in (ASPECTS if which == "all" else [which]):
            render(asp)
