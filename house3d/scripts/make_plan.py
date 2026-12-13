"""Generates plan.json for the Samrat City Plot 54(S)&55 concept plan.
Coordinates are worked out 'from the top' (t, north edge = 0) to follow the
drawing's label stack, then flipped to y-up for the builder.
Labels are clear (inner) dimensions; 9" external, 4.5" internal walls."""
import json, sys
D = 39.625            # 39'-7 1/2" overall depth
W = 29.0              # 29' house width
E, I = 0.75, 0.375    # wall thicknesses
def y(t): return round(D - t, 4)
def P(x, t): return [round(x, 4), y(t)]
def rect(x0, t0, x1, t1): return [P(x0, t1), P(x1, t1), P(x1, t0), P(x0, t0)]

walls = []
def wall(id, a, b, kind=None, **kw):
    w = {"id": id, "start": P(*a), "end": P(*b)}
    if kind: w["kind"] = kind
    w.update(kw); walls.append(w)

# exterior shell (centrelines). South side is open over foyer/parking.
wall("N",  (0, E/2), (W, E/2), "exterior")
wall("Wst", (E/2, 0), (E/2, D), "exterior")
wall("Est", (W-E/2, 0), (W-E/2, D), "exterior")
wall("S_kit", (0, D-E/2), (10.4375, D-E/2), "exterior")
wall("S_store", (10.4375, D-E/2), (16.0, D-E/2), "exterior")
# interior
wall("bed_split", (13.6875, E/2), (13.6875, 12.9375))
wall("bed_bottom", (E/2, 12.9375), (W-E/2, 12.9375))
wall("t2_left", (24.0625, E/2), (24.0625, 7.9375))
wall("t2_bottom", (24.0625, 7.9375), (W-E/2, 7.9375))
wall("t1_right", (9.4375, 12.9375), (9.4375, 17.3125))
wall("t1_bottom", (E/2, 17.3125), (9.4375, 17.3125))
wall("kit_right", (10.4375, 28.8125), (10.4375, D-E/2))
wall("pooja_top", (10.4375, 28.8125), (15.8125, 28.8125))
wall("pooja_right", (15.8125, 28.8125), (15.8125, D-E/2), thickness="9\"")
wall("pooja_store", (10.4375, 34.1875), (15.8125, 34.1875))
wall("hall_bottom", (15.8125, 28.8125), (W-E/2, 28.8125))
# compound walls 8' high (3' setback west, 2' east) and front piers 4'
wall("cw_W", (-2.625, 0), (-2.625, D+0.375), height="8'", thickness="9\"")
wall("cw_E", (30.625, 0), (30.625, D+0.375), height="8'", thickness="9\"")
wall("cw_NW", (-2.625, 0.375), (0, 0.375), height="8'", thickness="9\"")
wall("cw_NE", (W, 0.375), (30.625, 0.375), height="8'", thickness="9\"")
wall("front_A", (-2.625, D+0.375), (0, D+0.375), height="4'", thickness="9\"")
wall("front_B1", (16.0, D+0.375), (16.5, D+0.375), height="4'", thickness="9\"")   # pier
wall("front_B2", (19.5, D+0.375), (21.3, D+0.375), height="4'", thickness="9\"")   # W.G = 16.5..19.5
wall("front_C", (27.5, D+0.375), (30.625, D+0.375), height="4'", thickness="9\"")

O = []
def op(kind, x, t, width, **kw):
    o = {"kind": kind, "center": P(x, t), "width": width}; o.update(kw); O.append(o)
# doors
op("door", 11.25, 12.9375, "3'", hinge="end", swing="left")     # Bedroom 1 D
op("door", 16.3, 12.9375, "3'", hinge="start", swing="left")    # Bedroom 2 D
op("door", 2.0, 12.9375, "2'3\"", hinge="end", swing="right")  # Toilet 1 P.D (from bed 1)
op("door", 25.6, 7.9375, "2'6\"", hinge="end", swing="left")     # Toilet 2 P.D (from bed 2)
op("door", 18.1, 28.8125, "3'6\"", hinge="end", swing="left")   # M.D main door foyer->hall
op("door", E/2, 29.7, "2'6\"", hinge="end", swing="left")      # Kitchen D to west passage
op("door", 10.4375, 35.4, "2'6\"", hinge="start", swing="left")  # Store PVC door
op("opening", 12.9, 28.8125, "3'6\"")                            # Pooja entry
# windows
op("window", E/2, 6.1, "6'")                                      # Bedroom 1 W
op("window", E/2, 15.1, "2'", sill="6'", height="1'6\"")         # Toilet 1 V
op("window", E/2, 19.3, "2'", sill="5'", height="3'")            # LW lower
op("window", E/2, 25.5, "2'", sill="5'", height="3'")            # LW upper
op("window", E/2, 34.0, "4'")                                     # Kitchen W
op("window", W-E/2, 1.7, "2'", sill="6'", height="1'6\"")        # Toilet 2 V
op("window", W-E/2, 10.0, "4'")                                   # Bedroom 2 W
op("window", W-E/2, 20.4, "9'6\"", sill="2'", height="6'")       # Hall W (long)
op("window", 13.0, D-E/2, "3'", sill="6'", height="1'6\"")       # Store L louver

R = []
def room(name, x0, t0, x1, t1, floor, dims=None):
    r = {"name": name, "polygon": rect(x0, t0, x1, t1), "floor": floor}
    if dims: r["label_dims"] = dims
    R.append(r)
room("Bedroom 1", E, E, 13.5, 12.75, "wood", "12'9\" x 12'0\"")
R.append({"name": "Bedroom 2", "floor": "wood", "label_area_sqft": 140,
          "polygon": [P(13.875, 12.75), P(W-E, 12.75), P(W-E, 8.125), P(23.875, 8.125), P(23.875, E), P(13.875, E)]})
room("Toilet 2", 24.25, E, W-E, 7.75, "antiskid", "4'0\" x 7'0\"")
room("Toilet 1", E, 13.125, 9.25, 17.125, "antiskid", "8'6\" x 4'0\"")
room("Hall", 9.625, 13.125, W-E, 28.625, "marble")
room("Staircase", E, 17.5, 9.625, 28.125, "granite")
room("Kitchen", E, 28.125, 10.25, D-E, "tile", "9'6\" x 10'9\"")
room("Passage", 10.25, 28.625, 15.625, 29.0, "marble")
room("Pooja", 10.625, 29.0, 15.625, 34.0, "marble", "5'0\" x 5'0\"")
room("Store", 10.625, 34.375, 15.625, D-E, "tile", "5'0\" x 4'6\"")
room("Foyer", 16.0, 29.0, 20.75, 34.0, "granite", "4'9\" x 5'0\"")
room("Bike Parking", 21.0, 29.0, W-E, D, "paver")
room("Front Porch", 16.0, 34.0, 21.0, D, "paver")

plan = {"project": "samrat-city-plot54",
        "calibration": {"image": sys.argv[1] if len(sys.argv) > 1 else "",
                        "px_per_ft": 54.0, "origin_px": [458, 2605]},
        "defaults": {"wall_height": "10'", "exterior_thickness": "9\"", "interior_thickness": "4.5\""},
        "plan_cut_height": "8'", "walls": walls, "openings": O, "rooms": R}
out = sys.argv[2] if len(sys.argv) > 2 else "plan.json"
json.dump(plan, open(out, "w"), indent=1); print("wrote", out)
