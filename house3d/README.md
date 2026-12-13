# Samrat City Plot 54(S)&55: 3D home tour in Blender

The source is a 2D concept plan (AnnaiBharath Housing, DWG 1, Rev 02, dated 30.06.26, **scale NTS**). It's built
here as a furnished Blender model: **Poliigon** furniture and decor, **Poly Haven** lighting (HDRI
skies and light fixtures) and Poly Haven surface textures, three interior
styles, a time-of-day slider, a first-person walk, a dollhouse view, and a guided tour with room labels
and music generated in code.

## 1. Reading the plan

Dimensions are clear (inner) sizes, as labelled. Walls are 9" external and 4½" internal, and the
wall height is **10'0"** to the ceiling (Indian residential default; the sheet gives no section).
North arrow: drawing-right is **north**, so the road (bottom of the sheet) is on the **east**.

| Room | Label on sheet | Modelled | Area |
|---|---|---|---|
| Bedroom 1 | 12'9" x 12'0" | 12'9" x 12'0" | 153 sq ft |
| Bedroom 2 | 10'0" x 12'0" | 10'0" x 12'0" + 4'4½" x 4'7½" bay under Toilet 2 | 140 sq ft |
| Toilet 2 (attached to Bed 2) | 4'0" x 7'0" | 4'0" x 7'0" | 28 sq ft |
| Toilet 1 (attached to Bed 1) | 8'6" x 4'0" | 8'6" x 4'0" | 34 sq ft |
| Hall (living + dining) | 18'6" x 14'0" | 18'7½" x 15'6" (see note 1) | 289 sq ft |
| Staircase + breakfast counter | (no label) | 8'10½" x 10'7½" | 94 sq ft |
| Kitchen | 9'6" x 10'9" | 9'6" x 10'9" | 102 sq ft |
| Pooja | 5'0" x 5'0" | 5'0" x 5'0" | 25 sq ft |
| Store | 5'0" x 4'6" | 5'0" x 4'6" | 22 sq ft |
| Foyer (with sitting bench) | 4'9" x 5'0" | 4'9" x 5'0" | 24 sq ft |
| Bike parking | 7'3" x 10'0" | 7'3" x 10'7½" (see note 1) | 77 sq ft |
| Front porch (W.G side) | (no label) | 5'0" x 5'7½" | 28 sq ft |

Overall: 29'0" x 39'7½" house, with a 3' west and 2' east setback inside 8'-high compound walls
(34' plot width). The title block gives 1,131 sq ft plinth area and 1,737.44 sq ft land.

**Doors (7' high):** M.D. main door 3'6" from the foyer into the hall. D 3' into each bedroom. P.D 2'3"
from Bed 1 into Toilet 1, and P.D 2'6" from Bed 2 into Toilet 2 (both swing into the toilet). D 2'6"
from the kitchen to the west side passage. PVC 2'6" from the kitchen into the store. A 3'6" open
entry into the pooja. Outside: W.G wicket gate 3' and the main GATE ~6'2" on the road, plus the
W.G on the west passage.

**Windows:** Bed 1 W 6' (west). Bed 2 W 4' (east). Hall W ~9'6" picture window (east, 2' sill).
Kitchen W 4' (west, over the sink). Two landing windows LW 2' (west). Ventilators V 2'x1'6" in both
toilets (6' sill). Store louvre L 3' (south/road side).

**Stair:** U-shaped, 3'3" flights. Flight 1 rises west from the hall (7 treads), then a landing,
flight 2 runs along the west wall (4 treads), then a landing, and flight 3 runs back east (7 treads)
up to a head room on the roof. That's 20 risers of 6.3" for a 10'6" floor-to-floor. The breakfast
counter sits under the second landing, facing the kitchen.

**Unclear on the drawing (my best reading, flagged):**
1. The plan is marked *NTS* and the east-side labels don't add up. Bedroom 2 (12') + Hall (14')
   + Bike parking (10') + walls is about 2'6" short of the 39'7½" overall depth. I kept the overall
   dimension and the bedroom, kitchen, pooja and foyer labels, and gave the extra to the hall
   (15'6" deep) and the parking (10'7½").
2. The box with an X at the top of the kitchen's west counter could be a duct/shaft or a sink. I
   put the sink there, under the window.
3. Bedroom 2 continues under Toilet 2 to the east window, so it is L-shaped; that bay is the
   study corner.
4. No section was given, so the wall height (10'), sills and door heights are standard assumptions.
5. The "EXTRA" and "EXTRA (AT TIME)" notes are estimate items, not geometry.

## 2. Walkthrough design

| Room | Modern | Scandinavian | Warm Luxury |
|---|---|---|---|
| Floors (hall / beds) | 3m grey porcelain, satin / grey-oak laminate | light oak planks | warm marble tiles / walnut herringbone |
| Walls | white plaster | warm-white rough plaster | beige plaster |
| Wood | black oak | oak | walnut, lacquered |
| Seating | Poliigon Reversi grey leather sofa, Leya wingback chair, Nimbus coffee table | modelled oat-linen sofa, Poliigon Zion leather chair, round oak table | Poliigon Formentera leather sofa, two Leya wingbacks, brass drum table |
| Upholstery | charcoal weave, teddy boucle | oat linen, cream boucle | emerald velvet, cognac leather |
| Stone (counters, dining top) | white marble | terrazzo | Calacatta-style marble with brass |
| Kitchen fronts | matte charcoal | sage green | walnut |
| Metal | matte black | brushed steel | polished brass |
| Lighting accents | linear pendant, fans | globe pendants | crystal chandeliers |

Every style has a six-seat set dining table (charger, plate, glass, napkin and cutlery at each seat,
fruit bowl, candles), made beds with layered pillows and throws, rugs, abstract art, plants, table
and floor lamps, curtains, a TV wall, an L-shaped kitchen with stone counters, hob, chimney, sink,
fridge and styled countertops, and bathrooms with Poliigon basins, toilets and rain shower heads
behind glass screens. The pooja has a
backlit jaali mandir, brass diyas and a marigold garland.

**Light:** a sun lamp tracks the real sun path (rising over the road to the east, setting behind
Bed 1 to the west). Four Poly Haven skies blend morning → noon → sunset → night. Downlights, lamps,
pendants, under-cabinet strips and the mandir glow come on from late afternoon. Glass lets sunlight
through and still reflects, and floors use satin and gloss coats for soft reflections.

**Buyer's path (the guided tour):** road → wicket gate → parking & porch → foyer → main door →
living hall → dining → pooja → kitchen → store → staircase & breakfast bar → Bedroom 1 → Bath 1 →
Bedroom 2 & study → Bath 2 → back to the hall → rise to the dollhouse view.

### Where each piece comes from

| Source | Pieces |
|---|---|
| **Poliigon** (free models, [poliigon.com](https://www.poliigon.com/models/free)) | sofas (Reversi, Formentera), armchairs (Leya wingback + footrest, Zion), Nimbus coffee table, Shoreline rug, kitchen sink, microwave, basins, toilets, rain shower heads, teapot, cups, jug, vases, utensil jar, mortar and pestle, cheese platter, serving board, whiskey glasses, rattan trays, terracotta pot, fiddle-leaf fig, monstera, agave, echeveria and orchid plants |
| **Poly Haven** (CC0) | the four HDRI skies (morning, noon, sunset, night), chandeliers, pendant and lantern lights, brass diya lantern and candle holders, ceiling fans, the two garden trees, and floor/wall/fabric textures |
| **Your models** (uploaded .blend files, textures packed) | channel-tufted king bed (Bedroom 1), oak queen bed (Bedroom 2), wave console with flowers and arched wall mirror (Bedroom 1 dressing nook). The curved staircase was left out: the plan's stair is a U-shaped three-flight stair in an 8'10" x 10'7" hall, and a curved stair doesn't fit that footprint |
| Modelled in `build_house.py` | fallback beds and dressers (used only if your models are missing), wardrobes, nightstands, side tables, dining table and chairs, bar stools, Scandinavian sofa, console, mirrors, shelves, books, fruit, brass pooja vessels, kitchen cabinets, vanities, mandir |

Poliigon's free library has no beds, wardrobes, dining sets, fans or trees, so those are modelled
(or, for fans and trees, kept from Poly Haven).

## 3. Files

| Path | What it is |
|---|---|
| `plan.json` | The plan as walls, openings and rooms in feet (made by `scripts/make_plan.py`) |
| `scripts/build_floorplan.py` | Shell builder: walls, openings, floors, ceilings |
| `scripts/fetch_poliigon.py` | Downloads the free Poliigon furniture and decor models (no key needed) |
| `scripts/fetch_polyhaven.py` | Downloads the CC0 Poly Haven light fixtures, textures and HDRIs |
| `scripts/build_house.py` | Builds the full house, styles, lights, cameras and tour into `home_tour.blend` |
| `scripts/home_core.py` | Runtime embedded in the .blend: style switch, time of day, walk/dollhouse, tour, music, mute |
| `scripts/render_views.py`, `render_tour.py`, `make_video.py` | Stills, tour frames, final MP4 |
| `renders/` | Stills and the tour video |

### Rebuild

```bash
python3 scripts/fetch_poliigon.py blender/assets           # ~750 MB, free Poliigon models (Pillow scales 8K maps to 1K)
python3 scripts/fetch_polyhaven.py blender/assets          # CC0 lights, textures, HDRIs
# your models: copy them to blender/assets/user/ as bed_tufted.blend, bed_wood.blend,
# console_wave.blend and mirror_arch.blend (the build falls back to modelled pieces without them)
blender -b -P scripts/build_house.py -- --plan plan.json --assets blender/assets --out blender/home_tour.blend
```

### Use the .blend (Blender 4.2+)

Open `blender/home_tour.blend` with **Allow Execution** (auto-run Python) and keep `blender/assets/`
next to it. Then open the 3D Viewport sidebar (**N**) and go to the **Home Tour** tab:

- **Modern / Scandinavian / Warm Luxury**: one click restyles the whole home.
- **Time of day**: 6 = sunrise, 17.5 = golden sunset, 21 = night with every lamp glowing.
- **Walk (WASD)**: first person from the gate. WASD moves, the mouse looks, Shift runs, and a click
  stops. Gravity keeps you at eye height.
- **Dollhouse**: roof and ceilings off.
- **Start Tour**: the camera walks every room with labels, and music is synthesised on the spot
  (no sound files). **Mute** toggles it.

Use viewport shading **Rendered** with Eevee for live lighting on a laptop, and Cycles for final stills.
