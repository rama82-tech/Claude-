class_name PHTrees
extends RefCounted
## Poly Haven fir trees as Terrain3D instancer assets. fir_sapling_medium.glb holds three
## variants (a tall, b medium, c small); the _lod1 and _lod2 files are the same variants simplified
## harder. Each variant becomes one Terrain3DMeshAsset with its three meshes as LOD0-LOD2, so the
## instancer swaps them by distance and culls the MultiMeshes it builds by region cell.

const FILES := [
	"res://assets/polyhaven/fir_sapling_medium.glb",
	"res://assets/polyhaven/fir_sapling_medium_lod1.glb",
	"res://assets/polyhaven/fir_sapling_medium_lod2.glb",
]
const LOD0_RANGE := 50.0
const LOD1_RANGE := 120.0


static func available() -> bool:
	for f in FILES:
		if not ResourceLoader.exists(f):
			return false
	return true


## The meshes of one GLB, in file order (the origin of each is the trunk base).
static func _meshes(path: String) -> Array[Mesh]:
	var out: Array[Mesh] = []
	var root := (load(path) as PackedScene).instantiate()
	for mi in root.find_children("*", "MeshInstance3D", true, false):
		var m: Mesh = (mi as MeshInstance3D).mesh.duplicate()
		for s in m.get_surface_count():
			var mat := m.surface_get_material(s)
			if mat is StandardMaterial3D:
				var sm := (mat as StandardMaterial3D).duplicate() as StandardMaterial3D
				sm.cull_mode = BaseMaterial3D.CULL_DISABLED
				if sm.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:   # needles: cut-out, not blended
					sm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
					sm.alpha_scissor_threshold = 0.5
				m.surface_set_material(s, sm)
		out.append(_with_fill(m))
	root.free()
	return out


## The Poly Haven fir is a lot of separate twig cards, which read as wisps from afar. A few stacked
## dark needle-green cones inside the crown give it the body of a real conifer; the twigs poke out
## of them. The cones are added to the mesh as one more surface, so each LOD stays one MeshInstance3D.
static func _with_fill(m: Mesh) -> Mesh:
	var box := m.get_aabb()
	var h := box.size.y
	var r := maxf(box.size.x, box.size.z) * 0.5
	var tiers := 5
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var sides := 8
	for t in tiers:
		var f := float(t) / tiers
		var y0 := h * (0.12 + 0.72 * f)
		var y1 := y0 + h * 0.34
		var r0 := r * 0.62 * (1.0 - f * 0.8)
		for i in sides:
			var a0 := TAU * i / sides
			var a1 := TAU * (i + 1) / sides
			var p0 := Vector3(cos(a0) * r0, y0, sin(a0) * r0)
			var p1 := Vector3(cos(a1) * r0, y0, sin(a1) * r0)
			var tip := Vector3(0.0, y1, 0.0)
			var n := ((p1 - p0).cross(tip - p0)).normalized()
			for v in [p0, tip, p1]:
				st.set_normal(n)
				st.add_vertex(v)
	var fill := st.commit()
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.08, 0.2, 0.09)
	mat.roughness = 1.0
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.vertex_color_use_as_albedo = true   # the instancer's per-tree shade lands here
	var out := ArrayMesh.new()
	for s in m.get_surface_count():
		var arrays := m.surface_get_arrays(s)
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		out.surface_set_material(out.get_surface_count() - 1, m.surface_get_material(s))
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, fill.surface_get_arrays(0))
	out.surface_set_material(out.get_surface_count() - 1, mat)
	return out


## One Terrain3DMeshAsset per fir variant (the caller gives them ids with set_mesh_asset).
static func fir_assets() -> Array[Terrain3DMeshAsset]:
	var lods: Array = []
	for f in FILES:
		lods.append(_meshes(f))
	var out: Array[Terrain3DMeshAsset] = []
	var variants: int = lods[0].size()
	for v in variants:
		var holder := Node3D.new()
		for l in lods.size():
			var mi := MeshInstance3D.new()
			mi.name = "Fir%d_LOD%d" % [v, l]
			mi.mesh = lods[l][v]
			holder.add_child(mi)
		var scene := PackedScene.new()
		for c in holder.get_children():
			c.owner = holder
		scene.pack(holder)
		holder.free()
		var ma := Terrain3DMeshAsset.new()
		ma.set_scene_file(scene)
		ma.name = "Fir%d" % v
		ma.height_offset = -0.05
		ma.lod0_range = LOD0_RANGE
		ma.lod1_range = LOD1_RANGE
		ma.lod2_range = 0.0            # the last LOD is drawn at any distance
		ma.last_lod = 2
		ma.last_shadow_lod = 0         # only the closest trees cast shadows
		out.append(ma)
	return out
