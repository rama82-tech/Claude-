import json, os, subprocess, shutil, sys, glob
S = "/tmp/claude-0/s/007509683671/scratchpad"
meta = json.load(open(f"{S}/out/tour_meta.json"))
END = 2943
holds = sorted((s, e) for _, s, e in meta["holds"])
segs, f = [], 1
for s, e in holds:
    if f <= s - 1: segs.append((f, s - 1))
    segs.append((s, s))            # one frame stands for the whole pause
    f = e + 1
if f <= END: segs.append((f, END))
ba = os.path.expanduser("~/.local/bin/ba")
out = f"{S}/frames_baku"; seg_root = f"{S}/baku_segs"
os.makedirs(out, exist_ok=True); os.makedirs(seg_root, exist_ok=True)
for a, b in segs:
    d = f"{seg_root}/{a:05d}_{b:05d}"
    if os.path.exists(d + "/.done"): continue
    shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    r = subprocess.run([ba, "--session", "house-r1", "render.sequence", "--out_dir", d,
                        "--frame_start", str(a), "--frame_end", str(b)], capture_output=True, text=True)
    files = sorted(glob.glob(d + "/frame_*.png"))
    if r.returncode or len(files) != b - a + 1:
        print("FAIL", a, b, r.returncode, r.stdout[-400:], r.stderr[-400:], flush=True); sys.exit(1)
    open(d + "/.done", "w").close()
    print("SEG", a, b, flush=True)
# assemble every frame, the pauses repeating their first frame
src = {}
for a, b in segs:
    files = sorted(glob.glob(f"{seg_root}/{a:05d}_{b:05d}/frame_*.png"))
    for k, p in enumerate(files): src[a + k] = p
for s, e in holds:
    for fr in range(s + 1, e + 1): src[fr] = src[s]
for fr in range(1, END + 1):
    shutil.copyfile(src[fr], f"{out}/f{fr:05d}.png")
shutil.copyfile(f"{S}/frames24/music.wav", f"{out}/music.wav")
print("ASSEMBLED", len(src), flush=True)
subprocess.run(["python3", "/home/user/Claude-/house3d/scripts/make_video.py", "--frames", out, "--meta",
                f"{S}/out/tour_meta.json", "--out", "/home/user/Claude-/house3d/renders/home_tour.mp4", "--step", "1"], check=True)
print("DONE", flush=True)
