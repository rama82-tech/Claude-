extends Node
## Sends the infected at the survivor in waves, by a hand-built plan for waves 1-10 (see WAVES),
## then an endless version that keeps scaling. Between waves there is a 25 s intermission in which
## the supply terminal is open.
##
##   1-2   Warm-up: walkers only, from one or two gates, enough cash for a first barricade
##   3-4   Flanking: runners join and every gate is attacked at once; hunger starts to bite
##   5     The Siege: the first breacher with a walker swarm
##   6-8   The Blackout: the streetlights die, spitters appear in the dark
##   9     A last breath before the boss wave
##   10    Blood Moon: double spawn rate, several breachers, double cash for every kill
##
## Gate numbers are those of shelter.gd: 0 North, 1 East, 2 South, 3 West.

signal wave_started(n: int)
signal wave_cleared(n: int)
signal zombie_killed(total: int)
signal victory                       # wave 10 cleared (the game can go on)

const INTERMISSION := 25.0
const FIRST_DELAY := 15.0
const SPAWN_DIST := 44.0             # from the middle of the map, along the road out of a gate
const MIN_SPAWN_DIST := 25.0         # from the survivor
const ZOMBIE := preload("res://scripts/zombie.gd")
const ALL := [0, 1, 2, 3]

const WAVES := [
	{"title": "Warm-up", "walker": 10, "gates": [2]},
	{"title": "Warm-up", "walker": 14, "gates": [2, 0]},
	{"title": "Flanking", "walker": 12, "runner": 4, "gates": ALL},
	{"title": "Flanking", "walker": 14, "runner": 8, "gates": ALL},
	{"title": "The Siege", "walker": 16, "breacher": 1, "gates": ALL},
	{"title": "The Blackout", "walker": 12, "runner": 6, "spitter": 2, "gates": ALL, "blackout": true},
	{"title": "The Blackout", "walker": 14, "runner": 8, "spitter": 3, "breacher": 1, "gates": ALL, "blackout": true},
	{"title": "The Blackout", "walker": 16, "runner": 10, "spitter": 4, "breacher": 1, "gates": ALL, "blackout": true},
	{"title": "Last Light", "walker": 18, "runner": 10, "spitter": 4, "breacher": 2, "gates": ALL},
	{"title": "Blood Moon", "walker": 24, "runner": 12, "spitter": 4, "breacher": 3, "gates": ALL,
		"rate": 0.55, "max_alive": 28, "blood_moon": true},
]

var map: Node3D               # sector09.gd: ground_y(), player, shelter
var wave := 0
var plan := {}                # the plan of the wave in progress (or the last one)
var to_spawn := 0
var alive := 0
var kills := 0
var break_t := FIRST_DELAY    # time to the next wave, counting down while there is none
var active := true
var spawn_near := false       # --wave-now: spawn close by in front of the camera, for screenshots
var blackout := false
var blackout_blocked := false  # tycoon solar array: the lights never fail
var blood_moon := false
var _queue: Array = []        # kinds still to spawn, in order
var _gap := 0.0
var _root: Node3D


func _ready() -> void:
	_root = Node3D.new(); _root.name = "Zombies"
	map.add_child.call_deferred(_root)


func remaining() -> int:
	return to_spawn + alive


## True between waves: the terminal is open and the countdown runs.
func intermission() -> bool:
	return to_spawn == 0 and alive == 0


## The plan for wave n: the hand-built one up to 10, then a scaled-up endless version.
func plan_for(n: int) -> Dictionary:
	if n <= WAVES.size():
		return (WAVES[n - 1] as Dictionary).duplicate()
	var s := 1.0 + 0.12 * (n - 10)
	return {"title": "Endless" if n % 10 != 0 else "Blood Moon",
		"walker": int(20 * s), "runner": int(12 * s), "spitter": int(4 * s), "breacher": 2 + (n - 10) / 2,
		"gates": ALL, "blackout": n % 3 == 0, "blood_moon": n % 10 == 0,
		"rate": 0.55 if n % 10 == 0 else 0.9, "max_alive": 26}


## Total number of zombies of each kind in a plan.
static func kinds_in(p: Dictionary) -> Dictionary:
	var d := {}
	for k in ["walker", "runner", "breacher", "spitter"]:
		if int(p.get(k, 0)) > 0:
			d[k] = int(p[k])
	return d


## Hunger drain (points per second) while wave n is on: none at first, noticeable from wave 3.
static func hunger_rate_for(n: int) -> float:
	if n < 3:
		return 0.0
	return 0.2 if n < 5 else 0.3 if n < 9 else 0.36


func _process(delta: float) -> void:
	if not active or map.player == null:
		return
	if map.player.get("dead"):
		active = false
		return
	if intermission():
		break_t -= delta
		if break_t <= 0.0:
			_start_wave()
		return
	_gap -= delta
	if to_spawn > 0 and alive < int(plan.get("max_alive", 20)) and _gap <= 0.0:
		_gap = float(plan.get("rate", 1.1)) * (0.4 if spawn_near else 1.0)
		_spawn_one()


func _start_wave() -> void:
	wave += 1
	plan = plan_for(wave)
	blackout = bool(plan.get("blackout", false)) and not blackout_blocked
	blood_moon = bool(plan.get("blood_moon", false))
	_queue = []
	for k in kinds_in(plan):
		for i in int(plan[k]):
			_queue.append(k)
	_queue.shuffle()
	to_spawn = _queue.size()
	_gap = 0.0
	if map.player:
		map.player.hunger_rate = hunger_rate_for(wave)
	var sfx := map.get_node_or_null("Sfx")
	if sfx:
		sfx.play("siren", -2.0)
	wave_started.emit(wave)


func _spawn_point(gate: int, kind: String) -> Vector3:
	var pp: Vector3 = map.player.global_position
	var p := Vector3.ZERO
	if spawn_near:
		var a: float = map.player.yaw + PI + randf_range(-0.8, 0.8)   # in front of the camera
		p = pp + Vector3(sin(a), 0, cos(a)) * randf_range(9.0, 16.0)
	else:
		var out: Vector3 = (map.shelter.GATES[gate].outward as Vector3)
		var side := Vector3(-out.z, 0, out.x)
		var dist := SPAWN_DIST + (6.0 if kind == "spitter" else 0.0) + randf_range(0.0, 8.0)
		p = out * dist + side * randf_range(-3.0, 3.0)
		if Vector2(p.x - pp.x, p.z - pp.z).length() < MIN_SPAWN_DIST:   # the survivor is out there: spawn farther back
			p += out * 25.0
	p.y = map.ground_y(p.x, p.z) + 0.15
	return p


func _spawn_one() -> void:
	var kind: String = _queue.pop_back()
	var gates: Array = plan.get("gates", ALL)
	var gate: int = gates[randi() % gates.size()]
	var p := _spawn_point(gate, kind)
	var z: CharacterBody3D = ZOMBIE.new()
	z.target = map.player
	z.kind = kind
	z.hp_scale = 1.0 + 0.06 * (wave - 1)
	_root.add_child(z)
	z.global_position = p
	z.died.connect(_on_died)
	to_spawn -= 1
	alive += 1


func _on_died(z: Node3D) -> void:
	alive -= 1
	kills += 1
	if map.has_method("on_zombie_killed"):
		map.on_zombie_killed(z)
	zombie_killed.emit(kills)
	if to_spawn == 0 and alive == 0:
		break_t = INTERMISSION
		wave_cleared.emit(wave)
		if wave == WAVES.size():
			active = false
			victory.emit()


## After the victory screen: keep going into the endless waves.
func continue_endless() -> void:
	active = true
	break_t = INTERMISSION


## Skip the rest of the intermission (the shop button).
func call_next_wave() -> void:
	if intermission():
		break_t = minf(break_t, 0.5)
