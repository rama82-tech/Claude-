"""S1 slam, S2 search, S3 one tap."""
import math
import numpy as np
import cv2

from common import *  # noqa
import common as C
import phone as PH


# ------------------------------------------------------------------ logo placement
def logo_geom():
    w = 900 if not C.L.portrait else 820
    h = w * LOGO_VB[1] / LOGO_VB[0]
    x = int(round((C.L.W - w) / 2))
    y = int(round(C.L.H / 2 - h / 2 - (10 if not C.L.portrait else 40)))
    return x, y, w


def wipe_mask(img, xcut, soft=60):
    """Reveal img left of xcut (local px) with a soft edge."""
    h, w = img.shape[:2]
    xs = np.arange(w, dtype=np.float32)
    m = np.clip((xcut - xs) / soft + 0.5, 0, 1)
    out = img * m[None, :, None]
    return out


T_SLAM = 0.17
_rng = np.random.default_rng(11)
SHARDS = [(_rng.uniform(0, 1), _rng.uniform(-np.pi, np.pi), _rng.uniform(250, 1100), _rng.uniform(0.25, 0.65),
           _rng.uniform(4, 16)) for _ in range(56)]
STRANDS = [(_rng.uniform(-1, 1), _rng.uniform(-1, 1), _rng.uniform(0.4, 1.0)) for _ in range(26)]


def shake(t):
    if t < T_SLAM:
        return 0.0, 0.0
    k = t - T_SLAM
    a = 16 * math.exp(-k * 9)
    return a * math.sin(k * 2 * math.pi * 23), a * 0.7 * math.cos(k * 2 * math.pi * 19 + 1)


def s1(t):
    """0.00 - 1.60 The slam."""
    img = stage(t)
    lx, ly, lw = logo_geom()
    sx, sy = shake(t)
    lh = lw * LOGO_VB[1] / LOGO_VB[0]
    # smile centre (for the approach vanishing point)
    smc = logo_to_screen(np.array([[245, 150]]), lx, ly, lw)[0]
    if t < T_SLAM:
        # rush from deep space: z scale grows with acceleration, plus trailing samples
        for j in range(6, -1, -1):
            tj = t - j * 0.010
            k = clamp(tj / T_SLAM) if tj > -0.05 else 0
            z = 0.03 + 0.97 * k ** 2.6
            wj = lw * z
            xj = smc[0] - (smc[0] - lx) * z
            yj = smc[1] - (smc[1] - ly) * z + (1 - z) * 40
            inten = (1 - j / 7) ** 1.5
            draw_smile_light(img, xj, yj, wj, head=1.0, intensity=inten * (0.5 + 0.5 * k), heat=1.2,
                             glow=0.6 + 0.6 * k)
        # orange strands streaming outward
        k = clamp(t / T_SLAM)
        for (u, v, sp) in STRANDS:
            ang = math.atan2(v, u)
            r0 = (40 + 900 * k ** 2) * sp
            r1 = r0 + 60 + 500 * k ** 3 * sp
            p0 = smc + np.array([math.cos(ang), math.sin(ang) * 0.6]) * r0
            p1 = smc + np.array([math.cos(ang), math.sin(ang) * 0.6]) * r1
            draw_light(img, np.array([p0, p1], np.float32), width=1.6 + 2 * k, intensity=0.55 * sp, glow=0.4,
                       taper=0.9, head_flare=0)
    else:
        k = t - T_SLAM
        # flash
        fl = math.exp(-k * 10)
        if fl > 0.01:
            xx, yy = C._grid(C.L.W // 4, C.L.H // 4)
            d = ((xx - smc[0] / 4) ** 2 + ((yy - smc[1] / 4) * 1.6) ** 2) / (C.L.W / 4 * 0.35) ** 2
            f = cv2.resize(np.exp(-d).astype(np.float32), (C.L.W, C.L.H)) * fl
            img += f[..., None] * np.array([0.55, 0.30, 0.06], np.float32)
        # shards
        for (u, ang, sp, life, ln) in SHARDS:
            if k > life:
                continue
            q = k / life
            src = logo_to_screen(PH_SMILE[int(u * (len(PH_SMILE) - 1))][None], lx, ly, lw)[0]
            d = np.array([math.cos(ang), math.sin(ang)], np.float32)
            dist = sp * ease_out(q, 2) * 0.55
            p1 = src + d * dist
            p0 = p1 - d * ln * (1.6 - q)
            draw_light(img, np.array([p0, p1], np.float32), width=2.2, intensity=(1 - q) ** 1.5, glow=0.35,
                       taper=0.8, head_flare=0, heat=1.5)
        # wordmark reveal a -> z, light runs along the smile
        rv = ease_io(seg(t, 0.23, 0.67))
        word = logo_img("word", lw)
        x_a, x_z = lx + lw * 0.02, lx + lw * 0.98
        xcut = lerp(x_a, x_z + 80, rv) - lx
        if rv > 0:
            blit(img, wipe_mask(word, xcut, 70), lx + sx, ly + sy)
        # official smile fades in under the cooling light
        sm_a = ease_io(seg(t, 0.40, 0.80))
        if sm_a > 0:
            blit(img, logo_img("smile", lw), lx + sx, ly + sy, alpha=sm_a)
        lit = 1 - ease_io(seg(t, 0.45, 0.82))
        if lit > 0:
            draw_smile_light(img, lx + sx, ly + sy, lw, head=1.0, intensity=lit, heat=1.0 + 0.6 * fl,
                             glow=1.0 + fl)
            # running highlight a -> z along the smile
            if 0 < rv < 1:
                cl = logo_to_screen(smile_centerline(), lx + sx, ly + sy, lw)
                draw_light(img, cl, head=rv, tail=max(0, rv - 0.22), width=lw / 603 * 12, intensity=1.0,
                           heat=0.7, glow=1.3, head_flare=0.4)
    rest = t >= 0.82
    if rest:
        # logo at rest: pixel-exact, composited after grade so nothing touches it
        img = finish(img, t)
        blit(img, logo_img("full", lw), lx, ly)
        return img
    if sx or sy:
        img = zoom_frame(img, 1.0, dx=sx * 0.6, dy=sy * 0.6)
    return finish(img, t)


PH_SMILE = smile_centerline()


# ------------------------------------------------------------------ phone camera
def s0():
    return (0.86 * C.L.H / PH.PH) if not C.L.portrait else (0.9 * C.L.W / PH.PW)


def _cam_keys():
    W, H = C.L.W, C.L.H
    S0 = s0()
    by = PH.buy_rect()[1] + 23
    if not C.L.portrait:
        return [
            (1.75, S0, 196.5, 426, W / 2, H / 2 + H * 1.05),
            (2.40, S0, 196.5, 426, W / 2, H / 2),
            (2.55, S0 * 1.02, 196.5, 420, W / 2, H / 2),
            (3.20, 1.55, 196.5, 215, W / 2, H * 0.40),
            (3.50, S0, 196.5, 426, W / 2, H / 2),
            (4.80, S0, 196.5, 426, W / 2, H / 2),
            (5.15, 1.30, 196.5, 330, W / 2, H * 0.47),
            (5.50, 1.72, 196.5, by - 40, W / 2, H * 0.50),
            (6.55, 1.80, 196.5, by - 60, W / 2, H * 0.50),
        ]
    return [
        (1.75, S0, 196.5, 426, W / 2, H / 2 + H * 1.05),
        (2.40, S0, 196.5, 426, W / 2, H / 2),
        (2.55, S0 * 1.02, 196.5, 420, W / 2, H / 2),
        (3.20, 2.2, 196.5, 215, W / 2, H * 0.36),
        (3.50, S0, 196.5, 426, W / 2, H / 2),
        (4.80, S0, 196.5, 426, W / 2, H / 2),
        (5.15, 2.2, 196.5, 330, W / 2, H * 0.45),
        (5.50, 2.45, 196.5, by - 40, W / 2, H * 0.50),
        (6.55, 2.55, 196.5, by - 60, W / 2, H * 0.50),
    ]


def phone_cam(t):
    """Return (cx, cy, s): phone centre in px and px-per-point."""
    keys = _cam_keys()
    if t <= keys[0][0]:
        k = keys[0]
    elif t >= keys[-1][0]:
        k = keys[-1]
    else:
        for a, b in zip(keys, keys[1:]):
            if a[0] <= t <= b[0]:
                u = seg(t, a[0], b[0])
                e = ease_out(u, 4) if a[0] == 1.75 else ease_io5(u)
                k = tuple(lerp(a[i], b[i], e) for i in range(6))
                break
    _, s, fx, fy, px, py = k
    cx = px - (fx - PH.SW / 2) * s
    cy = py - (fy - PH.SH / 2) * s
    # landing bounce on the beat (2.40)
    if 2.40 <= t < 2.75:
        cy += -10 * math.sin(seg(t, 2.40, 2.75) * math.pi) * math.exp(-seg(t, 2.40, 2.75) * 3)
    # camera always drifts
    cx += 6 * math.sin(t * 0.8)
    cy += 4 * math.sin(t * 0.63 + 1)
    return cx, cy, s


def pt(cam, ux, uy):
    cx, cy, s = cam
    return cx + (ux - PH.SW / 2) * s, cy + (uy - PH.SH / 2) * s


def field_line(cam):
    a = pt(cam, 24, 102.5)
    b = pt(cam, 369, 102.5)
    return np.array([a, b], np.float32)


# ------------------------------------------------------------------ 3D card fan
F3 = 1900.0
FAN = [(560, -40, -220, -22), (-560, -270, 140, 24), (-600, 40, 60, 26), (-540, 350, 160, 22),
       (610, -330, 230, -24), (590, 330, 190, -22)]
FAN_P = [(330, -330, -220, -18), (-330, -520, 140, 22), (-340, -240, 80, 24), (-300, 520, 200, 20),
         (340, 260, 150, -20), (310, 560, 220, -18)]


def card_world(i, t, cam_phone):
    """3D state of card i: centre X,Y,Z (px, relative to frame centre), yaw deg, w, h (px)."""
    cx, cy, s = cam_phone
    W, H = C.L.W, C.L.H
    sx, sy = PH.card_slot(i)
    c0 = pt(cam_phone, sx + PH.CW / 2, sy + PH.CH / 2)
    X0, Y0 = c0[0] - W / 2, c0[1] - H / 2
    w, h = PH.CW * s, PH.CH * s
    t0 = 3.40 + 0.065 * i
    k = seg(t, t0, t0 + 0.75)
    e = ease_io5(k)
    fan = FAN_P if C.L.portrait else FAN
    X1, Y1, Z1, yaw1 = fan[i]
    sc = 1.05 if C.L.portrait else 1.0
    X = lerp(X0, X1, e)
    Y = lerp(Y0, Y1, e)
    Z = lerp(0, Z1, e) - 420 * math.sin(math.pi * e) * (0.7 + 0.1 * i)
    yaw = yaw1 * spring(k, 5.0, 1.6) if k > 0 else 0
    return X, Y, Z, yaw, w * lerp(1, sc, e), h * lerp(1, sc, e), k


def project(X, Y, Z, camx=0.0, camy=0.0, camz=0.0):
    W, H = C.L.W, C.L.H
    d = F3 + (Z - camz)
    f = F3 / max(d, 50)
    return W / 2 + (X - camx) * f, H / 2 + (Y - camy) * f


def card_quad(X, Y, Z, yaw, w, h, cam=(0, 0, 0)):
    a = math.radians(yaw)
    pts = []
    for dx, dy in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)):
        x = X + dx * math.cos(a)
        z = Z + dx * math.sin(a)
        pts.append(project(x, Y + dy, z, *cam))
    return np.array(pts, np.float32)


def push_cam(t):
    k = ease_io5(seg(t, 4.37, 4.80)) * (1 - ease_io5(seg(t, 4.80, 5.12)))
    fan = FAN_P if C.L.portrait else FAN
    X1, Y1, Z1, _ = fan[0]
    return (X1 * 0.55 * k, Y1 * 0.6 * k, 620 * k), k


def rounded_loop(q, r=14):
    """Closed rounded-corner loop through a quad, starting at the top-left corner."""
    pts = []
    n = len(q)
    for i in range(n):
        p_prev, p, p_next = q[i - 1], q[i], q[(i + 1) % n]
        a = p + (p_prev - p) / max(np.linalg.norm(p_prev - p), 1e-3) * r
        b = p + (p_next - p) / max(np.linalg.norm(p_next - p), 1e-3) * r
        pts.extend(list(bezier(a, p, p, b, 8)))
    pts.append(pts[0])
    return np.array(pts, np.float32)


# ------------------------------------------------------------------ S2 + S3
def s2_s3(t, city_fn=None):
    """1.60 - 7.20 Search -> results fan -> product page -> tap -> fly through."""
    W, H = C.L.W, C.L.H
    img = stage(t)
    lx, ly, lw = logo_geom()
    cam = phone_cam(t)
    cx, cy, s = cam

    # ---- logo rises away (move + fade only), light copy peels off
    if t < 2.2:
        k = ease_in(seg(t, 1.60, 2.15), 2)
        a = 1 - ease_io(seg(t, 1.72, 2.15))
        if t < 1.6001:
            pass
        img_logo_y = ly - 300 * k
        if a > 0:
            blit(img, logo_img("full", lw), lx, img_logo_y, alpha=a)

    # ---- screen content
    typed_n = int(clamp((t - PH.T_TYPE0) / (PH.T_TYPE1 - PH.T_TYPE0)) * len(PH.QUERY) + (1e-6))
    typed = PH.QUERY[:typed_n] if t >= PH.T_TYPE0 else ""
    lifted = [card_world(i, t, cam)[6] for i in range(6)]

    def screen(scr, sc):
        if t < 3.32:
            PH.home_content(scr, sc)
            sug = ease_io(seg(t, 2.52, 2.70))
            PH.suggestions(scr, sc, typed, sug)
            PH.search_field(scr, sc, typed, 1 if t >= 2.40 else 0, t)
        elif t < 4.95:
            PH.results_content(scr, sc, lifted)
            PH.search_field(scr, sc, PH.QUERY, 0, t)
            if t < 3.45:  # results land
                k = seg(t, 3.32, 3.45)
                scr[int(112 * sc):] *= ease_io(k)
        else:
            tap = seg(t, 6.03, 6.40)
            placed = ease_io(seg(t, 6.12, 6.50))
            fill = ease_io(seg(t, 5.50, 5.97))
            PH.product_page(scr, sc, t, fill, tap, placed)
            land = ease_out(seg(t, 4.95, 5.30), 3)
            if land < 1:
                off = int((1 - land) * 60 * sc)
                if off > 0:
                    scr[off:] = scr[:-off].copy()
                    scr[:off] = PH.APP_BG
        PH.status_bar(scr, sc)

    pcam, pk = push_cam(t)
    fly = seg(t, 6.62, 7.20)

    if t >= 1.70:
        if pk > 0 and 3.4 < t < 5.2:
            # render phone, then move the whole stage with the 3D camera push (phone recedes, defocuses)
            PH.render_phone(img, cx, cy, s, t, screen)
            pc = project(0, 0, 0, *pcam)
            f = F3 / (F3 - pcam[2])
            img = zoom_frame(img, f, W / 2, H / 2, dx=pc[0] - W / 2, dy=pc[1] - H / 2)
            img = fast_blur(img, 1 + 9 * pk) if pk > 0.05 else img
        else:
            PH.render_phone(img, cx, cy, s, t, screen)

    # ---- result cards in 3D
    if 3.40 <= t < 5.25:
        order = sorted(range(6), key=lambda i: -card_world(i, t, cam)[2])
        quad0 = None
        for i in order:
            X, Y, Z, yaw, w, h, k = card_world(i, t, cam)
            if k <= 0:
                continue
            if i == 0 and t >= 4.80:
                # card 1 flies back into the phone and becomes the product page
                q_fan = card_quad(X, Y, Z, yaw, w, h, pcam)
                sx0, sy0 = pt(cam, 12, 140)
                sx1, sy1 = pt(cam, PH.SW - 12, 140 + (PH.SW - 24) * PH.CH / PH.CW)
                q_scr = np.array([(sx0, sy0), (sx1, sy0), (sx1, sy1), (sx0, sy1)], np.float32)
                e = ease_io5(seg(t, 4.80, 5.12))
                q = q_fan * (1 - e) + q_scr * e
                a = 1 - ease_io(seg(t, 4.98, 5.16))
                blit_quad(img, PH.card_img(i), q, alpha=a)
                quad0 = q
                continue
            q = card_quad(X, Y, Z, yaw, w, h, pcam)
            a = 1.0
            if t >= 4.80 and i != 0:
                e = ease_in(seg(t, 4.80, 5.10), 2)
                ctr = q.mean(0)
                dirv = ctr - np.array([W / 2, H / 2])
                q = q + dirv * e * 1.2
                a = 1 - e
            layer = PH.card_img(i)
            if pk > 0.05 and i != 0:
                # defocus the other cards during the push
                blur = 1 + 6 * pk
                tmp = np.zeros_like(img)
                blit_quad(tmp, layer, q, alpha=a)
                aq = np.zeros(img.shape[:2], np.float32)
                cv2.fillConvexPoly(aq, np.round(q * 16).astype(np.int32), a, cv2.LINE_AA, 4)
                tmpb = fast_blur(tmp, blur)
                aqb = fast_blur(aq, blur)
                img *= (1 - aqb[..., None])
                img += tmpb
            else:
                # card shadow / rim glow
                blit_quad(img, layer, q, alpha=a)
            if i == 0:
                quad0 = q
        # the line traces card 1
        if quad0 is not None:
            loop = rounded_loop(quad0, 12 * s)
            head = ease_io(seg(t, 3.46, 4.30))
            tail = ease_io(seg(t, 5.00, 5.26))
            if head > 0 and tail < 1:
                draw_light(img, loop, head=max(head, tail + 0.01), tail=tail, width=4.2 * s, intensity=1.0,
                           glow=1.0, taper=0.15 if head >= 1 else 0.6)

    # ---- the light line before the fan
    if 1.62 <= t < 3.48:
        fl = field_line(cam)
        if t < 2.40:
            # peel off the smile and morph into the search field focus line
            k = ease_io5(seg(t, 1.62, 2.40))
            ky = ease_in(seg(t, 1.60, 2.15), 2)
            sm = logo_to_screen(smile_centerline(), lx, ly - 300 * ky * 0.3, lw)
            A = resample(sm, 140)
            B = resample(fl, 140)
            P = A * (1 - k) + B * k
            P[:, 1] += math.sin(k * math.pi) * 120
            draw_light(img, P, head=1.0, width=lerp(lw / 603 * 9.5, 3.2 * s, k), intensity=1.0, glow=1.0,
                       taper=lerp(0.55, 0.1, k), heat=1.0)
        elif t < 3.30:
            pulse = 0.85 + 0.15 * math.sin(t * 9)
            draw_light(img, fl, head=1.0, width=3.0 * s, intensity=pulse, glow=0.9, taper=0.05, head_flare=0)
        else:
            # retract to the left end, where card 1 sits just below
            k = ease_io(seg(t, 3.30, 3.48))
            draw_light(img, fl[::-1], head=1.0, tail=k, width=3.0 * s, intensity=1.0, glow=0.9, taper=0.3)

    # ---- comet to Buy Now, then the fill
    bx, by, bw, bh = PH.buy_rect()
    if 5.12 <= t < 5.52:
        k = ease_io(seg(t, 5.12, 5.50))
        path = np.array([pt(cam, 8, 30), pt(cam, 8, by + bh / 2), pt(cam, bx + 20, by + bh / 2)], np.float32)
        path = resample(path, 120)
        draw_light(img, path, head=k, tail=max(0, k - 0.35), width=4.5 * s, intensity=1.0, glow=1.0)
    if 5.50 <= t < 6.35:
        f = ease_io(seg(t, 5.50, 5.97))
        x0 = bx + 22
        x1 = bx + 22 + (bw - 44) * f
        p = np.array([pt(cam, x0, by + bh / 2), pt(cam, max(x1, x0 + 1), by + bh / 2)], np.float32)
        fade = 1 - ease_io(seg(t, 5.97, 6.30))
        draw_light(img, p, head=1.0, width=7 * s, intensity=fade, glow=1.2, heat=1.4 if f < 1 else 0.6,
                   taper=0.4)
        if f < 1:
            # hot leading edge across the button height
            e0 = pt(cam, bx + bw * f, by + 4)
            e1 = pt(cam, bx + bw * f, by + bh - 4)
            draw_light(img, np.array([e0, e1], np.float32), width=3 * s, intensity=0.9, heat=2.0, glow=0.8,
                       taper=0, head_flare=0)

    # ---- line shoots out of the button toward the camera
    if 6.50 <= t < 7.0:
        k = ease_in(seg(t, 6.50, 6.85), 2)
        c = np.array(pt(cam, PH.SW / 2, by + bh / 2), np.float32)
        top = np.array([c[0] + 40, -200], np.float32)
        path = resample(np.array([c, (c + top) / 2 + [60, 0], top], np.float32), 60)
        draw_light(img, path, head=min(1, k * 1.3), tail=max(0, k * 1.3 - 0.45), width=6 * s, glow=1.3, heat=1.6)

    # ---- fly through the screen
    if fly > 0:
        z = math.exp(ease_in(fly, 2.2) * 3.4)
        sc_c = (W / 2, H / 2)
        frame = finish(img, t, vig=0.25)
        zz = zoom_frame(frame, z, sc_c[0], sc_c[1], dx=W / 2 - sc_c[0], dy=H / 2 - sc_c[1])
        if fly > 0.15:
            zz2 = zoom_frame(frame, z * 1.06, sc_c[0], sc_c[1], dx=W / 2 - sc_c[0], dy=H / 2 - sc_c[1])
            zz = zz * 0.6 + zz2 * 0.4
        if city_fn is not None and fly > 0.35:
            ca = ease_io(seg(fly, 0.35, 0.95))
            city = city_fn(7.2 - (1 - fly) * 0.25)
            # the screen region after zoom
            x0, y0 = pt(cam, 0, 0)
            x1, y1 = pt(cam, PH.SW, PH.SH)
            M = lambda px, py: (W / 2 + (px - sc_c[0]) * z, H / 2 + (py - sc_c[1]) * z)
            X0, Y0 = M(x0, y0)
            X1, Y1 = M(x1, y1)
            m = np.zeros((H, W), np.float32)
            cv2.rectangle(m, (int(max(X0, -10)), int(max(Y0, -10))), (int(min(X1, W + 10)), int(min(Y1, H + 10))), 1.0, -1)
            m = gblur(m, 6) * ca
            zz = zz * (1 - m[..., None]) + city * m[..., None]
        return zz
    return finish(img, t)
