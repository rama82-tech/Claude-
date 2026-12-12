extends Node3D
## A glob of acid lobbed by a spitter. It flies over walls in an arc to where the survivor stood
## when it was spat, then lies there as a puddle for a few seconds. The puddle burns the survivor
## (so: keep moving) and corrodes a barricade it lands on. During a blackout neither the glob nor
## the puddle glows: the flashlight is the only way to see them.

const PUDDLE_RADIUS := 2.3
const PUDDLE_TIME := 5.0
const TICK := 0.5
const TICK_DAMAGE := 7.0
const BARRICADE_TICK := 6.0

var from_pos := Vector3.ZERO
var to_pos := Vector3.ZERO
var target: Node3D
var glow := true
var flight := 1.0
var _t := 0.0
var _landed := false
var _blob: MeshInstance3D
var _marker: MeshInstance3D
var _puddle: MeshInstance3D
var _tick := 0.0
var _mat: StandardMaterial3D


func _ready() -> void:
	_mat = StandardMaterial3D.new()
	_mat.albedo_color = Color(0.32, 0.65, 0.12, 0.9)
	_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_mat.roughness = 0.2
	if glow:
		_mat.emission_enabled = true; _mat.emission = Color(0.4, 1.0, 0.1); _mat.emission_energy_multiplier = 1.6
	_blob = MeshInstance3D.new()
	var sm := SphereMesh.new(); sm.radius = 0.2; sm.height = 0.4
	_blob.mesh = sm; _blob.material_override = _mat
	_blob.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_blob)
	if glow:   # landing marker, only when the night is bright enough to see it
		_marker = _disc(PUDDLE_RADIUS, Color(0.5, 1.0, 0.2, 0.18))
		_marker.top_level = true
		add_child(_marker)
		_marker.global_position = to_pos + Vector3(0, 0.06, 0)
	global_position = from_pos


func _disc(r: float, col: Color) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var pm := PlaneMesh.new(); pm.size = Vector2(r * 2.0, r * 2.0)
	mi.mesh = pm
	var m := StandardMaterial3D.new()
	m.albedo_color = col; m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	if glow:
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


func _physics_process(delta: float) -> void:
	_t += delta
	if not _landed:
		var k := clampf(_t / flight, 0.0, 1.0)
		var h := clampf(from_pos.distance_to(to_pos) * 0.3, 2.0, 9.0)
		global_position = from_pos.lerp(to_pos, k) + Vector3.UP * (4.0 * h * k * (1.0 - k))
		if k >= 1.0:
			_land()
		return
	_tick += delta
	if _tick >= TICK:
		_tick = 0.0
		_burn()
	if _t > flight + PUDDLE_TIME:
		queue_free()
	elif _t > flight + PUDDLE_TIME - 1.0 and _puddle:
		(_puddle.material_override as StandardMaterial3D).albedo_color.a = clampf(flight + PUDDLE_TIME - _t, 0.0, 1.0) * 0.55


func _land() -> void:
	_landed = true
	_blob.visible = false
	if _marker:
		_marker.queue_free()
	global_position = to_pos
	_puddle = _disc(PUDDLE_RADIUS, Color(0.3, 0.6, 0.1, 0.55))
	_puddle.position.y = 0.05
	add_child(_puddle)
	var sfx := get_tree().current_scene.get_node_or_null("Sfx")
	if sfx:
		sfx.play_at("spit", to_pos, -3.0)
	_burn()


func _burn() -> void:
	if target and is_instance_valid(target) and not target.get("dead"):
		var d := target.global_position - global_position
		if Vector2(d.x, d.z).length() < PUDDLE_RADIUS and absf(d.y) < 1.6:
			target.call("take_damage", TICK_DAMAGE, global_position, false)
	for b in get_tree().get_nodes_in_group("barricades"):
		if b.edge_dist(global_position) < PUDDLE_RADIUS - 0.4:
			b.damage(BARRICADE_TICK)
