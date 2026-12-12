extends Node3D
## The HQ shelter: four gates (N, E, S, W) where the survivor can build a barricade, a spike trap
## and a sentry turret. The concrete walls between the gates are fixed; the gates are the weak
## points. Zombies, the shop and the wave director all ask this node about them.

signal barricade_destroyed(gate: int)

const HALF := 18.5                 # the survivors' side of the walls: |x| and |z| below this
const WALL := 18.0                 # the wall line (gate centres)
const COST := {"barricade": 40, "trap": 60, "turret": 220}
const REPAIR_FULL := 30            # repairing from nothing but not destroyed costs this much
const BARRICADE := preload("res://scripts/barricade.gd")
const TRAP := preload("res://scripts/spike_trap.gd")
const TURRET := preload("res://scripts/turret.gd")

## outward = away from the HQ; the gate indices are used everywhere (waves, shop).
const GATES := [
	{"name": "North", "outward": Vector3(0, 0, -1)},
	{"name": "East", "outward": Vector3(1, 0, 0)},
	{"name": "South", "outward": Vector3(0, 0, 1)},
	{"name": "West", "outward": Vector3(-1, 0, 0)},
]

var map: Node3D                    # sector09.gd, for ground_y()
var barricades: Array = [null, null, null, null]
var traps: Array = [null, null, null, null]
var turrets: Array = [null, null, null, null]


func _ready() -> void:
	add_to_group("shelter")
	name = "Shelter"


func gate_center(i: int) -> Vector3:
	var o: Vector3 = GATES[i].outward
	var p := o * WALL
	p.y = map.ground_y(p.x, p.z) if map else 0.0
	return p


func in_safe_zone(p: Vector3) -> bool:
	return absf(p.x) < HALF and absf(p.z) < HALF


func has_barricade(i: int) -> bool:
	return barricades[i] != null and is_instance_valid(barricades[i]) and barricades[i].standing()


func gate_open(i: int) -> bool:
	return not has_barricade(i)


func repair_cost(i: int) -> int:
	if not has_barricade(i):
		return 0
	var f: float = barricades[i].missing_fraction()
	return 0 if f <= 0.001 else maxi(int(ceil(f * REPAIR_FULL)), 3)


func has_trap(i: int) -> bool:
	return traps[i] != null and is_instance_valid(traps[i]) and traps[i].standing()


func has_turret(i: int) -> bool:
	return turrets[i] != null and is_instance_valid(turrets[i])


func build_barricade(i: int) -> bool:
	if has_barricade(i):
		return false
	var b: StaticBody3D = BARRICADE.new()
	b.gate = i
	b.outward = GATES[i].outward
	add_child(b)
	b.global_position = gate_center(i)
	b.destroyed.connect(_on_destroyed)
	barricades[i] = b
	return true


func repair_barricade(i: int) -> bool:
	if not has_barricade(i) or repair_cost(i) == 0:
		return false
	barricades[i].repair()
	return true


func build_trap(i: int) -> bool:
	if has_trap(i):
		return false
	if traps[i] != null and is_instance_valid(traps[i]):
		traps[i].queue_free()
	var t: Node3D = TRAP.new()
	t.gate = i
	t.outward = GATES[i].outward
	add_child(t)
	var p: Vector3 = GATES[i].outward * (WALL + 0.35 + 1.3)
	t.global_position = Vector3(p.x, map.ground_y(p.x, p.z) + 0.01, p.z)
	traps[i] = t
	return true


func build_turret(i: int) -> bool:
	if has_turret(i):
		return false
	var t: Node3D = TURRET.new()
	t.gate = i
	add_child(t)
	var o: Vector3 = GATES[i].outward
	var side := Vector3(-o.z, 0, o.x)
	var p := o * (WALL - 3.0) + side * 2.4
	t.global_position = Vector3(p.x, map.ground_y(p.x, p.z), p.z)
	t.look_at(t.global_position + o, Vector3.UP)
	turrets[i] = t
	return true


## Distance from `p` to the nearest sentry, or INF when there is none.
func nearest_turret_dist(p: Vector3) -> float:
	var best := INF
	for t in turrets:
		if t != null and is_instance_valid(t):
			best = minf(best, Vector2(p.x - t.global_position.x, p.z - t.global_position.z).length())
	return best


## A point 6 m outside the nearest gate that has no standing barricade, or Vector3.INF.
func nearest_open_gate_point(p: Vector3) -> Vector3:
	var best := Vector3.INF
	var best_d := INF
	for i in 4:
		if gate_open(i):
			var o: Vector3 = GATES[i].outward
			var q := o * (WALL + 6.0)
			var d := Vector2(p.x - q.x, p.z - q.z).length()
			if d < best_d:
				best_d = d; best = Vector3(q.x, p.y, q.z)
	return best


func _on_destroyed(gate: int) -> void:
	barricade_destroyed.emit(gate)
	var b = barricades[gate]
	if b != null and is_instance_valid(b):
		get_tree().create_timer(0.6).timeout.connect(b.queue_free)
	barricades[gate] = null
