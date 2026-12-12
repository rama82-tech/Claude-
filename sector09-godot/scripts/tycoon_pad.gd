class_name TycoonPad
extends Node3D
## A glowing buy pad on the floor: a coloured disc, a light beam and a floating price tag. Stand on it
## with enough cash and the thing is built (tycoon.gd decides when; this node only draws).

const RADIUS := 1.7

var id := ""
var title := ""
var cost := 0
var color := Color.WHITE
var desc := ""
var affordable := false
var progress := 0.0           # 0..1 while the survivor stands on it
var kind := "buy"             # buy | repair

var _disc: MeshInstance3D
var _ring: MeshInstance3D
var _beam: MeshInstance3D
var _label: Label3D
var _light: OmniLight3D
var _disc_mat: StandardMaterial3D
var _beam_mat: StandardMaterial3D
var _ring_mat: StandardMaterial3D
var _t := 0.0


func _ready() -> void:
	_t = randf() * 6.0
	_disc_mat = StandardMaterial3D.new()
	_disc_mat.albedo_color = color.darkened(0.55)
	_disc_mat.emission_enabled = true; _disc_mat.emission = color
	_disc_mat.roughness = 0.4
	_disc = MeshInstance3D.new()
	var dm := CylinderMesh.new(); dm.top_radius = RADIUS; dm.bottom_radius = RADIUS; dm.height = 0.12; dm.radial_segments = 40
	_disc.mesh = dm; _disc.material_override = _disc_mat; _disc.position.y = 0.06
	add_child(_disc)

	_ring_mat = StandardMaterial3D.new()
	_ring_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_ring_mat.albedo_color = Color.WHITE
	_ring = MeshInstance3D.new()
	var rm := TorusMesh.new(); rm.inner_radius = RADIUS + 0.08; rm.outer_radius = RADIUS + 0.22; rm.rings = 40; rm.ring_segments = 6
	_ring.mesh = rm; _ring.material_override = _ring_mat; _ring.position.y = 0.13
	_ring.visible = false
	add_child(_ring)

	_beam_mat = StandardMaterial3D.new()
	_beam_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_beam_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_beam_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	_beam_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	_beam_mat.albedo_color = Color(color, 0.2)
	_beam = MeshInstance3D.new()
	var bm := CylinderMesh.new(); bm.top_radius = RADIUS * 0.85; bm.bottom_radius = RADIUS * 0.95; bm.height = 6.0
	bm.radial_segments = 24; bm.cap_top = false; bm.cap_bottom = false
	_beam.mesh = bm; _beam.material_override = _beam_mat; _beam.position.y = 3.0
	_beam.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_beam)

	_label = Label3D.new()
	_label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	_label.pixel_size = 0.017
	_label.font_size = 44
	_label.outline_size = 14
	_label.outline_modulate = Color(0, 0, 0, 0.9)
	_label.no_depth_test = true
	_label.fixed_size = false
	_label.position.y = 4.4
	add_child(_label)

	_light = OmniLight3D.new()
	_light.light_color = color
	_light.omni_range = 7.0
	_light.position.y = 1.2
	_light.shadow_enabled = false
	add_child(_light)
	_refresh()


func set_state(afford: bool, prog: float) -> void:
	var changed := afford != affordable
	affordable = afford
	progress = prog
	if changed:
		_refresh()
	_ring.visible = prog > 0.0
	if prog > 0.0:
		_ring.scale = Vector3.ONE * (1.0 + 0.15 * (1.0 - prog))
		_ring_mat.albedo_color = Color(1, 1, 1, 1).lerp(color, 1.0 - prog)


func _refresh() -> void:
	if _label == null:
		return
	_label.text = "%s\n$%d" % [title, cost]
	_label.modulate = Color(0.62, 1.0, 0.45) if affordable else Color(1.0, 0.55, 0.5)
	_light.visible = affordable


func _process(delta: float) -> void:
	_t += delta
	var pulse := 0.5 + 0.5 * sin(_t * 4.0)
	if affordable:
		_disc_mat.emission_energy_multiplier = 0.9 + 1.4 * pulse
		_beam_mat.albedo_color = Color(color, 0.12 + 0.16 * pulse)
		_beam.scale.y = 1.0
		_beam.position.y = 3.0
		_light.light_energy = 0.8 + 1.0 * pulse
	else:
		_disc_mat.emission_energy_multiplier = 0.18
		_beam_mat.albedo_color = Color(color, 0.045)
		_beam.scale.y = 0.35
		_beam.position.y = 1.05
