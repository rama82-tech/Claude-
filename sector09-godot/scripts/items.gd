class_name Items
## Weapons and food: their models and what they do.
##
## A model comes from res://assets/scenario/<id>.glb when that file exists (for example a prop
## generated with Scenario), otherwise from the stand-in built here. Every model is normalised the
## same way: centred on its bounding box and scaled so its longest side is `size` metres. For
## weapons the longest side is also turned onto +X (barrel or blade forward) with +Y up.

const DEFS := {
	"shotgun": {"name": "Shotgun", "kind": "weapon", "size": 0.98, "grip": Vector3(-0.1, -0.03, 0)},
	"machete": {"name": "Machete", "kind": "weapon", "size": 0.6, "grip": Vector3(-0.2, 0, 0)},
	"beans": {"name": "Can of beans", "kind": "food", "size": 0.12, "heal": 15.0, "hunger": 35.0},
	"ration": {"name": "Ration pack", "kind": "food", "size": 0.26, "heal": 30.0, "hunger": 70.0},
	"shells": {"name": "Shotgun shells", "kind": "ammo", "size": 0.16, "shells": 12},
}
const DIR := "res://assets/scenario/"

static var _cache := {}


static func display_name(id: String) -> String:
	return DEFS[id].name if DEFS.has(id) else id.capitalize()


static func has_custom_model(id: String) -> bool:
	return ResourceLoader.exists(DIR + id + ".glb")


## A fresh, normalised model for an item.
static func model(id: String) -> Node3D:
	var inner: Node3D
	if has_custom_model(id):
		if not _cache.has(id):
			_cache[id] = load(DIR + id + ".glb")
		inner = (_cache[id] as PackedScene).instantiate()
	else:
		inner = _standin(id)
	var holder := Node3D.new()
	holder.name = id.capitalize()
	holder.add_child(inner)
	_normalise(holder, inner, float(DEFS[id].size) if DEFS.has(id) else 0.3, DEFS.has(id) and DEFS[id].kind == "weapon")
	return holder


static func _aabb(root: Node3D, of: Node3D) -> AABB:
	var box := AABB(); var first := true
	for mi in of.find_children("*", "MeshInstance3D", true, false) + ([of] if of is MeshInstance3D else []):
		var m := mi as MeshInstance3D
		var xf := _rel(root, m)
		var b: AABB = xf * m.get_aabb()
		box = b if first else box.merge(b); first = false
	return box


## Transform of `n` relative to `root`, without needing the tree.
static func _rel(root: Node3D, n: Node3D) -> Transform3D:
	var xf := Transform3D.IDENTITY
	var c: Node = n
	while c and c != root:
		if c is Node3D:
			xf = (c as Node3D).transform * xf
		c = c.get_parent()
	return xf


static func _normalise(holder: Node3D, inner: Node3D, size: float, align: bool) -> void:
	var box := _aabb(holder, inner)
	if box.size.length() < 0.0001:
		return
	if align:   # longest side onto +X
		var s := box.size
		if s.z > s.x and s.z >= s.y:
			inner.transform = Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3.ZERO) * inner.transform
		elif s.y > s.x and s.y > s.z:
			inner.transform = Transform3D(Basis(Vector3.BACK, PI * 0.5), Vector3.ZERO) * inner.transform
		box = _aabb(holder, inner)
	var k := size / maxf(box.size.x, maxf(box.size.y, box.size.z))
	inner.transform = Transform3D(Basis.IDENTITY.scaled(Vector3.ONE * k), -box.get_center() * k) * inner.transform


# ------------------------------------------------------------------ stand-in models
static func _mat(c: Color, rough := 0.7, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c; m.roughness = rough; m.metallic = metal
	return m


## A Poly Haven material (scripts/ph_materials.gd), or a plain colour if its textures are missing.
static func _ph(look: String, fallback: Color, rough := 0.7, metal := 0.0) -> Material:
	var m := PHMat.look(look)
	return m if m else _mat(fallback, rough, metal)


static func _box(p: Node3D, size: Vector3, pos: Vector3, m: Material, rot := Vector3.ZERO) -> void:
	var mi := MeshInstance3D.new()
	var b := BoxMesh.new(); b.size = size
	mi.mesh = b; mi.material_override = m; mi.position = pos; mi.rotation = rot
	p.add_child(mi)


static func _cyl(p: Node3D, r: float, h: float, pos: Vector3, m: Material, along_x := false, seg := 14) -> void:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new(); c.top_radius = r; c.bottom_radius = r; c.height = h; c.radial_segments = seg; c.rings = 1
	mi.mesh = c; mi.material_override = m; mi.position = pos
	if along_x:
		mi.rotation.z = PI * 0.5
	p.add_child(mi)


static func _standin(id: String) -> Node3D:
	var n := Node3D.new()
	var steel := _ph("gunmetal", Color(0.13, 0.135, 0.14), 0.45, 0.8)
	match id:
		"shotgun":
			var wood := _ph("gun_wood", Color(0.33, 0.18, 0.09), 0.6)
			_cyl(n, 0.011, 0.56, Vector3(0.21, 0.025, 0), steel, true)        # barrel
			_cyl(n, 0.01, 0.44, Vector3(0.15, 0.0, 0), steel, true)           # magazine tube
			_cyl(n, 0.019, 0.17, Vector3(0.2, 0.0, 0), wood, true)            # pump
			_box(n, Vector3(0.2, 0.06, 0.035), Vector3(-0.17, 0.012, 0), steel)                  # receiver
			_box(n, Vector3(0.05, 0.035, 0.012), Vector3(-0.19, -0.035, 0), steel)               # trigger guard
			_box(n, Vector3(0.11, 0.05, 0.032), Vector3(-0.29, -0.01, 0), wood, Vector3(0, 0, -0.25))   # grip
			_box(n, Vector3(0.24, 0.085, 0.036), Vector3(-0.41, -0.04, 0), wood, Vector3(0, 0, -0.12))  # stock
		"machete":
			var blade := _ph("blade", Color(0.55, 0.56, 0.57), 0.35, 0.9)
			_box(n, Vector3(0.42, 0.05, 0.004), Vector3(0.1, 0.0, 0), blade)
			_box(n, Vector3(0.1, 0.035, 0.0042), Vector3(0.28, 0.006, 0), blade, Vector3(0, 0, 0.18))  # tip
			_box(n, Vector3(0.012, 0.06, 0.03), Vector3(-0.115, 0, 0), steel)                       # guard
			_box(n, Vector3(0.15, 0.03, 0.026), Vector3(-0.2, -0.004, 0), _ph("gun_grip", Color(0.06, 0.06, 0.06), 0.8))
			_box(n, Vector3(0.07, 0.033, 0.029), Vector3(-0.2, -0.004, 0), _ph("cord", Color(0.26, 0.29, 0.17), 0.9))  # cord wrap
		"beans":
			_cyl(n, 0.037, 0.11, Vector3.ZERO, _ph("tin", Color(0.62, 0.62, 0.6), 0.4, 0.85), false, 20)
			_cyl(n, 0.0375, 0.07, Vector3.ZERO, _ph("label_orange", Color(0.85, 0.42, 0.12), 0.7), false, 20)
			_cyl(n, 0.0378, 0.02, Vector3(0, 0.0, 0), _mat(Color(0.95, 0.85, 0.6), 0.7), false, 20)
		"ration":
			_box(n, Vector3(0.25, 0.035, 0.13), Vector3.ZERO, _ph("pouch", Color(0.3, 0.3, 0.18), 0.85))
			_box(n, Vector3(0.12, 0.002, 0.07), Vector3(0.02, 0.0185, 0), _mat(Color(0.08, 0.08, 0.06), 0.9))
			_box(n, Vector3(0.02, 0.03, 0.13), Vector3(-0.125, 0, 0), _ph("pouch", Color(0.26, 0.26, 0.16), 0.85))
		"shells":
			_box(n, Vector3(0.16, 0.06, 0.09), Vector3.ZERO, _ph("label_red", Color(0.55, 0.12, 0.08), 0.7))
			_box(n, Vector3(0.161, 0.03, 0.091), Vector3(0, 0.012, 0), _mat(Color(0.85, 0.8, 0.7), 0.7))
		_:
			_box(n, Vector3(0.2, 0.2, 0.2), Vector3.ZERO, _mat(Color.MAGENTA))
	return n
