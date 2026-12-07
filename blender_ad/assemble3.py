"""Luminous finish: 2D ending (UI, kinetic type, end card) in the luminous style, bloom on every frame,
grain + vignette, synthesized score, -14 LUFS, 16:9 / 9:16 / 1:1 exports."""
import os, math, wave, subprocess, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
W, H, FPS, TOT = 960, 540, 24, 634
S = 2
FD = '/usr/share/fonts/opentype/inter/'
def F(sz, w='Light'): return ImageFont.truetype(FD+f'Inter-{w}.otf', max(1, int(sz*S)))
def hx(h): h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))
BLACK, MINT, GREEN, DEEP, SLATE = map(hx, ('#020608', '#f2fff4', '#53e278', '#14352d', '#3a5360'))
ease = lambda t: 1-(1-max(0, min(1, t)))**3
def back(t):
    t = max(0, min(1, t)); c = 1.4; return 1+(c+1)*(t-1)**3+c*(t-1)**2

def panes(t, seed=3, n=5, alpha=60):
    """Offset glass panes with thin bright edges, drifting slowly."""
    rng = np.random.default_rng(seed)
    lay = Image.new('RGBA', (W*S, H*S), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    for i in range(n):
        x, y = rng.uniform(-80, W-120), rng.uniform(-60, H-120); w, h = rng.uniform(220, 420), rng.uniform(160, 330)
        x += t*rng.uniform(-14, 14); y += t*rng.uniform(-6, 6)
        d.rounded_rectangle([x*S, y*S, (x+w)*S, (y+h)*S], 26*S, fill=(20, 40, 44, 28), outline=MINT+(alpha,), width=max(1, int(1.2*S)))
    return lay

def base(t, seed=3):
    im = Image.new('RGBA', (W*S, H*S), BLACK+(255,))
    g = Image.new('L', (W, H), 0); gd = ImageDraw.Draw(g)          # faint aurora glow
    gd.ellipse([W*.2+40*math.sin(t), H*.55, W*.8, H*1.3], fill=40); g = g.filter(ImageFilter.GaussianBlur(90)).resize((W*S, H*S))
    tint = Image.new('RGBA', (W*S, H*S), DEEP+(255,)); im = Image.composite(tint, im, g)
    return Image.alpha_composite(im, panes(t, seed))

def ctext(img, xy, s, sz, fill=MINT, w='Light', reveal_x=None):
    """Draw centered text; if reveal_x is set, only the part left of reveal_x (px) is visible."""
    lay = Image.new('RGBA', img.size, (0, 0, 0, 0)); ImageDraw.Draw(lay).text((xy[0]*S, xy[1]*S), s, font=F(sz, w), fill=fill+(255,), anchor='mm')
    if reveal_x is not None:
        m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rectangle([0, 0, max(0, reveal_x*S), img.size[1]], fill=255)
        lay.putalpha(ImageChops.multiply(lay.getchannel('A'), m))
    return Image.alpha_composite(img, lay)

def sweep_layer(img, x, y, length=900):
    """Horizontal green light band centred at (x, y)."""
    lay = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    d.ellipse([x-length/2, y-2, x+length/2, y+2], fill=(190, 255, 205, 255))
    d.ellipse([x-length/3, y-14, x+length/3, y+14], fill=GREEN+(120,))
    d.ellipse([x-60, y-26, x+60, y+26], fill=(220, 255, 230, 200))
    lay = lay.filter(ImageFilter.GaussianBlur(6)).resize(img.size)
    return Image.alpha_composite(img, lay)

def rrect(img, box, r, fill, outline=None, w=1):
    lay = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(lay).rounded_rectangle([v*S for v in box], r*S, fill=fill, outline=outline, width=max(1, int(w*S)))
    return Image.alpha_composite(img, lay)
def sbox(cx, cy, w, h, k): return (cx-w*k/2, cy-h*k/2, cx+w*k/2, cy+h*k/2)

def s12(t):     # 2.2 s: glass website UI
    im = base(t, 5); k = back(t/.4)
    im = rrect(im, sbox(480, 275, 760, 420, k), 24, (14, 26, 30, 220), MINT+(90,), 1.2)
    if k > .9:
        im = rrect(im, (110, 75, 850, 115), 18, (255, 255, 255, 12))
        for i in range(3): im = rrect(im, (130+i*22, 89, 142+i*22, 101), 6, (GREEN if i == 0 else SLATE)+(255,))
        im = ctext(im, (480, 95), 'blender.learn', 14, (150, 180, 170), 'Regular')
        im = ctext(im, (480, 170), 'Learn Blender. Make 3D.', 44, MINT, 'Light')
        for i, lab in enumerate(('Learn', 'Model', 'Render')):
            kk = back((t-.4-i*.18)/.3); cx = 260+i*220
            im = rrect(im, sbox(cx, 265, 190, 92, kk), 18, (255, 255, 255, 10), MINT+(110,), 1)
            if kk > .5: im = ctext(im, (cx, 265), f'0{i+1}  {lab}', 26, MINT, 'Light')
        p = back((t-1.0)/.3); pulse = 1+.03*math.sin(t*10) if t > 1.3 else p
        im = rrect(im, sbox(480, 380, 250, 56, pulse), 28, GREEN+(255,))
        if p > .5: im = ctext(im, (480, 380), 'Start free', 24, BLACK, 'Medium')
    if 1.0 < t < 1.9: im = sweep_layer(im, -300+(t-1.0)/.9*1600, 380)
    return im

def s13(t):     # 2.0 s: date-line above, name revealed by the sweep
    im = base(t*.6+2, 8)
    im = ctext(im, (480, 200), 'Free  ·  Open source  ·  Forever', 22, (170, 200, 190), 'Regular')
    sx = -200+t/1.3*1500
    im = ctext(im, (480, 280), 'Build real 3D projects', 64, MINT, 'Light', reveal_x=sx)
    if t < 1.4: im = sweep_layer(im, sx, 280)
    return im

def mark(img, cx, cy, r, a=1.0):
    lay = Image.new('RGBA', img.size, (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    d.ellipse([(cx-r)*S, (cy-r)*S, (cx+r)*S, (cy+r)*S], outline=MINT+(int(255*a),), width=int(r*.32*S))
    d.ellipse([(cx-r*.28)*S, (cy-r*.28)*S, (cx+r*.28)*S, (cy+r*.28)*S], fill=GREEN+(int(255*a),))
    return Image.alpha_composite(img, lay)

def s14(t):     # 2.4 s: two short promises, then the brand last
    im = base(t*.6+4, 9)
    a1 = ease(t/.35); a2 = ease((t-.35)/.35)
    im = ctext(im, (480, 150-8*(1-a1)), 'Model. Animate. Render.', 38, tuple(int(c*a1) for c in MINT), 'Light')
    im = ctext(im, (480, 205-8*(1-a2)), 'Free for everyone.', 38, tuple(int(c*a2) for c in GREEN), 'Light')
    if t > .8:
        b = ease((t-.8)/.4)
        im = mark(im, 392, 315, 24, b)
        im = ctext(im, (500, 313), 'Blender', 46, tuple(int(c*b) for c in MINT), 'Regular')
    if t > 1.2:
        p = back((t-1.2)/.3); im = rrect(im, sbox(480, 410, 230, 50, p), 25, GREEN+(255,))
        if p > .5: im = ctext(im, (480, 410), 'Download free', 21, BLACK, 'Medium')
    if .7 < t < 1.5: im = sweep_layer(im, -200+(t-.7)/.8*1400, 315)
    return im

SEG = [(476, 528, s12), (529, 576, s13), (577, 634, s14)]
os.makedirs('final', exist_ok=True)
rng = np.random.default_rng(1)
yy, xx = np.mgrid[0:H, 0:W]; vig = 1-0.28*(((xx-W/2)/(W/2))**2+((yy-H/2)/(H/2))**2)
CUTS = [61, 109, 133, 181, 212, 253, 282, 320, 373, 445, 476, 529, 577]
HITS = {166: .10, 181: .12, 253: .06, 373: .08, 445: .06, 476: .06, 577: .08}
def fx(im, f):
    # whip-pan: horizontal smear + slide over the 2 frames each side of a cut
    for i, c in enumerate(CUTS):
        d = f - c
        if -2 <= d <= 1:
            k = (3 - abs(d + .5)) / 2.5
            dirn = 1 if i % 2 else -1
            a = np.asarray(im).astype(np.float32); acc = np.zeros_like(a); n = 9
            span = int(70*k)
            for j in range(n):
                acc += np.roll(a, int(dirn*(j-n//2)*span/n + dirn*d*40*k), axis=1)
            im = Image.fromarray((acc/n).astype('uint8'))
    # zoom punch on hits, decaying over 8 frames
    for h, amt in HITS.items():
        d = f - h
        if 0 <= d < 8:
            z = 1 + amt*(1-d/8)**2; w2, h2 = int(W*z), int(H*z)
            big = im.resize((w2, h2), Image.BILINEAR); x0, y0 = (w2-W)//2, (h2-H)//2
            im = big.crop((x0, y0, x0+W, y0+H))
    return im
def bloom(im):
    a = np.asarray(im).astype(np.float32)/255
    br = np.clip(a.max(2, keepdims=True)-.72, 0, 1)/.28 * a
    small = Image.fromarray((br*255).astype('uint8')).resize((W//4, H//4), Image.BILINEAR)
    g1 = np.asarray(small.filter(ImageFilter.GaussianBlur(4)).resize((W, H), Image.BILINEAR)).astype(np.float32)/255
    g2 = np.asarray(small.filter(ImageFilter.GaussianBlur(14)).resize((W, H), Image.BILINEAR)).astype(np.float32)/255
    return np.clip(a + .3*g1 + .45*g2, 0, 1)
for f in range(1, TOT+1):
    if f <= 475:
        src = f
        im = Image.open(f'r/f_{src:04d}.png').convert('RGB')
        if im.size != (W, H): im = im.resize((W, H), Image.LANCZOS)
        if 109 <= f <= 132:
            d = ImageDraw.Draw(im); d.rectangle([0, 0, W, 50], fill=(0, 0, 0)); d.rectangle([0, H-50, W, H], fill=(0, 0, 0))
    else:
        for a_, b_, fn in SEG:
            if a_ <= f <= b_: im = fn(min((f-a_)/FPS*1.5, (b_-a_)/FPS*1.5)).convert('RGB').resize((W, H), Image.LANCZOS); break
    im = fx(im, f)
    a = bloom(im)*255*vig[..., None] + rng.normal(0, 2.0, (H, W, 1))
    Image.fromarray(np.clip(a, 0, 255).astype('uint8')).save(f'final/f_{f:04d}.png')

# ---------- score: dark synth pad + soft plucks, swells on the sweeps
SR = 44100; T = TOT/FPS; n = int(T*SR); au = np.zeros(n); t = np.arange(n)/SR
def add(t0, sig, g=1):
    i = int(t0*SR); j = min(n, i+len(sig)); au[i:j] += sig[:j-i]*g
def pluck(fq, d=.5):
    tt = np.arange(int(d*SR))/SR; return (np.sin(2*np.pi*fq*tt)+.3*np.sin(6*np.pi*fq*tt))*np.exp(-tt*6)
for fq in (110, 164.8, 220, 329.6): au += .05*np.sin(2*np.pi*fq*t+np.sin(t*.7))*(.6+.4*np.sin(t*.45+fq))
notes = [440, 523.3, 659.3, 587.3, 440, 392, 523.3, 493.9]; st = 60/128
for i in range(int(T/st)): add(i*st, pluck(notes[i % 8]), .14)
for i in range(int(T/(st*2))):
    tt = np.arange(int(.2*SR))/SR; add(i*st*2, np.sin(2*np.pi*(50+70*np.exp(-tt*25))*tt)*np.exp(-tt*12), .45)
def swell(t0, d=.9):
    m = int(d*SR); x = rng.normal(0, 1, m); env = np.sin(np.linspace(0, np.pi, m))**2
    k = np.ones(40)/40; return np.convolve(x, k, 'same')*env
for f in (112, 160, 181, 253, 373, 447, 500, 529, 594): add(f/FPS, swell(f/FPS), .5)
add(166/FPS, np.sin(2*np.pi*1800*np.arange(int(.05*SR))/SR)*np.exp(-np.arange(int(.05*SR))/SR*70), .5)
au *= np.minimum(1, (T-t)/1.5); au /= np.abs(au).max()*1.15
wv = wave.open('audio.wav', 'wb'); wv.setnchannels(1); wv.setsampwidth(2); wv.setframerate(SR)
wv.writeframes((au*32767).astype('<i2').tobytes()); wv.close()
run = lambda c: subprocess.run(c, shell=True, check=True)
run('ffmpeg -y -loglevel error -framerate 24 -i final/f_%04d.png -i audio.wav -af loudnorm=I=-14:TP=-1.0:LRA=7,volume=1.6dB,alimiter=limit=0.89 '
    '-vf scale=1920:1080:flags=lanczos -c:v libx264 -preset slow -pix_fmt yuv420p -crf 22 -c:a aac -b:a 160k -shortest blender_ad_fast_16x9.mp4')
run('ffmpeg -y -loglevel error -i blender_ad_fast_16x9.mp4 -vf "crop=608:1080:656:0,scale=1080:1920:flags=lanczos" -c:a copy blender_ad_fast_9x16.mp4')
run('ffmpeg -y -loglevel error -i blender_ad_fast_16x9.mp4 -vf "crop=1080:1080:420:0" -c:a copy blender_ad_fast_1x1.mp4')
print('ok')
