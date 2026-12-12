extends Node3D
## An automatic sentry on a short tower just inside a gate. It shoots the nearest infected it can
## see within RANGE. Spitters stop outside this range, which is why they have to be hunted down.

const RANGE := 20.0
const DAMAGE := 9.0
const FIRE_DELAY := 0.3
const TOWER := 3.0

var gate := 0
var rate_mult := 1.0              # the solar array speeds sentries up
var _head: Node3D
var _barrel_tip: Node3D
var _cd := 0.0
var _shots := 0
var _flash: MeshInstance3D
var _flash_t := 0.0


func _ready() -> void:
	var metal: Material = PHMat.look("gunmetal")
	if metal == null:
		metal = StandardMaterial3D.new(); (metal as StandardMaterial3D).albedo_color = Color(0.2, 0.2, 0.22)
	var wood: Material = PHMat.look("plank")
	for p in [Vector2(-0.45, -0.45), Vector2(0.45, -0.45), Vector2(-0.45, 0.45), Vector2(0.45, 0.45)]:
		var leg := MeshInstance3D.new()
		var lm := BoxMesh.new(); lm.size = Vector3(0.14, TOWER, 0.14)
		leg.mesh = lm; leg.material_override = wood if wood else metal
		leg.position = Vector3(p.x, TOWER * 0.5, p.y)
		add_child(leg)
	var deck := MeshInstance3D.new()
	var dm := BoxMesh.new(); dm.size = Vector3(1.3, 0.12, 1.3)
	deck.mesh = dm; deck.material_override = wood if wood else metal; deck.position.y = TOWER
	add_child(deck)
	_head = Node3D.new(); _head.position.y = TOWER + 0.45
	add_child(_head)
	var body := MeshInstance3D.new()
	var bm := BoxMesh.new(); bm.size = Vector3(0.5, 0.36, 0.6)
	body.mesh = bm; body.material_override = metal
	_head.add_child(body)
	for x in [-0.12, 0.12]:
		var bar := MeshInstance3D.new()
		var cm := CylinderMesh.new(); cm.top_radius = 0.035; cm.bottom_radius = 0.035; cm.height = 0.9; cm.radial_segments = 8
		bar.mesh = cm; bar.material_override = metal
		bar.rotation.x = PI * 0.5; bar.position = Vector3(x, 0.02, 0.6)
		_head.add_child(bar)
	_barrel_tip = Node3D.new(); _barrel_tip.position = Vector3(0, 0.02, 1.08)
	_head.add_child(_barrel_tip)
	var lamp := MeshInstance3D.new()
	var sm := SphereMesh.new(); sm.radius = 0.05; sm.height = 0.1
	lamp.mesh = sm
	var lm2 := StandardMaterial3D.new(); lm2.albedo_color = Color(1, 0.2, 0.15); lm2.emission_enabled = true; lm2.emission = Color(1, 0.2, 0.15); lm2.emission_energy_multiplier = 2.0
	lamp.material_override = lm2; lamp.position = Vector3(0, 0.25, -0.2)
	_head.add_child(lamp)
	_flash = MeshInstance3D.new()
	var fm := SphereMesh.new(); fm.radius = 0.13; fm.height = 0.26
	_flash.mesh = fm
	var fmat := StandardMaterial3D.new(); fmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; fmat.albedo_color = Color(1, 0.85, 0.5)
	_flash.material_override = fmat
	_flash.visible = false
	_barrel_tip.add_child(_flash)


func _physics_process(delta: float) -> void:
	_cd -= delta
	if _flash_t > 0.0:
		_flash_t -= delta
		_flash.visible = _flash_t > 0.0
	var best: Node3D = null
	var best_d := RANGE
	var from := _head.global_position
	for z in get_tree().get_nodes_in_group("zombies"):
		var n := z as Node3D
		if n.get("dead"):
			continue
		var d := from.distance_to(n.global_position)
		if d < best_d and _sees(from, n):
			best = n; best_d = d
	if best == null:
		return
	var aim := best.global_position + Vector3(0, 1.1, 0)
	var dir := aim - from
	_head.global_rotation.y = lerp_angle(_head.global_rotation.y, atan2(dir.x, dir.z), 1.0 - exp(-14.0 * delta))
	if _cd > 0.0:
		return
	_cd = FIRE_DELAY / rate_mult
	_shots += 1
	var head_h: float = float(best.get("head_height"))
	var hit_head := randf() < 0.18
	best.take_damage(DAMAGE, from, hit_head)
	_tracer(_barrel_tip.global_position, best.global_position + Vector3(0, head_h if hit_head else 1.1, 0))
	_flash.visible = true; _flash_t = 0.05
	var sfx := get_tree().current_scene.get_node_or_null("Sfx")
	if sfx and _shots % 2 == 0:
		sfx.play_at("shot", from, -7.0)


func _sees(from: Vector3, n: Node3D) -> bool:
	var q := PhysicsRayQueryParameters3D.create(from, n.global_position + Vector3(0, 1.1, 0), 1)
	return get_world_3d().direct_space_state.intersect_ray(q).is_empty()


func _tracer(a: Vector3, b: Vector3) -> void:
	var len := a.distance_to(b)
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new(); bm.size = Vector3(0.025, 0.025, len)
	mi.mesh = bm
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = Color(1.0, 0.8, 0.4); m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	get_tree().current_scene.add_child(mi)
	mi.look_at_from_position((a + b) * 0.5, b, Vector3.UP)
	var tw := mi.create_tween()
	tw.tween_property(m, "albedo_color:a", 0.0, 0.09)
	tw.tween_callback(mi.queue_free)
