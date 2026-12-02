"""Download the Poly Haven textures used by kavini-villa (CC0) into textures/<id>/."""
import json, os, sys, urllib.request
opener = urllib.request.build_opener()
opener.addheaders = [("User-Agent", "kavini-villa-texture-fetch/1.0")]
urllib.request.install_opener(opener)
IDS = ["clay_roof_tiles_03", "white_plaster_02", "plaster_grey_04", "large_red_bricks", "asphalt_02",
       "teak_veneer", "black_walnut_veneer_01", "roof_planks", "granite_tile_04", "granite_wall",
       "concrete_pavement", "leafy_grass"]
RES = sys.argv[1] if len(sys.argv) > 1 else "2k"
MAPS = {"Diffuse": "diff", "Rough": "rough", "nor_gl": "nor", "Displacement": "disp"}
for i in IDS:
    d = os.path.join("textures", i)
    os.makedirs(d, exist_ok=True)
    files = json.load(urllib.request.urlopen("https://api.polyhaven.com/files/" + i))
    for k, short in MAPS.items():
        if k not in files:
            continue
        r = files[k].get(RES) or files[k]["1k"]
        url = (r.get("jpg") or r.get("png"))["url"]
        out = os.path.join(d, short + os.path.splitext(url)[1])
        if not os.path.exists(out):
            urllib.request.urlretrieve(url, out)
    print(i, sorted(os.listdir(d)))
