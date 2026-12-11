class_name TycoonMachine
extends Node3D
## A passive money machine built from a floor pad. Code-built greybox models (no art needed). The
## infected can smash it: at 0 HP it goes offline until the survivor pays for a repair pad.

signal wrecked(machine: Node3D)

var kind := "press"
var title := "MACHINE"
var max_hp := 150.0
var hp := 150.0
var radius := 1.6                 # footprint, for zombie reach and spot-finding
var targetable := true            # zombies may attack it (the helipad is a landmark, not a target)
var color := Color(0.9, 0.6, 0.2)

var _label: Label3D
var _glow: Array[StandardMaterial3D] = []
var _smoke: CPUParticles3D
var _t := 0.0


func _ready() -> void:
	if targetable:
		add_to_group("tycoon_machines")
	hp = max_hp
	match kind:
		"press": _build_press()
		"kitchen": _build_kitchen()
		"foundry": _build_foundry()
		"bio": _build_bio()
		"greenhouse": _build_greenhouse()
		"refinery": _build_refinery()
		"solar": _build_solar()
		"helipad": _build_helipad()
	_label = Label3D.new()
	_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_label.pixel_size = 0.012; _label.font_size = 36; _label.outline_size = 12
	_label.outline_modulate = Color(0, 0, 0, 0.9)
	_label.no_depth_test = true
	_label.position.y = 4.3 if kind != "helipad" else 3.0
	add_child(_label)
	_smoke = CPUParticles3D.new()
	_smoke.amount = 14; _smoke.lifetime = 2.0; _smoke.emitting = false
	_smoke.direction = Vector3.UP; _smoke.spread = 18.0
	_smoke.initial_velocity_min = 1.0; _smoke.initial_velocity_max = 2.0
	_smoke.gravity = Vector3(0, 0.6, 0)
	var sm := SphereMesh.new(); sm.radius = 0.35; sm.height = 0.7
	_smoke.mesh = sm
	var smat := StandardMaterial3D.new(); smat.albedo_color = Color(0.12, 0.12, 0.12, 0.7)
	smat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	smat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_smoke.material_override = smat
	_smoke.position.y = 1.4
	add_child(_smoke)
	_set_label()
	if radius > 0.0 and kind != "helipad":   # a solid footprint the survivor walks around
		var body := StaticBody3D.new(); body.collision_layer = 1; body.collision_mask = 0
		var cs := CollisionShape3D.new(); var shp := CylinderShape3D.new()
		shp.radius = radius * 0.85; shp.height = 2.4
		cs.shape = shp; cs.position.y = 1.2
		body.add_child(cs); add_child(body)


func standing() -> bool:
	return hp > 0.0


func damage(amount: float) -> void:
	if hp <= 0.0:
		return
	hp = maxf(hp - amount, 0.0)
	if hp <= 0.0:
		_set_label()
		_smoke.emitting = true
		for m in _glow:
			m.emission_energy_multiplier = 0.0
		wrecked.emit(self)


func repair() -> void:
	hp = max_hp
	_smoke.emitting = false
	_set_label()


func _set_label() -> void:
	if _label == null:
		return
	if hp <= 0.0:
		_label.text = "%s\nOFFLINE" % title
		_label.modulate = Color(1.0, 0.35, 0.3)
	else:
		_label.text = title
		_label.modulate = Color(0.95, 0.95, 0.85)


func _process(delta: float) -> void:
	_t += delta
	if hp > 0.0:
		var pulse := 0.8 + 0.4 * sin(_t * 3.0)
		for m in _glow:
			m.emission_energy_multiplier = pulse


# ------------------------------------------------------------------ models
func _mat(c: Color, metal := 0.4, rough := 0.55) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c; m.metallic = metal; m.roughness = rough
	return m


func _glow_mat(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c; m.emission_enabled = true; m.emission = c
	_glow.append(m)
	return m


func _box(size: Vector3, pos: Vector3, m: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new(); bm.size = size
	mi.mesh = bm; mi.material_override = m; mi.position = pos
	add_child(mi)
	return mi


func _cyl(r: float, h: float, pos: Vector3, m: Material, r2 := -1.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new(); cm.top_radius = r if r2 < 0.0 else r2; cm.bottom_radius = r; cm.height = h
	cm.radial_segments = 20
	mi.mesh = cm; mi.material_override = m; mi.position = pos
	add_child(mi)
	return mi


func _metal() -> Material:
	var g: Material = PHMat.look("gunmetal")
	return g if g != null else _mat(Color(0.25, 0.26, 0.3), 0.7, 0.45)


func _build_press() -> void:
	_box(Vector3(2.4, 0.5, 2.0), Vector3(0, 0.25, 0), _metal())
	_box(Vector3(0.35, 2.2, 0.35), Vector3(-0.9, 1.4, -0.7), _metal())
	_box(Vector3(0.35, 2.2, 0.35), Vector3(0.9, 1.4, -0.7), _metal())
	_box(Vector3(2.2, 0.5, 0.6), Vector3(0, 2.5, -0.7), _metal())
	_cyl(0.28, 1.2, Vector3(0, 1.7, -0.7), _mat(Color(0.7, 0.7, 0.72), 0.9, 0.3))
	_box(Vector3(1.3, 0.3, 1.1), Vector3(0, 0.65, 0.1), _glow_mat(color))
	radius = 1.5


func _build_kitchen() -> void:
	_box(Vector3(2.6, 1.3, 1.8), Vector3(0, 0.65, 0), _mat(Color(0.62, 0.2, 0.15), 0.3, 0.6))
	_box(Vector3(2.8, 0.15, 2.0), Vector3(0, 1.35, 0), _metal())
	_cyl(0.28, 1.6, Vector3(0.8, 2.1, -0.4), _metal())
	_box(Vector3(0.9, 0.5, 0.06), Vector3(-0.5, 0.8, 0.93), _glow_mat(Color(1.0, 0.7, 0.3)))
	for x in [-0.8, 0.0, 0.8]:
		_cyl(0.22, 0.4, Vector3(x, 1.62, 0.5), _mat(Color(0.8, 0.8, 0.82), 0.8, 0.3))
	radius = 1.6


func _build_foundry() -> void:
	_box(Vector3(3.2, 1.0, 2.2), Vector3(0, 0.5, 0), _metal())
	_box(Vector3(2.2, 0.8, 1.4), Vector3(0, 1.4, 0), _mat(Color(0.35, 0.3, 0.2), 0.6, 0.5))
	for x in [-0.9, 0.0, 0.9]:
		_cyl(0.16, 1.8, Vector3(x, 2.0, 0.2), _mat(Color(0.75, 0.55, 0.2), 0.9, 0.3))
	_box(Vector3(0.7, 0.35, 0.06), Vector3(0, 0.55, 1.12), _glow_mat(color))
	radius = 2.0


func _build_bio() -> void:
	_cyl(1.2, 2.6, Vector3(0, 1.3, 0), _mat(Color(0.2, 0.3, 0.2), 0.5, 0.4))
	var core := MeshInstance3D.new()
	var sm := SphereMesh.new(); sm.radius = 0.8; sm.height = 1.6
	core.mesh = sm; core.material_override = _glow_mat(Color(0.5, 1.0, 0.3)); core.position.y = 3.2
	add_child(core)
	_cyl(1.45, 0.25, Vector3(0, 0.12, 0), _metal())
	radius = 1.6


func _build_greenhouse() -> void:
	var glass := StandardMaterial3D.new()
	glass.albedo_color = Color(0.55, 1.0, 0.7, 0.28); glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass.roughness = 0.1; glass.metallic = 0.2
	_box(Vector3(6.0, 2.6, 4.0), Vector3(0, 1.3, 0), glass)
	var frame := _metal()
	for x in [-3.0, 0.0, 3.0]:
		for z in [-2.0, 2.0]:
			_box(Vector3(0.18, 2.7, 0.18), Vector3(x, 1.35, z), frame)
	_box(Vector3(6.2, 0.15, 4.2), Vector3(0, 2.65, 0), frame)
	for i in 6:
		_cyl(0.4, 0.5, Vector3(-2.4 + 0.96 * i, 0.3, -1.0 + 2.0 * float(i % 2)), _glow_mat(Color(0.35, 0.9, 0.35)))
	radius = 3.2


func _build_refinery() -> void:
	_cyl(1.4, 3.2, Vector3(-1.8, 1.6, 0), _mat(Color(0.5, 0.4, 0.15), 0.6, 0.5))
	_cyl(1.1, 2.6, Vector3(1.6, 1.3, 1.0), _mat(Color(0.5, 0.4, 0.15), 0.6, 0.5))
	_cyl(0.3, 5.0, Vector3(0.2, 2.5, -1.4), _metal())
	_box(Vector3(5.5, 0.3, 0.3), Vector3(0, 2.7, 1.9), _metal())
	var flame := MeshInstance3D.new()
	var sm := SphereMesh.new(); sm.radius = 0.35; sm.height = 0.7
	flame.mesh = sm; flame.material_override = _glow_mat(Color(1.0, 0.55, 0.15)); flame.position = Vector3(0.2, 5.2, -1.4)
	add_child(flame)
	radius = 3.4


func _build_solar() -> void:
	var panel := _mat(Color(0.1, 0.18, 0.4), 0.8, 0.2)
	for i in 3:
		var p := _box(Vector3(3.0, 0.1, 1.8), Vector3(-3.4 + 3.4 * i, 1.3, 0), panel)
		p.rotation.x = deg_to_rad(-28)
		_box(Vector3(0.14, 1.2, 0.14), Vector3(-3.4 + 3.4 * i, 0.6, 0.5), _metal())
	_box(Vector3(1.0, 0.8, 0.8), Vector3(0, 0.4, -2.0), _glow_mat(Color(0.4, 0.8, 1.0)))
	radius = 4.6


func _build_helipad() -> void:
	_cyl(4.8, 0.2, Vector3(0, 0.1, 0), _mat(Color(0.3, 0.3, 0.32), 0.1, 0.8))
	_cyl(4.1, 0.24, Vector3(0, 0.1, 0), _glow_mat(Color(1.0, 0.75, 0.2)))
	_cyl(3.6, 0.28, Vector3(0, 0.1, 0), _mat(Color(0.22, 0.22, 0.24), 0.1, 0.8))
	var h := Label3D.new(); h.text = "H"; h.font_size = 220; h.pixel_size = 0.014
	h.rotation_degrees = Vector3(-90, 0, 0); h.position.y = 0.3; h.modulate = Color(1.0, 0.85, 0.3)
	add_child(h)
	radius = 4.8
