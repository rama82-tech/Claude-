extends Node3D
## A weapon, food or ammo pickup on the ground. It floats, turns and glows; the survivor takes it
## by walking over it. Food is left alone while the survivor is at full health.

signal taken(id: String)

const REACH := 1.3

var id := "beans"
var player: Node3D
var _model: Node3D
var _t := 0.0


func _ready() -> void:
	add_to_group("pickups")
	_t = randf() * TAU
	_model = Items.model(id)
	# shown larger than life so they read from a distance (food x2.2, weapons x1.4)
	var big: float = 2.2 if Items.DEFS.has(id) and Items.DEFS[id].kind != "weapon" else 1.4
	_model.scale = Vector3.ONE * big
	_model.rotation.z = 0.35 if Items.DEFS.has(id) and Items.DEFS[id].kind == "weapon" else 0.0
	add_child(_model)
	for mi in _model.find_children("*", "MeshInstance3D", true, false):
		(mi as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON   # the shadow ties it to its spot
	add_child(_ring())


func _ring() -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var pm := PlaneMesh.new(); pm.size = Vector2(1.3, 1.3)
	mi.mesh = pm
	var sh := Shader.new()
	sh.code = """
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled;
uniform vec3 tint = vec3(1.0, 0.7, 0.3);
void fragment() {
	float r = length(UV - 0.5) * 2.0;
	float ring = smoothstep(0.05, 0.0, abs(r - 0.8)) + smoothstep(0.9, 0.0, r) * 0.18;
	ring *= 0.75 + 0.25 * sin(TIME * 4.0);
	ALBEDO = tint * 1.5;
	ALPHA = clamp(ring, 0.0, 1.0);
}
"""
	var m := ShaderMaterial.new(); m.shader = sh
	var kind: String = Items.DEFS[id].kind if Items.DEFS.has(id) else ""
	m.set_shader_parameter("tint", Vector3(0.4, 1.0, 0.45) if kind == "food" else Vector3(1.0, 0.7, 0.3))
	mi.material_override = m
	mi.position.y = 0.04
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


func _process(delta: float) -> void:
	_t += delta
	_model.position.y = 0.32 + sin(_t * 2.0) * 0.06
	_model.rotation.y += delta * 1.3
	if player == null or not is_instance_valid(player) or player.get("dead"):
		return
	var d := player.global_position - global_position
	if Vector2(d.x, d.z).length() < REACH and absf(d.y) < 2.0 and player.call("take_item", id):
		taken.emit(id)
		queue_free()
