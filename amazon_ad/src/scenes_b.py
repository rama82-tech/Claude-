"""S4 route through a night city, S5 the door, S6 A to Z, S7 hero, S8 end card."""
import math
from functools import lru_cache

import cv2
import numpy as np

from common import *  # noqa
import common as C
import products as P
import scenes_a as A
from phone import poly, circle, check, fill_rrect as _fr

SIGNATURE = "L lawliet"


# ================================================================== 3D camera
class Cam:
    def __init__(self, target, dist, pitch, yaw, focal):
        self.t = np.asarray(target, np.float32)
        p, y = math.radians(pitch), math.radians(yaw)
        f = np.array([math.cos(p) * math.sin(y), -math.sin(p), math.cos(p) * math.cos(y)], np.float32)
        self.f = f / np.linalg.norm(f)
        up0 = np.array([0, 1, 0], np.float32) if abs(pitch) < 89.9 else np.array([0, 0, 1], np.float32)
        r = np.cross(up0, self.f)
        if np.linalg.norm(r) < 1e-4:
            r = np.array([1, 0, 0], np.float32)
        self.r = r / np.linalg.norm(r)
        self.u = np.cross(self.f, self.r)
        self.pos = self.t - self.f * dist
        self.focal = focal

    def proj(self, P):
        P = np.asarray(P, np.float32)
        v = P - self.pos
        x = v @ self.r
        y = v @ self.u
        z = np.maximum(v @ self.f, 0.05)
        return np.stack([C.L.W / 2 + self.focal * x / z, C.L.H / 2 - self.focal * y / z], -1), z


# ================================================================== S4 city
PITCH = 1.42
NB = 13
_r = np.random.default_rng(5)
BLOCKS = []
for i in range(NB):
    for j in range(NB):
        x = (i - NB // 2) * PITCH
        z = (j - NB // 2) * PITCH
        d = math.hypot(x, z)
        h = _r.uniform(0.25, 0.9) + max(0, 1.6 - d * 0.18) * _r.uniform(0.3, 1.2)
        if _r.random() < 0.07:
            h += _r.uniform(1.0, 2.0)
        # split a block into 1-2 buildings
        if _r.random() < 0.5:
            BLOCKS.append((x - 0.25, z, 0.48, 1.0, h, _r.random()))
            BLOCKS.append((x + 0.26, z, 0.48, 1.0, h * _r.uniform(0.5, 1.1), _r.random()))
        else:
            BLOCKS.append((x, z, 1.0, 1.0, h, _r.random()))
WIN = {}
for bi, b in enumerate(BLOCKS):
    WIN[bi] = _r.random((12, 6)) < 0.3

ST = PITCH / 2
ROUTE = np.array([(-2.5, -1.5), (-2.5, -0.5), (-0.5, -0.5), (-0.5, 1.5), (1.5, 1.5), (1.5, 2.5), (2.5, 2.5)],
                 np.float32) * PITCH
HOME = ROUTE[-1]


def city_cam(t):
    foc = 0.95 * C.L.W if not C.L.portrait else 1.25 * C.L.W
    if t < 7.2:
        k = 7.2 - t
        return Cam((0, 0, 0), 14 * (1 + k * 2.5), 89.95, 0, foc)
    a = ease_io5(seg(t, 7.25, 8.40))
    b = ease_io(seg(t, 8.40, 9.60))
    d = ease_in(seg(t, 9.55, 10.05), 2)
    tgt0 = np.array([0, 0, 0], np.float32)
    tgt1 = np.array([0.0, 0, 0.6], np.float32)
    tgt2 = np.array([HOME[0], 0, HOME[1]], np.float32)
    tgt = tgt0 * (1 - a) + tgt1 * a
    tgt = tgt * (1 - b * 0.25) + tgt2 * b * 0.25
    tgt = tgt * (1 - d) + tgt2 * d
    pitch = lerp(89.95, 47, a) - 6 * b - 14 * d
    yaw = lerp(0, 26, a) + 8 * b
    dist = lerp(14, 11.0, a) - 1.0 * b - 7.5 * d
    return Cam(tgt, dist, pitch, yaw, foc)


def _city_base_python(t, cam):
    W, H = C.L.W, C.L.H
    img = np.empty((H, W, 3), np.float32)
    # sky / ground backdrop
    img[:] = hexc("#06080c")
    yy = np.linspace(0, 1, H)[:, None, None]
    img += (0.025 * (1 - yy)) * np.array([0.3, 0.45, 0.8], np.float32)
    rise = ease_out(seg(t, 7.20, 7.95), 3)
    ext = (NB // 2 + 1.2) * PITCH
    g, _ = cam.proj([(-ext, 0, -ext), (ext, 0, -ext), (ext, 0, ext), (-ext, 0, ext)])
    cv2.fillConvexPoly(img, np.round(g * 16).astype(np.int32), tuple(hexc("#0b0f15").tolist()), cv2.LINE_AA, 4)
    # streets: lighter strips with warm street lights
    lights = []
    for k in range(-NB // 2, NB // 2 + 1):
        s = (k + 0.5) * PITCH
        for horiz in (0, 1):
            if horiz:
                q = [(-ext, 0, s - 0.2), (ext, 0, s - 0.2), (ext, 0, s + 0.2), (-ext, 0, s + 0.2)]
            else:
                q = [(s - 0.2, 0, -ext), (s + 0.2, 0, -ext), (s + 0.2, 0, ext), (s - 0.2, 0, ext)]
            pq, z = cam.proj(q)
            if (z < 0.2).any():
                continue
            cv2.fillConvexPoly(img, np.round(pq * 16).astype(np.int32), tuple(hexc("#141a22").tolist()),
                               cv2.LINE_AA, 4)
            for u in np.arange(-ext, ext, PITCH / 2):
                lights.append((u, s + 0.17, ) if horiz else (s + 0.17, u))
    # street lights
    if lights:
        L3 = np.array([(a, 0.02, b) for a, b in lights], np.float32)
        p2, z = cam.proj(L3)
        glow = np.zeros((H, W), np.float32)
        for (x, y), zz in zip(p2, z):
            if 0 <= x < W and 0 <= y < H:
                r = max(1.0, 26 / zz)
                cv2.circle(glow, (int(x * 4), int(y * 4)), int(r * 4), 1.0, -1, cv2.LINE_AA, 2)
        img += glow[..., None] * np.array([1.0, 0.72, 0.38], np.float32) * 0.8
    # buildings (painter's order)
    order = sorted(range(len(BLOCKS)), key=lambda i: -np.linalg.norm(
        np.array([BLOCKS[i][0], 0, BLOCKS[i][1]]) - cam.pos))
    winp = []
    for bi in order:
        x, z, w, d, h, tone = BLOCKS[bi]
        dist_c = math.hypot(x, z)
        rk = clamp((rise * 1.6 - dist_c / (NB * PITCH) * 0.8))
        hh = max(0.02, h * ease_out(rk, 3))
        x0, x1, z0, z1 = x - w / 2, x + w / 2, z - d / 2, z + d / 2
        corners = np.array([(x0, 0, z0), (x1, 0, z0), (x1, 0, z1), (x0, 0, z1),
                            (x0, hh, z0), (x1, hh, z0), (x1, hh, z1), (x0, hh, z1)], np.float32)
        p2, zz = cam.proj(corners)
        if (zz < 0.3).any():
            continue
        fog = clamp(1.25 - np.mean(zz) / (cam.focal / C.L.W * 22), 0.25, 1)
        base = np.array([0.085, 0.10, 0.135], np.float32) * (0.8 + 0.45 * tone)
        faces = [((4, 5, 6, 7), (0, 1, 0), 1.35), ((0, 1, 5, 4), (0, 0, -1), 0.85), ((1, 2, 6, 5), (1, 0, 0), 0.6),
                 ((2, 3, 7, 6), (0, 0, 1), 0.7), ((3, 0, 4, 7), (-1, 0, 0), 0.95)]
        ctr = corners.mean(0)
        for idx, n, shade in faces:
            fc = corners[list(idx)].mean(0)
            if np.dot(np.array(n, np.float32), cam.pos - fc) <= 0:
                continue
            col = base * shade * fog
            cv2.fillConvexPoly(img, np.round(p2[list(idx)] * 16).astype(np.int32), tuple(col.tolist()),
                               cv2.LINE_AA, 4)
            if n[1] == 0 and hh > 0.15:
                # windows
                m = WIN[bi]
                rows = max(1, min(12, int(hh / 0.16)))
                a0, a1 = corners[idx[0]], corners[idx[1]]
                for r_ in range(rows):
                    for c_ in range(4):
                        if not m[r_, c_]:
                            continue
                        u = (c_ + 0.5) / 4
                        v = (r_ + 0.6) / (rows + 0.4)
                        pw = a0 + (a1 - a0) * u + np.array([0, v * hh, 0], np.float32) + np.array(n) * 0.005
                        winp.append((pw, fog * (0.4 + 0.6 * ((bi * 7 + r_ * 3 + c_) % 5) / 4)))
    if winp:
        pts = np.array([w[0] for w in winp], np.float32)
        p2, zz = cam.proj(pts)
        win = np.zeros((H, W), np.float32)
        for (x, y), z, (_, b) in zip(p2, zz, winp):
            if 0 <= x < W and 0 <= y < H:
                r = max(0.8, 9 / z)
                cv2.circle(win, (int(x * 4), int(y * 4)), int(r * 4), float(b), -1, cv2.LINE_AA, 2)
        img += win[..., None] * np.array([1.0, 0.78, 0.48], np.float32) * 0.95
    # bloom of city lights
    br = np.clip(img - 0.25, 0, None)
    img += fast_blur(br, 10) * 0.9
    return img


BL_DIR = C.ROOT / "build" / "blender"


def _bl_dir():
    return BL_DIR / ("9x16" if C.L.portrait else "16x9")


@lru_cache(maxsize=4)
def _load_rgb(path_str, W, H):
    im = cv2.imread(path_str, cv2.IMREAD_COLOR)
    im = cv2.cvtColor(im, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    if im.shape[1] != W:
        im = cv2.resize(im, (W, H), interpolation=cv2.INTER_CUBIC)
    return im


def _city_base(t, cam):
    """Blender night city frame (src/blender_city.py) if rendered, else the Python fallback."""
    W, H = C.L.W, C.L.H
    fi = int(round(max(t, CITY_T0) * C.FPS))
    f = _bl_dir() / "city" / f"{fi:05d}.png"
    if not f.exists():
        return _city_base_python(t, cam), False
    img = _load_rgb(str(f), W, H).copy()
    img = cv2.bilateralFilter(img, 5, 0.06, 3)  # tame residual path-tracing grain
    br = np.clip(img - 0.35, 0, None)
    img += fast_blur(br, 9) * 1.1
    return img, True


def city_frame(t):
    W, H = C.L.W, C.L.H
    cam = city_cam(t)
    img, blender = _city_base(t, cam)
    # route: the line draws itself through the streets
    route3 = np.array([(x, 0.03, z) for x, z in resample(ROUTE, 200)], np.float32)
    r2, rz = cam.proj(route3)
    if t >= 7.2:
        head = ease_io(seg(t, 7.75, 9.60))
        if head <= 0:
            # the line waits at the start, breathing
            pulse = 0.6 + 0.4 * math.sin(t * 12)
            draw_light(img, r2[:3], head=1.0, width=6, intensity=pulse, glow=1.2, heat=1.5)
        else:
            draw_light(img, r2, head=head, width=max(4.0, 70 / float(np.mean(rz))), intensity=1.0, glow=1.2,
                       heat=1.3, taper=0.35)
    # home pin
    pk = seg(t, 9.55, 9.85)
    if pk > 0:
        hp2, hz = cam.proj([(HOME[0], 0.0, HOME[1])])
        x, y = hp2[0]
        sc = spring(pk, 5, 2.0) * max(0.6, 9 / float(hz[0]))
        rr = 22 * sc
        ring = seg(t, 9.6, 10.1)
        if ring > 0:
            circle(img, x, y, 20 + 140 * ease_out(ring, 2), ORANGE, alpha=(1 - ring) * 0.8, thick=3)
        if not blender:
            pts = [(x, y)]
            for a in np.linspace(-0.25 * np.pi, 1.25 * np.pi, 30):
                pts.append((x + rr * math.cos(a), y - 2.2 * rr - rr * math.sin(a)))
            poly(img, pts, ORANGE)
            circle(img, x, y - 2.2 * rr, rr * 0.42, hexc("#0F1111"))
        g = np.zeros((H, W), np.float32)
        cv2.circle(g, (int(x), int(y - 2.2 * rr)), int(rr * 2.2), 1.0, -1)
        img += fast_blur(g, 20)[..., None] * ORANGE * 0.35
    # glass tracker card
    gk = ease_io(seg(t, 8.0, 8.45)) * (1 - ease_io(seg(t, 9.62, 9.85)))
    if gk > 0 and t >= 7.2:
        glass_card(img, t, gk)
    return img


def glass_card(img, t, a):
    W, H = C.L.W, C.L.H
    if not C.L.portrait:
        cw, ch, x0, y0 = 560, 236, W - 560 - 90, 90
    else:
        cw, ch, x0, y0 = 900, 280, (W - 900) / 2, 150
    y0 += (1 - a) * 30
    x0i, y0i = int(x0), int(y0)
    reg = img[y0i:y0i + ch, x0i:x0i + cw]
    m = rrect_mask(cw, ch, 28)[..., None] * a
    frost = fast_blur(reg.copy(), 22) * 0.55 + np.array([0.09, 0.09, 0.1], np.float32)
    reg *= (1 - m)
    reg += frost * m
    # border
    poly(img, rounded_rect_path(x0, y0, cw, ch, 28), (1, 1, 1), alpha=0.16 * a, thick=1.5)
    sc = 1.0 if not C.L.portrait else 1.25
    draw_text(img, "Arriving today", "display_bold", 44 * sc, x0 + 36, y0 + 74 * sc, alpha=a)
    draw_text(img, "Out for delivery  ·  by 8 PM", "text", 21 * sc, x0 + 38, y0 + 110 * sc,
              color=(0.75, 0.77, 0.78), alpha=a)
    steps = ["Ordered", "Shipped", "Out for delivery", "Delivered"]
    yy = y0 + 160 * sc
    xs = [x0 + 52 + i * (cw - 104) / 3 for i in range(4)]
    prog = ease_io(seg(t, 8.2, 9.1))
    poly(img, [(xs[0], yy), (xs[3], yy)], (0.32, 0.34, 0.36), alpha=a, closed=False, thick=4)
    xe = lerp(xs[0], xs[2], prog)
    draw_light(img, np.array([(xs[0], yy), (xe + 0.1, yy)], np.float32), width=4.5, intensity=a, glow=0.6,
               taper=0.1, head_flare=0.5)
    for i, x in enumerate(xs):
        done = prog >= i / 2 - 1e-3 if i < 3 else False
        if i < 2 and done:
            circle(img, x, yy, 13 * sc, ORANGE, a)
            check(img, x, yy + 1, 13 * sc, (0.06, 0.06, 0.06), 3)
        elif i == 2 and done:
            pul = 0.5 + 0.5 * math.sin(t * 8)
            circle(img, x, yy, (17 + 5 * pul) * sc, ORANGE, a * 0.25)
            circle(img, x, yy, 11 * sc, ORANGE, a)
        else:
            circle(img, x, yy, 10 * sc, (0.32, 0.34, 0.36), a)
        draw_text(img, steps[i], "text_med", 16.5 * sc, x, yy + 40 * sc, color=(0.85, 0.86, 0.87) if done else
                  (0.5, 0.52, 0.53), alpha=a, anchor="ms")


def rounded_rect_path(x, y, w, h, r):
    q = np.array([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], np.float32)
    return A.rounded_loop(q, r)


def s4(t):
    img = city_frame(t)
    d = seg(t, 9.62, 10.0)
    if d > 0:
        img = fast_blur(img, 1 + 34 * ease_in(d, 2))
        img = img * (1 - 0.25 * d) + np.array([0.06, 0.03, 0.0], np.float32) * d
    return finish(img, t, vig=0.35)


# ================================================================== S5 the door
CITY_T0 = 6.90
# doorstep set (Python coords: x right, y up, z toward the door). Box is ~0.45 m real, so 1 unit ~ 0.29 m.
WALL_Z = 2.2
DOOR3 = dict(x0=-0.9, x1=2.4, h=7.2, z=WALL_Z)
LAMP3 = [-3.4, 5.2, -2.4]


def door_cam(t):
    """Static camera: it must match the Blender plate. Camera moves are applied as 2D moves on top."""
    foc = 1.05 * C.L.W if not C.L.portrait else 1.55 * C.L.W
    tgt = (0.25 if not C.L.portrait else 0.0, 0.62, 0)
    return Cam(tgt, 6.45, 19, -6, foc)


@lru_cache(maxsize=2)
def wood_texture(w=1400, h=2000):
    rng = np.random.default_rng(4)
    nb = 9
    img = np.zeros((h, w, 3), np.float32)
    bw = w / nb
    for b in range(nb):
        tone = rng.uniform(0.75, 1.15)
        base = np.array([0.30, 0.19, 0.11], np.float32) * tone
        x0, x1 = int(b * bw), int((b + 1) * bw)
        n = rng.standard_normal((h // 40 + 2, (x1 - x0) // 2 + 2)).astype(np.float32)
        n = cv2.resize(n, (x1 - x0, h), interpolation=cv2.INTER_CUBIC)
        fine = rng.standard_normal((h // 6, x1 - x0)).astype(np.float32)
        fine = cv2.resize(fine, (x1 - x0, h), interpolation=cv2.INTER_LINEAR)
        grain = 1 + 0.10 * n + 0.05 * fine
        img[:, x0:x1] = base * grain[..., None]
        img[:, x0:x0 + 3] *= 0.35  # seam
        # board ends
        for y in rng.choice(h, 2):
            img[y:y + 3, x0:x1] *= 0.4
    return np.clip(img, 0, 1)


@lru_cache(maxsize=4)
def kraft(w, h, seed=0, smile=False):
    rng = np.random.default_rng(seed)
    base = np.array([0.74, 0.53, 0.32], np.float32)
    n1 = cv2.resize(rng.standard_normal((h // 60 + 2, w // 60 + 2)).astype(np.float32), (w, h),
                    interpolation=cv2.INTER_CUBIC)
    n2 = cv2.resize(rng.standard_normal((h // 3, w // 3)).astype(np.float32), (w, h),
                    interpolation=cv2.INTER_LINEAR)
    fib = cv2.resize(rng.standard_normal((h // 2, w // 12)).astype(np.float32), (w, h),
                     interpolation=cv2.INTER_LINEAR)
    img = base * (1 + 0.025 * n1 + 0.03 * n2 + 0.035 * fib)[..., None]
    # soft dents
    for _ in range(3):
        cx, cy = rng.uniform(0.15, 0.85) * w, rng.uniform(0.15, 0.85) * h
        yy, xx = np.mgrid[0:h, 0:w]
        dd = np.exp(-(((xx - cx) / (w * 0.08)) ** 2 + ((yy - cy) / (h * 0.06)) ** 2))
        img *= (1 - 0.035 * dd)[..., None]
    return np.clip(img, 0, 1).astype(np.float32)


BOX = (1.55, 1.05, 1.15)  # w, h, d


def box_state(t):
    w, h, d = BOX
    if t < 11.70:
        y = 0.62 + 0.05 * math.sin((t - 10) * 3.2)
    elif t < 12.0:
        k = seg(t, 11.70, 12.0)
        y0 = 0.62 + 0.05 * math.sin((11.70 - 10) * 3.2)
        y = y0 * (1 - ease_in(k, 2.2))
    else:
        y = 0.0
    squash = 0.0
    if 12.0 <= t < 12.3:
        squash = math.sin(seg(t, 12.0, 12.3) * math.pi) * math.exp(-seg(t, 12.0, 12.3) * 2) * 0.05
    yaw = lerp(34, 27, ease_io(seg(t, 10.0, 12.0)))
    return y, yaw, squash


def box_corners(t):
    w, h, d = BOX
    y, yaw, sq = box_state(t)
    hh = h * (1 - sq)
    ww, dd = w * (1 + sq * 0.6), d * (1 + sq * 0.6)
    a = math.radians(yaw)
    ca, sa = math.cos(a), math.sin(a)
    pts = []
    for (px, py, pz) in [(-1, 0, -1), (1, 0, -1), (1, 0, 1), (-1, 0, 1), (-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)]:
        x, z = px * ww / 2, pz * dd / 2
        pts.append((x * ca + z * sa, y + py * hh, -x * sa + z * ca))
    return np.array(pts, np.float32)


def face_uv_to_world(cs, u, v):
    """Front face (z = -d/2): corners 4 (top-left), 5 (top-right), 1 (bottom-right), 0 (bottom-left)."""
    tl, tr, br, bl = cs[4], cs[5], cs[1], cs[0]
    top = tl + (tr - tl) * u[:, None]
    bot = bl + (br - bl) * u[:, None]
    return top + (bot - top) * v[:, None]


def smile_on_face(cs):
    cl = smile_centerline()
    u = 0.14 + (cl[:, 0] - 90) / (372 - 90) * 0.68
    v = 0.52 + (cl[:, 1] - 116) / 60 * 0.20
    P = face_uv_to_world(cs, u.astype(np.float32), v.astype(np.float32))
    n = np.cross(cs[5] - cs[4], cs[0] - cs[4])
    n = n / np.linalg.norm(n)
    return P + n * 0.004


def hook_on_face(cs):
    h1, h2 = smile_hook()
    hk = np.vstack([h1, h2[1:]])
    u = 0.14 + (hk[:, 0] - 90) / (372 - 90) * 0.68
    v = 0.52 + (hk[:, 1] - 116) / 60 * 0.20
    return face_uv_to_world(cs, u.astype(np.float32), v.astype(np.float32))


@lru_cache(maxsize=2)
def door_backdrop(W, H, portrait):
    """Static wall + door, already defocused (shallow depth of field)."""
    img = np.zeros((H, W, 3), np.float32)
    img[:] = np.array([0.045, 0.047, 0.052], np.float32)
    # siding lines
    for y in range(0, H, int(H * 0.045)):
        img[y:y + 2] *= 0.6
    dw = W * (0.30 if not portrait else 0.55)
    dx0 = W * (0.50 if not portrait else 0.5) - dw / 2 + (W * 0.04 if not portrait else 0)
    dy0, dy1 = H * 0.02, H * 0.60
    # frame
    cv2.rectangle(img, (int(dx0 - 26), int(dy0 - 26)), (int(dx0 + dw + 26), int(dy1)), (0.11, 0.10, 0.095), -1)
    cv2.rectangle(img, (int(dx0), int(dy0)), (int(dx0 + dw), int(dy1)), tuple(hexc("#0f2a33").tolist()), -1)
    # panels
    for (u0, v0, u1, v1) in ((0.12, 0.06, 0.45, 0.45), (0.55, 0.06, 0.88, 0.45), (0.12, 0.55, 0.45, 0.96),
                             (0.55, 0.55, 0.88, 0.96)):
        p0 = (int(dx0 + dw * u0), int(dy0 + (dy1 - dy0) * v0))
        p1 = (int(dx0 + dw * u1), int(dy0 + (dy1 - dy0) * v1))
        cv2.rectangle(img, p0, p1, tuple((hexc("#0f2a33") * 0.7).tolist()), 4)
    cv2.circle(img, (int(dx0 + dw * 0.9), int(dy0 + (dy1 - dy0) * 0.52)), int(W * 0.007), (0.55, 0.42, 0.2), -1)
    # porch lamp
    lx, ly = dx0 - W * (0.07 if not portrait else 0.1), H * 0.18
    cv2.rectangle(img, (int(lx - 14), int(ly - 30)), (int(lx + 14), int(ly + 30)), (0.9, 0.7, 0.4), -1)
    # warm light falloff
    xx, yy = np.mgrid[0:H, 0:W][1].astype(np.float32), np.mgrid[0:H, 0:W][0].astype(np.float32)
    d = ((xx - lx) ** 2 + (yy - ly) ** 2) / (W * 0.35) ** 2
    light = np.exp(-d)
    img *= (0.55 + 1.6 * light)[..., None]
    img += (np.exp(-d * 12) * 0.9)[..., None] * np.array([1.0, 0.7, 0.35], np.float32)
    img = fast_blur(img, 7)
    return img, (lx, ly)


def s5(t):
    W, H = C.L.W, C.L.H
    cam = door_cam(t)
    plate_f = _bl_dir() / "door" / "plate.png"
    box_f = _bl_dir() / "door" / "box" / f"{int(round(t * C.FPS)):05d}.png"
    blender = plate_f.exists() and box_f.exists()
    if blender:
        img = _load_rgb(str(plate_f), W, H).copy()
    else:
        bg, (lx, ly) = door_backdrop(W, H, C.L.portrait)
        img = bg.copy()
    cs = box_corners(t)
    p2, pz = cam.proj(cs)
    if not blender:
        # floor (wood boards running toward the door)
        ext_x, z0, z1 = 5.5, -6.0, 2.3
        q3 = np.array([(-ext_x, 0, z1), (ext_x, 0, z1), (ext_x, 0, z0), (-ext_x, 0, z0)], np.float32)
        q2, qz = cam.proj(q3)
        wood = wood_texture()
        # light pool on the floor
        tex = wood.copy()
        th, tw = tex.shape[:2]
        yy, xx = np.mgrid[0:th, 0:tw].astype(np.float32)
        pool = np.exp(-(((xx - tw * 0.42) / (tw * 0.35)) ** 2 + ((yy - th * 0.2) / (th * 0.45)) ** 2))
        tex *= (0.35 + 1.2 * pool)[..., None]
        floor = to_rgba(tex, np.ones(tex.shape[:2], np.float32))
        blit_quad(img, floor, q2)
        # wall/floor contact shadow
        # DOF on the far floor: blend a blurred copy toward the top of the floor
        far = fast_blur(img, 5)
        ymask = np.clip((q2[0, 1] + 120 - np.arange(H)) / 220 + 0.5, 0, 1).astype(np.float32)
        img = img * (1 - ymask[:, None, None]) + far * ymask[:, None, None]

        cs = box_corners(t)
        p2, pz = cam.proj(cs)
        y_box = box_state(t)[0]
        # shadow grows as the box lands
        sh_k = 1 - clamp(y_box / 0.7)
        base = cs[:4].copy()
        base[:, 1] = 0.001
        b2, _ = cam.proj(base * np.array([1.15, 1, 1.15], np.float32))
        sm = np.zeros((H, W), np.float32)
        cv2.fillConvexPoly(sm, np.round(b2 * 16).astype(np.int32), 1.0, cv2.LINE_AA, 4)
        sm = fast_blur(sm, lerp(40, 9, sh_k))
        img *= (1 - sm * lerp(0.25, 0.85, sh_k))[..., None]

    # ---------- the line: along a board seam, wraps the box, lands as the smile
    smile3 = smile_on_face(cs)
    seam_x = -0.62
    seam = np.array([(seam_x, 0.004, zz) for zz in np.linspace(-2.6, -0.95, 40)], np.float32)
    ctr = cs.mean(0)
    ring = []
    rr = 1.20
    a_start = math.atan2(-0.95 - ctr[2], seam_x - ctr[0])
    for k in np.linspace(0, 1, 90):
        ang = a_start - k * 2 * math.pi * 1.0
        ring.append((ctr[0] + math.cos(ang) * rr, lerp(0.05, ctr[1] + 0.05, smooth(min(1, k * 2.5))),
                     ctr[2] + math.sin(ang) * rr * 0.95))
    ring = np.array(ring, np.float32)
    path3 = np.vstack([seam, ring, smile3])
    p_path, z_path = cam.proj(path3)
    # behind-the-box flags (ring points farther than the box centre)
    behind = np.zeros(len(path3), bool)
    nseam, nring = len(seam), len(ring)
    dcam = np.linalg.norm(path3 - cam.pos, axis=1)
    dctr = np.linalg.norm(ctr - cam.pos)
    behind[nseam:nseam + nring] = dcam[nseam:nseam + nring] > dctr
    Ls = polyline_len(p_path)
    tot = Ls[-1]
    f_smile = Ls[nseam + nring] / tot
    head = ease_io(seg(t, 10.0, 10.83))
    tail = f_smile * ease_io5(seg(t, 10.25, 10.83))
    lw = max(5.0, 55 / float(np.mean(z_path[-30:])))

    def line_parts(want_behind):
        # draw contiguous runs with the same 'behind' flag, mapped to head/tail fractions
        idx = np.where(behind == want_behind)[0]
        if len(idx) == 0:
            return
        runs = np.split(idx, np.where(np.diff(idx) != 1)[0] + 1)
        for r in runs:
            if len(r) < 2:
                continue
            i0, i1 = r[0], min(r[-1] + 1, len(p_path) - 1)
            fa, fb = Ls[i0] / tot, Ls[i1] / tot
            lo, hi = max(fa, tail), min(fb, head)
            if hi <= lo:
                continue
            sub = p_path[i0:i1 + 1]
            span = (fb - fa) or 1
            draw_light(img, sub, head=(hi - fa) / span, tail=(lo - fa) / span, width=lw, intensity=1.0,
                       glow=1.1, heat=1.4 if hi >= head - 1e-4 else 0.3, taper=0.25,
                       head_flare=1.0 if abs(hi - head) < 1e-4 else 0)

    if t < 10.9:
        line_parts(True)

    # ---------- the box: Blender layer (box + its shadow, straight alpha) or the Python fallback
    if blender:
        bimg = cv2.imread(str(box_f), cv2.IMREAD_UNCHANGED).astype(np.float32) / 255.0
        if bimg.shape[1] != W:
            bimg = cv2.resize(bimg, (W, H), interpolation=cv2.INTER_CUBIC)
        a_ = np.clip(bimg[..., 3:4], 0, 1)
        # feather the edges of the rendered region so no border shows
        ys, xs = np.where(a_[..., 0] > 0.004)
        if len(xs):
            fm = np.zeros((H, W), np.float32)
            fm[ys.min():ys.max() + 1, xs.min():xs.max() + 1] = 1
            fm = cv2.erode(fm, np.ones((5, 5), np.uint8), iterations=6)
            fm = gblur(fm, 14)[..., None]
            solid = np.clip((a_ - 0.85) / 0.12, 0, 1)  # the box itself is never faded
            a_ = a_ * (fm + (1 - fm) * solid)
        rgb = cv2.cvtColor(np.ascontiguousarray(bimg[..., :3]), cv2.COLOR_BGR2RGB)
        img = img * (1 - a_) + rgb * a_
    else:
        # ---------- the box
        w, h, d = BOX
        faces = [((4, 5, 6, 7), "top", 1.12), ((4, 5, 1, 0), "front", 0.95), ((5, 6, 2, 1), "right", 0.62),
                 ((7, 4, 0, 3), "left", 0.8), ((6, 7, 3, 2), "back", 0.5)]
        vis = []
        for idx, name, shade in faces:
            P = cs[list(idx)]
            n = np.cross(P[1] - P[0], P[3] - P[0])
            if name == "top":
                n = np.array([0, 1, 0], np.float32)
            fc = P.mean(0)
            if np.dot(n, cam.pos - fc) > 0 or name == "top":
                vis.append((idx, name, shade))
        for idx, name, shade in vis:
            if name == "top" and cam.pos[1] < cs[4][1]:
                continue
            tex = kraft(640, 440 if name != "top" else 480, seed=hash(name) % 50)
            tex = tex * shade
            tex = tex.copy()
            th, tw = tex.shape[:2]
            if name == "top":
                # tape along the flap seam
                tex[:, int(tw * 0.43):int(tw * 0.57)] = tex[:, int(tw * 0.43):int(tw * 0.57)] * 0.92 + 0.07
                tex[:, int(tw * 0.497):int(tw * 0.503)] *= 0.6
            if name == "front":
                tex[:int(th * 0.12), int(tw * 0.43):int(tw * 0.57)] = tex[:int(th * 0.12), int(tw * 0.43):int(tw * 0.57)] * 0.92 + 0.07
            # edge bevel highlights
            tex[:3] = tex[:3] * 0.6 + 0.4 * np.array([0.95, 0.8, 0.6])
            tex[:, :3] *= 0.85
            tex[:, -3:] *= 0.8
            tex[-3:] *= 0.7
            # lighting gradient (porch light from the left)
            g = np.linspace(1.08, 0.85, tw)[None, :, None]
            tex = tex * g
            quad = p2[list(idx)]
            blit_quad(img, to_rgba(tex, np.ones((th, tw), np.float32)), quad)
    # ink smile once cooled + light on top
    cool = ease_io(seg(t, 10.83, 11.45))
    sm2, _ = cam.proj(smile3)
    hk2, _ = cam.proj(hook_on_face(cs))
    INKC = hexc("#1d140c")
    if t >= 10.83:
        draw_light(img, sm2, head=1.0, width=lw * 1.05, intensity=1.0, glow=1.0, cool=cool, ink=INKC, taper=0.5,
                   heat=1.2 * (1 - cool), head_flare=0)
        hk_k = ease_out(seg(t, 10.80, 10.95), 2)
        draw_light(img, hk2, head=max(hk_k, 0.01), width=lw, intensity=1.0, glow=0.8, cool=cool, ink=INKC,
                   taper=0.1, head_flare=0)
    if t < 10.9:
        line_parts(False)

    # ---------- type: "Right to your door."
    if not C.L.portrait:
        tx, ty, size, lines = W * 0.055, H * 0.27, 100, [["Right", "to"], ["your", "door."]]
    else:
        tx, ty, size, lines = W * 0.08, H * 0.16, 108, [["Right", "to"], ["your", "door."]]
    times = {"Right": 11.20, "to": 11.40, "your": 11.55, "door.": 11.78}
    out = ease_io(seg(t, 12.95, 13.3))
    for li, words in enumerate(lines):
        x = tx
        for wd in words:
            k = ease_out(seg(t, times[wd], times[wd] + 0.35), 3)
            col = tuple(ORANGE.tolist()) if wd == "door." else (1, 1, 1)
            if k > 0:
                draw_text(img, wd, "display_bold", size, x, ty + li * size * 1.08 + (1 - k) * 26,
                          color=col, alpha=k * (1 - out))
            x += text_width(wd + " ", "display_bold", size)

    # ---------- iOS notification: Delivered
    nk = seg(t, 12.25, 12.65)
    if nk > 0:
        notification(img, ease_back(nk, 1.1), 1 - ease_io(seg(t, 13.0, 13.3)))

    # transition in from the city's defocus and out to the stage
    din = 1 - ease_out(seg(t, 10.0, 10.45), 2)
    if din > 0:
        img = fast_blur(img, 1 + 34 * din)
    dout = ease_in(seg(t, 12.98, 13.30), 2)
    if dout > 0:
        img = fast_blur(img, 1 + 28 * dout)
        st = stage(t)
        img = img * (1 - dout) + st * dout
    return finish(img, t, vig=0.4)


def notification(img, k, a):
    W, H = C.L.W, C.L.H
    nw, nh = (800, 140) if not C.L.portrait else (980, 160)
    x0 = (W - nw) / 2
    y0 = -nh + (nh + 34) * k
    x0i, y0i = int(x0), int(y0)
    if y0i + nh <= 0:
        return
    m = rrect_mask(nw, nh, 26 if not C.L.portrait else 38)
    ys, ye = max(y0i, 0), y0i + nh
    reg = img[ys:ye, x0i:x0i + nw]
    mm = m[ys - y0i:, :][..., None] * a
    frost = fast_blur(reg.copy(), 18) * 0.35 + np.array([0.16, 0.16, 0.17], np.float32)
    reg *= (1 - mm)
    reg += frost * mm
    sc = 1.25 if not C.L.portrait else 1.4
    ix, iy, isz = x0 + 18 * sc, y0 + 22 * sc, 64 * sc
    _fr(img, ix, iy, isz, isz, 15 * sc, hexc("#232F3E"), a)
    # generic package glyph (no logo)
    pc = ORANGE
    cx, cy = ix + isz / 2, iy + isz / 2
    poly(img, [(cx - 15 * sc, cy - 8 * sc), (cx, cy - 15 * sc), (cx + 15 * sc, cy - 8 * sc), (cx + 15 * sc, cy + 10 * sc),
               (cx, cy + 17 * sc), (cx - 15 * sc, cy + 10 * sc)], pc, a, closed=True, thick=2.4 * sc)
    poly(img, [(cx - 15 * sc, cy - 8 * sc), (cx, cy - 1 * sc), (cx + 15 * sc, cy - 8 * sc)], pc, a, closed=False,
         thick=2.4 * sc)
    poly(img, [(cx, cy - 1 * sc), (cx, cy + 17 * sc)], pc, a, closed=False, thick=2.4 * sc)
    tx = ix + isz + 16 * sc
    draw_text(img, "Delivered", "text_semi", 21 * sc, tx, y0 + 50 * sc, alpha=a)
    draw_text(img, "now", "text", 17 * sc, x0 + nw - 22 * sc, y0 + 48 * sc, color=(0.7, 0.72, 0.73), alpha=a,
              anchor="rs")
    draw_text(img, "Your package was left at the front door.", "text", 18.5 * sc, tx, y0 + 80 * sc,
              color=(0.88, 0.89, 0.9), alpha=a)


# ================================================================== S6 A to Z
def type_layout():
    W, H = C.L.W, C.L.H
    if not C.L.portrait:
        return [("Everything you love.", 138, W / 2, H * 0.50)], [("From A to Z.", 168, W / 2, H * 0.50)]
    return [("Everything", 150, W / 2, H * 0.44), ("you love.", 150, W / 2, H * 0.44 + 170)], \
        [("From", 190, W / 2, H * 0.40), ("A to Z.", 230, W / 2, H * 0.40 + 230)]


def letter_runs(txt, size, cx, by):
    """[(char, x_left, baseline)] for centred text."""
    f = font("display_bold", size)
    tw = f.getlength(txt)
    x = cx - tw / 2
    out = []
    for i, ch in enumerate(txt):
        out.append((ch, x, by))
        # kerning-aware advance
        x = cx - tw / 2 + f.getlength(txt[:i + 1])
    return out


@lru_cache(maxsize=64)
def photo_letter(ch, size, pi):
    img, pad, base = text_layer(ch, "display_bold", float(size), (1.0, 1.0, 1.0))
    a = img[..., 3]
    h, w = a.shape
    ys, xs = np.where(a > 0.05)
    if len(xs) == 0:
        return img, pad, base
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    bw, bh = x1 - x0, y1 - y0
    ph = P.photo(pi, 400)
    # zoom into the middle of the photo so the product fills the glyph
    c = ph[60:340, 60:340]
    s_ = max(bw, bh)
    c = cv2.resize(c, (s_, s_), interpolation=cv2.INTER_AREA)
    oy, ox = (s_ - bh) // 2, (s_ - bw) // 2
    fill = np.zeros((h, w, 3), np.float32)
    fill[y0:y1, x0:x1] = c[oy:oy + bh, ox:ox + bw]
    fill = np.clip(fill * 1.15 + 0.06, 0, 1)
    return to_rgba(fill, a), pad, base


def s6(t):
    W, H = C.L.W, C.L.H
    img = stage(t)
    first, second = type_layout()
    # "Everything you love." with photo-filled letters settling to white, "love" in orange
    k_in = ease_out(seg(t, 13.25, 13.65), 3)
    k_out = ease_io(seg(t, 14.85, 15.15))
    if k_in > 0 and k_out < 1:
        layer = np.zeros_like(img)
        li = 0
        for (txt, size, cx, by) in first:
            words_orange = set(range(txt.find("love"), txt.find("love") + 4)) if "love" in txt else set()
            for i, (ch, x, b) in enumerate(letter_runs(txt, size, cx, by + size * 0.35)):
                if ch == " ":
                    li += 1
                    continue
                settle = ease_io(seg(t, 13.85 + li * 0.035, 14.35 + li * 0.035))
                col = tuple(ORANGE.tolist()) if i in words_orange else (1.0, 1.0, 1.0)
                ph, pad, base = photo_letter(ch, size, li)
                wl, _, _ = text_layer(ch, "display_bold", float(size), col)
                if settle < 1:
                    blit(layer, ph, x - pad, b - base, alpha=1 - settle)
                if settle > 0:
                    blit(layer, wl, x - pad, b - base, alpha=settle)
                li += 1
        sc = lerp(1.07, 1.0, k_in) * lerp(1.0, 0.96, k_out)
        layer = zoom_frame(layer, sc, W / 2, H / 2, dy=-30 * k_out) if abs(sc - 1) > 1e-4 or k_out > 0 else layer
        bl = (1 - k_in) * 14 + k_out * 16
        if bl > 0.5:
            layer = fast_blur(layer, bl)
        a = k_in * (1 - k_out)
        img = img * (1 - a * np.clip(layer.max(axis=2, keepdims=True) * 4, 0, 1)) + layer * a
    # "From A to Z." + the arrow
    xs = None
    if k_out > 0:
        layer = np.zeros_like(img)
        for (txt, size, cx, by) in second:
            draw_text(layer, txt, "display_bold", size, cx, by + size * 0.35, anchor="ms")
        sc = lerp(1.06, 1.0, k_out)
        bl = (1 - k_out) * 14
        layer = zoom_frame(layer, sc, W / 2, H / 2, dy=30 * (1 - k_out))
        if bl > 0.5:
            layer = fast_blur(layer, bl)
        fo = 1 - ease_io(seg(t, 16.50, 16.72))
        img = img + layer * k_out * fo - img * (np.clip(layer.max(axis=2, keepdims=True), 0, 1) * k_out * fo)
    sx, sy, sw = text_smile_geom()
    head = ease_io(seg(t, 15.20, 15.92))
    hook = ease_out(seg(t, 15.86, 16.02), 2)
    if head > 0 and t < 16.58:
        breathe = 1 + 0.08 * math.sin((t - 16.0) * 6) if t > 16.0 else 1
        draw_smile_light(img, sx, sy, sw, head=head, intensity=breathe, heat=1.3, glow=1.0, hook=hook)
    return img


def text_smile_geom():
    """(x, y, width) so the smile arrow runs from under the A to under the Z."""
    W, H = C.L.W, C.L.H
    _, second = type_layout()
    if not C.L.portrait:
        txt, size, cx, by = second[0]
        runs = letter_runs(txt, size, cx, by + size * 0.35)
        f = font("display_bold", size)
        xa = [x + f.getlength("A") / 2 for ch, x, b in runs if ch == "A"][0]
        xz = [x + f.getlength("Z") / 2 for ch, x, b in runs if ch == "Z"][0]
        base = by + size * 0.35
    else:
        txt, size, cx, by = second[1]
        runs = letter_runs(txt, size, cx, by + size * 0.35)
        f = font("display_bold", size)
        xa = [x + f.getlength("A") / 2 for ch, x, b in runs if ch == "A"][0]
        xz = [x + f.getlength("Z") / 2 for ch, x, b in runs if ch == "Z"][0]
        base = by + size * 0.35
    sw = (xz - xa) / ((372 - 90) / 603)
    sx = xa - 90 * sw / 603
    sy = base + 20 - 112 * sw / 603
    return sx, sy, sw


# ================================================================== S7 hero, S8 end card
T_HIT = 16.80


def s6_s7(t):
    W, H = C.L.W, C.L.H
    lx, ly, lw = A.logo_geom()
    if t < 16.5:
        return finish(s6(t), t)
    img = s6(t) if t < 16.75 else stage(t)
    sx, sy, sw = text_smile_geom()
    if t < T_HIT:
        # the breath, then the arrow flies to the logo smile
        k = ease_in(seg(t, 16.58, T_HIT), 3)
        lift = math.sin(seg(t, 16.5, 16.62) * math.pi) * 10
        x = lerp(sx, lx, k)
        y = lerp(sy, ly, k) + lift
        w = lerp(sw, lw, k)
        draw_smile_light(img, x, y, w, head=1.0, intensity=1.0, heat=1.2 + k, glow=1.0 + k * 0.5)
        return finish(img, t)
    kh = t - T_HIT
    fl = math.exp(-kh * 8)
    sxs = 10 * math.exp(-kh * 10) * math.sin(kh * 2 * math.pi * 21)
    if fl > 0.01:
        xx, yy = C._grid(W // 4, H // 4)
        smc = logo_to_screen(np.array([[245, 150]]), lx, ly, lw)[0]
        d = ((xx - smc[0] / 4) ** 2 + ((yy - smc[1] / 4) * 1.6) ** 2) / (W / 4 * 0.4) ** 2
        f = cv2.resize(np.exp(-d).astype(np.float32), (W, H)) * fl
        img += f[..., None] * np.array([0.5, 0.27, 0.05], np.float32)
    rv = ease_io(seg(t, T_HIT, T_HIT + 0.45))
    lit = 1 - ease_io(seg(t, 16.95, 17.40))
    # slow light passing beneath the logo
    if t > 17.2:
        k = ease_io(seg(t, 17.3, 18.9))
        gx = lerp(lx - 150, lx + lw + 150, k)
        gy = ly + lw * LOGO_VB[1] / LOGO_VB[0] + 40
        xx, yy = C._grid(W // 4, H // 4)
        d = ((xx - gx / 4) / (W / 4 * 0.16)) ** 2 + ((yy - gy / 4) / (H / 4 * 0.05)) ** 2
        g = cv2.resize(np.exp(-d).astype(np.float32), (W, H)) * math.sin(k * math.pi) * 0.35
        img += g[..., None] * np.array([1.0, 0.5, 0.08], np.float32)
    defocus = ease_in(seg(t, 18.55, 19.15), 2)
    if rv >= 1 and lit <= 0 and defocus <= 0:
        img = finish(img, t)
        blit(img, logo_img("full", lw), lx, ly)   # at rest: pixel-exact
        return img
    if defocus > 0:
        lay = np.zeros_like(img)
        blit(lay, logo_img("full", lw), lx, ly)
        lay = fast_blur(lay, 1 + 22 * defocus) if defocus > 0.02 else lay
        a = 1 - defocus
        img = img + lay * a - img * np.clip(lay.max(axis=2, keepdims=True), 0, 1) * a
        # arrowhead light becomes a single dot
        tip = logo_to_screen(np.array([[392, 128]]), lx, ly, lw)[0]
        end_card_dot(img, t, tip)
        return finish(img, t)
    word = logo_img("word", lw)
    xcut = lerp(lw * 0.02, lw * 0.98 + 80, rv)
    blit(img, A.wipe_mask(word, xcut, 70), lx + sxs, ly)
    blit(img, logo_img("smile", lw), lx + sxs, ly, alpha=ease_io(seg(t, 16.9, 17.3)))
    if lit > 0:
        draw_smile_light(img, lx + sxs, ly, lw, head=1.0, intensity=lit, heat=1.2 + fl, glow=1.0 + fl)
        if 0 < rv < 1:
            cl = logo_to_screen(smile_centerline(), lx + sxs, ly, lw)
            draw_light(img, cl, head=rv, tail=max(0, rv - 0.22), width=lw / 603 * 12, heat=0.7, glow=1.3, head_flare=0.4)
    return finish(img, t)


def end_dot_target():
    W, H = C.L.W, C.L.H
    size = 84 if not C.L.portrait else 96
    by = H / 2 + size * 0.3
    tw = text_width(SIGNATURE, "display_bold", size)
    return W / 2 + tw / 2 + size * 0.16, by - size * 0.08, size, by


def end_card_dot(img, t, start):
    """The arrowhead's light: becomes a dot, then sits as the full stop of the signature."""
    W, H = C.L.W, C.L.H
    k = ease_io5(seg(t, 19.25, 19.75))
    tx, ty, size, by = end_dot_target()
    tw = text_width(SIGNATURE, "display_bold", size)
    x = lerp(start[0], tx, k)
    y = lerp(start[1], ty, k)
    grow = ease_out(seg(t, 18.6, 19.0), 2)
    r = lerp(9, size * 0.085, k) * grow
    if r <= 0.2:
        return
    g = np.zeros((H, W), np.float32)
    cv2.circle(g, (int(x * 16), int(y * 16)), int(r * 16), 1.0, -1, cv2.LINE_AA, 4)
    glow = fast_blur(g, 16 + 14 * (1 - k)) * (2.6 - 1.6 * k)
    img *= (1 - g[..., None])
    img += g[..., None] * ORANGE + glow[..., None] * np.array([1.0, 0.45, 0.05], np.float32)


def s8(t):
    W, H = C.L.W, C.L.H
    img = stage(t, glow=0.8)
    lx, ly, lw = A.logo_geom()
    tip = logo_to_screen(np.array([[392, 128]]), lx, ly, lw)[0]
    end_card_dot(img, t, tip)
    tx, ty, size, by = end_dot_target()
    k = ease_out(seg(t, 19.40, 19.95), 3)
    if k > 0:
        lay = np.zeros_like(img)
        draw_text(lay, SIGNATURE, "display_bold", size, W / 2, by, anchor="ms")
        if k < 1:
            lay = fast_blur(lay, (1 - k) * 12)
            lay = zoom_frame(lay, lerp(1.05, 1.0, k), W / 2, by)
        img = img + lay * k - img * np.clip(lay.max(axis=2, keepdims=True), 0, 1) * k
    k2 = ease_out(seg(t, 19.75, 20.2), 2)
    if k2 > 0:
        draw_text(img, "Spec ad  ·  not affiliated with Amazon", "text", 22 if not C.L.portrait else 30,
                  W / 2, by + size * 0.95 + (1 - k2) * 10, color=(0.55, 0.56, 0.57), alpha=k2, anchor="ms")
    return finish(img, t)


def frame(t):
    if t < 10.0:
        return s4(t)
    if t < 13.3:
        return s5(t)
    if t < 19.2:
        return s6_s7(t)
    return s8(t)
