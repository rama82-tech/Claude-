extends Node
## Sends the infected at the survivor in waves.
##
## Wave n has 4 + 3n zombies, at most MAX_ALIVE on the map at once. They come in along the four
## roads, out of sight (at least MIN_SPAWN_DIST from the survivor). From wave 2 some are runners,
## and each wave is a little tougher. Between waves there is a short break.

signal wave_started(n: int)
signal wave_cleared(n: int)
signal zombie_killed(total: int)

const MAX_ALIVE := 14
const SPAWN_GAP := 1.2
const BREAK_TIME := 12.0
const MIN_SPAWN_DIST := 25.0
const ZOMBIE := preload("res://scripts/zombie.gd")

var map: Node3D               # sector09.gd: ground_y() and the player
var wave := 0
var to_spawn := 0
var alive := 0
var kills := 0
var break_t := 6.0            # time to the next wave
var active := true
var spawn_near := false       # --wave-now: spawn close by, for screenshots
var _gap := 0.0
var _root: Node3D


func _ready() -> void:
	_root = Node3D.new(); _root.name = "Zombies"
	map.add_child.call_deferred(_root)


## Candidate spawn points: along the four roads, near and far.
func _spawn_points() -> Array[Vector3]:
	var pts: Array[Vector3] = []
	for d in [38.0, 55.0, 72.0]:
		for v in [Vector2(0, -1), Vector2(0, 1), Vector2(-1, 0), Vector2(1, 0)]:
			pts.append(Vector3(v.x * d, 0, v.y * d))
	return pts


func remaining() -> int:
	return to_spawn + alive


func _process(delta: float) -> void:
	if not active or map.player == null:
		return
	if map.player.get("dead"):
		active = false
		return
	if to_spawn == 0 and alive == 0:
		break_t -= delta
		if break_t <= 0.0:
			_start_wave()
		return
	_gap -= delta
	if to_spawn > 0 and alive < MAX_ALIVE and _gap <= 0.0:
		_gap = SPAWN_GAP * (0.4 if spawn_near else 1.0)
		_spawn_one()


func _start_wave() -> void:
	wave += 1
	to_spawn = 4 + 3 * wave
	_gap = 0.0
	wave_started.emit(wave)


func _spawn_one() -> void:
	var pp: Vector3 = map.player.global_position
	var p := Vector3.ZERO
	if spawn_near:
		var a: float = map.player.yaw + PI + randf_range(-0.8, 0.8)   # in front of the camera
		p = pp + Vector3(sin(a), 0, cos(a)) * randf_range(9.0, 16.0)
	else:
		var pts := _spawn_points().filter(func(q: Vector3) -> bool: return q.distance_to(Vector3(pp.x, 0, pp.z)) >= MIN_SPAWN_DIST)
		p = pts[randi() % pts.size()] if pts.size() > 0 else Vector3(0, 0, -72)
		p += Vector3(randf_range(-3.0, 3.0), 0, randf_range(-3.0, 3.0))
	p.y = map.ground_y(p.x, p.z) + 0.15

	var z: CharacterBody3D = ZOMBIE.new()
	z.target = map.player
	z.runner = wave >= 2 and randf() < minf(0.1 * (wave - 1), 0.5)
	z.max_health = 100.0 * (1.0 + 0.1 * (wave - 1))
	_root.add_child(z)
	z.global_position = p
	z.died.connect(_on_died)
	to_spawn -= 1
	alive += 1


func _on_died(_z: Node3D) -> void:
	alive -= 1
	kills += 1
	zombie_killed.emit(kills)
	if to_spawn == 0 and alive == 0:
		break_t = BREAK_TIME
		wave_cleared.emit(wave)
