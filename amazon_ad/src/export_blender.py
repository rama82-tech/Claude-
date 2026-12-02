"""Export camera/animation parameters so Blender renders match the Python compositor exactly.

Coordinate mapping: Python (x right, y up, z forward) -> Blender (X, Y, Z) = (x, z, y).
python3 src/export_blender.py [--portrait]
"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common as C

PORTRAIT = "--portrait" in sys.argv
C.set_layout(PORTRAIT)
import scenes_b as B  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
TAG = "9x16" if PORTRAIT else "16x9"
OUT = ROOT / "build" / "blender" / TAG
OUT.mkdir(parents=True, exist_ok=True)


def bl(v):
    return [float(v[0]), float(v[2]), float(v[1])]


def cam_dict(cam):
    return dict(pos=bl(cam.pos), right=bl(cam.r), up=bl(cam.u), fwd=bl(cam.f), focal=float(cam.focal),
                W=C.L.W, H=C.L.H)


def city():
    frames = []
    f0, f1 = int(round(B.CITY_T0 * C.FPS)), int(round(10.0 * C.FPS))
    for fi in range(f0, f1 + 1):
        t = fi / C.FPS
        cam = B.city_cam(t)
        rise = C.ease_out(C.seg(t, 7.20, 7.95), 3)
        hs = []
        for (x, z, w, d, h, tone) in B.BLOCKS:
            rk = C.clamp(rise * 1.6 - math.hypot(x, z) / (B.NB * B.PITCH) * 0.8)
            hs.append(round(max(0.02, h * C.ease_out(rk, 3)), 4))
        pk = C.seg(t, 9.55, 9.85)
        pin = C.spring(pk, 5, 2.0) if pk > 0 else 0.0
        frames.append(dict(frame=fi, t=t, cam=cam_dict(cam), heights=hs, pin=pin))
    data = dict(blocks=[list(map(float, b)) for b in B.BLOCKS], pitch=B.PITCH, nb=B.NB,
                home=[float(B.HOME[0]), float(B.HOME[1])], frames=frames)
    json.dump(data, open(OUT / "city.json", "w"))
    print("city frames", len(frames))


def door():
    frames = []
    cam = B.door_cam(10.0)
    for fi in range(int(round(10.0 * C.FPS)), int(round(13.3 * C.FPS)) + 1):
        t = fi / C.FPS
        y, yaw, sq = B.box_state(t)
        frames.append(dict(frame=fi, t=t, y=y, yaw=yaw, squash=sq))
    data = dict(cam=cam_dict(cam), box=list(B.BOX), frames=frames, lamp=B.LAMP3, door=B.DOOR3)
    json.dump(data, open(OUT / "door.json", "w"))
    print("door frames", len(frames))


if __name__ == "__main__":
    city()
    door()
