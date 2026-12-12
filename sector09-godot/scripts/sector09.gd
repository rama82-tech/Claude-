extends Node3D
## Sector 09 — The Quarantine Crossroad, built at runtime on a Terrain3D landscape.
##
## Layout matches the browser game: a 40 x 40 cell map (one cell = 4 m, so 160 x 160 m) with the
## fortified HQ in the middle, the convenience store NW, the industrial yard NE, the overgrown park SW
## and the highway blockade SE, two crossing roads, streetlights and explosive barrels.
## Outside the map the terrain rises into wooded hills, cut by the two roads.

const CELL := 4.0
const HALF := 80.0
## uv_scale of the Poly Haven terrain textures (1 / the metres one tile covers)
const PH_UV := {"grass": 0.2, "dirt": 0.22, "asphalt": 0.18, "concrete": 0.16, "rock": 0.15, "tile": 0.4}
const TERRAIN_SIZE := 512           # heightmap pixels (1 m each), centred on the map

# static obstacles in cells (inclusive), same data as the browser game
const RECTS := [
	["hq",15,15,18,15],["hq",21,15,24,15],["hq",15,24,18,24],["hq",21,24,24,24],
	["hq",15,16,15,18],["hq",15,21,15,23],["hq",24,16,24,18],["hq",24,21,24,23],
	["terminal",22,17,22,17],["fire",17,22,17,22],
	["brick",3,3,12,3],["brick",3,4,3,10],["brick",4,10,7,10],["brick",10,10,12,10],["brick",12,4,12,5],["brick",12,8,12,9],
	["shelf",5,5,10,5],["shelf",4,7,9,7],["counter",10,8,10,8],
	["container",27,4,30,4],["container",35,5,35,8],["container",29,10,32,10],["container",36,11,37,11],
	["tree",4,29,4,29],["tree",8,28,8,28],["tree",11,31,11,31],["tree",5,34,5,34],["tree",9,35,9,35],["tree",12,36,12,36],["tree",3,32,3,32],["tree",7,31,7,31],["tree",10,33,10,33],
	["car",27,30,28,30],["car",27,33,28,33],["car",31,31,32,31],["car",34,29,35,29],["car",34,33,35,33],["car",37,31,37,32],
	["barrier",30,28,33,28],["barrier",30,35,33,35],["barrier",36,36,37,36],
]
const BARREL_CELLS := [[31,6],[32,7],[28,7],[33,12],[29,31],[33,32],[36,34],[30,37]]
const LIGHT_PX := [[740,540],[860,1060],[540,860],[1060,740],[470,470],[1250,360],[1250,1250],[800,140],[1460,800]]
const ZONE_NAMES := {
	"store": "NW · Abandoned Convenience Store", "yard": "NE · Industrial Yard", "park": "SW · Overgrown Park",
	"hwy": "SE · Highway Blockade", "hq": "Safe Zone · Player HQ",
}

enum Tex { GRASS, DIRT, ASPHALT, CONCRETE, ROCK, TILE }

var terrain: Terrain3D
var player: CharacterBody3D
var zones := {}
var rng := RandomNumberGenerator.new()
var n_detail := FastNoiseLite.new()
var n_large := FastNoiseLite.new()
var n_edge := FastNoiseLite.new()
var world_env: WorldEnvironment
var moon: DirectionalLight3D
var night := true
var street_lights: Array[OmniLight3D] = []
var fire_light: OmniLight3D
var fire_flame: MeshInstance3D
var hud: Label
var loading: CanvasLayer
var loading_bar: ProgressBar
var loading_text: Label
var pause_menu: CanvasLayer
var props: Node3D
var _t := 0.0
var shot_cam: Camera3D
var shot_view := ""
var director: Node            # wave_director.gd
var combat_hud: CanvasLayer   # combat_hud.gd
var nav_region: NavigationRegion3D
var shelter: Node3D           # shelter.gd: barricades, traps and turrets at the four gates
var shop: CanvasLayer         # shop_ui.gd
var tycoon: Node3D             # tycoon.gd: floor pads instead of the terminal shop (null in classic mode)
var _blackout_k := 0.0        # 0 = lamps on, 1 = every streetlight dead
var _lamp_order: Array[int] = []
var _fire_pos := Vector3(-10, 0, 10)
var _terminal_pos := Vector3(10, 0, -10)
var _terminal_cd := 0.0


func _ready() -> void:
	GameSettings.ensure_loaded()
	night = GameSettings.start_at_night
	_build_loading()
	await _progress(0.02, "Preparing the quarantine zone")
	rng.seed = 909
	n_detail.seed = 11; n_detail.frequency = 0.035; n_detail.fractal_octaves = 4
	n_large.seed = 23; n_large.frequency = 0.007; n_large.fractal_octaves = 5
	n_edge.seed = 37; n_edge.frequency = 0.12
	zones = {
		"store": cell_rect(2, 2, 13, 11), "yard": cell_rect(26, 2, 38, 13), "park": cell_rect(2, 26, 13, 38),
		"hwy": cell_rect(26, 26, 38, 38), "hq": cell_rect(15, 15, 24, 24),
	}
	props = Node3D.new(); props.name = "Props"; add_child(props)
	var sfx: Node = load("res://scripts/sfx.gd").new(); sfx.name = "Sfx"; add_child(sfx)
	_build_environment()
	_build_hud()
	# Terrain3D wants a camera for its clipmap from the start; the player's camera replaces this one
	var boot_cam := Camera3D.new(); boot_cam.position = Vector3(0, 30, 40); add_child(boot_cam); boot_cam.make_current()
	terrain = await _create_terrain()
	await _progress(0.86, "Placing props (Poly Haven models)")
	_build_props()
	_place_meshy_props()
	await _progress(0.93, "Baking the navigation mesh (Recast)")
	_bake_navmesh()
	await _progress(0.96, "Waking the survivor")
	_spawn_player()
	_start_combat()
	pause_menu = load("res://scripts/pause_menu.gd").new()
	add_child(pause_menu)
	pause_menu.settings_changed.connect(apply_settings)
	apply_settings()
	_apply_cmdline()
	await _progress(1.0, "Ready")
	var tw := create_tween()
	tw.tween_property(loading.get_child(0), "modulate:a", 0.0, 0.5)
	tw.tween_callback(loading.queue_free)


## Loading screen shown while the terrain and props are generated.
func _build_loading() -> void:
	loading = CanvasLayer.new(); loading.layer = 30
	add_child(loading)
	var root := Control.new()
	root.theme = UIKit.make_theme()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	loading.add_child(root)
	var bg := ColorRect.new(); bg.color = Color(0.012, 0.016, 0.022)
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.add_child(bg)
	var v := VBoxContainer.new()
	v.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	v.grow_horizontal = Control.GROW_DIRECTION_BOTH; v.grow_vertical = Control.GROW_DIRECTION_BOTH
	v.add_theme_constant_override("separation", 14)
	root.add_child(v)
	v.add_child(UIKit.label("SECTOR 09", 18, UIKit.WARM))
	v.add_child(UIKit.label("THE QUARANTINE CROSSROAD", 40, Color.WHITE))
	loading_bar = ProgressBar.new()
	loading_bar.custom_minimum_size = Vector2(560, 6)
	loading_bar.max_value = 1.0
	loading_bar.show_percentage = false
	v.add_child(loading_bar)
	loading_text = UIKit.label("", 17, UIKit.DIM)
	v.add_child(loading_text)
	var tip := UIKit.label("Tip: headshots do triple damage. Shove (Space) knocks the infected back; rest by the HQ fire to heal.", 16, UIKit.DIM)
	tip.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	tip.grow_horizontal = Control.GROW_DIRECTION_BOTH; tip.grow_vertical = Control.GROW_DIRECTION_BEGIN
	tip.offset_top = -70; tip.offset_bottom = -40
	root.add_child(tip)


## Update the loading screen and let it draw before the next blocking step.
func _progress(f: float, text: String) -> void:
	if loading_bar:
		loading_bar.value = f
		loading_text.text = text + "…" if f < 1.0 else text
	await get_tree().process_frame
	await get_tree().process_frame


## Settings that apply live (from the pause menu as well as at start).
func apply_settings() -> void:
	moon.shadow_enabled = GameSettings.shadows
	if fire_light:
		fire_light.shadow_enabled = GameSettings.shadows
	if player and player.has_method("apply_settings"):
		player.apply_settings()


# ------------------------------------------------------------------ helpers
static func cell_rect(x0: int, y0: int, x1: int, y1: int) -> Rect2:
	return Rect2(x0 * CELL - HALF, y0 * CELL - HALF, (x1 - x0 + 1) * CELL, (y1 - y0 + 1) * CELL)

static func px_to_m(v: float) -> float:
	return v * 0.1 - HALF

## 1 inside the rect, fading to 0 over `fall` metres outside it.
static func rect_w(r: Rect2, x: float, z: float, fall: float) -> float:
	var dx: float = max(r.position.x - x, 0.0, x - r.end.x)
	var dz: float = max(r.position.y - z, 0.0, z - r.end.y)
	return 1.0 - clampf(sqrt(dx * dx + dz * dz) / fall, 0.0, 1.0)

## the two 10 m roads crossing at the HQ, running out through the hills
static func road_w(x: float, z: float, fall: float) -> float:
	var d: float = min(absf(x), absf(z)) - 5.0
	return 1.0 - clampf(d / fall, 0.0, 1.0)

func ground_y(x: float, z: float) -> float:
	var h: float = terrain.data.get_height(Vector3(x, 0, z))
	return 0.0 if is_nan(h) else h

func zone_at(x: float, z: float) -> String:
	for k in zones:
		if (zones[k] as Rect2).has_point(Vector2(x, z)):
			return k
	return ""


# ------------------------------------------------------------------ terrain
func _height(x: float, z: float) -> float:
	var h := n_detail.get_noise_2d(x, z) * 0.18 + n_large.get_noise_2d(x, z) * 0.55
	# the overgrown park rolls in mounds
	var park := rect_w(zones.park, x, z, 6.0)
	h += park * (n_large.get_noise_2d(x * 4.0, z * 4.0) * 1.3 + 0.5)
	# roads, HQ pad, store, yard and highway are graded flat
	var flat: float = max(road_w(x, z, 4.0), rect_w(zones.hq, x, z, 5.0), rect_w(zones.store, x, z, 4.0),
		rect_w(zones.yard, x, z, 4.0), rect_w(zones.hwy, x, z, 4.0))
	h = lerpf(h, 0.0, flat)
	# hills ring the quarantine zone; the roads cut through them
	var out: float = max(absf(x), absf(z)) - HALF
	if out > -8.0:
		var t := smoothstep(-8.0, 80.0, out)
		var hill := t * (18.0 + n_large.get_noise_2d(x * 0.6, z * 0.6) * 16.0) + t * n_detail.get_noise_2d(x * 0.5, z * 0.5) * 2.5
		h += hill * (1.0 - road_w(x, z, 10.0) * 0.95)
	return h


## Which textures a vertex gets: base id, overlay id (or -1) and blend.
func _surface(x: float, z: float) -> Array:
	var base := Tex.GRASS
	var over := -1
	var blend := 0.0
	var rough := n_edge.get_noise_2d(x, z) * 0.35
	var cands := [
		[Tex.DIRT, rect_w(zones.yard, x, z, 3.0)],
		[Tex.DIRT, rect_w(zones.hwy, x, z, 3.0)],
		[Tex.DIRT, rect_w(zones.store, x, z, 2.5)],
		[Tex.DIRT, clampf(n_large.get_noise_2d(x * 3.0, z * 3.0) * 1.6 - 0.25, 0.0, 1.0) * rect_w(zones.park, x, z, 2.0)],
		[Tex.CONCRETE, rect_w(zones.hq, x, z, 1.5)],
		[Tex.TILE, rect_w(cell_rect(3, 3, 12, 10), x, z, 0.6)],
		[Tex.ASPHALT, rect_w(cell_rect(26, 29, 38, 34), x, z, 2.0)],
		[Tex.ASPHALT, road_w(x, z, 2.0)],
	]
	for c in cands:
		var w: float = c[1]
		if w <= 0.0:
			continue
		if w < 1.0:
			w = clampf(w + rough, 0.0, 1.0)
		if w >= 0.97:
			base = c[0]; over = -1; blend = 0.0
		elif w > 0.03:
			over = c[0]; blend = w
	return [base, over, blend]


func _create_terrain() -> Terrain3D:
	var t0 := Time.get_ticks_msec()
	var t := Terrain3D.new()
	t.name = "Terrain3D"
	t.region_size = Terrain3D.SIZE_256
	t.free_editor_textures = false
	add_child(t, true)

	# texture set (albedo+height, normal+roughness): Poly Haven PBR textures channel-packed as Terrain3D
	# wants them (assets/polyhaven/terrain); a generated noise texture stands in for any that is missing
	var specs := [
		["Grass",    Color(0.16, 0.2, 0.1),   Color(0.26, 0.3, 0.14),  0.012, 0.85, "grass"],
		["Dirt",     Color(0.2, 0.16, 0.11),  Color(0.33, 0.27, 0.19), 0.02,  0.9,  "dirt"],
		["Asphalt",  Color(0.1, 0.1, 0.105), Color(0.21, 0.21, 0.215), 0.05, 0.75, "asphalt"],
		["Concrete", Color(0.3, 0.3, 0.29),   Color(0.44, 0.44, 0.42), 0.04,  0.85, "concrete"],
		["Rock",     Color(0.17, 0.16, 0.15), Color(0.33, 0.31, 0.29), 0.03,  0.9,  "rock"],
		["Tile",     Color(0.3, 0.28, 0.24),  Color(0.45, 0.43, 0.38), 0.06,  0.55, "tile"],
	]
	for i in specs.size():
		var s: Array = specs[i]
		var ta: Terrain3DTextureAsset
		var packed := "res://assets/polyhaven/terrain/%s_alb.png" % s[5]
		if ResourceLoader.exists(packed):
			await _progress(0.05 + i * 0.07, "Loading %s texture (Poly Haven)" % String(s[0]).to_lower())
			ta = Terrain3DTextureAsset.new()
			ta.name = s[0]
			ta.albedo_texture = load(packed)
			ta.normal_texture = load("res://assets/polyhaven/terrain/%s_nrm.png" % s[5])
			ta.uv_scale = PH_UV[s[5]]
		else:
			await _progress(0.05 + i * 0.07, "Generating %s texture" % String(s[0]).to_lower())
			ta = await _make_texture_asset(s[0], s[1], s[2], s[4], s[5])
			ta.uv_scale = s[3]
		t.assets.set_texture_asset(i, ta)

	var grass_ma := Terrain3DMeshAsset.new()
	grass_ma.name = "GrassCards"
	grass_ma.set_generated_type(Terrain3DMeshAsset.TYPE_TEXTURE_CARD)
	grass_ma.height_offset = 0.35
	grass_ma.lod0_range = 90.0
	var gm := grass_ma.material_override as StandardMaterial3D
	gm.albedo_color = Color(0.55, 0.62, 0.42)
	gm.albedo_texture = ImageTexture.create_from_image(_grass_image())
	gm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
	gm.alpha_scissor_threshold = 0.4
	gm.cull_mode = BaseMaterial3D.CULL_DISABLED
	t.assets.set_mesh_asset(0, grass_ma)
	if PHTrees.available():   # ids 1-3: the three Poly Haven fir variants (see scripts/ph_trees.gd)
		var firs := PHTrees.fir_assets()
		for i in firs.size():
			t.assets.set_mesh_asset(1 + i, firs[i])

	t.material.world_background = Terrain3DMaterial.NONE
	t.material.auto_shader_enabled = true
	t.material.set_shader_param("auto_slope", 2.5)
	# Terrain3D's auto shader puts the base texture on slopes and the overlay on flat ground
	t.material.set_shader_param("auto_base_texture", Tex.ROCK)
	t.material.set_shader_param("auto_overlay_texture", Tex.GRASS)
	t.material.set_shader_param("blend_sharpness", 0.9)

	# heightmap: one metre per pixel, centred on the map
	await _progress(0.48, "Shaping the heightmap and the hills")
	var img := Image.create_empty(TERRAIN_SIZE, TERRAIN_SIZE, false, Image.FORMAT_RF)
	var half := TERRAIN_SIZE / 2
	for z in TERRAIN_SIZE:
		for x in TERRAIN_SIZE:
			img.set_pixel(x, z, Color(_height(x - half, z - half), 0.0, 0.0, 1.0))
	t.data.import_images([img, null, null], Vector3(-half, 0, -half), 0.0, 1.0)

	# paint zones, roads and floors; the hills use the slope-based auto shader
	await _progress(0.6, "Painting roads, floors and zones")
	var data := t.data
	for z in range(-half, half):
		for x in range(-half, half):
			var p := Vector3(x, 0, z)
			var out: float = max(absf(x), absf(z)) - HALF
			var s := _surface(x, z)
			if out > 2.0 and s[0] == Tex.GRASS and s[1] == -1:
				data.set_control_auto(p, true)
				continue
			data.set_control_auto(p, false)
			if s[0] != Tex.GRASS:
				data.set_control_base_id(p, s[0])
			if s[1] != -1:
				data.set_control_overlay_id(p, s[1])
				data.set_control_blend(p, s[2])
	# the park is darker and greener, the yard oil-stained (colour map tints the albedo)
	var park: Rect2 = zones.park
	for z in range(int(park.position.y) - 4, int(park.end.y) + 4):
		for x in range(int(park.position.x) - 4, int(park.end.x) + 4):
			var w := rect_w(park, x, z, 4.0)
			data.set_color(Vector3(x, 0, z), Color(1, 1, 1).lerp(Color(0.62, 0.78, 0.6), w))
	data.update_maps(Terrain3DRegion.TYPE_MAX, true, false)

	await _progress(0.76, "Growing grass")
	# grass cards: thick in the park, patchy on open ground, none on roads and floors
	var xf: Array[Transform3D] = []
	for z in range(-int(HALF) - 20, int(HALF) + 20):
		for x in range(-int(HALF) - 20, int(HALF) + 20):
			var fx := x + rng.randf()
			var fz := z + rng.randf()
			var s := _surface(fx, fz)
			if s[0] != Tex.GRASS or (s[1] != -1 and s[2] > 0.3):
				continue
			var dens := 0.12 + clampf(n_large.get_noise_2d(fx * 2.0, fz * 2.0) * 0.8 + 0.3, 0.0, 1.0) * 0.25
			dens += rect_w(zones.park, fx, fz, 3.0) * 0.6
			if rng.randf() > dens:
				continue
			var pos := Vector3(fx, 0, fz)
			pos.y = data.get_height(pos)
			var sc := rng.randf_range(0.6, 1.35) * (1.4 if zones.park.has_point(Vector2(fx, fz)) else 1.0)
			xf.push_back(Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(sc, sc, sc)), pos))
	if GameSettings.grass:   # the transforms are still drawn above so the rng (and prop layout) stays the same
		t.instancer.add_transforms(0, xf)
	print("Sector 09 terrain built in %d ms (%d grass cards)" % [Time.get_ticks_msec() - t0, xf.size()])
	return t


## A clump of grass blades on a transparent card.
func _grass_image() -> Image:
	var img := Image.create_empty(128, 128, false, Image.FORMAT_RGBA8)
	img.fill(Color(0, 0, 0, 0))
	for b in 26:
		var x0 := rng.randf_range(10, 118)
		var h := rng.randf_range(50, 124)
		var lean := rng.randf_range(-22, 22)
		var w := rng.randf_range(2.5, 5.0)
		var col := Color(0.18, 0.26, 0.09).lerp(Color(0.42, 0.45, 0.2), rng.randf())
		for yy in int(h):
			var t := yy / h
			var cx := x0 + lean * t * t
			var hw := w * (1.0 - t) * 0.5 + 0.4
			for xx in range(int(cx - hw), int(cx + hw) + 1):
				if xx >= 0 and xx < 128:
					img.set_pixel(xx, 127 - yy, col.darkened(0.35 * (1.0 - t)))
	img.generate_mipmaps()
	return img


## Seamless noise texture tuned per surface; albedo carries height in alpha, normal carries roughness.
func _make_texture_asset(asset_name: String, c0: Color, c1: Color, rough: float, kind: String) -> Terrain3DTextureAsset:
	var size := 512
	var fnl := FastNoiseLite.new()
	fnl.seed = asset_name.hash()
	fnl.frequency = {"grass": 0.02, "dirt": 0.012, "asphalt": 0.05, "concrete": 0.01, "rock": 0.008, "tile": 0.03}[kind]
	fnl.fractal_octaves = 5
	if kind == "rock":
		fnl.fractal_type = FastNoiseLite.FRACTAL_RIDGED
	var nt := NoiseTexture2D.new()
	nt.width = size; nt.height = size; nt.seamless = true; nt.noise = fnl
	await nt.changed
	var src := nt.get_image()
	var alb := Image.create_empty(size, size, false, Image.FORMAT_RGBA8)
	var hgt := Image.create_empty(size, size, false, Image.FORMAT_RF)
	for y in size:
		for x in size:
			var v := src.get_pixel(x, y).r
			var hv := v
			match kind:
				"concrete":   # poured slabs with dark seams
					if x % 128 < 3 or y % 128 < 3: v *= 0.45; hv = 0.0
				"tile":       # checker floor tiles with grout
					var tile := ((x / 64) + (y / 64)) % 2
					v = v * 0.35 + (0.65 if tile == 0 else 0.4)
					if x % 64 < 3 or y % 64 < 3: v = 0.12; hv = 0.0
				"asphalt":    # speckled aggregate
					if hash(Vector2i(x, y)) % 23 == 0: v = minf(1.0, v + 0.5)
				"grass":
					if hash(Vector2i(x, y)) % 7 == 0: v *= 0.6
			var c := c0.lerp(c1, clampf(v, 0.0, 1.0))
			c.a = clampf(hv, 0.0, 1.0)
			alb.set_pixel(x, y, c)
			hgt.set_pixel(x, y, Color(hv, 0, 0))
	alb.generate_mipmaps()
	# normal map from the height image
	var nrm := Image.create_empty(size, size, false, Image.FORMAT_RGBA8)
	var strength: float = {"grass": 2.0, "dirt": 3.0, "asphalt": 1.5, "concrete": 2.5, "rock": 5.0, "tile": 2.0}[kind]
	for y in size:
		for x in size:
			var hl := hgt.get_pixel((x - 1 + size) % size, y).r
			var hr := hgt.get_pixel((x + 1) % size, y).r
			var hu := hgt.get_pixel(x, (y - 1 + size) % size).r
			var hd := hgt.get_pixel(x, (y + 1) % size).r
			var n := Vector3((hl - hr) * strength, (hu - hd) * strength, 1.0).normalized()
			nrm.set_pixel(x, y, Color(n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, n.z * 0.5 + 0.5, rough))
	nrm.generate_mipmaps()
	var ta := Terrain3DTextureAsset.new()
	ta.name = asset_name
	ta.albedo_texture = ImageTexture.create_from_image(alb)
	ta.normal_texture = ImageTexture.create_from_image(nrm)
	return ta


# ------------------------------------------------------------------ props
func _mat(c: Color, rough := 0.85, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c; m.roughness = rough; m.metallic = metal
	return m

func _emissive(c: Color, energy: float) -> StandardMaterial3D:
	var m := _mat(c, 0.5)
	m.emission_enabled = true; m.emission = c; m.emission_energy_multiplier = energy
	return m

func _mesh(mesh: Mesh, pos: Vector3, mat: Material, parent: Node3D = null, rot := Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh; mi.material_override = mat; mi.position = pos; mi.rotation = rot
	(parent if parent else props).add_child(mi)
	return mi

func _box(size: Vector3, pos: Vector3, mat: Material, parent: Node3D = null, collide := true, rot_y := 0.0) -> MeshInstance3D:
	var bm := BoxMesh.new(); bm.size = size
	var mi := _mesh(bm, pos, mat, parent, Vector3(0, rot_y, 0))
	if collide:
		_collider(BoxShape3D.new(), size, mi)
	return mi

func _collider(shape: Shape3D, size: Vector3, on: Node3D) -> void:
	var body := StaticBody3D.new()
	if shape is BoxShape3D:
		(shape as BoxShape3D).size = size
	var cs := CollisionShape3D.new(); cs.shape = shape
	body.add_child(cs); on.add_child(body)

func _cyl(r_top: float, r_bot: float, h: float, pos: Vector3, mat: Material, parent: Node3D = null, collide := false, seg := 16) -> MeshInstance3D:
	var cm := CylinderMesh.new(); cm.top_radius = r_top; cm.bottom_radius = r_bot; cm.height = h; cm.radial_segments = seg
	var mi := _mesh(cm, pos, mat, parent)
	if collide:
		var sh := CylinderShape3D.new(); sh.radius = max(r_top, r_bot); sh.height = h
		_collider(sh, Vector3.ZERO, mi)
	return mi

func _tex_mat(img: Image, rough := 0.85, uv := Vector3.ONE) -> StandardMaterial3D:
	img.generate_mipmaps()
	var m := _mat(Color.WHITE, rough)
	m.albedo_texture = ImageTexture.create_from_image(img)
	m.uv1_scale = uv
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return m

func _brick_image() -> Image:
	var img := Image.create_empty(256, 256, false, Image.FORMAT_RGBA8)
	img.fill(Color(0.16, 0.1, 0.08))
	for row in 16:
		var off := 32 if row % 2 else 0
		for col in range(-1, 5):
			var shade := rng.randf_range(0.75, 1.1)
			var c := Color(0.42, 0.2, 0.14) * shade
			c.a = 1.0
			img.fill_rect(Rect2i(col * 64 + off + 2, row * 16 + 2, 60, 12), c)
	return img

func _stripe_image(a: Color, b: Color, horizontal: bool, period := 32) -> Image:
	var img := Image.create_empty(128, 128, false, Image.FORMAT_RGBA8)
	for y in 128:
		for x in 128:
			var k := (y if horizontal else x)
			img.set_pixel(x, y, a if (k % period) < period / 2 else b)
	return img


func _rect_center(r: Array) -> Vector3:
	var rr := cell_rect(r[1], r[2], r[3], r[4])
	var c := rr.get_center()
	return Vector3(c.x, ground_y(c.x, c.y), c.y)


func _build_props() -> void:
	# the HQ shelter in Poly Haven materials: precast concrete T-walls, brushed concrete caps,
	# burlap sandbags and a rusty painted supply terminal (falls back to plain colours)
	var concrete: Material = PHMat.look("shelter_wall") if PHMat.look("shelter_wall") else _mat(Color(0.42, 0.42, 0.4), 0.95)
	var cap: Material = PHMat.look("shelter_cap") if PHMat.look("shelter_cap") else _mat(Color(0.32, 0.32, 0.31), 0.9)
	var sand: Material = PHMat.look("sandbag") if PHMat.look("sandbag") else _mat(Color(0.36, 0.31, 0.21), 1.0)
	var brick := _tex_mat(_brick_image(), 0.95, Vector3(2, 1, 1))
	var shelf_m := _mat(Color(0.3, 0.33, 0.37), 0.5, 0.5)
	var products := [Color(0.75, 0.2, 0.15), Color(0.9, 0.7, 0.2), Color(0.15, 0.45, 0.75), Color(0.15, 0.6, 0.3), Color(0.85, 0.85, 0.85)]
	var container_cols := [Color(0.5, 0.18, 0.12), Color(0.16, 0.33, 0.45), Color(0.35, 0.42, 0.15), Color(0.6, 0.42, 0.15)]

	for r in RECTS:
		var kind: String = r[0]
		var rr := cell_rect(r[1], r[2], r[3], r[4])
		var c := _rect_center(r)
		var horiz := rr.size.x >= rr.size.y
		var length: float = max(rr.size.x, rr.size.y)
		match kind:
			"hq":   # concrete T-walls topped with sandbags
				var sz := Vector3(length, 2.6, 1.0) if horiz else Vector3(1.0, 2.6, length)
				_box(sz, c + Vector3(0, 1.3, 0), concrete)
				_box(sz + Vector3(0.12, 0.12, 0.12) * Vector3(1, 0, 1) + Vector3(0, -2.45, 0), c + Vector3(0, 2.62, 0), cap, null, false)
				var bags := int(length / 0.9)
				for i in bags:
					var o := -length / 2 + 0.45 + i * 0.9
					var p := c + (Vector3(o, 2.85, 0) if horiz else Vector3(0, 2.85, o))
					var bag := CapsuleMesh.new(); bag.radius = 0.22; bag.height = 0.85
					_mesh(bag, p, sand, null, Vector3(0, 0 if horiz else PI / 2, PI / 2) + Vector3(0, rng.randf_range(-0.1, 0.1), 0))
			"brick":
				var sz := Vector3(length, 3.6, 0.45) if horiz else Vector3(0.45, 3.6, length)
				var w := _box(sz, c + Vector3(0, 1.8, 0), brick)
				w.material_override = brick
			"shelf":
				var shelf := _box(Vector3(rr.size.x * 0.94, 1.8, 1.0), c + Vector3(0, 0.9, 0), shelf_m)
				for i in int(rr.size.x / 0.45):
					for lvl in 3:
						if rng.randf() < 0.3: continue   # looted gaps
						var pm := _mat(products[rng.randi() % products.size()], 0.6)
						_box(Vector3(0.3, rng.randf_range(0.2, 0.35), 0.3), c + Vector3(-rr.size.x * 0.45 + 0.25 + i * 0.45, 0.45 + lvl * 0.55, rng.randf_range(-0.25, 0.25)), pm, null, false)
			"counter":
				_box(Vector3(3.0, 1.1, 1.2), c + Vector3(0, 0.55, 0), _mat(Color(0.35, 0.24, 0.15), 0.7))
				_box(Vector3(0.5, 0.35, 0.4), c + Vector3(0.6, 1.28, 0), _mat(Color(0.1, 0.1, 0.1), 0.4, 0.6), null, false)
			"terminal":   # the night-shop supply terminal
				var tm: Material = PHMat.look("terminal") if PHMat.look("terminal") else _mat(Color(0.15, 0.18, 0.2), 0.5, 0.5)
				_box(Vector3(1.6, 2.4, 1.2), c + Vector3(0, 1.2, 0), tm)
				var scr := QuadMesh.new(); scr.size = Vector2(1.0, 0.75)
				_mesh(scr, c + Vector3(0, 1.65, 0.61), _emissive(Color(0.42, 1.0, 0.6), 3.0))
				var gl := OmniLight3D.new(); gl.light_color = Color(0.42, 1.0, 0.6); gl.light_energy = 2.0; gl.omni_range = 7.0
				gl.position = c + Vector3(0, 1.7, 1.3); props.add_child(gl)
				var lbl := Label3D.new(); lbl.text = "SUPPLY TERMINAL"; lbl.font_size = 40; lbl.modulate = Color(0.6, 1, 0.7)
				lbl.position = c + Vector3(0, 2.75, 0.62); lbl.pixel_size = 0.006; props.add_child(lbl)
			"fire":   # burning oil drum keeps the HQ warm
				_ph_place("barrel_stove", c, rng.randf() * TAU, 1.2, true)
				var fm := SphereMesh.new(); fm.radius = 0.3; fm.height = 0.8
				fire_flame = _mesh(fm, c + Vector3(0, 1.3, 0), _emissive(Color(1.0, 0.5, 0.15), 6.0))
				fire_light = OmniLight3D.new(); fire_light.light_color = Color(1.0, 0.55, 0.25); fire_light.light_energy = 5.0
				fire_light.omni_range = 14.0; fire_light.shadow_enabled = true; fire_light.position = c + Vector3(0, 1.9, 0); props.add_child(fire_light)
			"container":
				var L: float = 12.2 if length >= 12 else 6.1
				var sz := Vector3(L, 2.6, 2.44) if horiz else Vector3(2.44, 2.6, L)
				var col: Color = container_cols[rng.randi() % container_cols.size()]
				var ridge := _stripe_image(col, col * 0.7, horiz, 16)
				for y in 128:
					for x in 128:
						if rng.randf() < 0.012: ridge.set_pixel(x, y, Color(0.35, 0.18, 0.08))
				var cm := _tex_mat(ridge, 0.7, Vector3(L / 1.5, 1, 1))
				cm.metallic = 0.35
				_box(sz, c + Vector3(0, 1.3, 0), cm, null, true, rng.randf_range(-0.05, 0.05))
			"tree":
				_tree(c + Vector3(rng.randf_range(-1, 1), 0, rng.randf_range(-1, 1)), rng.randf_range(1.0, 1.35))
			"car":
				# Poly Haven covered car (4.4 m, long axis on Z)
				_ph_place("covered_car", c, (PI / 2 if horiz else 0.0) + rng.randf_range(-0.25, 0.25), 1.0, true)
			"barrier":
				# Poly Haven concrete road barriers, scaled to highway jersey size (2.5 m)
				var n := int(length / 2.55)
				for i in n:
					var o := -length / 2 + 1.28 + i * 2.55
					var p := c + (Vector3(o, 0, 0) if horiz else Vector3(0, 0, o))
					_ph_place("concrete_road_barrier", p, (0.0 if horiz else PI / 2) + rng.randf_range(-0.05, 0.05), 1.6, true)

	# convenience store: partial roof, neon sign
	var roof_m := _mat(Color(0.2, 0.2, 0.21), 0.9)
	var sr := cell_rect(3, 3, 12, 6)
	_box(Vector3(sr.size.x, 0.3, sr.size.y), Vector3(sr.get_center().x, 3.75, sr.get_center().y), roof_m, null, false)
	var sign_lbl := Label3D.new(); sign_lbl.text = "24/7 MART"; sign_lbl.font_size = 96; sign_lbl.modulate = Color(1.0, 0.25, 0.3)
	sign_lbl.outline_size = 0; sign_lbl.pixel_size = 0.012
	sign_lbl.position = Vector3(cell_rect(3, 10, 12, 10).get_center().x, 4.3, cell_rect(3, 10, 12, 10).end.y + 0.3)
	props.add_child(sign_lbl)
	var neon := OmniLight3D.new(); neon.light_color = Color(1.0, 0.3, 0.35); neon.light_energy = 2.0; neon.omni_range = 9.0
	neon.position = sign_lbl.position + Vector3(0, -0.3, 1.2); props.add_child(neon)

	# explosive fuel barrels
	for b in BARREL_CELLS:
		var p := _rect_center(["", b[0], b[1], b[0], b[1]])
		_ph_place("Barrel_01", p, rng.randf() * TAU, 1.35, true)
		if rng.randf() < 0.5:   # a rusty companion drum
			_ph_place("barrel_03", p + Vector3(rng.randf_range(0.7, 1.0), 0, rng.randf_range(-0.6, 0.6)), rng.randf() * TAU, 1.25, true)

	# streetlights (warm sodium lamps)
	for l in LIGHT_PX:
		var x := px_to_m(l[0]); var z := px_to_m(l[1])
		var base := Vector3(x, ground_y(x, z), z)
		# Poly Haven street lamp, scaled from 3.9 m to 6.6 m
		_ph_place("street_lamp_01", base, rng.randf() * TAU, 1.7, true)
		var bulb := SphereMesh.new(); bulb.radius = 0.13; bulb.height = 0.26
		_mesh(bulb, base + Vector3(0, 6.0, 0), _emissive(Color(1.0, 0.82, 0.55), 5.0)).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var ol := OmniLight3D.new(); ol.light_color = Color(1.0, 0.78, 0.5); ol.light_energy = 3.0; ol.omni_range = 18.0
		ol.omni_attenuation = 1.2; ol.light_volumetric_fog_energy = 1.5; ol.position = base + Vector3(0, 5.6, 0)
		props.add_child(ol); street_lights.append(ol)

	# yard pallets and tyres, highway debris
	var wood := _mat(Color(0.42, 0.3, 0.18), 0.9)
	var yard: Rect2 = zones.yard
	for i in 14:
		var p := Vector3(rng.randf_range(yard.position.x + 3, yard.end.x - 3), 0, rng.randf_range(yard.position.y + 3, yard.end.y - 3))
		p.y = ground_y(p.x, p.z)
		if rng.randf() < 0.4:
			_box(Vector3(1.2, 0.14, 1.0), p + Vector3(0, 0.07, 0), wood, null, false, rng.randf() * PI)
		else:   # stacks of old tyres
			for k in rng.randi_range(1, 4):
				_tyre(p + Vector3(rng.randf_range(-0.05, 0.05), 0, rng.randf_range(-0.05, 0.05)), k - 1)
	_scatter_polyhaven()

	# park trees beyond the listed ones, and the forest on the hills
	var park: Rect2 = zones.park
	for i in 6:
		var p := Vector3(rng.randf_range(park.position.x + 2, park.end.x - 2), 0, rng.randf_range(park.position.y + 2, park.end.y - 2))
		p.y = ground_y(p.x, p.z)
		_tree(p, rng.randf_range(0.75, 1.05))
	_forest()
	_road_markings()


## Dashed centre lines and edge lines on the two roads inside the quarantine zone.
func _road_markings() -> void:
	var paint := _mat(Color(0.75, 0.72, 0.6), 0.8)
	var yellow := _mat(Color(0.8, 0.62, 0.12), 0.8)
	for axis in 2:
		var d := -HALF + 2.0
		while d < HALF - 2.0:
			var in_hq: bool = absf(d) < 22.0
			if not in_hq and int(floor(d / 3.0)) % 2 == 0:
				var p := Vector3(0, 0.02, d) if axis == 0 else Vector3(d, 0.02, 0)
				_box(Vector3(0.18, 0.02, 2.6) if axis == 0 else Vector3(2.6, 0.02, 0.18), p, paint, null, false)
			d += 3.0
		for side in [-4.4, 4.4]:
			for seg in [[-HALF + 2.0, -22.0], [22.0, HALF - 2.0]]:
				var L: float = seg[1] - seg[0]
				var c: float = (seg[0] + seg[1]) / 2.0
				var p := Vector3(side, 0.02, c) if axis == 0 else Vector3(c, 0.02, side)
				_box(Vector3(0.14, 0.02, L) if axis == 0 else Vector3(L, 0.02, 0.14), p, yellow, null, false)


## Park tree: Poly Haven island_tree_01 (5 m), with a trunk-sized collider.
func _tree(p: Vector3, s: float) -> void:
	var second := rng.randf() < 0.4 and ResourceLoader.exists("res://assets/polyhaven/island_tree_02.glb")
	var t := _ph_place("island_tree_02" if second else "island_tree_01", p, rng.randf() * TAU, s * (1.5 if second else 0.95))
	var body := StaticBody3D.new(); var cs := CollisionShape3D.new()
	var sh := CylinderShape3D.new(); sh.radius = 0.3; sh.height = 3.0
	cs.shape = sh; cs.position.y = 1.5; body.add_child(cs); t.add_child(body)


# ------------------------------------------------------------------ Poly Haven models (CC0, see CREDITS.md)
var _ph_cache := {}

## Instance a Poly Haven model from assets/polyhaven. Files that hold variant sets
## (clean/rusty, normal/aged) show one variant: `variant` keeps mesh names containing it,
## `drop` hides mesh names containing it.
func _ph(id: String, variant := "", drop := "") -> Node3D:
	if not _ph_cache.has(id):
		_ph_cache[id] = load("res://assets/polyhaven/%s.glb" % id)
	var n: Node3D = (_ph_cache[id] as PackedScene).instantiate()
	if variant != "" or drop != "":
		for mi in n.find_children("*", "MeshInstance3D", true, false):
			var nm := String(mi.name)
			if (variant != "" and not nm.contains(variant)) or (drop != "" and nm.contains(drop)):
				(mi as MeshInstance3D).visible = false
	return n

## Place a model on the terrain. `p` is on the ground (its y is replaced by the terrain height
## unless keep_y); `collide` adds a box collider fitted to the visible meshes.
func _ph_place(id: String, p: Vector3, rot_y := 0.0, s := 1.0, collide := false, variant := "", drop := "", keep_y := false) -> Node3D:
	var n := _ph(id, variant, drop)
	if not keep_y:
		p.y = ground_y(p.x, p.z)
	n.position = p; n.rotation.y = rot_y; n.scale = Vector3.ONE * s
	props.add_child(n)
	var box := _local_aabb(n)
	if not keep_y:   # rest the lowest point on the ground (some models are centred on their origin)
		n.position.y -= box.position.y * s
	if collide:
		var body := StaticBody3D.new(); var cs := CollisionShape3D.new(); var bs := BoxShape3D.new()
		bs.size = box.size; cs.shape = bs; cs.position = box.get_center()
		body.add_child(cs); n.add_child(body)
	return n

func _local_aabb(n: Node3D) -> AABB:
	var inv := n.global_transform.affine_inverse()
	var box := AABB(); var first := true
	for mi in n.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		if not m.is_visible_in_tree(): continue
		var b: AABB = (inv * m.global_transform) * m.get_aabb()
		box = b if first else box.merge(b); first = false
	return box

func _rand_in(r: Rect2, margin := 2.0) -> Vector3:
	return Vector3(rng.randf_range(r.position.x + margin, r.end.x - margin), 0, rng.randf_range(r.position.y + margin, r.end.y - margin))

## Set dressing for every zone.
func _scatter_polyhaven() -> void:
	var hq: Rect2 = zones.hq
	var c := hq.get_center()
	# HQ: supply crates, fuel and the generator that runs the terminal
	var hq_spots := [
		["wooden_military_crate", Vector3(c.x - 8.0, 0, c.y - 8.5), 0.3], ["wooden_military_crate", Vector3(c.x - 8.2, 0, c.y - 7.4), -0.1],
		["wooden_crate_01", Vector3(c.x - 6.6, 0, c.y - 8.6), 1.2], ["old_military_crate", Vector3(c.x - 8.4, 0, c.y - 5.8), 1.6],
		["portable_generator", Vector3(c.x + 4.8, 0, c.y - 4.4), 0.4], ["metal_jerrycan", Vector3(c.x + 5.8, 0, c.y - 4.8), 1.0],
		["metal_jerrycan", Vector3(c.x + 6.1, 0, c.y - 4.4), 0.6], ["propane_tank", Vector3(c.x + 8.2, 0, c.y - 8.3), 0.0],
		["propane_tank", Vector3(c.x + 8.6, 0, c.y - 7.8), 0.0], ["wooden_crate_01", Vector3(c.x + 7.0, 0, c.y + 8.2), 0.2],
		["cardboard_box_01", Vector3(c.x + 8.0, 0.17, c.y + 7.4), 0.7], ["old_military_crate", Vector3(c.x - 5.0, 0, c.y + 8.4), 0.1],
	]
	for h in hq_spots:
		var pos: Vector3 = h[1]
		var lift: float = pos.y
		var n := _ph_place(h[0], pos, h[2], 1.0, true, "_a" if h[0] == "old_military_crate" else "")
		n.position.y += lift * 2.4   # stacked on the crate below
	# security floodlights on the HQ wall corners, pointing inward
	for corner in [Vector2(-1, -1), Vector2(1, -1), Vector2(-1, 1), Vector2(1, 1)]:
		var p := Vector3(c.x + corner.x * (hq.size.x / 2 - 0.6), 0, c.y + corner.y * (hq.size.y / 2 - 0.6))
		var sl := _ph_place("security_light", p + Vector3(0, 3.3, 0), atan2(-corner.x, -corner.y), 1.6, false, "", "", true)
		sl.position.y = ground_y(p.x, p.z) + 3.3
	# convenience store: wet-floor sign, boxes, trash out front
	var store: Rect2 = cell_rect(4, 4, 11, 9)
	_ph_place("WetFloorSign_01", Vector3(store.get_center().x + 1.5, 0, store.get_center().y + 1.0), 0.6, 1.4)
	for i in 7:
		_ph_place("cardboard_box_01", _rand_in(store, 1.5), rng.randf() * TAU, rng.randf_range(1.0, 1.4), true)
	var front_z := cell_rect(3, 10, 12, 10).end.y + 1.5
	for i in 5:
		_ph_place("trashbag", Vector3(rng.randf_range(-62, -48), 0, front_z + rng.randf_range(0, 1.5)), rng.randf() * TAU, rng.randf_range(1.0, 1.3))
	_ph_place("metal_trash_can", Vector3(-46.0, 0, front_z + 0.6), 0.3, 1.1, true, "rust")
	_ph_place("metal_trash_can", Vector3(-45.2, 0, front_z + 0.9), 2.0, 1.1, true, "", "rust")
	# streets: hydrants, utility boxes, bins and trash along the roads
	for k in 8:
		var along := rng.randf_range(24.0, 74.0) * (1 if rng.randf() < 0.5 else -1)
		var side := 6.3 * (1 if rng.randf() < 0.5 else -1)
		var p := Vector3(side, 0, along) if k % 2 == 0 else Vector3(along, 0, side)
		match k % 4:
			0: _ph_place("fire_hydrant", p, rng.randf() * TAU, 1.2, true, "aged")
			1: _ph_place("utility_box_01", p, (0.0 if k % 2 == 0 else PI / 2), 1.3, true)
			2: _ph_place("metal_trash_can", p, rng.randf() * TAU, 1.1, true, "rust")
			3:
				for j in 3:
					_ph_place("trashbag", p + Vector3(rng.randf_range(-0.8, 0.8), 0, rng.randf_range(-0.8, 0.8)), rng.randf() * TAU, rng.randf_range(0.9, 1.3))
	# industrial yard: chain-link fence on the north and east edges, crates and fuel
	var yard: Rect2 = zones.yard
	_fence_line(Vector3(yard.position.x + 1, 0, yard.position.y + 1), Vector3(yard.end.x - 1, 0, yard.position.y + 1))
	_fence_line(Vector3(yard.end.x - 1, 0, yard.position.y + 1), Vector3(yard.end.x - 1, 0, yard.end.y - 1))
	for i in 10:
		var id: String = ["wooden_military_crate", "old_military_crate", "propane_tank", "portable_generator", "metal_jerrycan"][i % 5]
		_ph_place(id, _rand_in(yard, 3.0), rng.randf() * TAU, 1.0, true, "_a" if id == "old_military_crate" else "")
	# highway: debris between the wrecks
	var hwy: Rect2 = zones.hwy
	for i in 6:
		_tyre(_rand_in(hwy, 2.0), 0)
	for i in 4:
		_ph_place("trashbag", _rand_in(hwy, 2.0), rng.randf() * TAU, 1.1)
	# park: fallen trunks, stumps and mossy rocks
	var park: Rect2 = zones.park
	for i in 4:
		_ph_place("dead_tree_trunk", _rand_in(park, 3.0), rng.randf() * TAU, rng.randf_range(1.2, 1.8), true)
	for i in 6:
		_ph_place("tree_stump_01", _rand_in(park, 2.0), rng.randf() * TAU, rng.randf_range(0.8, 1.2), true)
	for i in 3:
		_ph_place("rock_moss_set_01", _rand_in(park, 4.0), rng.randf() * TAU, rng.randf_range(0.8, 1.2), true)
	# boulders on the hills
	var placed := 0
	while placed < 45:
		var x := rng.randf_range(-200, 200); var z := rng.randf_range(-200, 200)
		if max(absf(x), absf(z)) - HALF < 4.0 or road_w(x, z, 4.0) > 0.0:
			continue
		var id := "boulder_01" if rng.randf() < 0.65 else "rock_moss_set_01"
		var b := _ph_place(id, Vector3(x, 0, z), rng.randf() * TAU, rng.randf_range(1.5, 3.5), placed < 25)
		b.position.y -= 0.3 * b.scale.x   # sink into the slope
		placed += 1


## An old tyre lying flat; level stacks them.
func _tyre(p: Vector3, level: int) -> void:
	var n := _ph("old_tyre")
	n.scale = Vector3.ONE * 1.3
	n.rotation = Vector3(PI / 2, rng.randf() * TAU, 0)
	n.position = Vector3(p.x, ground_y(p.x, p.z) + 0.105 + level * 0.2, p.z)
	props.add_child(n)


## A chain-link fence from a to b: Poly Haven double panels (1.95 m) between posts.
func _fence_line(a: Vector3, b: Vector3) -> void:
	var d := b - a
	var n := int(d.length() / 1.95)
	var rot := atan2(-d.z, d.x)
	for i in n + 1:
		var p := a + d.normalized() * (i * 1.95)
		_ph_place("modular_chainlink_fence", p, rot, 1.0, false, "modular_chainlink_fence_post", "bracket")
		if i < n:
			var q := p + d.normalized() * 1.95
			var panel := _ph_place("modular_chainlink_fence", q, rot, 1.0, false, "modular_chainlink_fence_double")
			panel.position.y = minf(ground_y(p.x, p.z), ground_y(q.x, q.z))
	var body := StaticBody3D.new(); var cs := CollisionShape3D.new(); var bs := BoxShape3D.new()
	bs.size = Vector3(d.length(), 2.5, 0.2); cs.shape = bs
	body.position = (a + b) / 2.0 + Vector3(0, ground_y((a.x + b.x) / 2, (a.z + b.z) / 2) + 1.25, 0); body.rotation.y = rot
	body.add_child(cs); props.add_child(body)


## The hill forest. With the Poly Haven firs (scripts/ph_trees.gd) it is Terrain3D instances, which
## switch between three levels of detail by distance; without them it falls back to cones.
func _forest() -> void:
	if PHTrees.available() and terrain.assets.get_mesh_asset(3) != null:
		var frng := RandomNumberGenerator.new(); frng.seed = 5150
		var by_id: Array = [[], [], []]
		var shade: Array = [[], [], []]
		var tries := 0
		var placed := 0
		while placed < 1500 and tries < 40000:
			tries += 1
			var x := frng.randf_range(-250, 250)
			var z := frng.randf_range(-250, 250)
			var out: float = max(absf(x), absf(z)) - HALF
			if out < 6.0 or road_w(x, z, 6.0) > 0.0:
				continue
			var r := frng.randf()
			var id := 0 if r < 0.4 else 1 if r < 0.8 else 2
			var s := frng.randf_range(0.85, 1.55) * (1.0 if id < 2 else 1.25)
			var basis := Basis(Vector3.UP, frng.randf() * TAU).scaled(Vector3(s, s * frng.randf_range(0.9, 1.15), s))
			by_id[id].append(Transform3D(basis, Vector3(x, ground_y(x, z), z)))
			var v := frng.randf_range(0.7, 1.0)   # instance colour: the tree materials multiply it in, so it must not be black
			shade[id].append(Color(v, v, v * 0.97, 1.0))
			placed += 1
		for id in 3:
			var xs: Array[Transform3D] = []
			xs.assign(by_id[id])
			terrain.instancer.add_transforms(1 + id, xs, PackedColorArray(shade[id]))
		print("forest: %d Poly Haven firs" % placed)
		return
	var trunk := CylinderMesh.new(); trunk.top_radius = 0.15; trunk.bottom_radius = 0.3; trunk.height = 5.0; trunk.radial_segments = 6
	var crown := CylinderMesh.new(); crown.top_radius = 0.0; crown.bottom_radius = 2.0; crown.height = 7.0; crown.radial_segments = 7
	var xs: Array[Transform3D] = []
	var tries := 0
	while xs.size() < 900 and tries < 20000:
		tries += 1
		var x := rng.randf_range(-250, 250)
		var z := rng.randf_range(-250, 250)
		var out: float = max(absf(x), absf(z)) - HALF
		if out < 6.0 or road_w(x, z, 6.0) > 0.0:
			continue
		var s := rng.randf_range(0.8, 1.5)
		xs.append(Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s, s, s)), Vector3(x, ground_y(x, z), z)))
	for part in [[trunk, Color(0.15, 0.11, 0.07), 2.5], [crown, Color(0.07, 0.14, 0.07), 7.5]]:
		var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = part[0]; mm.instance_count = xs.size()
		for i in xs.size():
			var tr := xs[i]
			mm.set_instance_transform(i, tr.translated_local(Vector3(0, part[2], 0)))
		var mmi := MultiMeshInstance3D.new(); mmi.multimesh = mm; mmi.material_override = _mat(part[1], 1.0)
		props.add_child(mmi)


# ------------------------------------------------------------------ environment, player, HUD
func _build_environment() -> void:
	world_env = WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.glow_enabled = true; env.glow_intensity = 0.6; env.glow_bloom = 0.05
	env.ssao_enabled = true
	env.fog_enabled = true
	env.volumetric_fog_enabled = true
	world_env.environment = env
	add_child(world_env)
	moon = DirectionalLight3D.new()
	moon.rotation_degrees = Vector3(-38, -35, 0)
	moon.shadow_enabled = true
	moon.directional_shadow_max_distance = 120.0
	add_child(moon)
	_apply_time()

func _apply_time() -> void:
	var env := world_env.environment
	var sky := env.sky.sky_material as ProceduralSkyMaterial
	if night:
		sky.sky_top_color = Color(0.02, 0.03, 0.07); sky.sky_horizon_color = Color(0.07, 0.09, 0.14)
		sky.ground_horizon_color = Color(0.05, 0.06, 0.08); sky.ground_bottom_color = Color(0.01, 0.01, 0.02)
		sky.sun_angle_max = 3.0
		env.ambient_light_sky_contribution = 1.0; env.ambient_light_energy = 0.55
		env.fog_light_color = Color(0.06, 0.08, 0.12); env.fog_density = 0.008
		env.volumetric_fog_density = 0.018; env.volumetric_fog_albedo = Color(0.6, 0.65, 0.75)
		moon.light_color = Color(0.62, 0.7, 1.0); moon.light_energy = 0.45
	else:
		sky.sky_top_color = Color(0.32, 0.42, 0.55); sky.sky_horizon_color = Color(0.62, 0.62, 0.6)
		sky.ground_horizon_color = Color(0.5, 0.5, 0.48); sky.ground_bottom_color = Color(0.2, 0.2, 0.2)
		env.ambient_light_energy = 1.0
		env.fog_light_color = Color(0.58, 0.6, 0.62); env.fog_density = 0.004
		env.volumetric_fog_density = 0.004; env.volumetric_fog_albedo = Color(0.9, 0.9, 0.9)
		moon.light_color = Color(1.0, 0.92, 0.82); moon.light_energy = 1.4
	for l in street_lights:
		l.visible = night
	if night and director != null and director.blood_moon:   # Blood Moon: a red sky and a red moon
		sky.sky_top_color = Color(0.12, 0.01, 0.01); sky.sky_horizon_color = Color(0.45, 0.07, 0.04)
		sky.ground_horizon_color = Color(0.2, 0.03, 0.02)
		env.fog_light_color = Color(0.25, 0.05, 0.04); env.ambient_light_energy = 0.7
		moon.light_color = Color(1.0, 0.25, 0.15); moon.light_energy = 0.8


# ------------------------------------------------------------------ zombies
## Navigation mesh for the infected: Recast (Godot's built-in navmesh baker) over the terrain
## and every static collider of the props. Baked on a worker thread; until it is ready zombies
## walk straight at the survivor.
func _bake_navmesh() -> void:
	nav_region = NavigationRegion3D.new(); nav_region.name = "NavMesh"
	add_child(nav_region)
	var nm := NavigationMesh.new()
	nm.agent_radius = 0.5; nm.agent_height = 2.0; nm.agent_max_climb = 0.5; nm.agent_max_slope = 40.0
	nm.cell_size = 0.25; nm.cell_height = 0.25
	nm.region_min_size = 4.0
	nm.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	nm.geometry_collision_mask = 1
	nm.filter_baking_aabb = AABB(Vector3(-96, -60, -96), Vector3(192, 160, 192))
	var src := NavigationMeshSourceGeometryData3D.new()
	NavigationServer3D.parse_source_geometry_data(nm, src, props)
	var faces: PackedVector3Array = terrain.generate_nav_mesh_source_geometry(AABB(Vector3(-96, -60, -96), Vector3(192, 160, 192)), false)
	src.add_faces(faces, Transform3D.IDENTITY)
	var t0 := Time.get_ticks_msec()
	NavigationServer3D.bake_from_source_geometry_data_async(nm, src, func() -> void:
		nav_region.navigation_mesh = nm
		print("navmesh: %d polygons, %d ms" % [nm.get_polygon_count(), Time.get_ticks_msec() - t0]))


func _start_combat() -> void:
	var args := OS.get_cmdline_user_args()
	director = load("res://scripts/wave_director.gd").new()
	director.name = "Waves"
	director.map = self
	shelter = load("res://scripts/shelter.gd").new()
	shelter.map = self
	add_child(shelter)
	add_child(director)
	if "--nozombies" in args:
		director.active = false
	if "--wave-now" in args:
		director.break_t = 0.0
		director.spawn_near = true
	for a in args:
		if a.begins_with("--wave="):
			director.wave = maxi(int(a.substr(7)) - 1, 0)
	_spawn_start_pickups()
	director.wave_cleared.connect(_on_wave_cleared)
	director.wave_started.connect(_on_wave_started)
	combat_hud = load("res://scripts/combat_hud.gd").new()
	combat_hud.player = player
	combat_hud.director = director
	add_child(combat_hud)
	shop = load("res://scripts/shop_ui.gd").new()
	shop.player = player
	shop.director = director
	shop.shelter = shelter
	add_child(shop)
	player.message.connect(combat_hud.toast)
	GameSettings.ensure_loaded()
	var want_tycoon := (GameSettings.tycoon or "--tycoon" in args) and not "--classic" in args
	if want_tycoon:
		tycoon = load("res://scripts/tycoon.gd").new()
		tycoon.map = self
		tycoon.player = player
		tycoon.director = director
		tycoon.shelter = shelter
		tycoon.hud = combat_hud
		add_child(tycoon)
	for a in args:
		if a.begins_with("--cash="):
			player.add_cash(int(a.substr(7)))
		if a.begins_with("--build=") and tycoon:
			tycoon.debug_build(a.substr(8).split(","))
	player.died.connect(func() -> void:
		if pause_menu:
			pause_menu.queue_free())


# ------------------------------------------------------------------ pickups
## Weapons and food lying around the zones at the start (models: scripts/items.gd).
func _spawn_start_pickups() -> void:
	var prng := RandomNumberGenerator.new(); prng.seed = 4242
	spawn_pickup("shotgun", _free_spot(zones.yard, prng))
	spawn_pickup("machete", _free_spot(zones.store, prng))
	spawn_pickup("beans", Vector3(-6.0, 0, 4.0))          # in the HQ, by the fire
	spawn_pickup("beans", _free_spot(zones.park, prng))
	spawn_pickup("ration", _free_spot(zones.hwy, prng))
	spawn_pickup("beans", _free_spot(zones.store, prng))
	spawn_pickup("shells", _free_spot(zones.yard, prng))


## After each wave: a little free food and, with the shotgun, shells; the rest is for sale.
func _on_wave_cleared(n: int) -> void:
	if n < 10 and get_tree().get_nodes_in_group("pickups").size() <= 12:
		var names := ["store", "yard", "park", "hwy"]
		spawn_pickup("ration" if n % 3 == 0 else "beans", _free_spot(zones[names[randi() % names.size()]], rng))
		if "shotgun" in player.owned:
			spawn_pickup("shells", _free_spot(zones[names[randi() % names.size()]], rng))
		combat_hud.toast("Supplies dropped around the sector")
	if shop and not player.dead:
		combat_hud.toast("Intermission: the supply terminal is open")


## Wave mood: the Blackout (waves 6-8) and the Blood Moon (wave 10) both happen at night.
func _on_wave_started(_n: int) -> void:
	if director.blackout or director.blood_moon:
		night = true
	_apply_time()
	if director.blood_moon:
		combat_hud.toast("BLOOD MOON: every kill pays double")
	elif director.blackout:
		combat_hud.toast("The streetlights are failing. Use your flashlight (F)")


## A zombie died: it drops cash, worth more with a clean streak, outside the walls and on a Blood Moon.
func on_zombie_killed(z: Node3D) -> void:
	if player == null or player.dead:
		return
	var mult: float = player.cash_multiplier()
	var tags: Array[String] = []
	if player.streak >= 2:
		tags.append("streak x%.2f" % mult)
	if shelter and not shelter.in_safe_zone(player.global_position):
		mult *= 2.0
		tags.append("danger bonus x2")
	if director.blood_moon:
		mult *= 2.0
		tags.append("blood moon x2")
	if tycoon:
		mult *= tycoon.cash_mult
	var value := int(round(float(z.get("cash_value")) * mult))
	if not (tycoon and tycoon.bio_collects(z, value)):
		spawn_cash(z.global_position, value)
	player.register_kill()
	if "danger bonus x2" in tags and combat_hud:
		combat_hud.toast("DANGER BONUS  $%d" % value)


func spawn_cash(at: Vector3, value: int) -> Node3D:
	var c: Node3D = load("res://scripts/cash_bill.gd").new()
	c.value = value
	c.player = player
	props.add_child(c)
	c.global_position = Vector3(at.x, ground_y(at.x, at.z) + 0.1, at.z)
	return c


func spawn_pickup(id: String, at: Vector3) -> Node3D:
	var pk: Node3D = load("res://scripts/pickup.gd").new()
	pk.id = id
	pk.player = player
	props.add_child(pk)
	pk.global_position = Vector3(at.x, ground_y(at.x, at.z), at.z)
	pk.taken.connect(func(item: String) -> void: if combat_hud: combat_hud.toast("+ " + Items.display_name(item)))
	return pk


## A random spot in `r` clear of the props' colliders.
func _free_spot(r: Rect2, g: RandomNumberGenerator) -> Vector3:
	var space := get_world_3d().direct_space_state
	var shape := SphereShape3D.new(); shape.radius = 0.9
	var q := PhysicsShapeQueryParameters3D.new()
	q.shape = shape; q.collision_mask = 1
	var p := Vector3.ZERO
	for i in 40:
		p = Vector3(g.randf_range(r.position.x + 3.0, r.end.x - 3.0), 0, g.randf_range(r.position.y + 3.0, r.end.y - 3.0))
		q.transform = Transform3D(Basis.IDENTITY, Vector3(p.x, ground_y(p.x, p.z) + 1.2, p.z))
		if space.intersect_shape(q, 1).is_empty():
			return p
	return p


## Resting by the HQ fire heals when no zombie is close; E at the supply terminal opens the shop
## (only between waves).
func _combat_tick(delta: float) -> void:
	_terminal_cd -= delta
	if player == null or player.dead or combat_hud == null:
		return
	var p := player.global_position
	var prompt := ""
	var near_zombie := false
	for z in get_tree().get_nodes_in_group("zombies"):
		if not z.dead and (z as Node3D).global_position.distance_to(p) < 9.0:
			near_zombie = true
			break
	if Vector2(p.x - _fire_pos.x, p.z - _fire_pos.z).length() < 4.5 and player.health < player.max_health:
		if near_zombie:
			prompt = "Too close to the infected to rest"
		else:
			player.heal(7.0 * delta)
			prompt = "Resting by the fire…"
	if shop and shop.is_open():
		prompt = ""
	elif Vector2(p.x - _terminal_pos.x, p.z - _terminal_pos.z).length() < 3.0:
		var open: bool = director.intermission() and director.wave >= 0
		prompt = "E  —  supply terminal" if open else "Supply terminal locked until the wave is cleared"
		if tycoon:
			prompt = "Supply terminal offline: build with the glowing floor pads"
		elif Input.is_action_just_pressed("interact") and _terminal_cd <= 0.0:
			_terminal_cd = 0.5
			if open:
				shop.open()
			else:
				combat_hud.toast("Locked: clear the wave first")
	if tycoon:
		prompt = tycoon.prompt(prompt)
	combat_hud.prompt_text = prompt


# ------------------------------------------------------------------ Meshy / outside models
## Place the user's own models (for example GLBs exported from Meshy) listed in
## res://assets/meshy/props.cfg. Each section is one model:
##   [watchtower]
##   file="watchtower.glb"   ; in assets/meshy/
##   zone="hq"               ; hq, store, yard, park, hwy or crossroads
##   offset=Vector2(6, -4)   ; metres from the zone centre (optional)
##   height=6.0              ; scale it to this height in metres (optional, else as exported)
##   rotation=90.0           ; degrees about the vertical (optional)
##   collide=true            ; box collider, also blocks the zombies' navmesh (default true)
func _place_meshy_props() -> void:
	var cfg := ConfigFile.new()
	if cfg.load("res://assets/meshy/props.cfg") != OK:
		return
	for sec in cfg.get_sections():
		var path := "res://assets/meshy/" + String(cfg.get_value(sec, "file", sec + ".glb"))
		if not ResourceLoader.exists(path):
			push_warning("props.cfg [%s]: %s not found" % [sec, path])
			continue
		var zone := String(cfg.get_value(sec, "zone", "hq"))
		var c := Vector2.ZERO
		if zones.has(zone):
			c = (zones[zone] as Rect2).get_center()
		var off: Vector2 = cfg.get_value(sec, "offset", Vector2.ZERO)
		var p := Vector3(c.x + off.x, 0, c.y + off.y)
		var n: Node3D = (load(path) as PackedScene).instantiate()
		n.name = sec
		n.rotation.y = deg_to_rad(float(cfg.get_value(sec, "rotation", 0.0)))
		props.add_child(n)
		var box := _local_aabb(n)
		var h := float(cfg.get_value(sec, "height", 0.0))
		var s := h / box.size.y if h > 0.0 and box.size.y > 0.01 else 1.0
		n.scale = Vector3.ONE * s
		n.position = Vector3(p.x, ground_y(p.x, p.z) - box.position.y * s, p.z)
		if bool(cfg.get_value(sec, "collide", true)):
			var body := StaticBody3D.new(); var cs := CollisionShape3D.new(); var bs := BoxShape3D.new()
			bs.size = box.size; cs.shape = bs; cs.position = box.get_center()
			body.add_child(cs); n.add_child(body)
		print("meshy prop: %s in %s" % [path, zone])


func _spawn_player() -> void:
	player = load("res://scripts/player.gd").new()
	player.name = "LastSurvivor"
	add_child(player)
	player.global_position = Vector3(0, ground_y(0, 8) + 0.2, 8)
	terrain.collision_target = player
	terrain.set_camera(player.cam)


## Optional arguments after `--`, for screenshots and demos:
## --day, --view=overview|hq|store|yard|park|hwy|char, --demo (walk forward), --aim, --run
func _apply_cmdline() -> void:
	var args := OS.get_cmdline_user_args()
	if "--day" in args:
		night = false
		_apply_time()
	if "--clean" in args:
		hud.visible = false
		if combat_hud:
			combat_hud.visible = false
	if "--fire" in args:
		player.auto_fire = true
	for a in args:
		if a.begins_with("--give="):   # e.g. --give=shotgun,machete
			for id in a.substr(7).split(","):
				player.take_item(id)
	if "--demo" in args or "--run" in args:
		player.auto_move = Vector2(0, -1)
	if "--aim" in args:
		player.auto_aim = true
	if "--run" in args:
		Input.action_press("sprint")
	for a in args:
		if a.begins_with("--view="):
			_shot_camera(a.substr(7))


func _shot_camera(view: String) -> void:
	var views := {
		"overview": [Vector3(0, 115, 105), Vector3(0, 0, 4)],
		"hq": [Vector3(14, 16, 26), Vector3(0, 1, 0)],
		"store": [Vector3(-30, 14, -8), Vector3(-48, 1, -52)],
		"yard": [Vector3(30, 15, -10), Vector3(54, 1, -50)],
		"park": [Vector3(-26, 12, 26), Vector3(-50, 1, 50)],
		"hwy": [Vector3(28, 13, 26), Vector3(50, 1, 48)],
		"forest": [Vector3(-60, 14, 60), Vector3(-130, 12, 130)],
	}
	var cam := Camera3D.new()
	shot_cam = cam; shot_view = view
	cam.far = 900.0
	add_child(cam)
	if view == "items":   # one of each pickup in a row, close up
		var ids := ["shotgun", "machete", "beans", "ration", "shells"]
		for i in ids.size():
			spawn_pickup(ids[i], Vector3(-1.7 + i * 0.85, 0, 3.2)).set("player", null)
		cam.fov = 45.0
		var gy := ground_y(0, 3.2)
		cam.look_at_from_position(Vector3(0, gy + 1.25, -0.4), Vector3(0, gy + 0.3, 3.2))
	elif view == "gate" or view == "zoo":
		_stage_view(cam, view)
	elif view == "char":   # portrait in front of the survivor
		var p := player.global_position
		cam.fov = 35.0
		cam.look_at_from_position(p + Vector3(0.6, 1.5, 4.2), p + Vector3(0, 1.0, 0))
	elif not views.has(view):
		cam.queue_free()
		return
	else:
		cam.fov = 60.0
		var v: Array = views[view]
		var from: Vector3 = v[0]
		var to: Vector3 = v[1]
		from.y += ground_y(from.x, from.z)
		to.y += ground_y(to.x, to.z)
		cam.look_at_from_position(from, to)
	cam.make_current()
	terrain.set_camera(cam)


## Screenshot stages: --view=gate (the south gate defended, zombies outside) and
## --view=zoo (the four kinds in a line on the road).
func _stage_view(cam: Camera3D, view: String) -> void:
	var kinds := ["walker", "runner", "breacher", "spitter"]
	var zscript: GDScript = load("res://scripts/zombie.gd")
	var root := Node3D.new(); root.name = "Staged"; add_child(root)
	if view == "gate":
		shelter.build_barricade(2); shelter.build_trap(2); shelter.build_turret(2)
		shelter.barricades[2].damage(120.0)
		for i in 7:
			var z: CharacterBody3D = zscript.new()
			z.target = player; z.kind = kinds[i % 3]
			root.add_child(z)
			var x := -9.0 + i * 3.0
			var zz := 26.0 + (i % 3) * 3.0
			z.global_position = Vector3(x, ground_y(x, zz) + 0.2, zz)
		var sp: CharacterBody3D = zscript.new()
		sp.target = player; sp.kind = "spitter"; root.add_child(sp)
		sp.global_position = Vector3(5.0, ground_y(5.0, 38.0) + 0.2, 38.0)
		cam.fov = 62.0
		cam.look_at_from_position(Vector3(-6, ground_y(-6, 7) + 9.0, 7), Vector3(1, ground_y(1, 27) + 0.5, 27))
	else:
		for i in 4:
			var z: CharacterBody3D = zscript.new()
			z.target = player; z.kind = kinds[i]
			root.add_child(z)
			var x := -4.5 + i * 3.0
			z.global_position = Vector3(x, ground_y(x, 26.0) + 0.2, 26.0)
			z.rotation.y = PI
		cam.fov = 50.0
		cam.look_at_from_position(Vector3(0, ground_y(0, 33) + 2.3, 33.5), Vector3(0, ground_y(0, 26) + 1.1, 26))
	director.active = false
	for z in root.get_children():
		z.set_physics_process(false)


func _build_hud() -> void:
	var layer := CanvasLayer.new(); add_child(layer)
	hud = Label.new()
	hud.position = Vector2(16, 12)
	hud.add_theme_font_size_override("font_size", 16)
	hud.add_theme_color_override("font_outline_color", Color.BLACK)
	hud.add_theme_constant_override("outline_size", 6)
	layer.add_child(hud)


func _process(delta: float) -> void:
	_t += delta
	if fire_light:
		var k := 0.85 + sin(_t * 13.0 + sin(_t * 7.0) * 2.0) * 0.1 + randf_range(-0.05, 0.05)
		fire_light.light_energy = 5.0 * k
		fire_flame.scale = Vector3(1, k * 1.1, 1)
	_update_lamps(delta)
	if shot_view == "char" and shot_cam:   # keep framing the survivor from the front
		var p := player.global_position
		var f: Vector3 = (player.get("model") as Node3D).global_basis.z.normalized()
		var r: Vector3 = f.cross(Vector3.UP)
		shot_cam.look_at_from_position(p + f * 3.6 + r * 0.9 + Vector3(0, 1.45, 0), p + Vector3(0, 1.0, 0))
	if hud and player:
		var p := player.global_position
		var z := zone_at(p.x, p.z)
		var zone_txt: String = ZONE_NAMES.get(z, "Sector 09 · Crossroads" if absf(p.x) < HALF and absf(p.z) < HALF else "Outskirts · Hills")
		hud.text = "%s\n%d fps   ·   Esc: pause and controls" % [zone_txt, Engine.get_frames_per_second()]
	_combat_tick(delta)


## Streetlights: one lamp always flickers; in a Blackout they die one after another over ~3 s
## (and come back the same way once it is over).
func _update_lamps(delta: float) -> void:
	var out_goal := 1.0 if director != null and director.blackout else 0.0
	var prev := _blackout_k
	_blackout_k = move_toward(_blackout_k, out_goal, delta / 3.0)
	if _lamp_order.is_empty():
		for i in street_lights.size():
			_lamp_order.append(i)
		_lamp_order.shuffle()
	var n := street_lights.size()
	for rank in n:
		var i: int = _lamp_order[rank]
		var edge := (rank + 1.0) / (n + 1.0) * 0.9 + 0.02   # the lamp dies when the blackout passes this mark
		var l := street_lights[i]
		var e := 3.0
		if i == 3 and night:
			e = 0.2 if sin(_t * 23.0) * sin(_t * 9.0 + 1.0) > 0.55 else 3.0
		if _blackout_k >= edge + 0.04:
			e = 0.0
		elif _blackout_k > edge - 0.04 and _blackout_k != 0.0:     # sputtering as it goes
			e = 3.0 if sin(_t * 41.0) > 0.0 else 0.3
		l.light_energy = e
		l.visible = night and e > 0.01
	if prev != _blackout_k and night and director.blackout:
		moon.light_energy = lerpf(0.45, 0.14, _blackout_k)
		world_env.environment.ambient_light_energy = lerpf(0.55, 0.28, _blackout_k)


func _unhandled_input(event: InputEvent) -> void:
	if director != null and (director.blackout or director.blood_moon):
		pass   # no day/night toggle while the wave's mood is on
	elif event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_T:
		night = not night
		_apply_time()
