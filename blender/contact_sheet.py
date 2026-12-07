"""Contact sheet: eight stage renders side by side, each labelled.
    python3 contact_sheet.py <dir with stage-N.png> <out.png> "<title>" [label0 label1 ...]
"""
import sys
from PIL import Image, ImageDraw, ImageFont

src, out, title = sys.argv[1], sys.argv[2], sys.argv[3]
labels = sys.argv[4:] or [f'stage {i}' for i in range(8)]
W, H, PAD, TOP, LAB = 480, 853, 14, 70, 54

def font(sz):
    for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'):
        try: return ImageFont.truetype(f, sz)
        except OSError: pass
    return ImageFont.load_default()

sheet = Image.new('RGB', (PAD + 8 * (W + PAD), TOP + H + LAB + PAD), (18, 18, 20))
d = ImageDraw.Draw(sheet)
d.text((PAD, 18), title, fill=(235, 235, 235), font=font(30))
for i in range(8):
    x = PAD + i * (W + PAD)
    try:
        im = Image.open(f'{src}/stage-{i}.png').convert('RGB').resize((W, H), Image.LANCZOS)
        sheet.paste(im, (x, TOP))
    except FileNotFoundError:
        d.rectangle((x, TOP, x + W, TOP + H), outline=(120, 40, 40), width=3)
        d.text((x + 20, TOP + H // 2), 'missing', fill=(200, 80, 80), font=font(26))
    d.text((x + 4, TOP + H + 10), f'{i}  {labels[i] if i < len(labels) else ""}', fill=(225, 225, 225), font=font(22))
sheet.save(out, optimize=True)
print('wrote', out, sheet.size)
