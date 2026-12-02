"""Render chosen timestamps into a contact sheet: python3 sheet.py out.png t1 t2 ..."""
import sys, time
import numpy as np, cv2
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import common as C
if '--portrait' in sys.argv:
    sys.argv.remove('--portrait'); C.set_layout(True)
from timeline import frame
out = sys.argv[1]; ts = [float(x) for x in sys.argv[2:]]
tiles = []
for t in ts:
    t0 = time.time(); f = frame(t); dt = time.time() - t0
    im = cv2.cvtColor(C.to_u8(f), cv2.COLOR_RGB2BGR)
    sc = 480 / im.shape[1] if not C.L.portrait else 300 / im.shape[1]
    im = cv2.resize(im, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA)
    cv2.putText(im, f"{t:.2f}s {dt:.2f}", (6, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1, cv2.LINE_AA)
    tiles.append(im)
cols = 4 if not C.L.portrait else 6
while len(tiles) % cols: tiles.append(np.zeros_like(tiles[0]))
rows = [np.hstack(tiles[i:i + cols]) for i in range(0, len(tiles), cols)]
cv2.imwrite(out, np.vstack(rows))
