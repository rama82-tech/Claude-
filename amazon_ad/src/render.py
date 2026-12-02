"""Render the film: python3 src/render.py [--portrait] [--preview] [--start S --end E]"""
import argparse
import subprocess
import sys
import time
from multiprocessing import Pool
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common as C

ROOT = Path(__file__).resolve().parents[1]
ap = argparse.ArgumentParser()
ap.add_argument("--portrait", action="store_true")
ap.add_argument("--start", type=float, default=0.0)
ap.add_argument("--end", type=float, default=21.2)
ap.add_argument("--out", default=None)
ap.add_argument("--workers", type=int, default=4)
args = ap.parse_args()


def init(portrait):
    C.set_layout(portrait)
    global frame
    from timeline import frame as fr
    frame = fr


def work(i):
    return C.to_u8(frame(i / C.FPS)).tobytes()


if __name__ == "__main__":
    C.set_layout(args.portrait)
    W, H = C.L.W, C.L.H
    tag = "9x16" if args.portrait else "16x9"
    out = Path(args.out or ROOT / f"build/final/From_A_to_Z_{tag}.mp4")
    out.parent.mkdir(parents=True, exist_ok=True)
    f0, f1 = int(round(args.start * C.FPS)), int(round(args.end * C.FPS))
    audio = ROOT / "build/audio/master.wav"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
           "-r", str(C.FPS), "-i", "-", "-ss", f"{args.start}", "-t", f"{args.end - args.start}", "-i", str(audio),
           "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p",
           "-profile:v", "high", "-movflags", "+faststart", "-c:a", "aac", "-b:a", "320k", "-shortest", str(out)]
    ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    t0 = time.time()
    with Pool(args.workers, initializer=init, initargs=(args.portrait,)) as pool:
        for n, buf in enumerate(pool.imap(work, range(f0, f1), chunksize=2)):
            ff.stdin.write(buf)
            if n % 120 == 0:
                print(f"frame {f0 + n}/{f1}  {time.time() - t0:.0f}s", flush=True)
    ff.stdin.close()
    ff.wait()
    print("done", out, f"{time.time() - t0:.0f}s")
