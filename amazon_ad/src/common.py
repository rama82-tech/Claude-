"""Shared helpers for the 'From A to Z' spec ad renderer.

Everything is drawn in float32 RGB (0..1). Layers are premultiplied RGBA float32.
The orange light line is drawn by ONE function: draw_light().
"""
import math
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
FPS = 60

# ---------------------------------------------------------------- layout
class Layout:
    def __init__(self, portrait=False):
        self.portrait = portrait
        self.W, self.H = (1080, 1920) if portrait else (1920, 1080)
        self.cx, self.cy = self.W / 2, self.H / 2
        self.u = min(self.W, self.H) / 1080.0  # unit scale


L = Layout(False)


def set_layout(portrait):
    global L
    L.__init__(portrait)


# ---------------------------------------------------------------- colours
def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


STAGE = hexc("#070707")
SQUID = hexc("#232F3E")
ORANGE = hexc("#FF9900")
HOT = hexc("#FFE2B0")
APP_BG = hexc("#0F1111")
CARD = hexc("#212426")
BUY = hexc("#FFA41C")
CART = hexc("#FFD814")
WHITE = np.ones(3, np.float32)
TEXT_DIM = hexc("#A7ACB0")
GREEN = hexc("#2BA84A")
LINK = hexc("#5FB7D4")

# ---------------------------------------------------------------- easing
def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def seg(t, a, b):
    """0..1 progress of t through [a, b]."""
    if b <= a:
        return 1.0 if t >= b else 0.0
    return clamp((t - a) / (b - a))


def lerp(a, b, k):
    return a + (b - a) * k


def smooth(k):
    return k * k * (3 - 2 * k)


def ease_io(k):  # cubic in-out
    return 4 * k ** 3 if k < 0.5 else 1 - (-2 * k + 2) ** 3 / 2


def ease_io5(k):  # quint in-out (long eases)
    return 16 * k ** 5 if k < 0.5 else 1 - (-2 * k + 2) ** 5 / 2


def ease_out(k, p=3):
    return 1 - (1 - k) ** p


def ease_in(k, p=3):
    return k ** p


def ease_expo_out(k):
    return 1.0 if k >= 1 else 1 - 2 ** (-10 * k)


def ease_back(k, s=1.4):
    k -= 1
    return k * k * ((s + 1) * k + s) + 1


def spring(k, damp=6.0, freq=2.2):
    """0 -> 1 with a soft settle overshoot."""
    if k <= 0:
        return 0.0
    return 1 - math.exp(-damp * k) * math.cos(freq * math.pi * k)


# ---------------------------------------------------------------- fonts / text
FONT_DIR = Path("/usr/share/fonts/opentype/inter")
# SF Pro is not installable here; Inter Display is the closest free stand-in.
FONTS = {
    "display_bold": FONT_DIR / "InterDisplay-Bold.otf",
    "display_semi": FONT_DIR / "InterDisplay-SemiBold.otf",
    "display_med": FONT_DIR / "InterDisplay-Medium.otf",
    "text": FONT_DIR / "Inter-Regular.otf",
    "text_med": FONT_DIR / "Inter-Medium.otf",
    "text_semi": FONT_DIR / "Inter-SemiBold.otf",
    "text_bold": FONT_DIR / "Inter-Bold.otf",
}


@lru_cache(maxsize=256)
def font(name, size):
    return ImageFont.truetype(str(FONTS[name]), int(round(size)))


@lru_cache(maxsize=2048)
def text_layer(txt, fname, size, color=(1.0, 1.0, 1.0), tracking=0.0):
    """Return premultiplied RGBA float32 image of a text run + (ox, oy) baseline offset info.

    Image origin is the text's top-left of the ink box; returns (img, asc) where asc is
    the distance from the image top to the baseline."""
    f = font(fname, size)
    asc, desc = f.getmetrics()
    pad = int(size * 0.25) + 4
    if tracking == 0:
        w = int(f.getlength(txt)) + 2 * pad
    else:
        w = int(sum(f.getlength(c) for c in txt) + tracking * size * len(txt)) + 2 * pad
    h = asc + desc + 2 * pad
    im = Image.new("L", (max(w, 1), h), 0)
    d = ImageDraw.Draw(im)
    if tracking == 0:
        d.text((pad, pad), txt, font=f, fill=255)
    else:
        x = pad
        for c in txt:
            d.text((x, pad), c, font=f, fill=255)
            x += f.getlength(c) + tracking * size
    a = np.asarray(im, np.float32) / 255.0
    rgba = np.zeros((h, w, 4), np.float32)
    col = np.array(color, np.float32)
    rgba[..., :3] = a[..., None] * col
    rgba[..., 3] = a
    rgba.setflags(write=False)
    return rgba, pad, pad + asc  # img, left pad, baseline y within img


def text_width(txt, fname, size, tracking=0.0):
    f = font(fname, size)
    if tracking == 0:
        return f.getlength(txt)
    return sum(f.getlength(c) for c in txt) + tracking * size * len(txt)


def draw_text(dst, txt, fname, size, x, y, color=(1, 1, 1), alpha=1.0, anchor="ls",
              tracking=0.0, scale=1.0):
    """Draw text. (x, y) is the baseline point; anchor 'ls' left, 'ms' middle, 'rs' right."""
    img, pad, base = text_layer(txt, fname, float(size), tuple(float(c) for c in color), tracking)
    w = text_width(txt, fname, size, tracking)
    ax = {"l": 0, "m": 0.5, "r": 1.0}[anchor[0]] * w
    blit(dst, img, x - (pad + ax) * scale, y - base * scale, scale=scale, alpha=alpha)


# ---------------------------------------------------------------- compositing
def blank(h=None, w=None):
    return np.zeros((h or L.H, w or L.W, 3), np.float32)


def blit(dst, img, x, y, scale=1.0, alpha=1.0, rot=0.0, add=False):
    """Composite premultiplied RGBA `img` onto dst with top-left at (x, y) (pre-rotation),
    uniform scale and rotation (degrees, about the image centre)."""
    if alpha <= 0.002:
        return
    h, w = img.shape[:2]
    H, W = dst.shape[:2]
    if rot == 0.0 and abs(scale - 1.0) < 1e-6 and abs(x - round(x)) < 1e-3 and abs(y - round(y)) < 1e-3:
        xi, yi = int(round(x)), int(round(y))
        x0, y0, x1, y1 = max(xi, 0), max(yi, 0), min(xi + w, W), min(yi + h, H)
        if x1 <= x0 or y1 <= y0:
            return
        src = img[y0 - yi:y1 - yi, x0 - xi:x1 - xi]
        _comp(dst[y0:y1, x0:x1], src, alpha, add)
        return
    # general affine
    cxs, cys = w / 2, h / 2
    M = cv2.getRotationMatrix2D((cxs, cys), -rot, scale)
    M[0, 2] += x + cxs * scale - cxs
    M[1, 2] += y + cys * scale - cys
    corners = np.array([[0, 0, 1], [w, 0, 1], [0, h, 1], [w, h, 1]], np.float32) @ M.T
    x0 = int(max(math.floor(corners[:, 0].min()) - 1, 0))
    y0 = int(max(math.floor(corners[:, 1].min()) - 1, 0))
    x1 = int(min(math.ceil(corners[:, 0].max()) + 1, W))
    y1 = int(min(math.ceil(corners[:, 1].max()) + 1, H))
    if x1 <= x0 or y1 <= y0:
        return
    M2 = M.copy()
    M2[0, 2] -= x0
    M2[1, 2] -= y0
    interp = cv2.INTER_AREA if scale < 0.6 else cv2.INTER_LINEAR
    if scale < 0.5:  # pre-shrink for quality
        f = scale / 0.5
        k = max(int(w * f), 1), max(int(h * f), 1)
        small = cv2.resize(img, k, interpolation=cv2.INTER_AREA)
        S = np.array([[w / k[0], 0, 0], [0, h / k[1], 0], [0, 0, 1]], np.float32)
        M2 = (np.vstack([M2, [0, 0, 1]]) @ S)[:2]
        img = small
        interp = cv2.INTER_LINEAR
    warped = cv2.warpAffine(img, M2, (x1 - x0, y1 - y0), flags=interp,
                            borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    _comp(dst[y0:y1, x0:x1], warped, alpha, add)


def _comp(d, s, alpha, add):
    if add:
        d += s[..., :3] * alpha
    else:
        a = s[..., 3:4] * alpha
        d *= (1 - a)
        d += s[..., :3] * alpha


def blit_quad(dst, img, quad, alpha=1.0):
    """Perspective-map premultiplied RGBA img onto quad (4x2: tl, tr, br, bl)."""
    h, w = img.shape[:2]
    H, W = dst.shape[:2]
    q = np.asarray(quad, np.float32)
    x0 = int(max(math.floor(q[:, 0].min()) - 1, 0))
    y0 = int(max(math.floor(q[:, 1].min()) - 1, 0))
    x1 = int(min(math.ceil(q[:, 0].max()) + 2, W))
    y1 = int(min(math.ceil(q[:, 1].max()) + 2, H))
    if x1 <= x0 or y1 <= y0 or alpha <= 0.002:
        return
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    M = cv2.getPerspectiveTransform(src, q - np.array([x0, y0], np.float32))
    warped = cv2.warpPerspective(img, M, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR,
                                 borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    _comp(dst[y0:y1, x0:x1], warped, alpha, False)


def to_rgba(rgb, a):
    out = np.empty(rgb.shape[:2] + (4,), np.float32)
    out[..., :3] = rgb * a[..., None]
    out[..., 3] = a
    return out


def rrect_mask(w, h, r, ss=2):
    """Anti-aliased rounded-rect alpha mask (float32 h x w)."""
    W2, H2 = int(w * ss), int(h * ss)
    m = np.zeros((H2, W2), np.uint8)
    r2 = int(r * ss)
    cv2.rectangle(m, (r2, 0), (W2 - 1 - r2, H2 - 1), 255, -1)
    cv2.rectangle(m, (0, r2), (W2 - 1, H2 - 1 - r2), 255, -1)
    for cx, cy in ((r2, r2), (W2 - 1 - r2, r2), (r2, H2 - 1 - r2), (W2 - 1 - r2, H2 - 1 - r2)):
        cv2.circle(m, (cx, cy), r2, 255, -1, cv2.LINE_AA)
    return cv2.resize(m, (int(w), int(h)), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def fill_rrect(dst, x, y, w, h, r, color, alpha=1.0):
    """Fill a rounded rect (screen space) onto dst."""
    xi, yi = int(math.floor(x)), int(math.floor(y))
    m = rrect_mask(max(int(w), 1), max(int(h), 1), r)
    layer = to_rgba(np.broadcast_to(np.asarray(color, np.float32), m.shape + (3,)), m)
    blit(dst, layer, xi, yi, alpha=alpha)


def gblur(img, sigma):
    if sigma < 0.3:
        return img
    return cv2.GaussianBlur(img, (0, 0), sigma)


def fast_blur(img, sigma):
    """Large gaussian blur via downsample -> blur -> upsample."""
    if sigma < 3:
        return gblur(img, sigma)
    f = max(1, int(sigma / 3))
    h, w = img.shape[:2]
    small = cv2.resize(img, (max(w // f, 1), max(h // f, 1)), interpolation=cv2.INTER_AREA)
    small = cv2.GaussianBlur(small, (0, 0), sigma / f)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_LINEAR)


def motion_blur(img, dx, dy):
    """Directional blur along (dx, dy) pixels."""
    n = int(min(max(abs(dx), abs(dy)), 80))
    if n < 2:
        return img
    k = np.zeros((2 * n + 1, 2 * n + 1), np.float32)
    for i in range(n + 1):
        s = i / n - 0.5
        px, py = int(round(n + s * dx)), int(round(n + s * dy))
        if 0 <= px < 2 * n + 1 and 0 <= py < 2 * n + 1:
            k[py, px] += 1
    k /= k.sum()
    return cv2.filter2D(img, -1, k, borderType=cv2.BORDER_REFLECT)


def zoom_frame(img, s, cx=None, cy=None, dx=0.0, dy=0.0, rot=0.0):
    """Camera move on a finished frame: scale about (cx, cy) then translate."""
    H, W = img.shape[:2]
    cx = W / 2 if cx is None else cx
    cy = H / 2 if cy is None else cy
    if abs(s - 1) < 1e-4 and abs(dx) < 1e-3 and abs(dy) < 1e-3 and rot == 0:
        return img
    M = cv2.getRotationMatrix2D((cx, cy), -rot, s)
    M[0, 2] += dx
    M[1, 2] += dy
    return cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


# ---------------------------------------------------------------- stage background
_rng = np.random.default_rng(7)
_GRAIN = [(_rng.standard_normal((540, 540)).astype(np.float32)) for _ in range(8)]


@lru_cache(maxsize=4)
def _grid(W, H):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    return xx, yy


def stage(t, glow=1.0, ink=1.0):
    """Near-black stage with a drifting, breathing amber glow and a faint Squid Ink corner."""
    W, H = L.W, L.H
    xx, yy = _grid(W // 4, H // 4)
    bx = W / 4 * (0.5 + 0.12 * math.sin(t * 0.37) + 0.05 * math.sin(t * 0.91))
    by = H / 4 * (0.58 + 0.08 * math.cos(t * 0.29))
    rad = (min(W, H) / 4) * (0.95 + 0.08 * math.sin(t * 1.3))
    d = ((xx - bx) ** 2 + (yy - by) ** 2) / (rad ** 2)
    amb = np.exp(-d * 1.1) * (0.85 + 0.15 * math.sin(t * 2.1)) * glow
    sq = np.exp(-(((xx - W / 4) ** 2 + (yy) ** 2) / ((min(W, H) / 4 * 1.2) ** 2))) * ink
    small = np.empty((H // 4, W // 4, 3), np.float32)
    small[:] = STAGE
    small += amb[..., None] * np.array([0.075, 0.038, 0.008], np.float32)
    small += sq[..., None] * (SQUID - STAGE) * 0.55
    return cv2.resize(small, (W, H), interpolation=cv2.INTER_CUBIC)


def grain(img, t, amt=0.018):
    H, W = img.shape[:2]
    g = _GRAIN[int(t * FPS) % len(_GRAIN)]
    reps = (H // 540 + 1, W // 540 + 1)
    g = np.tile(g, reps)[:H, :W]
    lum = img.mean(axis=2, keepdims=True)
    img += g[..., None] * amt * (0.35 + 0.65 * (1 - np.clip(lum, 0, 1)))
    return img


def vignette(img, amt=0.35):
    H, W = img.shape[:2]
    xx, yy = _grid(W // 8, H // 8)
    d = ((xx / (W / 8) - 0.5) ** 2 + (yy / (H / 8) - 0.5) ** 2) * 2
    v = 1 - amt * np.clip(d, 0, 1) ** 1.4
    v = cv2.resize(v.astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)
    img *= v[..., None]
    return img


# ---------------------------------------------------------------- the light line
def polyline_len(pts):
    d = np.sqrt((np.diff(pts, axis=0) ** 2).sum(1))
    return np.concatenate([[0], np.cumsum(d)])


def resample(pts, n):
    pts = np.asarray(pts, np.float32)
    s = polyline_len(pts)
    if s[-1] <= 0:
        return np.repeat(pts[:1], n, 0)
    u = np.linspace(0, s[-1], n)
    return np.stack([np.interp(u, s, pts[:, 0]), np.interp(u, s, pts[:, 1])], 1).astype(np.float32)


def sub_path(pts, a, b):
    """Portion of the polyline between arc-length fractions a..b (0..1)."""
    pts = np.asarray(pts, np.float32)
    s = polyline_len(pts)
    tot = s[-1]
    a, b = clamp(a), clamp(b)
    if b <= a or tot <= 0:
        return pts[:0]
    sa, sb = a * tot, b * tot
    inner = pts[(s > sa) & (s < sb)]
    pa = np.array([np.interp(sa, s, pts[:, 0]), np.interp(sa, s, pts[:, 1])], np.float32)
    pb = np.array([np.interp(sb, s, pts[:, 0]), np.interp(sb, s, pts[:, 1])], np.float32)
    return np.vstack([pa, inner, pb])


def bezier(p0, p1, p2, p3, n=64):
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2, p3 = (np.asarray(p, np.float32) for p in (p0, p1, p2, p3))
    return ((1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3).astype(np.float32)


def draw_light(dst, pts, head=1.0, tail=0.0, width=10.0, intensity=1.0, heat=1.0,
               taper=0.6, glow=1.0, head_flare=1.0, cool=0.0, ink=None, arrow=None):
    """THE light line. Every scene draws the orange line through this one function.

    pts: polyline in screen pixels (Nx2). head/tail: arc-length fractions shown.
    width: core width in px. heat: how white-hot the head is. taper: how thin the tail end gets.
    cool: 0 = light, 1 = fully cooled into ink colour `ink` (no glow).
    arrow: None or size in px of a hook arrowhead drawn at the head (smile-style)."""
    if intensity <= 0.001:
        return
    path = sub_path(pts, tail, head)
    if len(path) < 2:
        return
    path = resample(path, max(8, int(polyline_len(path)[-1] / 3)))
    H, W = dst.shape[:2]
    pad = int(width * 6 + 60 * glow + 10)
    x0 = int(max(path[:, 0].min() - pad, 0)); x1 = int(min(path[:, 0].max() + pad, W))
    y0 = int(max(path[:, 1].min() - pad, 0)); y1 = int(min(path[:, 1].max() + pad, H))
    if arrow:
        x0 = max(x0 - int(arrow * 2), 0); y0 = max(y0 - int(arrow * 2), 0)
        x1 = min(x1 + int(arrow * 2), W); y1 = min(y1 + int(arrow * 2), H)
    if x1 <= x0 or y1 <= y0:
        return
    hgt, wid = y1 - y0, x1 - x0
    core = np.zeros((hgt, wid), np.float32)   # line coverage
    hot = np.zeros((hgt, wid), np.float32)    # white-hot coverage near the head
    p = path - np.array([x0, y0], np.float32)
    n = len(p)
    SH = 4
    # draw in chunks with tapered width (thick at head)
    chunks = 24
    for c in range(chunks):
        i0 = int(c * (n - 1) / chunks)
        i1 = int((c + 1) * (n - 1) / chunks) + 1
        if i1 - i0 < 2:
            continue
        k = (c + 0.5) / chunks
        wk = width * (1 - taper + taper * smooth(k))
        seg_pts = np.round(p[i0:i1] * (1 << SH)).astype(np.int32)
        cv2.polylines(core, [seg_pts], False, 1.0, max(1, int(round(wk))), cv2.LINE_AA, SH)
        if k > 0.82:
            cv2.polylines(hot, [seg_pts], False, (k - 0.82) / 0.18, max(1, int(round(wk * 0.55))), cv2.LINE_AA, SH)
    if arrow:
        _draw_hook(core, p, arrow, width)
    np.clip(core, 0, 1, out=core)
    reg = dst[y0:y1, x0:x1]
    if cool > 0 and ink is not None:
        # cooled: matte ink, no glow
        a = core * cool * intensity
        reg *= (1 - a[..., None])
        reg += a[..., None] * np.asarray(ink, np.float32)
    lit = intensity * (1 - cool)
    if lit <= 0.001:
        return
    # head flare
    hx, hy = p[-1]
    if head_flare > 0 and head < 0.999:
        fl = np.zeros_like(hot)
        cv2.circle(fl, (int(hx * 16), int(hy * 16)), int(width * 0.8 * 16), 0.8 * head_flare, -1, cv2.LINE_AA, 4)
        hot = np.maximum(hot, gblur(fl, max(width * 0.35, 1)))
    a_all = np.maximum(core, hot)
    col = a_all[..., None] * ORANGE + (hot * heat)[..., None] * (HOT - ORANGE)
    g1 = gblur(core, max(width * 0.9, 2)) * 1.0
    g2 = fast_blur(core + hot * 0.6, max(width * 3.5, 8) * glow) * 1.4 if glow > 0 else 0
    glowc = (g1[..., None] * 0.45 + (g2 if np.isscalar(g2) else g2[..., None]) * 0.5) * np.array([1.0, 0.40, 0.02], np.float32) * glow
    a = a_all[..., None] * lit
    reg *= (1 - a * 0.9)
    reg += col * lit + glowc * lit


def _draw_hook(core, p, size, width):
    """Smile-style hooked arrowhead at the end of path p (local coords) on mask `core`."""
    if len(p) < 3:
        return
    tip = p[-1]
    back = p[max(0, len(p) - 6)]
    d = tip - back
    nrm = np.linalg.norm(d)
    if nrm < 1e-3:
        return
    d = d / nrm
    nvec = np.array([-d[1], d[0]], np.float32)  # left normal
    # a curled hook: goes forward-up from tip, then down-forward
    a = tip + d * size * 0.15 - nvec * size * 0.05
    b = tip + d * size * 0.55 + nvec * size * 0.55  # curls down (toward screen +y if line goes right/up)
    c = tip - d * size * 0.75 + nvec * size * 0.05
    hook = bezier(c, tip + d * size * 0.4, tip + d * size * 0.75, b, 24)
    pts = np.round(hook * 16).astype(np.int32)
    cv2.polylines(core, [pts], False, 1.0, max(1, int(width * 0.85)), cv2.LINE_AA, 4)


# ---------------------------------------------------------------- logo
@lru_cache(maxsize=8)
def logo_img(part="full", width=900):
    """Official reversed Amazon logo (white wordmark, orange smile), resized only."""
    im = Image.open(ASSETS / f"logo_{part}.png").convert("RGBA")
    h = int(im.height * width / im.width)
    im = im.resize((int(width), h), Image.LANCZOS)
    a = np.asarray(im, np.float32) / 255
    out = np.empty_like(a)
    out[..., :3] = a[..., :3] * a[..., 3:4]
    out[..., 3] = a[..., 3]
    out.setflags(write=False)
    return out


# SVG units of the logo (viewBox 603 x 182)
LOGO_VB = (603.0, 182.0)


def smile_centerline():
    """Centre line of the logo smile in SVG units (our own arrow drawing follows it)."""
    a = bezier((90, 116), (128, 148), (185, 171.5), (244.6, 172.5), 50)
    b = bezier((244.6, 172.5), (292, 173), (340, 157.5), (372, 136.5), 50)
    return np.vstack([a, b[1:]])


def smile_hook():
    """The hooked arrowhead stroke in SVG units (follows the logo's arrowhead)."""
    return bezier((350, 121.5), (372, 116), (398, 112), (399, 118.5), 16), \
        bezier((399, 118.5), (400.5, 132), (394, 152), (386, 165), 16)


def logo_to_screen(pts, x, y, width):
    s = width / LOGO_VB[0]
    return np.asarray(pts, np.float32) * s + np.array([x, y], np.float32)


def draw_smile_light(dst, x, y, width, head=1.0, tail=0.0, intensity=1.0, heat=1.0, glow=1.0,
                     cool=0.0, ink=None, hook=1.0):
    """The light line shaped as the smile arrow (curve + hook), via draw_light."""
    s = width / LOGO_VB[0]
    cl = logo_to_screen(smile_centerline(), x, y, width)
    wcore = 9.5 * s
    draw_light(dst, cl, head=head, tail=tail, width=wcore, intensity=intensity, heat=heat,
               taper=0.55, glow=glow, cool=cool, ink=ink, head_flare=0.6 if head < 1 else 0)
    if hook > 0 and head >= 0.98:
        h1, h2 = smile_hook()
        hk = np.vstack([logo_to_screen(h1, x, y, width), logo_to_screen(h2, x, y, width)[1:]])
        draw_light(dst, hk, head=hook, width=wcore * 0.95, intensity=intensity, heat=heat * 0.6,
                   taper=0.2, glow=glow * 0.8, cool=cool, ink=ink, head_flare=0)


def finish(img, t, grain_amt=0.016, vig=0.3):
    if vig:
        vignette(img, vig)
    grain(img, t, grain_amt)
    np.clip(img, 0, 1, out=img)
    return img


def to_u8(img):
    # light filmic shoulder on highlights so glows don't hard clip
    return (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
