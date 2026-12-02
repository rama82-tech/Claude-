"""Procedural, unbranded product 'photos' (Unsplash is not reachable from this machine).
All returned as premultiplied RGBA float32, cached."""
from functools import lru_cache
import math
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFilter

SS = 2  # supersample


def _studio_bg(w, h, top=(246, 246, 246), bot=(228, 228, 230)):
    y = np.linspace(0, 1, h)[:, None, None]
    a = np.array(top, np.float32)
    b = np.array(bot, np.float32)
    img = (a * (1 - y) + b * y) * np.ones((h, w, 1), np.float32)
    return img


def _radial(w, h, cx, cy, r, inner, outer):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.clip(np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / r, 0, 1)[..., None]
    return np.array(inner, np.float32) * (1 - d) + np.array(outer, np.float32) * d


def _shade_ellipse(img, cx, cy, rx, ry, base, light=(0.35, -0.45), spec=0.5):
    """Shaded 3D-ish ellipse (ear cup) onto float RGB image."""
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx - cx) / rx
    ny = (yy - cy) / ry
    d2 = nx ** 2 + ny ** 2
    m = np.clip((1 - d2) * min(rx, ry) * 0.5, 0, 1)
    nz = np.sqrt(np.clip(1 - d2, 0, 1))
    lx, ly = light
    lz = math.sqrt(max(1 - lx * lx - ly * ly, 0.05))
    diff = np.clip(nx * lx + ny * ly + nz * lz, 0, 1)
    shade = 0.35 + 0.75 * diff
    sp = np.clip(nx * lx + ny * ly + nz * lz, 0, 1) ** 28 * spec
    col = np.array(base, np.float32)[None, None] * shade[..., None] + sp[..., None] * 255
    img[:] = img * (1 - m[..., None]) + col * m[..., None]


def headphones(color=(40, 42, 46), w=600, h=600, bg=True):
    W, H = w * SS, h * SS
    img = _studio_bg(W, H) if bg else np.zeros((H, W, 3), np.float32)
    col = np.array(color, np.float32)
    # soft floor shadow
    sh = np.zeros((H, W), np.float32)
    cv2.ellipse(sh, (W // 2, int(H * 0.86)), (int(W * 0.34), int(H * 0.035)), 0, 0, 360, 1.0, -1)
    sh = cv2.GaussianBlur(sh, (0, 0), W * 0.03)
    img *= (1 - 0.35 * sh[..., None])
    # headband: thick arc
    band = np.zeros((H, W), np.float32)
    cv2.ellipse(band, (W // 2, int(H * 0.52)), (int(W * 0.30), int(H * 0.36)), 0, 180, 360, 1.0,
                int(W * 0.055), cv2.LINE_AA)
    band = cv2.GaussianBlur(band, (0, 0), 1.2)
    # shading of band: lighter at top
    yy = np.linspace(0, 1, H)[:, None]
    bcol = col[None, None] * (1.25 - 0.6 * yy[..., None]) + 18
    img = img * (1 - band[..., None]) + bcol * band[..., None]
    # inner cushion of band
    pad = np.zeros((H, W), np.float32)
    cv2.ellipse(pad, (W // 2, int(H * 0.52)), (int(W * 0.265), int(H * 0.325)), 0, 205, 335, 1.0,
                int(W * 0.03), cv2.LINE_AA)
    pad = cv2.GaussianBlur(pad, (0, 0), 1.2)
    img = img * (1 - pad[..., None]) + (col * 0.55)[None, None] * pad[..., None]
    # sliders
    for sx in (-1, 1):
        x = W // 2 + sx * int(W * 0.30)
        cv2.line(img, (x, int(H * 0.50)), (x, int(H * 0.60)), tuple(float(c) for c in (col * 0.8 + 60)),
                 int(W * 0.018), cv2.LINE_AA)
    # ear cups
    for sx in (-1, 1):
        cx = W / 2 + sx * W * 0.30
        _shade_ellipse(img, cx, H * 0.66, W * 0.105, H * 0.15, col * 1.1 + 8, light=(-0.35 * sx * -1, -0.5))
        # cushion ring (darker)
        ring = np.zeros((H, W), np.float32)
        cv2.ellipse(ring, (int(cx - sx * W * 0.045), int(H * 0.66)), (int(W * 0.05), int(H * 0.135)), 0, 0, 360,
                    1.0, -1, cv2.LINE_AA)
        ring = cv2.GaussianBlur(ring, (0, 0), 2)
        img = img * (1 - ring[..., None] * 0.85) + (col * 0.45)[None, None] * ring[..., None] * 0.85
    img = np.clip(img, 0, 255)
    out = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA) / 255.0
    return out.astype(np.float32)


def watch(w=600, h=600, face=(30, 34, 40), strap=(200, 120, 90)):
    W, H = w * SS, h * SS
    img = _radial(W, H, W * 0.4, H * 0.3, W * 0.9, (250, 236, 220), (214, 190, 170))
    cv2.rectangle(img, (int(W * 0.40), 0), (int(W * 0.60), H), strap, -1)
    s2 = np.array(strap) * 0.8
    for y in range(int(H * 0.72), H, int(H * 0.06)):
        cv2.circle(img, (W // 2, y), int(W * 0.012), tuple(float(c) for c in s2), -1, cv2.LINE_AA)
    _shade_ellipse(img, W / 2, H / 2, W * 0.22, W * 0.22, (190, 190, 196), spec=0.8)
    _shade_ellipse(img, W / 2, H / 2, W * 0.185, W * 0.185, face, spec=0.4)
    for k in range(12):
        a = k / 12 * 2 * math.pi
        p0 = (int(W / 2 + math.cos(a) * W * 0.15), int(H / 2 + math.sin(a) * W * 0.15))
        p1 = (int(W / 2 + math.cos(a) * W * 0.17), int(H / 2 + math.sin(a) * W * 0.17))
        cv2.line(img, p0, p1, (230, 230, 230), int(W * 0.008), cv2.LINE_AA)
    cv2.line(img, (W // 2, H // 2), (int(W * 0.5 + W * 0.09), int(H * 0.5 - W * 0.05)), (240, 240, 240), int(W * 0.01), cv2.LINE_AA)
    cv2.line(img, (W // 2, H // 2), (int(W * 0.5 - W * 0.02), int(H * 0.5 - W * 0.13)), (240, 240, 240), int(W * 0.007), cv2.LINE_AA)
    cv2.line(img, (W // 2, H // 2), (int(W * 0.5 - W * 0.1), int(H * 0.5 + W * 0.06)), (255, 153, 0), int(W * 0.004), cv2.LINE_AA)
    return (cv2.resize(np.clip(img, 0, 255), (w, h), interpolation=cv2.INTER_AREA) / 255).astype(np.float32)


def mug(w=600, h=600, color=(52, 120, 160)):
    W, H = w * SS, h * SS
    img = _radial(W, H, W * 0.6, H * 0.2, W, (238, 228, 210), (176, 150, 120))
    cv2.rectangle(img, (0, int(H * 0.74)), (W, H), (120, 84, 56), -1)
    col = np.array(color, np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    x0, x1, y0, y1 = W * 0.28, W * 0.66, H * 0.30, H * 0.78
    m = ((xx > x0) & (xx < x1) & (yy > y0) & (yy < y1)).astype(np.float32)
    u = (xx - x0) / (x1 - x0)
    shade = 0.55 + 0.6 * np.clip(np.sin(np.clip(u, 0, 1) * math.pi), 0, 1) ** 0.7
    img = img * (1 - m[..., None]) + (col[None, None] * shade[..., None]) * m[..., None]
    cv2.ellipse(img, (int(W * 0.68), int(H * 0.52)), (int(W * 0.08), int(H * 0.11)), 0, -90, 90,
                tuple(float(c) for c in col * 0.8), int(W * 0.035), cv2.LINE_AA)
    cv2.ellipse(img, (int(W * 0.47), int(H * 0.30)), (int(W * 0.19), int(H * 0.03)), 0, 0, 360, (40, 26, 18), -1, cv2.LINE_AA)
    return (cv2.resize(np.clip(img, 0, 255), (w, h), interpolation=cv2.INTER_AREA) / 255).astype(np.float32)


def plant(w=600, h=600):
    W, H = w * SS, h * SS
    img = _radial(W, H, W * 0.3, H * 0.3, W, (226, 238, 226), (150, 176, 156))
    rng = np.random.default_rng(3)
    for k in range(14):
        a = -math.pi / 2 + rng.uniform(-1.1, 1.1)
        L = W * rng.uniform(0.22, 0.38)
        cx, cy = W / 2, H * 0.56
        ex, ey = cx + math.cos(a) * L, cy + math.sin(a) * L
        g = rng.uniform(0.7, 1.1)
        cv2.ellipse(img, (int((cx + ex) / 2), int((cy + ey) / 2)), (int(L / 2), int(W * 0.045)),
                    math.degrees(a), 0, 360, (40 * g, 120 * g, 60 * g), -1, cv2.LINE_AA)
    pts = np.array([[W * 0.34, H * 0.58], [W * 0.66, H * 0.58], [W * 0.61, H * 0.86], [W * 0.39, H * 0.86]], np.int32)
    cv2.fillConvexPoly(img, pts, (214, 120, 80), cv2.LINE_AA)
    return (cv2.resize(np.clip(img, 0, 255), (w, h), interpolation=cv2.INTER_AREA) / 255).astype(np.float32)


def books(w=600, h=600):
    W, H = w * SS, h * SS
    img = _radial(W, H, W * 0.5, H * 0.2, W, (250, 226, 200), (200, 150, 120))
    cols = [(196, 64, 52), (34, 70, 120), (232, 180, 60), (40, 120, 100), (90, 60, 120)]
    y = H * 0.82
    for i, c in enumerate(cols):
        hh = H * 0.09
        off = (i % 2) * W * 0.03
        cv2.rectangle(img, (int(W * 0.22 + off), int(y - hh)), (int(W * 0.78 + off), int(y)), c, -1, cv2.LINE_AA)
        cv2.rectangle(img, (int(W * 0.22 + off), int(y - hh * 0.55)), (int(W * 0.78 + off), int(y - hh * 0.45)), (245, 235, 210), -1)
        y -= hh
    return (cv2.resize(np.clip(img, 0, 255), (w, h), interpolation=cv2.INTER_AREA) / 255).astype(np.float32)


def sneaker(w=600, h=600, color=(230, 80, 60)):
    W, H = w * SS, h * SS
    img = _radial(W, H, W * 0.5, H * 0.3, W, (60, 66, 80), (20, 22, 30))
    col = np.array(color, np.float32)
    body = np.array([[0.18, 0.62], [0.30, 0.44], [0.48, 0.40], [0.58, 0.50], [0.82, 0.56], [0.86, 0.66], [0.18, 0.68]])
    pts = (body * [W, H]).astype(np.int32)
    cv2.fillPoly(img, [pts], tuple(float(c) for c in col), cv2.LINE_AA)
    cv2.rectangle(img, (int(W * 0.17), int(H * 0.66)), (int(W * 0.87), int(H * 0.72)), (240, 240, 240), -1, cv2.LINE_AA)
    for k in range(4):
        x = W * (0.36 + k * 0.05)
        cv2.line(img, (int(x), int(H * 0.45)), (int(x + W * 0.04), int(H * 0.47)), (250, 250, 250), int(W * 0.008), cv2.LINE_AA)
    return (cv2.resize(np.clip(img, 0, 255), (w, h), interpolation=cv2.INTER_AREA) / 255).astype(np.float32)


HP_COLORS = [(38, 40, 44), (196, 198, 204), (206, 186, 160), (52, 72, 112), (196, 150, 150), (70, 96, 80)]


@lru_cache(maxsize=32)
def hp(i, size=600):
    return headphones(HP_COLORS[i % len(HP_COLORS)], size, size)


@lru_cache(maxsize=16)
def photo(i, size=600):
    """Varied product photos for letter fills."""
    fns = [lambda: headphones(HP_COLORS[3], size, size), lambda: watch(size, size), lambda: mug(size, size),
           lambda: plant(size, size), lambda: books(size, size), lambda: sneaker(size, size),
           lambda: headphones(HP_COLORS[4], size, size), lambda: mug(size, size, (230, 120, 60))]
    return fns[i % len(fns)]()


# ---- Blender-rendered 3D headphones (src/blender_headphones.py) replace the 2D drawing when present
from pathlib import Path as _P
_HP_DIR = _P(__file__).resolve().parents[1] / "assets" / "headphones"
_HP_FILES = ["0_black", "1_silver", "2_sand", "3_navy", "4_rose", "5_sage"]


@lru_cache(maxsize=8)
def _blender_hp(i):
    f = _HP_DIR / f"hp_{_HP_FILES[i % 6]}.png"
    if not f.exists():
        return None
    im = cv2.imread(str(f), cv2.IMREAD_COLOR)
    im = cv2.fastNlMeansDenoisingColored(im, None, 3, 3, 5, 15)  # clean residual Cycles noise
    return cv2.cvtColor(im, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0


_hp_2d = hp


@lru_cache(maxsize=32)
def hp(i, size=600):
    b = _blender_hp(i)
    if b is None:
        return _hp_2d(i, size)
    return cv2.resize(b, (size, size), interpolation=cv2.INTER_AREA)


@lru_cache(maxsize=16)
def photo(i, size=600):
    fns = [lambda: hp(3, size), lambda: watch(size, size), lambda: mug(size, size),
           lambda: plant(size, size), lambda: books(size, size), lambda: sneaker(size, size),
           lambda: hp(4, size), lambda: mug(size, size, (230, 120, 60))]
    return fns[i % len(fns)]()
