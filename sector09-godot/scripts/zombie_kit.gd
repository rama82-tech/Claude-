class_name ZombieKit
extends RefCounted
## Silhouette kit for the infected. All four kinds share one Blender body, so they are told apart by
## shape (not just by tint): fill any of them with black and they must still read as four different
## enemies at gameplay distance.
##   walker   - the plain body: the baseline everyone else is compared to
##   runner   - narrow and thrown forward: a sprinter's lean
##   breacher - a slab of torn-off door armour on the left arm, a rubble hump on the back, wide stance
##   spitter  - a swollen acid belly and throat sac and a crest of three bulbs down the spine
## Parts ride on bones (BoneFollow), so they follow the animations.


## Attach the kind's parts to `model` (the zombie body). `model` stands 1.8 m tall, feet at the origin.
static func apply(model: Node3D, kind: String) -> void:
	match kind:
		"runner":
			model.rotation.x = deg_to_rad(-13.0)      # lean into the run
			model.scale *= Vector3(0.86, 1.0, 1.0)
		"breacher":
			_door_shield(model)
			_hump(model, Vector3(0, 1.42, -0.2), Vector3(0.36, 0.3, 0.3), Color(0.2, 0.18, 0.17))
		"spitter":
			_blob(model, "chest", Vector3(0, 1.08, 0.2), 0.26)       # swollen belly, seen from the front
			_blob(model, "neck", Vector3(0, 1.46, 0.12), 0.14)
			for i in 3:
				_blob(model, "chest", Vector3(0.0, 1.5 - i * 0.2, -0.2 - 0.02 * i), 0.1 + 0.025 * (2 - i))


static func _first_skeleton(n: Node) -> Skeleton3D:
	var l := n.find_children("*", "Skeleton3D", true, false)
	return l[0] as Skeleton3D if l.size() > 0 else null


## Put `mesh` on `bone`, placed at `at` (skeleton space, rest pose) so it follows the bone.
static func _mount(model: Node3D, bone: String, mesh: MeshInstance3D, at: Transform3D) -> void:
	var sk := _first_skeleton(model)
	if sk == null or sk.find_bone(bone) < 0:
		model.add_child(mesh); mesh.transform = at     # no skeleton: fixed on the body
		return
	var f := BoneFollow.new()
	f.skeleton = sk
	f.bone = sk.find_bone(bone)
	f.offset = sk.get_bone_global_rest(f.bone).affine_inverse() * at
	sk.get_parent().add_child(f)
	f.add_child(mesh)
	f.transform = at          # right from the first frame, before the first _process


static func _mat(c: Color, glow := false) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c
	m.roughness = 0.85
	if glow:
		m.emission_enabled = true
		m.emission = Color(0.3, 0.9, 0.08)
		m.emission_energy_multiplier = 0.7
	return m


static func _blob(model: Node3D, bone: String, at: Vector3, r: float) -> void:
	var mi := MeshInstance3D.new()
	var s := SphereMesh.new(); s.radius = r; s.height = r * 2.0; s.radial_segments = 12; s.rings = 6
	mi.mesh = s
	mi.material_override = _mat(Color(0.34, 0.6, 0.14), true)
	_mount(model, bone, mi, Transform3D(Basis(), at))


static func _hump(model: Node3D, at: Vector3, radii: Vector3, c: Color) -> void:
	var mi := MeshInstance3D.new()
	var s := SphereMesh.new(); s.radius = 1.0; s.height = 2.0; s.radial_segments = 12; s.rings = 6
	mi.mesh = s
	mi.material_override = _mat(c)
	_mount(model, "chest", mi, Transform3D(Basis.from_scale(radii), at))


## A slab of door, strapped to the left forearm and held out in front.
static func _door_shield(model: Node3D) -> void:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new(); b.size = Vector3(0.1, 0.8, 0.55)
	mi.mesh = b
	var m := _mat(Color(0.3, 0.2, 0.12))
	m.albedo_texture = null
	mi.material_override = m
	var sk := _first_skeleton(model)
	var at := Transform3D(Basis(), Vector3(0.5, 1.15, 0.3))   # skeleton space: left of the chest, forward
	if sk != null and sk.find_bone("forearm.L") >= 0:
		var rest := sk.get_bone_global_rest(sk.find_bone("forearm.L"))
		at.origin = rest.origin + Vector3(0.08, 0.0, 0.22)
	_mount(model, "forearm.L", mi, at)
