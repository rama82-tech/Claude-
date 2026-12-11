class_name PHMat
## PBR materials from Poly Haven texture sets (CC0) in res://assets/polyhaven/textures/:
## <id>_diff.jpg (colour), <id>_nor_gl.jpg (OpenGL normal), <id>_rough.jpg (roughness).
##
## Code-built meshes (boxes, cylinders, capsules) have stretched UVs, so the textures are mapped
## triplanar: in the object's own space for things that move (weapons, food), in world space for
## the static shelter walls. `tile` is how many metres one copy of the texture covers.

const DIR := "res://assets/polyhaven/textures/"

## The materials used in the game: Poly Haven set, colour tint, metres per tile, metallic,
## roughness scale, world-space mapping.
const LOOKS := {
	# guns
	"gunmetal": ["metal_plate", Color(0.55, 0.57, 0.62), 1.6, 0.85, 0.75, false],
	"gun_wood": ["american_walnut_veneer", Color(0.95, 0.62, 0.38), 0.45, 0.0, 0.8, false],
	"gun_grip": ["fabric_leather_02", Color(0.22, 0.2, 0.19), 0.2, 0.0, 1.0, false],
	"blade": ["metal_plate", Color(1.35, 1.38, 1.42), 1.6, 0.95, 0.55, false],
	"cord": ["rough_linen", Color(0.75, 0.75, 0.42), 0.08, 0.0, 1.0, false],
	# food
	"tin": ["rusty_metal_04", Color(0.95, 0.95, 0.95), 0.3, 0.7, 0.8, false],
	"label_orange": ["decrepit_wallpaper", Color(1.6, 0.85, 0.35), 0.25, 0.0, 1.0, false],
	"label_red": ["decrepit_wallpaper", Color(1.4, 0.45, 0.32), 0.25, 0.0, 1.0, false],
	"pouch": ["weathered_pvc_tank", Color(0.42, 0.42, 0.27), 0.35, 0.0, 0.85, false],
	# shelter (HQ)
	"shelter_wall": ["concrete_slab_wall", Color(0.95, 0.95, 0.95), 2.6, 0.0, 1.0, true],
	"shelter_cap": ["brushed_concrete", Color(0.8, 0.8, 0.8), 1.5, 0.0, 1.0, true],
	"sandbag": ["hessian_230", Color(0.82, 0.8, 0.68), 0.9, 0.0, 1.0, false],
	# defences
	"plank": ["old_planks_02", Color(0.95, 0.88, 0.8), 1.2, 0.0, 1.0, false],
	"terminal": ["rusty_painted_metal", Color(0.62, 0.62, 0.62), 1.4, 0.4, 1.0, true],
}

static var _cache := {}


static func has(set_id: String) -> bool:
	return ResourceLoader.exists(DIR + set_id + "_diff.jpg")


## A shared material for one of LOOKS (null if its textures are missing).
static func look(name: String) -> StandardMaterial3D:
	if _cache.has(name):
		return _cache[name]
	var l: Array = LOOKS[name]
	var m := make(l[0], l[1], l[2], l[3], l[4], l[5])
	_cache[name] = m
	return m


static func make(set_id: String, tint := Color.WHITE, tile := 1.0, metallic := 0.0, rough := 1.0, world := false) -> StandardMaterial3D:
	if not has(set_id):
		return null
	var m := StandardMaterial3D.new()
	m.resource_name = set_id
	m.albedo_texture = load(DIR + set_id + "_diff.jpg")
	m.albedo_color = tint
	if ResourceLoader.exists(DIR + set_id + "_nor_gl.jpg"):
		m.normal_enabled = true
		m.normal_texture = load(DIR + set_id + "_nor_gl.jpg")
		m.normal_scale = 1.0
	if ResourceLoader.exists(DIR + set_id + "_rough.jpg"):
		m.roughness_texture = load(DIR + set_id + "_rough.jpg")
		m.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_RED
	m.roughness = rough
	m.metallic = metallic
	m.metallic_specular = 0.5
	m.uv1_triplanar = true
	m.uv1_world_triplanar = world
	m.uv1_triplanar_sharpness = 4.0
	m.uv1_scale = Vector3.ONE / tile
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return m


## Give a survivor model's pistol and flashlight metal the gunmetal look and the pistol grip the
## leather. Their Blender materials are named Gunmetal and GunGrip.
static func dress_guns(root: Node) -> void:
	var metal := look("gunmetal")
	var grip := look("gun_grip")
	if metal == null:
		return
	for mi in root.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		if m.mesh == null:
			continue
		for i in m.mesh.get_surface_count():
			var src := m.mesh.surface_get_material(i)
			if src == null:
				continue
			match src.resource_name:
				"Gunmetal":
					m.set_surface_override_material(i, metal)
				"GunGrip":
					if grip:
						m.set_surface_override_material(i, grip)
