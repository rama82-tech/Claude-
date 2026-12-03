"""Assemble the Red Bull spec video: shots A/B/C (1080p EEVEE frames) -> graded, upscaled 4K MP4 with audio.

python3 src/compose_video.py [--preview]     (preview = 1080p, no upscale, fast)
Cuts land on the beat with a 3-frame light flash; end card tagline over the last 1.4 s.
"""
import os
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FR = os.path.join(ROOT, "build", "frames")
PREVIEW = "--preview" in sys.argv
W, H = (1920, 1080) if PREVIEW else (3840, 2160)
FPS = 24
SHOTS = [("vA", 96), ("vB", 96), ("vD", 72), ("vE", 72), ("vC", 120)]
FONT = "/usr/share/fonts/opentype/inter/"
rng = np.random.default_rng(1)

frames = [(s, i) for s, n in SHOTS for i in range(1, n + 1)]
CUTS = [96, 192, 264, 336]            # global frame index of the first frame of B, D, E and C
END0 = len(frames) - 34               # end card starts 34 frames before the end


def ease(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def text_layer():
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    k = W / 3840
    f1 = ImageFont.truetype(FONT + "InterDisplay-Bold.otf", int(118 * k))
    f2 = ImageFont.truetype(FONT + "Inter-Medium.otf", int(40 * k))
    y = int(H * 0.115)
    d.text((W // 2, y), "Five flavours. One ice-cold moment.", font=f1, fill=(255, 255, 255, 255), anchor="mm")
    d.text((W // 2, H - int(70 * k)), "Spec ad  ·  not affiliated with or endorsed by Red Bull", font=f2,
           fill=(200, 205, 215, 200), anchor="mm")
    return np.asarray(img).astype(np.float32) / 255.0


TXT = text_layer()
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
VIG = 1 - 0.28 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2) ** 1.2
VIG = np.clip(VIG, 0.55, 1)[..., None]


def grade(img):
    x = img.astype(np.float32) / 255.0
    # gentle S-curve, cool shadows, warm highlights
    x = x + 0.06 * np.sin(np.pi * (x - 0.5)) * (x * (1 - x)) * 4
    lum = x.mean(axis=2, keepdims=True)
    x = x + (1 - lum) * np.array([-0.004, 0.0, 0.012]) + lum * np.array([0.01, 0.004, -0.008])
    return np.clip(x * VIG, 0, 1)


def main():
    out = os.path.join(ROOT, "out", "RedBull_spec_video_%s.mp4" % ("1080p_preview" if PREVIEW else "4K"))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    audio = os.path.join(ROOT, "build", "audio_rb.wav")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
           "-r", str(FPS), "-i", "-", "-i", audio, "-map", "0:v", "-map", "1:a",
           "-c:v", "libx264", "-preset", "slow", "-crf", "16" if not PREVIEW else "20",
           "-pix_fmt", "yuv420p", "-profile:v", "high", "-tune", "film",
           "-c:a", "aac", "-b:a", "320k", "-shortest", "-movflags", "+faststart", out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    last = None
    for gi, (shot, i) in enumerate(frames):
        path = os.path.join(FR, shot, f"{i:04d}.png")
        img = cv2.imread(path)
        if img is None or img.size == 0:       # missing or placeholder frame: hold the previous one
            img = last if last is not None else np.zeros((1080, 1920, 3), np.uint8)
        last = img
        img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        if (img.shape[1], img.shape[0]) != (W, H):
            img = cv2.resize(img, (W, H), interpolation=cv2.INTER_LANCZOS4)
            blur = cv2.GaussianBlur(img, (0, 0), 1.6)
            img = cv2.addWeighted(img, 1.35, blur, -0.35, 0)        # unsharp after the upscale
        x = grade(img)
        # light flash on the cuts
        for c in CUTS:
            if 0 <= gi - c < 3:
                x = x + (0.22 * (1 - (gi - c) / 3))
        # fade in from black, end card
        if gi < 6:
            x = x * ease(gi / 6)
        if gi >= END0:
            a = ease((gi - END0) / 10)
            x = x * (1 - 0.35 * a)
            ta = TXT[..., 3:] * a
            x = x * (1 - ta) + TXT[..., :3] * ta
        # fine film grain
        x = x + rng.normal(0, 0.008, (H // 2, W // 2, 1)).repeat(2, 0).repeat(2, 1)
        p.stdin.write((np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8).tobytes())
        if gi % 24 == 0:
            print("frame", gi, "/", len(frames), flush=True)
    p.stdin.close()
    p.wait()
    print("wrote", out)


if __name__ == "__main__":
    main()
