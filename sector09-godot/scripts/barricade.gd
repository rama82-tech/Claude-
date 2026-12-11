extends StaticBody3D
## A wooden barricade across one HQ gate. It stops the infected (collision layer 8, which the
## survivor does not collide with, so the survivor walks straight through) and they chew through
## it plank by plank. Breachers do 3x damage to it. Repair at the supply terminal.

signal destroyed(gate: int)

const MAX_HP := 300.0
const WIDTH := 8.0
const THICK := 0.7
const HEIGHT := 1.7
const PLANKS := 5

var gate := 0
var hp := MAX_HP
var outward := Vector3(0, 0, 1)      # points away from the shelter
var _planks: Array[MeshInstance3D] = []
var _body: Node3D
var _shake := 0.0


func _ready() -> void:
	collision_layer = 8
	collision_mask = 0
	add_to_group("barricades")
	rotation.y = atan2(outward.x, outward.z)       # local +Z points outward, local X runs along the gate
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new(); bs.size = Vector3(WIDTH, HEIGHT, THICK)
	cs.shape = bs; cs.position.y = HEIGHT * 0.5
	add_child(cs)

	_body = Node3D.new()
	add_child(_body)
	var wood: Material = PHMat.look("plank")
	if wood == null:
		wood = StandardMaterial3D.new(); (wood as StandardMaterial3D).albedo_color = Color(0.42, 0.3, 0.18)
	var dark: Material = PHMat.look("gunmetal")
	var ph := (HEIGHT - 0.15) / PLANKS
	for i in PLANKS:   # i = 0 is the top plank: it goes first
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new(); bm.size = Vector3(WIDTH - 0.5, ph - 0.05, 0.14)
		mi.mesh = bm; mi.material_override = wood
		mi.position = Vector3(randf_range(-0.05, 0.05), HEIGHT - 0.1 - ph * (i + 0.5), randf_range(-0.04, 0.04))
		mi.rotation.z = randf_range(-0.012, 0.012)
		_body.add_child(mi)
		_planks.append(mi)
	for x in [-WIDTH * 0.5 + 0.2, -WIDTH * 0.17, WIDTH * 0.17, WIDTH * 0.5 - 0.2]:   # posts
		var post := MeshInstance3D.new()
		var pm := BoxMesh.new(); pm.size = Vector3(0.2, HEIGHT + 0.2, 0.3)
		post.mesh = pm; post.material_override = wood
		post.position = Vector3(x, (HEIGHT + 0.2) * 0.5, -0.05)
		_body.add_child(post)
	for x in [-WIDTH * 0.33, WIDTH * 0.33]:   # nailed metal straps
		var strap := MeshInstance3D.new()
		var sm := BoxMesh.new(); sm.size = Vector3(0.12, HEIGHT - 0.3, 0.17)
		strap.mesh = sm; strap.material_override = dark if dark else wood
		strap.position = Vector3(x, HEIGHT * 0.5, 0.0)
		_body.add_child(strap)
	_update()


func standing() -> bool:
	return hp > 0.0


## True when `p` is on the survivors' side (inside the HQ) of the barricade.
func is_outside(p: Vector3) -> bool:
	return to_local(p).z > 0.0


## Horizontal distance from `p` to the barricade's box (0 when touching it).
func edge_dist(p: Vector3) -> float:
	var l := to_local(p)
	var dx := maxf(absf(l.x) - WIDTH * 0.5, 0.0)
	var dz := maxf(absf(l.z) - THICK * 0.5, 0.0)
	return sqrt(dx * dx + dz * dz)


func damage(amount: float) -> void:
	if hp <= 0.0:
		return
	hp = maxf(hp - amount, 0.0)
	_shake = 0.18
	_update()
	if hp <= 0.0:
		collision_layer = 0
		remove_from_group("barricades")
		destroyed.emit(gate)


func repair() -> void:
	hp = MAX_HP
	_update()


## Partial self-repair (the tycoon gate pads); never brings a destroyed gate back.
func heal(amount: float) -> void:
	if hp <= 0.0 or hp >= MAX_HP:
		return
	hp = minf(hp + amount, MAX_HP)
	_update()


func missing_fraction() -> float:
	return 1.0 - hp / MAX_HP


func _update() -> void:
	var lost := int(floor(missing_fraction() * PLANKS + 0.0001))
	for i in _planks.size():
		_planks[i].visible = i >= lost
	_body.visible = hp > 0.0


func _process(delta: float) -> void:
	if _shake > 0.0:
		_shake -= delta
		_body.position.z = sin(_shake * 90.0) * 0.05 * (_shake / 0.18)
	else:
		_body.position.z = 0.0
