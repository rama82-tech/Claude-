"""Titanium iPhone + a dark-mode shopping app rebuilt by eye (S2 search, S3 one tap)."""
import math
from functools import lru_cache

import cv2
import numpy as np

from common import *  # noqa
import common as C
import cv2
import products as P

SW, SH = 393.0, 852.0          # screen in points
BZ = 13.0                      # titanium + bezel
PW, PH = SW + 2 * BZ, SH + 2 * BZ
SR = 55.0                      # screen corner radius

QUERY = "wireless headphones"
SUGGEST = ["wireless headphones", "wireless headphones bluetooth", "wireless headphones noise cancelling",
           "wireless headphones over ear", "wireless headphones for sleeping", "wireless earbuds",
           "wireless charger", "wireless mouse", "wifi extender", "wireless keyboard", "wireless speaker"]
T_TYPE0, T_TYPE1 = 2.50, 3.30
RESULTS = [
    ("Aura Wireless Headphones, Active Noise Cancelling, 40H Battery", "129", "99", 4.6, "12,483"),
    ("Lumen Over-Ear Bluetooth Headphones, Deep Bass", "89", "99", 4.4, "8,112"),
    ("Driftwood ANC Headphones, 50H Playtime, Foldable", "149", "99", 4.5, "3,906"),
    ("Nova Studio Wireless Headphones, Hi-Res Audio", "109", "99", 4.3, "2,771"),
    ("Pebble Foldable Headphones with Mic, USB-C", "59", "99", 4.2, "15,044"),
    ("Halo Sport Wireless Headphones, Sweat Resistant", "79", "99", 4.4, "6,530"),
]
HDR = hexc("#152024")
FIELD = hexc("#F3F4F4")
INK = hexc("#0F1111")
DIV = hexc("#2A2E30")


# ------------------------------------------------------------- small drawing helpers
def poly(dst, pts, color, alpha=1.0, closed=True, thick=-1):
    pts = np.asarray(pts, np.float32)
    H, W = dst.shape[:2]
    x0 = int(max(pts[:, 0].min() - 3, 0)); x1 = int(min(pts[:, 0].max() + 4, W))
    y0 = int(max(pts[:, 1].min() - 3, 0)); y1 = int(min(pts[:, 1].max() + 4, H))
    if x1 <= x0 or y1 <= y0:
        return
    m = np.zeros((y1 - y0, x1 - x0), np.float32)
    p = np.round((pts - [x0, y0]) * 16).astype(np.int32)
    if thick < 0:
        cv2.fillPoly(m, [p], 1.0, cv2.LINE_AA, 4)
    else:
        cv2.polylines(m, [p], closed, 1.0, max(1, int(round(thick))), cv2.LINE_AA, 4)
    m = np.clip(m, 0, 1) * alpha
    reg = dst[y0:y1, x0:x1]
    reg *= (1 - m[..., None])
    reg += m[..., None] * np.asarray(color, np.float32)


def circle(dst, x, y, r, color, alpha=1.0, thick=-1):
    n = max(16, int(r * 1.5))
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    poly(dst, np.stack([x + r * np.cos(a), y + r * np.sin(a)], 1), color, alpha, True, thick)


def star_pts(x, y, r):
    a = np.arange(10) * np.pi / 5 - np.pi / 2
    rr = np.where(np.arange(10) % 2 == 0, r, r * 0.45)
    return np.stack([x + rr * np.cos(a), y + rr * np.sin(a)], 1)


def stars(dst, x, y, r, rating, color=hexc("#FFA41C")):
    for i in range(5):
        cx = x + i * r * 2.2
        poly(dst, star_pts(cx, y, r), hexc("#5A5F62"))
        f = clamp(rating - i)
        if f > 0:
            pts = star_pts(cx, y, r)
            if f < 1:
                # clip star by x
                H, W = dst.shape[:2]
                tmp = dst.copy()
                poly(tmp, pts, color)
                xc = int(cx - r + 2 * r * f)
                dst[:, :max(xc, 0)] = tmp[:, :max(xc, 0)]
            else:
                poly(dst, pts, color)


def magnifier(dst, x, y, r, color, thick):
    circle(dst, x, y, r, color, thick=thick)
    poly(dst, [(x + r * 0.7, y + r * 0.7), (x + r * 1.6, y + r * 1.6)], color, closed=False, thick=thick * 1.1)


def check(dst, x, y, s, color, thick):
    poly(dst, [(x - s * 0.5, y), (x - s * 0.12, y + s * 0.38), (x + s * 0.55, y - s * 0.4)], color, closed=False,
         thick=thick)


def photo_rgba(img):
    a = np.ones(img.shape[:2], np.float32)
    return to_rgba(img, a)


@lru_cache(maxsize=16)
def hp_rgba(i, size):
    return photo_rgba(P.hp(i, size))


# ------------------------------------------------------------- result card (pre-rendered)
CW, CH = 369.0, 150.0


@lru_cache(maxsize=8)
def card_img(i, k=3.0):
    """Result card i rendered at k px per point (premultiplied RGBA)."""
    w, h = int(CW * k), int(CH * k)
    im = np.zeros((h, w, 3), np.float32)
    im[:] = CARD
    # image well
    ph = hp_rgba(i, int(130 * k))
    blit(im, ph, 0, int(10 * k))
    title, d, c, rating, n = RESULTS[i]
    x = 142 * k
    # title wrap
    words, lines, cur = title.split(), [], ""
    for wd in words:
        trial = (cur + " " + wd).strip()
        if text_width(trial, "text", 13.5 * k) > (CW - 152) * k:
            lines.append(cur); cur = wd
        else:
            cur = trial
    lines.append(cur)
    y = 30 * k
    for ln in lines[:2]:
        draw_text(im, ln, "text", 13.5 * k, x, y, color=(0.92, 0.93, 0.93)); y += 18 * k
    y += 6 * k
    draw_text(im, f"{rating}", "text", 12 * k, x, y, color=(0.85, 0.86, 0.86))
    stars(im, x + 30 * k, y - 4.5 * k, 5.6 * k, rating)
    draw_text(im, n, "text", 12 * k, x + 98 * k, y, color=tuple(LINK))
    y += 30 * k
    draw_text(im, "$", "text_med", 12 * k, x, y - 9 * k, color=(1, 1, 1))
    draw_text(im, d, "display_semi", 25 * k, x + 9 * k, y, color=(1, 1, 1))
    wd = text_width(d, "display_semi", 25 * k)
    draw_text(im, c, "text_med", 12 * k, x + 10 * k + wd, y - 9 * k, color=(1, 1, 1))
    y += 21 * k
    draw_text(im, "FREE delivery ", "text", 12 * k, x, y, color=(0.85, 0.86, 0.86))
    draw_text(im, "Today", "text_bold", 12 * k, x + text_width("FREE delivery ", "text", 12 * k), y,
              color=(1, 1, 1))
    m = rrect_mask(w, h, 12 * k)
    return to_rgba(im / np.maximum(1, 1), m)


# ------------------------------------------------------------- phone frame
def draw_phone_frame(dst, ox, oy, s):
    """Titanium frame at top-left (ox, oy) in dst (local canvas), scale s px/pt."""
    w, h = PW * s, PH * s
    m_out = rrect_mask(w, h, (SR + BZ) * s)
    hh, ww = m_out.shape
    yy, xx = np.mgrid[0:hh, 0:ww].astype(np.float32)
    # brushed titanium: diagonal gradient + rim highlight
    g = 0.42 + 0.22 * np.sin((xx / ww) * np.pi) * 0.6 + 0.18 * (1 - yy / hh)
    ti = np.stack([g * 0.98, g * 0.95, g * 0.91], -1)
    m_in = np.zeros_like(m_out)
    inner = rrect_mask(w - 4 * s, h - 4 * s, (SR + BZ - 2) * s)
    m_in[int(2 * s):int(2 * s) + inner.shape[0], int(2 * s):int(2 * s) + inner.shape[1]] = inner
    rim = np.clip(m_out - m_in, 0, 1)
    layer = to_rgba(ti, m_out)
    # black bezel inside rim
    bez = to_rgba(np.zeros_like(ti) + 0.012, m_in)
    blit(dst, layer, ox, oy)
    blit(dst, bez, ox, oy)
    # rim specular line
    spec = to_rgba(np.ones_like(ti) * np.array([1, 0.97, 0.92]), rim * np.clip(1.2 - yy / hh * 1.4, 0, 1) * 0.45)
    blit(dst, spec, ox, oy)
    # side buttons
    for (bx, by, bh) in ((-2.5, 180, 60), (-2.5, 255, 60), (PW - 1, 220, 95)):
        fill_rrect(dst, ox + bx * s, oy + by * s, 3.5 * s, bh * s, 1.5 * s, (0.5, 0.48, 0.46))


def screen_xform(cx, cy, s):
    """Screen-point -> canvas pixel mapping for phone centred at (cx, cy)."""
    x0 = cx - SW / 2 * s
    y0 = cy - SH / 2 * s
    return lambda ux, uy: (x0 + ux * s, y0 + uy * s)


# ------------------------------------------------------------- screen content
def status_bar(scr, s, dark=True):
    col = (1, 1, 1)
    draw_text(scr, "9:41", "text_semi", 16.5 * s, 46 * s, 35 * s, color=col, anchor="ms")
    # signal
    for i in range(4):
        fill_rrect(scr, (300 + i * 5.2) * s, (30 - 3 - i * 2.2) * s, 3.4 * s, (5 + i * 2.2) * s, 0.8 * s, col)
    # wifi
    for r in (9, 6, 3):
        a = np.linspace(-2.25, -0.89, 12)
        poly(scr, np.stack([(330 + 0 + r * np.cos(a)) * s, (33 + r * np.sin(a)) * s], 1), col, closed=False,
             thick=1.6 * s)
    # battery
    fill_rrect(scr, 345 * s, 24 * s, 25 * s, 12 * s, 3.5 * s, (0.6, 0.6, 0.6))
    fill_rrect(scr, 346.5 * s, 25.5 * s, 22 * s, 9 * s, 2.5 * s, col)
    # dynamic island
    fill_rrect(scr, (SW / 2 - 62) * s, 11 * s, 124 * s, 36 * s, 18 * s, (0, 0, 0))


def search_field(scr, s, text, caret, t, placeholder="Search or ask a question"):
    fill_rrect(scr, 0, 0, SW * s, 112 * s, 0, HDR)
    fill_rrect(scr, 14 * s, 60 * s, 365 * s, 42 * s, 9 * s, FIELD)
    magnifier(scr, 33 * s, 79 * s, 6.5 * s, INK * 0 + hexc("#3B4245"), 2.0 * s)
    if text:
        draw_text(scr, text, "text", 16.5 * s, 52 * s, 87 * s, color=tuple(INK))
        tw = text_width(text, "text", 16.5 * s)
    else:
        draw_text(scr, placeholder, "text", 16.5 * s, 52 * s, 87 * s, color=tuple(hexc("#6F7373")))
        tw = 0
    if caret and (int(t * 2.4) % 2 == 0 or caret == 2):
        fill_rrect(scr, 52 * s + tw + 1.5 * s, 69 * s, 2.0 * s, 23 * s, 1 * s, ORANGE)
    # camera / mic icons
    circle(scr, 352 * s, 81 * s, 6.5 * s, hexc("#3B4245"), thick=1.8 * s)
    fill_rrect(scr, 344 * s, 75 * s, 4 * s, 3 * s, 1 * s, hexc("#3B4245"))


def home_content(scr, s, alpha=1.0):
    y = 112
    fill_rrect(scr, 0, y * s, SW * s, 40 * s, 0, hexc("#1C2B30"))
    # pin
    circle(scr, 26 * s, (y + 19) * s, 5 * s, (0.85, 0.86, 0.86), thick=1.6 * s)
    draw_text(scr, "Deliver to Home - New York 10001", "text", 13.5 * s, 42 * s, (y + 25) * s, color=(0.86, 0.87, 0.87))
    y += 56
    chips = ["Deals", "Electronics", "Home", "Fashion", "Books"]
    x = 14
    for c in chips:
        w = text_width(c, "text_med", 13.5) + 24
        fill_rrect(scr, x * s, y * s, w * s, 30 * s, 15 * s, CARD)
        draw_text(scr, c, "text_med", 13.5 * s, (x + 12) * s, (y + 20) * s, color=(0.9, 0.9, 0.9))
        x += w + 8
    y += 50
    draw_text(scr, "Keep shopping for", "display_bold", 19 * s, 16 * s, (y + 16) * s, color=(1, 1, 1))
    y += 30
    for i, (px, idx) in enumerate(((14, 1), (202, 5))):
        fill_rrect(scr, px * s, y * s, 177 * s, 210 * s, 12 * s, CARD)
        ph = hp_rgba(idx, int(150 * s))
        blit(scr, ph, int((px + 13.5) * s), int((y + 12) * s))
        draw_text(scr, ["Headphones", "Audio"][i], "text_med", 13.5 * s, (px + 12) * s, (y + 190) * s, color=(0.9, 0.9, 0.9))
    y += 226
    draw_text(scr, "Deals for you", "display_bold", 19 * s, 16 * s, (y + 16) * s, color=(1, 1, 1))
    y += 30
    for i, (px, idx) in enumerate(((14, 2), (202, 4))):
        fill_rrect(scr, px * s, y * s, 177 * s, 210 * s, 12 * s, CARD)
        ph = hp_rgba(idx, int(150 * s))
        blit(scr, ph, int((px + 13.5) * s), int((y + 12) * s))


def suggestions(scr, s, typed, alpha):
    if alpha <= 0:
        return
    y0 = 112
    lay = scr[int(y0 * s):]
    lay *= (1 - alpha)
    lay += APP_BG * alpha
    if len(typed) < 2:
        return
    matches = [c for c in SUGGEST if c.startswith(typed)][:7]
    for i, c in enumerate(matches):
        y = y0 + 10 + i * 48
        magnifier(scr, 26 * s, (y + 21) * s, 5.5 * s, (0.62, 0.64, 0.65), 1.7 * s)
        draw_text(scr, typed, "text", 16 * s, 50 * s, (y + 28) * s, color=(0.82, 0.83, 0.83), alpha=alpha)
        tw = text_width(typed, "text", 16 * s)
        draw_text(scr, c[len(typed):], "text_bold", 16 * s, 50 * s + tw, (y + 28) * s, color=(1, 1, 1), alpha=alpha)
        poly(scr, [((360) * s, (y + 27) * s), ((352) * s, (y + 19) * s)], (0.6, 0.62, 0.63), alpha, closed=False,
             thick=1.6 * s)
        poly(scr, [((352) * s, (y + 25) * s), ((352) * s, (y + 19) * s), ((358) * s, (y + 19) * s)],
             (0.6, 0.62, 0.63), alpha, closed=False, thick=1.6 * s)
        fill_rrect(scr, 16 * s, (y + 46) * s, 361 * s, max(1, 0.8 * s), 0, DIV, alpha)


def card_slot(i):
    """Card i top-left in screen points (inside the results list)."""
    return 12.0, 168.0 + i * 160.0


def results_content(scr, s, lifted):
    fill_rrect(scr, 0, 112 * s, SW * s, (SH - 112) * s, 0, APP_BG)
    chips = ["Prime", "Over-Ear", "Noise Cancelling", "Under $150"]
    x = 14
    for c in chips:
        w = text_width(c, "text_med", 13) + 22
        fill_rrect(scr, x * s, 124 * s, w * s, 30 * s, 15 * s, CARD)
        draw_text(scr, c, "text_med", 13 * s, (x + 11) * s, 144 * s, color=(0.9, 0.9, 0.9))
        x += w + 8
    for i in range(6):
        if lifted[i] > 0.001:
            # empty slot glow where the card was
            fill_rrect(scr, 12 * s, card_slot(i)[1] * s, CW * s, CH * s, 12 * s, (0.07, 0.075, 0.08), 1)
            continue
        cx, cy = card_slot(i)
        img = card_img(i)
        blit(scr, img, cx * s, cy * s, scale=s / 3.0)


def product_page(scr, s, t, fill, tap, placed):
    fill_rrect(scr, 0, 0, SW * s, SH * s, 0, APP_BG)
    search_field(scr, s, QUERY, 0, t)
    y = 128
    draw_text(scr, "Visit the Aura Store", "text", 13 * s, 16 * s, y * s, color=tuple(LINK))
    draw_text(scr, "4.6", "text", 13 * s, 262 * s, y * s, color=(0.85, 0.86, 0.86))
    stars(scr, 290 * s, (y - 4.5) * s, 5.5 * s, 4.6)
    y += 26
    for ln in ("Aura Wireless Headphones, Active Noise", "Cancelling, 40H Battery, Bluetooth 5.3"):
        draw_text(scr, ln, "text", 15 * s, 16 * s, y * s, color=(0.9, 0.91, 0.91)); y += 20
    y += 8
    fill_rrect(scr, 0, y * s, SW * s, 318 * s, 0, hexc("#F4F4F4"))
    ph = hp_rgba(0, int(300 * s))
    blit(scr, ph, int((SW / 2 - 150) * s), int((y + 6) * s))
    y += 318 + 14
    for i in range(5):
        circle(scr, (SW / 2 - 24 + i * 12) * s, y * s, 3 * s, (1, 1, 1) if i == 0 else (0.4, 0.42, 0.43))
    y += 50
    draw_text(scr, "$", "text_med", 16 * s, 16 * s, (y - 16) * s, color=(1, 1, 1))
    draw_text(scr, "129", "display_semi", 40 * s, 27 * s, y * s, color=(1, 1, 1))
    wd = text_width("129", "display_semi", 40 * s)
    draw_text(scr, "99", "text_med", 16 * s, 28 * s + wd, (y - 16) * s, color=(1, 1, 1))
    y += 32
    draw_text(scr, "FREE delivery ", "text", 15 * s, 16 * s, y * s, color=(0.86, 0.87, 0.87))
    draw_text(scr, "Today", "text_bold", 15 * s, 16 * s + text_width("FREE delivery ", "text", 15 * s), y * s,
              color=(1, 1, 1))
    y += 22
    draw_text(scr, "Order within 2 hrs 14 mins", "text", 13 * s, 16 * s, y * s, color=(0.62, 0.64, 0.65))
    y += 30
    draw_text(scr, "In Stock", "text_semi", 17 * s, 16 * s, y * s, color=tuple(hexc("#33C26B")))
    y += 20
    # Add to Cart
    fill_rrect(scr, 16 * s, y * s, 361 * s, 46 * s, 23 * s, CART)
    draw_text(scr, "Add to Cart", "text_med", 15.5 * s, SW / 2 * s, (y + 28.5) * s, color=tuple(INK), anchor="ms")
    y += 58
    BUY_Y = y
    # Buy Now: base, then fill from the line
    pr = 1 - 0.035 * tap
    bw, bh = 361 * pr, 46 * pr
    bx, by = 16 + (361 - bw) / 2, y + (46 - bh) / 2
    fill_rrect(scr, bx * s, by * s, bw * s, bh * s, bh / 2 * s, hexc("#3A3328"))
    if fill > 0:
        m = rrect_mask(bw * s, bh * s, bh / 2 * s)
        cut = int(m.shape[1] * fill)
        m[:, cut:] = 0
        lay = to_rgba(np.broadcast_to(BUY, m.shape + (3,)), m)
        blit(scr, lay, int(bx * s), int(by * s))
    tc = INK if fill > 0.55 else (0.95, 0.9, 0.82)
    draw_text(scr, "Buy Now", "text_med", 15.5 * s, SW / 2 * s, (y + 28.5) * s, color=tuple(tc), anchor="ms")
    if tap > 0:
        # ripple
        r = 8 + 220 * ease_out(tap, 2)
        H, W = scr.shape[:2]
        rip = np.zeros(scr.shape[:2], np.float32)
        cv2.circle(rip, (int(SW / 2 * s), int((y + 23) * s)), int(r * s), 1.0, -1, cv2.LINE_AA)
        mk = np.zeros_like(rip)
        mm = rrect_mask(bw * s, bh * s, bh / 2 * s)
        yy0, xx0 = int(by * s), int(bx * s)
        mk[yy0:yy0 + mm.shape[0], xx0:xx0 + mm.shape[1]] = mm[:H - yy0, :W - xx0]
        a = rip * mk * 0.35 * (1 - tap)
        scr *= (1 - a[..., None]); scr += a[..., None]
    if placed > 0:
        a = placed
        scr *= (1 - 0.55 * a)
        k = ease_back(clamp(placed * 1.2), 1.2)
        cw, ch = 330 * (0.9 + 0.1 * k), 150 * (0.9 + 0.1 * k)
        x0, y0 = SW / 2 - cw / 2, BUY_Y - 200 - ch / 2 + 20 * (1 - k)
        fill_rrect(scr, x0 * s, y0 * s, cw * s, ch * s, 18 * s, hexc("#1E2224"), a)
        circle(scr, SW / 2 * s, (y0 + 46) * s, 22 * s, hexc("#067D62"), a)
        if placed > 0.2:
            pk = clamp((placed - 0.2) / 0.3)
            pts = np.array([(-9, 0), (-3, 7), (10, -7)], np.float32)
            n = int(2 + pk * 10)
            pp = sub_path(pts, 0, pk)
            if len(pp) >= 2:
                poly(scr, (pp + [SW / 2, y0 + 46]) * s, (1, 1, 1), a, closed=False, thick=3.2 * s)
        draw_text(scr, "Order placed, thank you.", "display_bold", 21 * s, SW / 2 * s, (y0 + 102) * s,
                  color=tuple(hexc("#3DD68C")), alpha=a, anchor="ms")
        draw_text(scr, "Arriving today", "text", 14 * s, SW / 2 * s, (y0 + 127) * s, color=(0.8, 0.82, 0.82),
                  alpha=a, anchor="ms")
    return BUY_Y


def buy_rect():
    """Buy Now button in screen points (x, y, w, h) — must match product_page layout."""
    y = 128 + 26 + 40 + 8 + 318 + 14 + 50 + 32 + 22 + 30 + 20 + 58
    return 16.0, float(y), 361.0, 46.0


@lru_cache(maxsize=1)
def blender_phone():
    """Blender-rendered titanium phone (src/blender_phone.py): premultiplied RGBA, 2.6 px/pt, 20 pt margin."""
    f = C.ASSETS / "phone_blender.png"
    if not f.exists():
        return None
    im = cv2.imread(str(f), cv2.IMREAD_UNCHANGED).astype(np.float32) / 65535.0
    rgb = im[..., 2::-1] * im[..., 3:4]
    out = np.concatenate([rgb, im[..., 3:4]], -1)
    out.setflags(write=False)
    return out


PHONE_K, PHONE_M = 2.6, 20.0


def render_phone(dst, cx, cy, s, t, screen_fn):
    """Draw the phone at centre (cx, cy), scale s, screen content from screen_fn(scr, s)."""
    w, h = PW * s, PH * s
    ox, oy = cx - w / 2, cy - h / 2
    body = blender_phone()
    if body is None:
        draw_phone_frame(dst, ox, oy, s)
    sw, sh = int(round(SW * s)), int(round(SH * s))
    scr = np.zeros((sh, sw, 3), np.float32)
    screen_fn(scr, s)
    m = rrect_mask(sw, sh, SR * s)
    # subtle glass reflection
    yy, xx = np.mgrid[0:sh, 0:sw].astype(np.float32)
    refl = np.clip(1 - (xx / sw + yy / sh * 0.6), 0, 1) ** 3 * 0.035
    scr += refl[..., None]
    blit(dst, to_rgba(scr, m), cx - sw / 2, cy - sh / 2)
    if body is not None:
        k = s / PHONE_K
        # titanium body + glass bezel on top; the screen area is a holdout, so the UI shows through
        x0 = cx - (PW / 2 + PHONE_M) * s
        y0 = cy - (PH / 2 + PHONE_M) * s
        bl_scale = k
        blit(dst, body, x0, y0, scale=bl_scale)  # (x0, y0) is where the image's top-left lands
