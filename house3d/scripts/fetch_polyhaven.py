"""Download the Poly Haven (CC0) assets the house uses into ASSET_DIR.
Models as 1k glTF, textures as 1k JPG (diff / nor_gl / rough), HDRIs as 2k .hdr.
Usage: python3 fetch_polyhaven.py /path/to/assets"""
import json, os, sys, urllib.request, concurrent.futures as cf

MODELS = """sofa_02 sofa_03 Sofa_01 modern_arm_chair_01 mid_century_lounge_chair ArmChair_01 Ottoman_01
modern_coffee_table_01 modern_coffee_table_02 coffee_table_round_01 side_table_01 side_table_tall_01
throw_pillows_01 gallinera_table gallinera_chair WoodenTable_02 dining_chair_02 round_wooden_table_01
painted_wooden_chair_01 ClassicNightstand_01 painted_wooden_nightstand modern_wooden_cabinet drawer_cabinet
vintage_wooden_drawer_01 ClassicConsole_01 wooden_display_shelves_01 steel_frame_shelves_03 bar_chair_round_01
modern_ceiling_lamp_01 Chandelier_01 Chandelier_02 lantern_chandelier_01 ceiling_fan
potted_plant_01 potted_plant_02 potted_plant_04 pachira_aquatica_01 calathea_orbifolia_01 anthurium_botany_01
planter_box_01 planter_pot_clay shrub_01 shrub_02 tree_small_02
hanging_picture_frame_01 hanging_picture_frame_02 hanging_picture_frame_03 fancy_picture_frame_01
ornate_mirror_01 decorative_book_set_01 book_encyclopedia_set_01 ceramic_vase_01 ceramic_vase_02 ceramic_vase_03
ceramic_vase_04 brass_vase_01 brass_vase_02 antique_ceramic_vase_01 tea_set_01 wooden_bowl_01
carved_wooden_elephant marble_bust_01 standing_picture_frame_01 wicker_basket_02 brass_diya_lantern brass_pot_01
brass_candleholders wine_bottles_01 jug_01 wooden_cutting_board food_apple_01 lemon croissant
wooden_candlestick""".split()
TEXTURES = """large_grey_tiles marble_tiles laminate_floor_02 white_plaster_02 wool_boucle black_oak_veneer marble_01
plank_flooring_04 white_rough_plaster rough_linen oak_veneer_01 terrazzo_tiles herringbone_parquet beige_wall_001
velour_velvet brown_leather european_walnut_veneer_04 granite_tile_04 granite_tile anti_skid_tiles patio_tiles
herringbone_pavement_02 poly_wool_herringbone caban curly_teddy_natural bi_stretch white_oak_veneer
square_tiles_02 long_white_tiles cotton_jersey""".split()
HDRIS = "qwantani_morning_puresky qwantani_noon_puresky qwantani_sunset_puresky qwantani_night_puresky".split()
UA = {"User-Agent": "house-visualizer/1.0"}

def get(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r, open(dest + ".part", "wb") as f:
        f.write(r.read())
    os.replace(dest + ".part", dest)

def files(aid):
    with urllib.request.urlopen(urllib.request.Request(f"https://api.polyhaven.com/files/{aid}", headers=UA)) as r:
        return json.load(r)

def jobs_for(root, kind, aid):
    try:
        f = files(aid)
        return _jobs(root, kind, aid, f)
    except Exception as e:
        print("skip", aid, repr(e)); return []

def _jobs(root, kind, aid, f):
    out = []
    if kind == "model":
        g = f["gltf"]["1k"]["gltf"]; d = os.path.join(root, "models", aid)
        out.append((g["url"], os.path.join(d, f"{aid}.gltf")))
        out += [(v["url"], os.path.join(d, k)) for k, v in g["include"].items()]
    elif kind == "tex":
        d = os.path.join(root, "textures", aid)
        for m, key in (("diff", "Diffuse"), ("nor_gl", "nor_gl"), ("rough", "Rough")):
            if key in f and "1k" in f[key]:
                out.append((f[key]["1k"]["jpg"]["url"], os.path.join(d, f"{aid}_{m}_1k.jpg")))
    else:
        out.append((f["hdri"]["2k"]["hdr"]["url"], os.path.join(root, "hdri", f"{aid}_2k.hdr")))
    return out

if __name__ == "__main__":
    root = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "assets")
    todo = [("model", a) for a in MODELS] + [("tex", a) for a in TEXTURES] + [("hdri", a) for a in HDRIS]
    with cf.ThreadPoolExecutor(8) as ex:
        lists = list(ex.map(lambda t: (t, jobs_for(root, *t)), todo))
        dl = [j for _, js in lists for j in js]
        list(ex.map(lambda j: get(*j), dl))
    missing = [d for _, d in dl if not os.path.exists(d)]
    print(f"{len(dl)} files, {len(missing)} missing", *missing, sep="\n")
