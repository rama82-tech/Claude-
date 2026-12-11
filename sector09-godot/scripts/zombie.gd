extends CharacterBody3D
## An infected. Four kinds (see KINDS):
##   walker    slow, comes in swarms, goes for the survivor and chews through barricades
##   runner    fast, low HP, weaves, and heads for any gate that has no barricade
##   breacher  huge HP, slow, barely flinches, does 3x damage to barricades
##   spitter   keeps its distance (out of sentry range) and lobs acid over the walls
## All follow the navigation mesh, attack in reach, flinch when shot or shoved, and fall when killed.
##
## Model: assets/meshy/enemy.glb if present (e.g. a model exported from Meshy), otherwise the
## Blender zombie in assets/zombie/zombie.glb. Clips are found by name (idle, walk, run, attack,
## hit, death), so any rigged model with similarly named clips works.

signal died(zombie: Node3D)

const MODELS := ["res://assets/meshy/enemy.glb", "res://assets/zombie/zombie.glb"]
const ACID := preload("res://scripts/acid.gd")
const ATTACK_RANGE := 1.45
const ATTACK_DAMAGE := 12.0
const BARRICADE_DAMAGE := 15.0      # per chew, times the kind's wall multiplier
const GRAVITY := 22.0
const LOB_RANGE := 46.0             # a spitter can hit the survivor from this far
const SPIT_HOLD := 30.0             # ...and holds position at this distance from the survivor
const SPIT_BACKOFF := 12.0          # ...backing away when the survivor gets closer than this
const TURRET_STANDOFF := 25.0       # ...and never walks into a sentry's 20 m range
const SHIRTS := [Color(0.15, 0.14, 0.12), Color(0.2, 0.19, 0.17), Color(0.17, 0.07, 0.06), Color(0.08, 0.12, 0.08),
	Color(0.07, 0.09, 0.14), Color(0.22, 0.2, 0.13), Color(0.12, 0.12, 0.13)]
## hp, speed range (m/s), cash dropped, size, damage to the survivor and to barricades (multipliers)
const KINDS := {
	"walker": {"hp": 100.0, "speed": [1.0, 1.6], "cash": 10, "size": Vector3(1, 1, 1), "dmg": 1.0, "wall": 1.0},
	"runner": {"hp": 55.0, "speed": [3.6, 4.4], "cash": 20, "size": Vector3(0.95, 0.97, 0.95), "dmg": 1.3, "wall": 1.0},
	"breacher": {"hp": 520.0, "speed": [0.85, 1.1], "cash": 50, "size": Vector3(1.7, 1.5, 1.7), "dmg": 2.2, "wall": 3.0},
	"spitter": {"hp": 70.0, "speed": [1.7, 2.2], "cash": 35, "size": Vector3(0.97, 0.97, 0.97), "dmg": 0.6, "wall": 1.0},
}

static var _scene_cache: PackedScene

var target: Node3D            # the player
var kind := "walker"          # set before add_child
var hp_scale := 1.0           # set before add_child: later waves are tougher
var max_health := 100.0
var health := 100.0
var dead := false
var speed := 1.3
var cash_value := 10
var dmg_mult := 1.0
var wall_mult := 1.0
var head_height := 1.42       # a hit above this (metres over the feet) is a headshot
var attack_range := ATTACK_RANGE

var model: Node3D
var anim: AnimationPlayer
var agent: NavigationAgent3D
var shelter: Node
var clips := {}               # role -> clip name
var stagger := 0.0
var attack_t := -1.0          # time into the current attack, < 0 when not attacking
var attack_cd := 0.0
var attack_victim: Node = null    # a barricade, or null for the player / a spit
var attack_face := Vector3.ZERO
var hit_done := false
var knock := Vector3.ZERO
var repath := 0.0
var spit_cd := 2.0
var _age := 0.0
var _phase := 0.0
var _radius := 0.34
var _anim_now := ""
var _groan := 0.0


func _ready() -> void:
	collision_layer = 4                  # enemies
	collision_mask = 1 | 2 | 4 | 8       # world, player, other enemies, barricades
	var k: Dictionary = KINDS.get(kind, KINDS.walker)
	max_health = float(k.hp) * hp_scale
	health = max_health
	cash_value = int(k.cash); dmg_mult = float(k.dmg); wall_mult = float(k.wall)
	var sc: Vector3 = (k.size as Vector3) * randf_range(0.94, 1.06)
	_radius = 0.34 * sc.x
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new(); cap.radius = _radius; cap.height = 1.75 * sc.y
	col.shape = cap; col.position.y = 0.875 * sc.y
	add_child(col)
	floor_snap_length = 0.5
	floor_max_angle = deg_to_rad(50)
	attack_range = ATTACK_RANGE + (sc.x - 1.0) * 0.9
	add_to_group("zombies")

	model = _load_model()
	add_child(model)
	model.scale *= sc
	head_height *= sc.y
	_vary_clothes()
	anim = model.find_child("AnimationPlayer", true, false)
	_find_clips()
	ZombieKit.apply(model, kind)
	shelter = get_tree().get_first_node_in_group("shelter")

	agent = NavigationAgent3D.new()
	agent.path_desired_distance = 0.8
	agent.target_desired_distance = 1.0
	agent.radius = 0.4 * maxf(sc.x, 1.0)
	agent.height = 1.8
	agent.avoidance_enabled = true
	agent.max_speed = 6.0
	agent.neighbor_distance = 4.0
	agent.velocity_computed.connect(_on_velocity)
	add_child(agent)

	speed = randf_range(float(k.speed[0]), float(k.speed[1]))
	_phase = randf() * TAU
	spit_cd = randf_range(1.5, 3.0)
	_play("idle")
	_groan = randf_range(1.0, 6.0)


func _load_model() -> Node3D:
	for p in MODELS:
		if ResourceLoader.exists(p):
			if p == MODELS[1]:
				if _scene_cache == null:
					_scene_cache = load(p)
				return _scene_cache.instantiate()
			var n: Node3D = (load(p) as PackedScene).instantiate()
			_fit_height(n, 1.8)   # an outside model may come in any size
			return n
	return Node3D.new()


## Scale a model so it stands `h` metres tall, feet on the origin.
func _fit_height(n: Node3D, h: float) -> void:
	add_child(n)
	var box := AABB(); var first := true
	for mi in n.find_children("*", "MeshInstance3D", true, false):
		var b: AABB = (n.global_transform.affine_inverse() * (mi as MeshInstance3D).global_transform) * (mi as MeshInstance3D).get_aabb()
		box = b if first else box.merge(b); first = false
	remove_child(n)
	if box.size.y > 0.01:
		var k := h / box.size.y
		n.scale = Vector3.ONE * k
		n.position.y = -box.position.y * k


## Each zombie gets its own shirt colour; breachers are darker and angrier, spitters glow green.
func _vary_clothes() -> void:
	var col: Color = SHIRTS[randi() % SHIRTS.size()]
	for mi in model.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		for i in m.mesh.get_surface_count() if m.mesh else 0:
			var mat := m.mesh.surface_get_material(i) as StandardMaterial3D
			if mat == null:
				continue
			if mat.resource_name.begins_with("ZShirt"):
				var dup := mat.duplicate() as StandardMaterial3D
				dup.albedo_color = col * (0.55 if mat.resource_name.contains("Dark") else 1.0)
				dup.albedo_color.a = 1.0
				m.set_surface_override_material(i, dup)
			elif mat.resource_name.begins_with("ZSkin") and (kind == "breacher" or kind == "spitter"):
				var dup := mat.duplicate() as StandardMaterial3D
				if kind == "breacher":
					dup.albedo_color = mat.albedo_color * Color(0.85, 0.6, 0.6)
				else:
					dup.albedo_color = mat.albedo_color.lerp(Color(0.36, 0.64, 0.14), 0.65)
					dup.emission_enabled = true
					dup.emission = Color(0.3, 0.9, 0.08)
					dup.emission_energy_multiplier = 0.4
				m.set_surface_override_material(i, dup)


func _find_clips() -> void:
	if anim == null:
		return
	var roles := {"idle": ["zidle", "idle"], "walk": ["zwalk", "walk"], "run": ["zrun", "run"],
		"attack": ["zattack", "attack", "bite"], "hit": ["zhit", "hit", "damage"], "death": ["zdeath", "death", "die", "dead"]}
	var names := anim.get_animation_list()
	for role in roles:
		for key in roles[role]:
			for n in names:
				if String(n).to_lower().contains(key) and not clips.has(role):
					clips[role] = n
	for role in ["idle", "walk", "run"]:
		if clips.has(role):
			anim.get_animation(clips[role]).loop_mode = Animation.LOOP_LINEAR
	if clips.has("death"):
		anim.get_animation(clips.death).loop_mode = Animation.LOOP_NONE
	if not clips.has("run") and clips.has("walk"):
		clips.run = clips.walk


func _play(role: String, blend := 0.2, speed_scale := 1.0) -> void:
	if anim == null or not clips.has(role):
		return
	if _anim_now == role and anim.is_playing():
		anim.speed_scale = speed_scale
		return
	_anim_now = role
	anim.play(clips[role], blend)
	anim.speed_scale = speed_scale


func _physics_process(delta: float) -> void:
	if dead:
		if not is_on_floor():
			velocity.y -= GRAVITY * delta
			move_and_slide()
		return
	_age += delta
	stagger -= delta; attack_cd -= delta; repath -= delta; spit_cd -= delta
	var to_target := Vector3.ZERO
	var dist := 999.0
	var alive_target: bool = target != null and is_instance_valid(target) and not target.get("dead")
	if alive_target:
		to_target = target.global_position - global_position
		dist = Vector2(to_target.x, to_target.z).length()

	var bar: Node = _barricade_in_reach() if kind != "spitter" else null
	var mach: Node = _machine_in_reach() if kind != "spitter" and bar == null else null
	var want := Vector3.ZERO
	var face := Vector3.ZERO
	if stagger > 0.0:
		pass
	elif attack_t >= 0.0:
		_update_attack(delta, dist)
		face = attack_face
	elif kind == "spitter":
		want = _spitter_move(dist, to_target) if alive_target else Vector3.ZERO
		if alive_target and spit_cd <= 0.0 and dist <= LOB_RANGE and dist >= 5.0:
			_begin_attack(null, Vector3(to_target.x, 0, to_target.z))
		elif alive_target and dist < attack_range and attack_cd <= 0.0:
			_begin_attack(target, Vector3(to_target.x, 0, to_target.z))
	elif alive_target and dist < attack_range and attack_cd <= 0.0:
		_begin_attack(target, Vector3(to_target.x, 0, to_target.z))
	elif bar != null and (not alive_target or dist > attack_range):
		# stopped by a barricade: stand and chew on it
		face = -bar.outward
		if attack_cd <= 0.0:
			_begin_attack(bar, -bar.outward)
	elif mach != null and (not alive_target or dist > attack_range):
		# a tycoon machine in the way: smash it
		var md: Vector3 = (mach as Node3D).global_position - global_position
		face = Vector3(md.x, 0, md.z)
		if attack_cd <= 0.0:
			_begin_attack(mach, face)
	elif alive_target:
		if repath <= 0.0:
			agent.target_position = _nav_goal()
			repath = 0.25 if dist < 15.0 else 0.8
		var next := agent.get_next_path_position()
		var d := next - global_position
		d.y = 0.0
		if d.length() < 0.05 or agent.is_navigation_finished():   # no path yet: walk straight at the target
			d = Vector3(to_target.x, 0, to_target.z)
		d = d.normalized()
		if kind == "runner":   # weave from side to side
			d = (d + Vector3(-d.z, 0, d.x) * sin(_age * 2.4 + _phase) * 0.5).normalized()
		want = d * speed

	# face where we are going, or the target while attacking; spitters always watch the survivor
	var look := face if face.length() > 0.05 else want
	if kind == "spitter" and alive_target and dist < 60.0 and stagger <= 0.0:
		look = Vector3(to_target.x, 0, to_target.z)
	if look.length() > 0.05:
		model.rotation.y = lerp_angle(model.rotation.y, atan2(look.x, look.z), 1.0 - exp(-8.0 * delta))

	knock = knock.lerp(Vector3.ZERO, 1.0 - exp(-6.0 * delta))
	if agent.avoidance_enabled and want.length() > 0.0:
		agent.velocity = want
	else:
		_on_velocity(want)

	if stagger <= 0.0 and attack_t < 0.0:
		var hs := Vector2(velocity.x, velocity.z).length()
		if hs > 0.2:
			if kind == "runner":
				_play("run", 0.2, clampf(hs / 4.0, 0.7, 1.4))
			else:
				_play("walk", 0.25, clampf(hs / 1.3, 0.6, 1.5))
		else:
			_play("idle", 0.3)
	_groan -= delta
	if _groan <= 0.0:
		_groan = randf_range(4.0, 10.0)
		var sfx := get_tree().current_scene.get_node_or_null("Sfx")
		if sfx and dist < 25.0:
			sfx.play_at("groan", global_position)


## Where the navigation agent should head. Runners rush a gate that has no barricade.
func _nav_goal() -> Vector3:
	if kind == "breacher":   # breachers go for the nearest standing machine (tycoon mode)
		var m := _nearest_machine(45.0)
		if m != null:
			return m.global_position
	if kind == "runner" and shelter and shelter.in_safe_zone(target.global_position) and not shelter.in_safe_zone(global_position):
		var gp: Vector3 = shelter.nearest_open_gate_point(global_position)
		if gp != Vector3.INF and Vector2(global_position.x - gp.x, global_position.z - gp.z).length() > 5.0:
			return gp
	return target.global_position


## The nearest standing tycoon machine within `r` metres, or null.
func _nearest_machine(r: float) -> Node3D:
	var best: Node3D = null
	var best_d := r
	for m in get_tree().get_nodes_in_group("tycoon_machines"):
		if m.standing():
			var d := Vector2(m.global_position.x - global_position.x, m.global_position.z - global_position.z).length()
			if d < best_d:
				best = m; best_d = d
	return best


## A standing tycoon machine this zombie is touching, or null.
func _machine_in_reach() -> Node:
	var m := _nearest_machine(3.5)
	if m != null:
		var d := Vector2(m.global_position.x - global_position.x, m.global_position.z - global_position.z).length()
		if d < float(m.get("radius")) + 0.9 + _radius:
			return m
	return null


## The nearest standing barricade this zombie is pressed against from the outside, or null.
func _barricade_in_reach() -> Node:
	var best: Node = null
	var best_d := 1.1 + _radius
	for b in get_tree().get_nodes_in_group("barricades"):
		if b.standing() and b.is_outside(global_position):
			var d: float = b.edge_dist(global_position)
			if d < best_d:
				best = b; best_d = d
	return best


## Spitter: close in until about SPIT_HOLD from the survivor (or 25 m from a sentry), back off
## when the survivor comes near.
func _spitter_move(dist: float, to_target: Vector3) -> Vector3:
	if dist < SPIT_BACKOFF:
		var away := Vector3(-to_target.x, 0, -to_target.z).normalized()
		return away * speed * 0.9
	var turret_d: float = shelter.nearest_turret_dist(global_position) if shelter else INF
	var hold := (dist <= SPIT_HOLD or turret_d <= TURRET_STANDOFF) and dist <= LOB_RANGE - 2.0
	if hold:
		return Vector3.ZERO
	if repath <= 0.0:
		agent.target_position = target.global_position
		repath = 0.6
	var d := agent.get_next_path_position() - global_position
	d.y = 0.0
	if d.length() < 0.05 or agent.is_navigation_finished():
		d = Vector3(to_target.x, 0, to_target.z)
	return d.normalized() * speed


func _on_velocity(v: Vector3) -> void:
	if dead:
		return
	velocity.x = v.x + knock.x
	velocity.z = v.z + knock.z
	velocity.y = -0.5 if is_on_floor() else velocity.y - GRAVITY * get_physics_process_delta_time()
	move_and_slide()


## victim: a barricade to chew, the player to hit, or null for a spit.
func _begin_attack(victim: Node, face: Vector3) -> void:
	attack_t = 0.0; hit_done = false
	attack_victim = victim
	attack_face = face
	_play("attack", 0.1, 1.25)


func _update_attack(delta: float, dist: float) -> void:
	attack_t += delta
	_on_velocity(Vector3.ZERO)
	if not hit_done and attack_t > 0.42:
		hit_done = true
		if attack_victim != null and is_instance_valid(attack_victim) and attack_victim.has_method("damage"):
			if attack_victim.standing():
				attack_victim.damage(BARRICADE_DAMAGE * wall_mult)
		elif attack_victim == null and kind == "spitter" and dist >= 5.0:
			_spit()
		elif target and is_instance_valid(target) and dist < attack_range + 0.45 and target.has_method("take_damage"):
			target.take_damage(ATTACK_DAMAGE * dmg_mult, global_position)
	if attack_t > 0.85:
		attack_t = -1.0
		attack_victim = null
		attack_cd = randf_range(0.6, 1.1)
		if kind == "spitter":
			spit_cd = randf_range(3.2, 4.2)


## Lob a glob of acid at where the survivor stands now.
func _spit() -> void:
	if target == null or not is_instance_valid(target):
		return
	var acid: Node3D = ACID.new()
	var from := global_position + Vector3(0, 1.45, 0) + model.global_basis.z * 0.35
	var to := target.global_position
	acid.from_pos = from
	acid.to_pos = to
	acid.target = target
	acid.flight = clampf(from.distance_to(to) / 16.0, 0.8, 2.8)
	var dir = get_tree().current_scene.get("director")
	acid.glow = not (dir != null and dir.blackout)
	get_tree().current_scene.add_child(acid)
	var sfx := get_tree().current_scene.get_node_or_null("Sfx")
	if sfx:
		sfx.play_at("spit", from, 0.0)


## Hit by a bullet (or anything else). `from` is where the damage came from. A flinch interrupts
## whatever it was doing (traps pass flinch=false so the spikes do not stun-lock the swarm).
func take_damage(amount: float, from: Vector3, headshot := false, flinch := true) -> void:
	if dead:
		return
	health -= amount * (3.0 if headshot else 1.0)
	var away := global_position - from; away.y = 0.0
	if health <= 0.0:
		_die(away)
		return
	var heavy := kind == "breacher"
	knock += away.normalized() * (1.6 if not headshot else 2.4) * (0.2 if heavy else 1.0)
	if flinch and not heavy:
		stagger = 0.35
		attack_t = -1.0
		_play("hit", 0.05, 1.4)
		_anim_now = ""   # resume locomotion clip after the flinch


## Shoved by the survivor: knocked back and stunned (breachers hardly notice).
func shove(from: Vector3, force := 7.0) -> void:
	if dead:
		return
	var heavy := kind == "breacher"
	var away := global_position - from; away.y = 0.0
	knock += away.normalized() * force * (0.2 if heavy else 1.0)
	stagger = 0.3 if heavy else 0.9
	attack_t = -1.0
	_play("hit", 0.05, 1.0)
	_anim_now = ""


func _die(away: Vector3) -> void:
	dead = true
	collision_layer = 0
	collision_mask = 1
	velocity = Vector3(away.normalized().x, 0, away.normalized().z) * 1.5
	agent.avoidance_enabled = false
	# fall away from the shot
	if away.length() > 0.01:
		model.rotation.y = atan2(-away.x, -away.z)
	_play("death", 0.08, 1.15)
	died.emit(self)
	_blood_pool()
	var tw := create_tween()
	tw.tween_interval(14.0)
	tw.tween_property(model, "position:y", -0.6, 3.0)
	tw.tween_callback(queue_free)


func _blood_pool() -> void:
	var mi := MeshInstance3D.new()
	var q := QuadMesh.new(); q.size = Vector2(1.6, 1.6) * model.scale.x; q.orientation = PlaneMesh.FACE_Y
	mi.mesh = q
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.09, 0.008, 0.006, 0.85) if kind != "spitter" else Color(0.1, 0.2, 0.02, 0.85)
	m.roughness = 0.2
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	var img := Image.create_empty(64, 64, false, Image.FORMAT_RGBA8)
	for y in 64:
		for x in 64:
			var d := Vector2(x - 32, y - 32).length() / 32.0
			var wob := 0.75 + 0.2 * sin(atan2(y - 32, x - 32) * 5.0 + randf() * 0.3)
			img.set_pixel(x, y, Color(1, 1, 1, clampf((wob - d) * 6.0, 0.0, 1.0)))
	m.albedo_texture = ImageTexture.create_from_image(img)
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.position = model.transform.basis.orthonormalized() * Vector3(0, 0, -0.7) + Vector3(0, 0.03, 0)   # under the fallen body
	mi.scale = Vector3.ZERO
	add_child(mi)
	create_tween().tween_property(mi, "scale", Vector3.ONE, 2.5).set_delay(0.8)
