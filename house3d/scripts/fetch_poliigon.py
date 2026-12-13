"""Download the free Poliigon furniture/decor models used by build_house.py.

Free Poliigon assets need no API key (https://api.poliigon.com/docs).
Only the smallest-resolution Blender (Cycles) file and its 1K textures are kept.

    python3 fetch_poliigon.py <assets_dir>     -> <assets_dir>/poliigon/<id>_<slug>/
"""
import json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

H = {"User-Agent": "house-tour-builder/1.0", "Content-Type": "application/json"}
API = "https://api.poliigon.com/v1"

# id: role in the house
MODELS = {
    4291: "sofa (modern living)", 7877: "sofa (scandi living)",
    4266: "lounge armchair", 4277: "armchair / dining chair",
    4285: "coffee table", 7530: "table lamp", 7781: "outdoor sconce",
    4048: "rug", 4064: "bathroom basin", 4075: "toilet", 7663: "faucet",
    7765: "rain shower head", 4057: "kitchen sink", 7780: "microwave",
    3322: "teapot", 3441: "utensil jar", 3431: "mortar and pestle",
    3502: "cheese platter", 7814: "grapes", 7605: "rattan tray",
    7634: "whiskey glasses", 5415: "ceramic jug", 5431: "ceramic cups",
    7286: "vase", 7054: "serving board", 7852: "candles", 5423: "terracotta pot",
    5258: "fiddle leaf fig", 4452: "monstera", 4468: "zz plant",
    4430: "agave", 4464: "echeveria", 5294: "orchid",
}


def call(url, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None, headers=H,
                                 method="POST" if body else "GET")
    return json.load(urllib.request.urlopen(req, timeout=60))


def shrink(d, side=1024):
    """Some free models only come with 8K maps; scale those to 1K (needs Pillow) and drop TIFFs."""
    try:
        from PIL import Image
    except ImportError:
        return
    Image.MAX_IMAGE_PIXELS = None
    for f in os.listdir(d):
        p = os.path.join(d, f)
        if f.lower().endswith((".tif", ".tiff")):
            os.remove(p)
        elif f.lower().endswith((".jpg", ".png")):
            im = Image.open(p)
            if max(im.size) > 2 * side:
                if im.mode in ("I;16", "I"):
                    im = im.point(lambda v: v / 256).convert("L")
                elif im.mode not in ("RGB", "RGBA", "L"):
                    im = im.convert("RGB")
                im.resize((side, side * im.size[1] // im.size[0]), Image.LANCZOS).save(p)


def fetch(aid, root):
    a = call(f"{API}/assets/{aid}")
    d = os.path.join(root, f"{aid}_{a['slug']}")
    os.makedirs(d, exist_ok=True)
    if os.path.exists(os.path.join(d, "done")):
        return aid, "cached"
    res = a["download_options"]["resolutions"][0]          # smallest offered (usually 1K)
    dl = call(f"{API}/assets/{aid}/download", {"resolution": res, "format": "blend-cycles"})
    keep = [f for f in dl["files"] if f["name"].endswith(".blend") or
            (f"_{res}" in f["name"] and not f["name"].lower().endswith((".tif", ".tiff")))]
    for f in keep:
        p = os.path.join(d, f["name"])
        if not os.path.exists(p):
            with urllib.request.urlopen(urllib.request.Request(f["url"], headers={"User-Agent": H["User-Agent"]}), timeout=300) as r, open(p + ".part", "wb") as o:
                o.write(r.read())
            os.replace(p + ".part", p)
    shrink(d)
    json.dump({"id": aid, "name": a["name"], "slug": a["slug"], "url": a["url"], "role": MODELS[aid],
               "files": [f["name"] for f in keep]}, open(os.path.join(d, "meta.json"), "w"), indent=1)
    open(os.path.join(d, "done"), "w").close()
    return aid, f"{len(keep)} files"


if __name__ == "__main__":
    root = os.path.join(sys.argv[1] if len(sys.argv) > 1 else "assets", "poliigon")
    os.makedirs(root, exist_ok=True)
    with ThreadPoolExecutor(6) as ex:
        for fut in [ex.submit(fetch, i, root) for i in MODELS]:
            try:
                print(*fut.result())
            except Exception as e:
                print("FAILED", e)
