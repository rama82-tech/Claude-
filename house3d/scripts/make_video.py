"""Turn rendered tour frames into the final MP4: upscale, draw room labels, interpolate to 24 fps,
add the code-generated music.
python3 make_video.py --frames frames/ --meta tour_meta.json --out home_tour.mp4 --step 2"""
import argparse, json, os, subprocess, glob
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ap = argparse.ArgumentParser()
ap.add_argument("--frames", required=True)
ap.add_argument("--meta", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--step", type=int, default=2)
ap.add_argument("--size", default="1280x720")
ap.add_argument("--subtitle", default="")
a = ap.parse_args()
meta = json.load(open(a.meta))
W, H = map(int, a.size.split("x"))
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONTB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
f_title = ImageFont.truetype(FONTB, int(H * 0.05))
f_line = ImageFont.truetype(FONT, int(H * 0.028))
fps = meta["fps"]
fade = int(0.35 * fps)


def label_alpha(fr):
    for lab, s, e in meta["holds"]:
        s0 = max(1, s - 8)
        if s0 - fade <= fr <= e + fade:
            if fr < s0:
                return lab, (fr - (s0 - fade)) / fade
            if fr > e:
                return lab, 1 - (fr - e) / fade
            return lab, 1.0
    return None, 0.0


def draw_label(im, lab, alpha):
    title, size, point = meta["labels"][lab]
    pad = int(H * 0.03)
    tw = max(f_title.getlength(title), f_line.getlength(size), f_line.getlength(point))
    cw, ch = int(tw + pad * 2.6), int(H * 0.2)
    x0, y0 = int(W * 0.04), H - ch - int(H * 0.06)
    over = Image.new("RGBA", im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(over)
    d.rounded_rectangle((x0, y0, x0 + cw, y0 + ch), radius=int(H * 0.012), fill=(12, 14, 17, int(175 * alpha)))
    d.rectangle((x0 + pad * 0.5, y0 + pad * 0.7, x0 + pad * 0.5 + max(3, H // 240), y0 + ch - pad * 0.7),
                fill=(240, 175, 85, int(255 * alpha)))
    tx = x0 + pad * 1.4
    d.text((tx, y0 + pad * 0.6), title, font=f_title, fill=(255, 255, 255, int(255 * alpha)))
    d.text((tx, y0 + pad * 0.6 + H * 0.068), size, font=f_line, fill=(240, 180, 95, int(255 * alpha)))
    d.text((tx, y0 + pad * 0.6 + H * 0.113), point, font=f_line, fill=(230, 232, 235, int(240 * alpha)))
    return Image.alpha_composite(im.convert("RGBA"), over).convert("RGB")


frames = sorted(glob.glob(os.path.join(a.frames, "f*.png")))
tmp = os.path.join(a.frames, "_post")
os.makedirs(tmp, exist_ok=True)
for i, p in enumerate(frames):
    fr = int(os.path.basename(p)[1:6])
    im = Image.open(p).convert("RGB").resize((W, H), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    lab, al = label_alpha(fr)
    if lab and al > 0:
        im = draw_label(im, lab, min(1.0, al))
    im.save(os.path.join(tmp, f"p{i:05d}.png"))
src_fps = fps / a.step
music = os.path.join(a.frames, "music.wav")
cmd = ["ffmpeg", "-y", "-framerate", f"{src_fps}", "-i", os.path.join(tmp, "p%05d.png")]
if os.path.exists(music):
    cmd += ["-i", music]
if a.step > 1:   # frames were skipped: synthesise the in-betweens
    cmd += ["-vf", f"minterpolate=fps={fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1"]
cmd += ["-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
if os.path.exists(music):
    cmd += ["-c:a", "aac", "-b:a", "192k", "-shortest"]
cmd += [a.out]
print(" ".join(cmd))
subprocess.run(cmd, check=True)
print("wrote", a.out)
