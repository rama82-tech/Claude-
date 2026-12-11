extends Node3D
## Cash dropped by a dead zombie. Walk over it to pick it up. It blinks from 7 s and vanishes at
## 10 s, so grabbing the ones out in the danger zone is a real decision.

const LIFE := 10.0
const BLINK_AT := 7.0
const REACH := 1.25

var value := 10
var player: Node3D
var _t := 0.0
var _model: Node3D
var _label: Label3D


func _ready() -> void:
	add_to_group("cash")
	_model = Node3D.new()
	add_child(_model)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.25, 0.62, 0.3); mat.roughness = 0.7
	mat.emission_enabled = true; mat.emission = Color(0.2, 0.9, 0.35); mat.emission_energy_multiplier = 0.45
	var bills := clampi(int(ceil(value / 25.0)), 1, 4)
	for i in bills:
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new(); bm.size = Vector3(0.2, 0.012, 0.1)
		mi.mesh = bm; mi.material_override = mat
		mi.position.y = 0.012 * i
		mi.rotation.y = randf_range(-0.4, 0.4)
		_model.add_child(mi)
	_label = Label3D.new()
	_label.text = "$%d" % value
	_label.font_size = 56; _label.pixel_size = 0.0045
	_label.modulate = Color(0.55, 1.0, 0.6); _label.outline_size = 10
	_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_label.no_depth_test = true
	_label.position.y = 0.5
	add_child(_label)
	var ring := MeshInstance3D.new()
	var pm := PlaneMesh.new(); pm.size = Vector2(0.9, 0.9)
	ring.mesh = pm
	var rm := StandardMaterial3D.new()
	rm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; rm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	rm.albedo_color = Color(0.3, 1.0, 0.45, 0.22)
	ring.material_override = rm; ring.position.y = 0.03
	ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(ring)


## Seconds left before it vanishes.
func time_left() -> float:
	return LIFE - _t


func _process(delta: float) -> void:
	_t += delta
	_model.position.y = 0.3 + sin(_t * 3.0) * 0.06
	_model.rotation.y += delta * 2.0
	if _t >= LIFE:
		queue_free()
		return
	visible = _t < BLINK_AT or int(_t * 8.0) % 2 == 0
	if player == null or not is_instance_valid(player) or player.get("dead"):
		return
	var d := player.global_position - global_position
	if Vector2(d.x, d.z).length() < REACH and absf(d.y) < 2.0:
		player.call("add_cash", value)
		var sfx := get_tree().current_scene.get_node_or_null("Sfx")
		if sfx:
			sfx.play("cash", -4.0)
		queue_free()
