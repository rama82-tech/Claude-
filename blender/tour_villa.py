"""Walkthrough camera tour for Kavini Villa. Reuses build_villa.py for the model.
    python tour_villa.py --out frames --shots A,B --res 800 --samples 12 --fps 12
Frames are written as <out>/<shot>/f_0001.png and skipped if they already exist (resumable)."""
import sys, os, math, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument('--out', default=os.path.join(HERE, 'frames')); ap.add_argument('--shots', default='all')
ap.add_argument('--res', type=int, default=800); ap.add_argument('--samples', type=int, default=12)
ap.add_argument('--fps', type=float, default=12); ap.add_argument('--preview', action='store_true')
T = ap.parse_args(sys.argv[1:])
sys.argv = ['build', '--plan', os.path.join(HERE, 'kavini_villa_plan.json'), '--blend', os.path.join(HERE, 'kavini_villa.blend')]
exec(open(os.path.join(HERE, 'build_villa.py')).read())

K = 51.2
def floor_h(x, y):  # px coords -> floor height (matches the web viewer's rules)
    for r in plan['ramps']:
        x0, x1, y0, y1 = r['x0'] * K, r['x1'] * K, r['y0'] * K, r['y1'] * K
        if x0 <= x <= x1 and min(y0, y1) <= y <= max(y0, y1):
            t = min(1, max(0, (y - y0) / (y1 - y0))); return r['h0'] + (r['h1'] - r['h0']) * t
    pl = plan['plinth']['r']
    if pl[0] * K <= x <= pl[2] * K and pl[1] * K <= y <= pl[3] * K: return plan['plinth']['h']
    return 0.0

EYE = 1.65
def eye(x, y, dz=0.0, base=None):
    return (x, y, (floor_h(x, y) if base is None else base) + EYE + dz)

def cr(pts, u):  # Catmull-Rom through pts (list of 3-tuples), u in [0,1]
    n = len(pts) - 1
    if n == 0: return pts[0]
    s = u * n; i = min(int(s), n - 1); f = s - i
    p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, n)]
    return tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * f + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * f * f
                        + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * f ** 3) for k in range(3))

ease = lambda t: t * t * (3 - 2 * t)
S1 = lambda a, b, n: [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]
def walk(pts2d, dz=0.0):  # follow floor height along a 2D polyline
    out = []
    for (x, y) in pts2d: out.append(eye(x, y, dz))
    return out

# ---- shots: (name, seconds, lens, position waypoints [px px m], look waypoints, interior?) ----
SHOTS = {
 'A_approach': dict(sec=5.0, lens=24, pos=[(1020, 2250, 3.4), (1020, 1650, 2.6), (1020, 1150, 2.0), eye(1020, 960, 0), eye(1020, 905, 0)],
                    look=[(1020, 640, 3.0), (1020, 640, 2.6), (1020, 640, 2.2), (1020, 640, 2.2), (1020, 640, 2.0)]),
 'B_entry':    dict(sec=6.0, lens=22, pos=walk([(1020, 905), (1020, 840), (1020, 760), (1020, 690), (1020, 640), (1020, 575), (1060, 545)]),
                    look=[eye(1020, 400, 0.1), eye(1020, 400, 0.15), eye(1020, 400, 0.2), eye(1020, 400, 0.1), eye(1050, 380, 0.1), eye(1180, 520, 0.0), eye(1290, 560, 0.0)]),
 'C_living':   dict(sec=5.0, lens=20, pos=walk([(1060, 545), (1150, 570), (1230, 575), (1230, 560)]),
                    look=[eye(1290, 560, 0.0), eye(1100, 590, 0.0), eye(800, 545, 0.1), eye(640, 545, 0.2)]),
 'D_stair':    dict(sec=4.0, lens=22, pos=[eye(1285, 600, 0), eye(1285, 520, 0), eye(1285, 440, 0), eye(1285, 380, 0), eye(1285, 330, 0)],
                    look=[eye(1285, 300, 0.9), eye(1285, 270, 1.3), eye(1285, 250, 1.5), eye(1285, 230, 1.5), eye(1285, 210, 1.3)]),
 'E_terrace':  dict(sec=5.0, lens=22, pos=[eye(1310, 670, 0, base=4.42), eye(1180, 680, 0, base=4.42), eye(1030, 670, 0, base=4.42), eye(900, 640, 0, base=4.42)],
                    look=[eye(850, 330, 0.0, base=4.42), eye(900, 400, -0.1, base=4.42), eye(900, 520, -0.2, base=4.42), eye(790, 520, -0.1, base=4.42)]),
 'F_aerial':   dict(sec=7.0, lens=28, pos=[(1700, 1260, 3.2), (2000, 980, 7.0), (2050, 600, 13.0), (1700, 80, 17.0), (1000, -230, 16.0), (350, 260, 14.0)],
                    look=[(1020, 560, 3.5), (1020, 520, 3.8), (1020, 500, 3.5), (1010, 500, 3.2), (1010, 520, 3.0), (1010, 540, 3.0)]),
}
ORDER = list(SHOTS)

def conv(p): return (p[0] / K, -p[1] / K, p[2])
cam_ob = make_cam('Cam_Tour', (0, 0, 2), (1, 0, 2), 24)
scene.camera = cam_ob
setup_render(T.samples, T.res)
scene.render.resolution_y = round(T.res * 9 / 16)
scene.cycles.use_adaptive_sampling = True; scene.cycles.seed = 3; scene.cycles.use_animated_seed = False
vis(EXT_ALL)
bg = world.node_tree.nodes['Background']; bg.inputs['Strength'].default_value = 0.55

want = ORDER if T.shots == 'all' else [s for s in ORDER if s.split('_')[0] in T.shots.split(',') or s in T.shots.split(',')]
for name in want:
    sh = SHOTS[name]; n = max(2, int(sh['sec'] * T.fps)); d = os.path.join(T.out, name); os.makedirs(d, exist_ok=True)
    cam_ob.data.lens = sh['lens']
    for i in range(n):
        fp = os.path.join(d, f'f_{i + 1:04d}.png')
        if os.path.exists(fp): continue
        u = ease(i / (n - 1))
        pos = Vector(conv(cr(sh['pos'], u))); tgt = Vector(conv(cr(sh['look'], u)))
        cam_ob.location = pos; cam_ob.rotation_mode = 'QUATERNION'
        cam_ob.rotation_quaternion = (tgt - pos).to_track_quat('-Z', 'Y')
        scene.render.filepath = fp; bpy.ops.render.render(write_still=True)
    print('shot done', name, n, flush=True)
print('ALL DONE', flush=True)
