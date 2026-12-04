"""Denoise a rendered plate with Intel Open Image Denoise (CLI), using the Albedo + Normal passes.

python3 src/denoise_plate.py <plate.png (16-bit, view-transformed)> <pass dir> <out.png>
The plate is display-referred (Filmic), so it goes to OIDN as LDR sRGB; albedo/normal come from
<pass dir>/albedo_0011.hdr and normal_0011.hdr (normal stored as n*0.5+0.5). OIDN: $OIDN or ~/oidn_dl/.../oidnDenoise.
"""
import glob
import os
import subprocess
import sys
import tempfile

import cv2
import numpy as np

OIDN = os.environ.get("OIDN") or glob.glob("/home/user/oidn_dl/oidn-*/bin/oidnDenoise")[0]


def write_pfm(path, rgb):
    h, w = rgb.shape[:2]
    with open(path, "wb") as f:
        f.write(b"PF\n%d %d\n-1.0\n" % (w, h))
        f.write(np.ascontiguousarray(rgb[::-1].astype("<f4")).tobytes())


def read_pfm(path):
    with open(path, "rb") as f:
        assert f.readline().strip() == b"PF"
        w, h = map(int, f.readline().split())
        scale = float(f.readline())
        a = np.frombuffer(f.read(), "<f4" if scale < 0 else ">f4").reshape(h, w, 3)
    return a[::-1]


def main(src, passes, out):
    img = cv2.imread(src, cv2.IMREAD_UNCHANGED)
    img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB).astype(np.float32) / (65535.0 if img.dtype == np.uint16 else 255.0)
    alb = cv2.cvtColor(cv2.imread(glob.glob(os.path.join(passes, "albedo_*.hdr"))[0], -1), cv2.COLOR_BGR2RGB)
    nrm = cv2.cvtColor(cv2.imread(glob.glob(os.path.join(passes, "normal_*.hdr"))[0], -1), cv2.COLOR_BGR2RGB)
    nrm = nrm * 2.0 - 1.0
    with tempfile.TemporaryDirectory() as td:
        for n, a in (("c", img), ("a", np.clip(alb, 0, 1)), ("n", nrm)):
            write_pfm(os.path.join(td, n + ".pfm"), a)
        subprocess.run([OIDN, "--ldr", os.path.join(td, "c.pfm"), "--srgb", "--alb", os.path.join(td, "a.pfm"),
                        "--nrm", os.path.join(td, "n.pfm"), "-q", "high", "-o", os.path.join(td, "o.pfm")],
                       check=True)
        den = read_pfm(os.path.join(td, "o.pfm"))
    den = np.clip(den, 0, 1)
    cv2.imwrite(out, cv2.cvtColor((den * 65535 + 0.5).astype(np.uint16), cv2.COLOR_RGB2BGR))
    print("denoised", out)


if __name__ == "__main__":
    main(*sys.argv[1:4])
