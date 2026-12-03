"""Denoise and export the raw 16-bit Cycles renders (OpenImageDenoise is not in this Blender build).

python3 src/finish.py build/raw_hero.png out/RedBull_hero.png
"""
import sys

import cv2
import numpy as np

src, dst = sys.argv[1], sys.argv[2]
img = cv2.imread(src, cv2.IMREAD_UNCHANGED)
if img.dtype == np.uint16:
    img = (img / 257.0 + 0.5).astype(np.uint8)
img = img[:, :, :3]
den = cv2.fastNlMeansDenoisingColored(img, None, h=4, hColor=4, templateWindowSize=7, searchWindowSize=21)
# keep fine edges (text, tab outline): blend back a little of the original where gradients are strong
g = cv2.Laplacian(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.CV_32F, ksize=3)
w = np.clip(np.abs(cv2.GaussianBlur(g, (0, 0), 1.2)) / 40.0, 0, 0.5)[..., None]
out = (den * (1 - w) + img * w).astype(np.uint8)
cv2.imwrite(dst, out)
cv2.imwrite(dst.rsplit(".", 1)[0] + ".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, 93])
print("finished", dst, out.shape)
