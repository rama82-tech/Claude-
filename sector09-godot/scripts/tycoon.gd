class_name Tycoon
extends Node3D
## Zombie Survival Tycoon layer for Sector 09. Instead of one supply-terminal menu, glowing Drop-Pads
## on the floor: stand on one with enough cash and it builds (passive machines, gate barricades,
## turrets, a bio-processor), then outer-district claim pads, then the helipad.
##
## Order: Scrap Press -> Field Kitchen -> gates -> Foundry -> Bio-Processor -> district claims -> Helipad.
## Kills pay cash bills (manual); machines pay automatically. A Breacher that wrecks a machine
## switches it off until the $25 repair pad is used. Balance is mirrored from prototypes/zombie-tycoon.

signal built(id: String)
signal escaped

const PAD := preload("res://scripts/tycoon_pad.gd")
const MACHINE := preload("res://scripts/tycoon_machine.gd")

const HOLD := 0.35
const REPAIR := 25
const PRESS_YIELD := 5
const REFINERY_YIELD := 50
const PRESS_EVERY := 3.0
const KITCHEN_EVERY := 15.0
const GATE_HEAL := 5.0
const BIO_BONUS := 15
const BIO_RADIUS := 34.0
const SOLAR_BOOST := 1.6
const WELLFED := 1.2
const TESLA_CD := 1.3
const TESLA_DMG := 25.0
const TESLA_RANGE := 12.0
const TESLA_CHAINS := 3
const HELI_COST := 5000
const ENDLESS_MULT := 2.0

const GATE_NAMES := ["NORTH", "EAST", "SOUTH", "WEST"]
const DEFS := {
	"press":   {"title": "SCRAP PRESS", "cost": 50, "pos": Vector2(-6, -6), "color": Color(1.0, 0.6, 0.15), "desc": "+$5 every 3 s, no bills to pick up"},
	"kitchen": {"title": "FIELD KITCHEN", "cost": 100, "pos": Vector2(6, -6), "color": Color(1.0, 0.45, 0.35), "desc": "a free can of food every 15 s"},
	"gate0":   {"title": "GATE  N", "cost": 75, "pos": Vector2(0, -12), "color": Color(0.35, 0.8, 1.0), "desc": "barricade that self-repairs between waves"},
	"gate1":   {"title": "GATE  E", "cost": 75, "pos": Vector2(12, 0), "color": Color(0.35, 0.8, 1.0), "desc": "barricade that self-repairs between waves"},
	"gate2":   {"title": "GATE  S", "cost": 75, "pos": Vector2(0, 12), "color": Color(0.35, 0.8, 1.0), "desc": "barricade that self-repairs between waves"},
	"gate3":   {"title": "GATE  W", "cost": 75, "pos": Vector2(-12, 0), "color": Color(0.35, 0.8, 1.0), "desc": "barricade that self-repairs between waves"},
	"foundry": {"title": "AMMO & TURRET FOUNDRY", "cost": 220, "pos": Vector2(-4, 5), "color": Color(1.0, 0.8, 0.2), "desc": "sentry turrets at every gate + free ammo in the HQ"},
	"bio":     {"title": "ZOMBIE BIO-PROCESSOR", "cost": 400, "pos": Vector2(5, 5), "color": Color(0.55, 1.0, 0.3), "desc": "kills near the HQ pay +$15 automatically"},
	"claimNW": {"title": "CLAIM: CONVENIENCE STORE", "cost": 500, "pos": Vector2(-30, -30), "color": Color(0.3, 1.0, 0.7), "desc": "greenhouse: no hunger, +20% speed"},
	"claimNE": {"title": "CLAIM: INDUSTRIAL YARD", "cost": 750, "pos": Vector2(30, -30), "color": Color(1.0, 0.85, 0.3), "desc": "refinery: press pays $50 + Tesla coils at the gates"},
	"claimSW": {"title": "CLAIM: OVERGROWN PARK", "cost": 1000, "pos": Vector2(-30, 30), "color": Color(0.7, 1.0, 0.3), "desc": "solar array: no blackouts, turrets fire faster"},
	"claimSE": {"title": "CLAIM: HIGHWAY BLOCKADE", "cost": 1500, "pos": Vector2(30, 30), "color": Color(1.0, 0.6, 0.3), "desc": "unlocks the escape helipad"},
	"heli":    {"title": "LAUNCH THE HELICOPTER", "cost": HELI_COST, "color": Color(1.0, 0.85, 0.2), "desc": "escape Sector 09, or stay on for Endless Prestige"},
}
## claim pad -> {machine kind, title, zone, hp, colour}
const DISTRICTS := {
	"claimNW": {"kind": "greenhouse", "title": "HYDROPONIC GREENHOUSE", "zone": "store", "hp": 250.0},
	"claimNE": {"kind": "refinery", "title": "REFINERY", "zone": "yard", "hp": 300.0},
	"claimSW": {"kind": "solar", "title": "SOLAR ARRAY", "zone": "park", "hp": 250.0},
	"claimSE": {"kind": "helipad", "title": "HELIPAD", "zone": "hwy", "hp": 9999.0},
}
const HQ_MACHINE_HP := {"press": 150.0, "kitchen": 150.0, "foundry": 200.0, "bio": 200.0}
const MACHINE_KIND := {"press": "press", "kitchen": "kitchen", "foundry": "foundry", "bio": "bio"}

var map: Node3D                    # sector09.gd
var player: CharacterBody3D
var director: Node
var shelter: Node3D
var hud: CanvasLayer               # combat_hud.gd

var owned := {}                    # id -> true
var machines := {}                 # machine id (press, greenhouse, ...) -> TycoonMachine
var pads := {}                     # pad id -> TycoonPad (the ones currently on the floor)
var cash_mult := 1.0               # Endless Prestige doubles income
var launched := false

var manual_total := 0
var auto_total := 0
var _auto_flag := false
var _last_cash := 0
var _auto_log: Array = []          # [time, amount] for the $/s readout
var _press_t := 0.0
var _kitchen_t := 0.0
var _kitchen_n := 0
var _coil_cd := [0.0, 0.0, 0.0, 0.0]
var _coils: Array = [null, null, null, null]
var _hold := {}                    # pad id -> seconds the survivor has stood on it
var _warned := ""
var _time := 0.0
var _sync_t := 0.0
var _layer: CanvasLayer
var _panel: PanelContainer
var _info: Label
var _rng := RandomNumberGenerator.new()


func _ready() -> void:
	name = "Tycoon"
	_rng.seed = 909
	_last_cash = player.cash
	player.cash_changed.connect(_on_cash_changed)
	if shelter:
		shelter.barricade_destroyed.connect(func(g: int) -> void:
			if hud: hud.toast("%s gate breached: step on the pad to rebuild" % GATE_NAMES[g]))
	_make_hud()
	_sync_pads()


# ------------------------------------------------------------------ queries
func working(id: String) -> bool:
	return machines.has(id) and is_instance_valid(machines[id]) and machines[id].standing()


func pad_cost(id: String) -> int:
	if id.begins_with("fixgate") or id.begins_with("fixm_"):
		return REPAIR
	return int(DEFS[id].cost)


func visible_pad_ids() -> Array:
	return pads.keys()


## Passive income over the last 30 seconds, in dollars per second.
func income_rate() -> float:
	var sum := 0.0
	for e in _auto_log:
		sum += float(e[1])
	return sum / minf(maxf(_time, 1.0), 30.0)


func manual_share() -> float:
	var t := manual_total + auto_total
	return 1.0 if t == 0 else float(manual_total) / float(t)


# ------------------------------------------------------------------ cash bookkeeping
func _on_cash_changed(c: int) -> void:
	var d := c - _last_cash
	_last_cash = c
	if d > 0:
		if _auto_flag:
			auto_total += d
			_auto_log.append([_time, d])
		else:
			manual_total += d


## Pay the survivor from a machine: no bill to pick up.
func auto_cash(n: int, at: Vector3) -> void:
	if player == null or player.dead:
		return
	_auto_flag = true
	player.add_cash(n)
	_auto_flag = false
	_float_text("+$%d" % n, at)


func _float_text(t: String, at: Vector3) -> void:
	var l := Label3D.new()
	l.text = t; l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	l.pixel_size = 0.012; l.font_size = 40; l.outline_size = 10
	l.modulate = Color(0.55, 1.0, 0.4); l.outline_modulate = Color(0, 0, 0, 0.9)
	l.no_depth_test = true
	add_child(l)
	l.global_position = at + Vector3(0, 2.6, 0)
	var tw := create_tween().set_parallel(true)
	tw.tween_property(l, "position:y", l.position.y + 1.6, 1.0)
	tw.tween_property(l, "modulate:a", 0.0, 1.0).set_delay(0.4)
	tw.chain().tween_callback(l.queue_free)


## Called by sector09.on_zombie_killed: true when the Bio-Processor swallowed the kill's bounty.
func bio_collects(z: Node3D, value: int) -> bool:
	if not working("bio"):
		return false
	if Vector2(z.global_position.x, z.global_position.z).length() > BIO_RADIUS:
		return false
	auto_cash(value + int(round(BIO_BONUS * cash_mult)), z.global_position)
	return true


# ------------------------------------------------------------------ pads
func _pad_wanted(id: String) -> bool:
	if id.begins_with("fixgate"):
		var g := int(id.substr(7))
		return owned.get("gate%d" % g, false) and shelter != null and not shelter.has_barricade(g)
	if id.begins_with("fixm_"):
		var mid := id.substr(5)
		return machines.has(mid) and is_instance_valid(machines[mid]) and not machines[mid].standing()
	match id:
		"press": return not owned.get(id, false)
		"kitchen": return not owned.get(id, false) and owned.get("press", false)
		"gate0", "gate1", "gate2", "gate3": return not owned.get(id, false) and owned.get("kitchen", false)
		"foundry": return not owned.get(id, false) and _any_gate()
		"bio": return not owned.get(id, false) and owned.get("foundry", false)
		"claimNW", "claimNE", "claimSW", "claimSE": return not owned.get(id, false) and owned.get("bio", false)
		"heli": return owned.get("claimSE", false) and not launched
	return false


func _any_gate() -> bool:
	for i in 4:
		if owned.get("gate%d" % i, false):
			return true
	return false


func _pad_pos(id: String) -> Vector3:
	var p: Vector2
	if id.begins_with("fixgate"):
		p = DEFS["gate" + id.substr(7)].pos
	elif id.begins_with("fixm_"):
		var m: Node3D = machines[id.substr(5)]
		var q := m.global_position + Vector3(0, 0, float(m.get("radius")) + 2.6)
		return Vector3(q.x, map.ground_y(q.x, q.z), q.z)
	elif id == "heli":
		var h: Node3D = machines["helipad"]
		var q2 := h.global_position + Vector3(0, 0, 8.5)
		return Vector3(q2.x, map.ground_y(q2.x, q2.z), q2.z)
	else:
		p = DEFS[id].pos
	if id.begins_with("claim"):
		p = _clear_near(p, 2.0)
	return Vector3(p.x, map.ground_y(p.x, p.y), p.y)


func _sync_pads() -> void:
	var ids: Array = DEFS.keys()
	for i in 4:
		ids.append("fixgate%d" % i)
	for mid in machines.keys():
		ids.append("fixm_" + mid)
	for id in ids:
		var want := _pad_wanted(id)
		var have := pads.has(id)
		if want and not have:
			_make_pad(id)
		elif have and not want:
			pads[id].queue_free()
			pads.erase(id)
			_hold.erase(id)


func _make_pad(id: String) -> void:
	var pad: Node3D = PAD.new()
	var d: Dictionary = DEFS["gate" + id.substr(7)] if id.begins_with("fixgate") else (DEFS[id] if DEFS.has(id) else DEFS["press"])
	pad.id = id
	pad.title = d.title
	pad.color = d.color
	pad.desc = d.desc
	if id.begins_with("fixgate"):
		pad.title = "REBUILD GATE " + GATE_NAMES[int(id.substr(7))][0]
		pad.desc = "put the barricade back up"
	elif id.begins_with("fixm_"):
		var m: Node3D = machines[id.substr(5)]
		pad.title = "REPAIR " + String(m.get("title"))
		pad.desc = "the machine is wrecked and paying nothing"
		pad.color = Color(1.0, 0.35, 0.3)
	pad.cost = pad_cost(id)
	add_child(pad)
	pad.global_position = _pad_pos(id)
	pads[id] = pad


func try_buy(id: String) -> bool:
	## Buy a pad right now (the floor-stepping path and the tests both come here).
	if not pads.has(id) or player == null or player.dead:
		return false
	var cost := pad_cost(id)
	if player.cash < cost:
		return false
	player.spend(cost)
	_apply(id)
	_sync_pads()
	return true


## Screenshots and demos (--build=press,kitchen,gate0,...): buy pads in order, topping up the cash.
func debug_build(ids: PackedStringArray) -> void:
	for id in ids:
		if pads.has(id):
			var short: int = pad_cost(id) - int(player.cash)
			if short > 0:
				player.add_cash(short)
			try_buy(id)
	_last_cash = player.cash
	manual_total = 0; auto_total = 0; _auto_log.clear()


# ------------------------------------------------------------------ effects of buying
func _apply(id: String) -> void:
	if id.begins_with("fixgate"):
		shelter.build_barricade(int(id.substr(7)))
		_toast("Gate rebuilt")
		return
	if id.begins_with("fixm_"):
		var mid := id.substr(5)
		if machines.has(mid):
			machines[mid].repair()
		_toast("Repaired")
		return
	owned[id] = true
	var d: Dictionary = DEFS[id]
	if id in MACHINE_KIND:
		_spawn_machine(MACHINE_KIND[id], d.title, _pad_pos(id), HQ_MACHINE_HP[id], d.color)
		_toast("%s built: %s" % [d.title, d.desc])
		if id == "foundry":
			for g in 4:
				shelter.build_turret(g)
		if id == "kitchen":
			_kitchen_t = 0.0
	elif id.begins_with("gate"):
		shelter.build_barricade(int(id.substr(4)))
		_toast("%s barricade up" % d.title)
	elif DISTRICTS.has(id):
		var dd: Dictionary = DISTRICTS[id]
		var spot := _district_spot(dd.zone, 3.0 if dd.kind == "helipad" else 4.5)
		var m := _spawn_machine(dd.kind, dd.title, spot, dd.hp, d.color, dd.kind != "helipad")
		if dd.kind == "refinery":
			_build_coils()
		if hud:
			hud.toast("%s claimed: %s" % [dd.title, d.desc])
	elif id == "heli":
		_launch()
	built.emit(id)


func _spawn_machine(kind: String, title: String, at: Vector3, hp: float, col: Color, targetable := true) -> Node3D:
	var m: Node3D = MACHINE.new()
	m.kind = kind; m.title = title; m.max_hp = hp; m.color = col; m.targetable = targetable
	add_child(m)
	m.global_position = at
	m.wrecked.connect(_on_wrecked)
	machines[kind] = m
	return m


func _on_wrecked(m: Node3D) -> void:
	_toast("%s wrecked! Step on its repair pad ($%d)" % [m.get("title"), REPAIR])
	_sync_pads()


func _toast(t: String) -> void:
	if hud:
		hud.toast(t)


## A free spot of `rad` metres inside a zone rect, away from props.
func _district_spot(zone: String, rad: float) -> Vector3:
	var r: Rect2 = map.zones[zone]
	var space := get_world_3d().direct_space_state
	var shape := SphereShape3D.new(); shape.radius = rad
	var q := PhysicsShapeQueryParameters3D.new()
	q.shape = shape; q.collision_mask = 1
	var p := Vector3.ZERO
	for i in 80:
		p = Vector3(_rng.randf_range(r.position.x + 6.0, r.end.x - 6.0), 0, _rng.randf_range(r.position.y + 6.0, r.end.y - 6.0))
		q.transform = Transform3D(Basis.IDENTITY, Vector3(p.x, map.ground_y(p.x, p.z) + rad + 0.6, p.z))
		if space.intersect_shape(q, 1).is_empty():
			break
	p.y = map.ground_y(p.x, p.z)
	return p


## A nearby point (spiralling out) with no prop in the way.
func _clear_near(p: Vector2, rad: float) -> Vector2:
	var space := get_world_3d().direct_space_state
	var shape := SphereShape3D.new(); shape.radius = rad
	var q := PhysicsShapeQueryParameters3D.new()
	q.shape = shape; q.collision_mask = 1
	for i in 40:
		var a := float(i) * 2.4
		var c := p + Vector2(cos(a), sin(a)) * (float(i) * 0.5)
		q.transform = Transform3D(Basis.IDENTITY, Vector3(c.x, map.ground_y(c.x, c.y) + rad + 0.6, c.y))
		if space.intersect_shape(q, 1).is_empty():
			return c
	return p


func _build_coils() -> void:
	var metal := StandardMaterial3D.new(); metal.albedo_color = Color(0.3, 0.32, 0.36); metal.metallic = 0.8; metal.roughness = 0.4
	var glow := StandardMaterial3D.new(); glow.albedo_color = Color(0.5, 0.9, 1.0)
	glow.emission_enabled = true; glow.emission = Color(0.4, 0.85, 1.0); glow.emission_energy_multiplier = 1.8
	for g in 4:
		var o: Vector3 = shelter.GATES[g].outward
		var side := Vector3(-o.z, 0, o.x)
		var p: Vector3 = o * (float(shelter.WALL) + 5.0) + side * 5.0
		var c := Node3D.new()
		add_child(c)
		c.global_position = Vector3(p.x, map.ground_y(p.x, p.z), p.z)
		var base := MeshInstance3D.new(); var bm := CylinderMesh.new(); bm.top_radius = 0.35; bm.bottom_radius = 0.6; bm.height = 3.2
		base.mesh = bm; base.material_override = metal; base.position.y = 1.6; c.add_child(base)
		var tip := MeshInstance3D.new(); var sm := SphereMesh.new(); sm.radius = 0.55; sm.height = 1.1
		tip.mesh = sm; tip.material_override = glow; tip.position.y = 3.5; c.add_child(tip)
		_coils[g] = c


func _launch() -> void:
	launched = true
	escaped.emit()
	if director:
		director.active = false
	if hud and hud.has_method("escape"):
		hud.escape(func() -> void:
			cash_mult = ENDLESS_MULT
			if director:
				director.continue_endless()
			_toast("ENDLESS PRESTIGE: all income x2"))


# ------------------------------------------------------------------ per-frame
func _process(delta: float) -> void:
	_time += delta
	while _auto_log.size() > 0 and _time - float(_auto_log[0][0]) > 30.0:
		_auto_log.pop_front()
	if player == null or director == null:
		return
	_sync_t -= delta
	if _sync_t <= 0.0:
		_sync_t = 0.4
		_sync_pads()
	_machines_tick(delta)
	_pads_tick(delta)
	_update_hud()


func _machines_tick(delta: float) -> void:
	if working("press"):
		_press_t += delta
		if _press_t >= PRESS_EVERY:
			_press_t = 0.0
			var y := REFINERY_YIELD if working("refinery") else PRESS_YIELD
			auto_cash(int(round(y * cash_mult)), machines["press"].global_position)
	if working("kitchen"):
		_kitchen_t += delta
		if _kitchen_t >= KITCHEN_EVERY:
			_kitchen_t = 0.0
			_kitchen_n += 1
			var id := "ration" if _kitchen_n % 4 == 0 else "beans"
			if int(player.food.get(id, 0)) < 5:
				player.food[id] = int(player.food[id]) + 1
				_toast("Field Kitchen: + %s" % Items.display_name(id))
	if owned.get("gate0", false) or _any_gate():
		if director.intermission():
			for b in get_tree().get_nodes_in_group("barricades"):
				b.heal(GATE_HEAL * delta)
	if working("foundry") and shelter.in_safe_zone(player.global_position):
		player.reserves.pistol = mini(int(player.reserves.pistol) + int(ceil(20.0 * delta)), player.PISTOL_CAP)
		if "shotgun" in player.owned:
			player.reserves.shotgun = mini(int(player.reserves.shotgun) + int(ceil(8.0 * delta)), player.SHELL_CAP)
	if working("greenhouse"):
		player.hunger = 100.0
		player.hunger_rate = 0.0
		player.speed_mult = WELLFED
	else:
		player.speed_mult = 1.0
	director.blackout_blocked = working("solar")
	var boost := SOLAR_BOOST if working("solar") else 1.0
	for t in shelter.turrets:
		if t != null and is_instance_valid(t):
			t.rate_mult = boost
	if machines.has("refinery"):
		_tesla_tick(delta)


func _tesla_tick(delta: float) -> void:
	var on := working("refinery")
	for g in 4:
		var c: Node3D = _coils[g]
		if c == null:
			continue
		c.visible = shelter.has_barricade(g) or on
		_coil_cd[g] -= delta
		if not on or _coil_cd[g] > 0.0 or not shelter.has_barricade(g):
			continue
		var from := c.global_position + Vector3(0, 3.5, 0)
		var near: Array = []
		for z in get_tree().get_nodes_in_group("zombies"):
			var n := z as Node3D
			if n.get("dead"):
				continue
			var d := Vector2(n.global_position.x - from.x, n.global_position.z - from.z).length()
			if d < TESLA_RANGE:
				near.append([d, n])
		if near.is_empty():
			continue
		near.sort_custom(func(a, b) -> bool: return a[0] < b[0])
		_coil_cd[g] = TESLA_CD
		var pt := from
		for i in mini(near.size(), TESLA_CHAINS):
			var n: Node3D = near[i][1]
			var hit := n.global_position + Vector3(0, 1.1, 0)
			_bolt(pt, hit)
			n.take_damage(TESLA_DMG, from, false)
			pt = hit


func _bolt(a: Vector3, b: Vector3) -> void:
	var im := ImmediateMesh.new()
	im.surface_begin(Mesh.PRIMITIVE_LINE_STRIP)
	var steps := 6
	for i in steps + 1:
		var p := a.lerp(b, float(i) / steps)
		if i > 0 and i < steps:
			p += Vector3(randf_range(-0.35, 0.35), randf_range(-0.35, 0.35), randf_range(-0.35, 0.35))
		im.surface_add_vertex(p)
	im.surface_end()
	var mi := MeshInstance3D.new()
	mi.mesh = im
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; m.albedo_color = Color(0.6, 0.95, 1.0)
	mi.material_override = m
	mi.top_level = true
	add_child(mi)
	get_tree().create_timer(0.12).timeout.connect(mi.queue_free)


func _pads_tick(delta: float) -> void:
	var pp := player.global_position
	var standing := ""
	for id in pads.keys():
		var pad: Node3D = pads[id]
		var near: bool = Vector2(pp.x - pad.global_position.x, pp.z - pad.global_position.z).length() < PAD.RADIUS and not player.ui_open and not player.dead
		var afford: bool = player.cash >= pad.cost
		if near:
			standing = id
			if afford:
				_hold[id] = float(_hold.get(id, 0.0)) + delta
				if float(_hold[id]) >= HOLD:
					_hold[id] = 0.0
					try_buy(id)
					break
			else:
				_hold[id] = 0.0
				if _warned != id:
					_warned = id
					_toast("Need $%d more for %s" % [pad.cost - player.cash, pad.title])
		else:
			_hold[id] = 0.0
		pad.set_state(afford, float(_hold.get(id, 0.0)) / HOLD)
	if standing == "":
		_warned = ""


## The prompt line: what the pad under (or near) the survivor does.
func prompt(base: String) -> String:
	var pp := player.global_position
	var best := ""
	var best_d := 6.0
	for id in pads.keys():
		var pad: Node3D = pads[id]
		var d := Vector2(pp.x - pad.global_position.x, pp.z - pad.global_position.z).length()
		if d < best_d:
			best = id; best_d = d
	if best == "":
		return base
	var pad: Node3D = pads[best]
	var line: String = "%s  $%d  -  %s" % [pad.title, pad.cost, pad.desc]
	if player.cash < pad.cost and best_d < PAD.RADIUS:
		line += "   (need $%d more)" % (pad.cost - player.cash)
	elif best_d < PAD.RADIUS:
		line += "   (hold still...)"
	return line


# ------------------------------------------------------------------ HUD
func _make_hud() -> void:
	_layer = CanvasLayer.new(); _layer.layer = 9
	add_child(_layer)
	_panel = PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.04, 0.05, 0.06, 0.62); sb.set_corner_radius_all(6)
	sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 6; sb.content_margin_bottom = 6
	_panel.add_theme_stylebox_override("panel", sb)
	_panel.set_anchors_preset(Control.PRESET_CENTER_LEFT)
	_panel.position = Vector2(14, -70)
	_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_info = Label.new()
	_info.add_theme_font_size_override("font_size", 14)
	_info.add_theme_color_override("font_color", Color(0.85, 0.95, 0.8))
	_info.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_panel.add_child(_info)
	_layer.add_child(_panel)


func _next_goal() -> String:
	var order := ["press", "kitchen", "gate0", "foundry", "bio", "claimNW", "claimNE", "claimSW", "claimSE", "heli"]
	if not _any_gate() and owned.get("kitchen", false):
		return "Next: any gate pad  ($75)"
	for id in order:
		if pads.has(id):
			return "Next: %s  ($%d)" % [DEFS[id].title.capitalize(), pad_cost(id)]
	for id in ["gate1", "gate2", "gate3"]:
		if pads.has(id):
			return "Next: more gates  ($75)"
	return "Everything is built"


func _update_hud() -> void:
	var total := DEFS.size() - 1          # everything but the helicopter launch
	var done := 0
	for id in owned.keys():
		if id != "heli":
			done += 1
	var share := int(round(manual_share() * 100.0))
	_info.text = "TYCOON   built %d / %d\npassive  $%.1f / s\nmanual %d%%  ·  auto %d%%\n%s" % [done, total, income_rate(), share, 100 - share, _next_goal()]
	_panel.visible = not (hud != null and not hud.visible)
