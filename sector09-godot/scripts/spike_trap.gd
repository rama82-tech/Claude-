extends Node3D
## A spike mat just outside a barricade. Every infected standing on it takes damage a few times a
## second, which counters the ones clustered at the gate chewing on the planks. It wears out.

const WIDTH := 6.4
const DEPTH := 2.2
const DAMAGE := 14.0
const TICK := 0.5
const MAX_CHARGES := 120       # one charge per zombie per tick

var gate := 0
var outward := Vector3(0, 0, 1)
var charges := MAX_CHARGES
var _spikes: MultiMeshInstance3D
var _t := 0.0


func _ready() -> void:
	rotation.y = atan2(outward.x, outward.z)
	var metal: Material = PHMat.look("tin")
	if metal == null:
		metal = StandardMaterial3D.new(); (metal as StandardMaterial3D).albedo_color = Color(0.3, 0.3, 0.3)
	var plate := MeshInstance3D.new()
	var pm := BoxMesh.new(); pm.size = Vector3(WIDTH, 0.07, DEPTH)
	plate.mesh = pm; plate.material_override = metal; plate.position.y = 0.035
	add_child(plate)
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0; cone.bottom_radius = 0.045; cone.height = 0.34; cone.radial_segments = 6; cone.rings = 1
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	var cols := 16; var rows := 5
	mm.instance_count = cols * rows
	mm.mesh = cone
	for r in rows:
		for c in cols:
			var x := -WIDTH * 0.5 + 0.3 + c * ((WIDTH - 0.6) / (cols - 1)) + (0.1 if r % 2 == 1 else 0.0)
			var z := -DEPTH * 0.5 + 0.28 + r * ((DEPTH - 0.56) / (rows - 1))
			mm.set_instance_transform(r * cols + c, Transform3D(Basis(Vector3.RIGHT, randf_range(-0.12, 0.12)), Vector3(x, 0.07 + 0.17, z)))
	_spikes = MultiMeshInstance3D.new()
	_spikes.multimesh = mm
	_spikes.material_override = metal
	add_child(_spikes)


func standing() -> bool:
	return charges > 0


func _physics_process(delta: float) -> void:
	_t += delta
	if _t < TICK or charges <= 0:
		return
	_t = 0.0
	for z in get_tree().get_nodes_in_group("zombies"):
		var n := z as Node3D
		if n.get("dead"):
			continue
		var l := to_local(n.global_position)
		if absf(l.x) < WIDTH * 0.5 and absf(l.z) < DEPTH * 0.5 and absf(l.y) < 1.0:
			n.take_damage(DAMAGE, global_position, false, false)
			charges -= 1
			if charges <= 0:
				break
	_spikes.scale.y = 0.35 + 0.65 * float(charges) / MAX_CHARGES
	if charges <= 0:
		_spikes.visible = false
