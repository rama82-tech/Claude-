extends CharacterBody3D
## An infected. Walkers shamble, runners lunge; both follow the navigation mesh to the survivor,
## attack in reach, flinch when shot or shoved, and fall when killed.
##
## Model: assets/meshy/enemy.glb if present (e.g. a model exported from Meshy), otherwise the
## Blender zombie in assets/zombie/zombie.glb. Clips are found by name (idle, walk, run, attack,
## hit, death), so any rigged model with similarly named clips works.

signal died(zombie: Node3D)

const MODELS := ["res://assets/meshy/enemy.glb", "res://assets/zombie/zombie.glb"]
const ATTACK_RANGE := 1.45
const ATTACK_DAMAGE := 12.0
const GRAVITY := 22.0
const SHIRTS := [Color(0.15, 0.14, 0.12), Color(0.2, 0.19, 0.17), Color(0.17, 0.07, 0.06), Color(0.08, 0.12, 0.08),
	Color(0.07, 0.09, 0.14), Color(0.22, 0.2, 0.13), Color(0.12, 0.12, 0.13)]

static var _scene_cache: PackedScene

var target: Node3D            # the player
var runner := false
var max_health := 100.0
var health := 100.0
var dead := false
var speed := 1.3
var head_height := 1.42       # a hit above this (metres over the feet) is a headshot

var model: Node3D
var anim: AnimationPlayer
var agent: NavigationAgent3D
var clips := {}               # role -> clip name
var stagger := 0.0
var attack_t := 0.0           # time into the current attack, < 0 when not attacking
var attack_cd := 0.0
var hit_done := false
var knock := Vector3.ZERO
var repath := 0.0
var _anim_now := ""
var _groan := 0.0


func _ready() -> void:
	collision_layer = 4                  # enemies
	collision_mask = 1 | 2 | 4           # world, player, other enemies
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new(); cap.radius = 0.34; cap.height = 1.75
	col.shape = cap; col.position.y = 0.875
	add_child(col)
	floor_snap_length = 0.5
	floor_max_angle = deg_to_rad(50)

	model = _load_model()
	add_child(model)
	var s := randf_range(0.92, 1.08)
	model.scale *= s
	head_height *= s
	add_to_group("zombies")
	_vary_clothes()
	anim = model.find_child("AnimationPlayer", true, false)
	_find_clips()

	agent = NavigationAgent3D.new()
	agent.path_desired_distance = 0.8
	agent.target_desired_distance = 1.0
	agent.radius = 0.4
	agent.height = 1.8
	agent.avoidance_enabled = true
	agent.max_speed = 6.0
	agent.neighbor_distance = 4.0
	agent.velocity_computed.connect(_on_velocity)
	add_child(agent)

	speed = randf_range(3.6, 4.4) if runner else randf_range(1.0, 1.6)
	health = max_health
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


## Each zombie gets its own shirt colour.
func _vary_clothes() -> void:
	var col: Color = SHIRTS[randi() % SHIRTS.size()]
	for mi in model.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		for i in m.mesh.get_surface_count() if m.mesh else 0:
			var mat := m.mesh.surface_get_material(i) as StandardMaterial3D
			if mat and mat.resource_name.begins_with("ZShirt"):
				var dup := mat.duplicate() as StandardMaterial3D
				dup.albedo_color = col * (0.55 if mat.resource_name.contains("Dark") else 1.0)
				dup.albedo_color.a = 1.0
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
	stagger -= delta; attack_cd -= delta; repath -= delta
	var to_target := Vector3.ZERO
	var dist := 999.0
	if target and is_instance_valid(target) and not target.get("dead"):
		to_target = target.global_position - global_position
		dist = Vector2(to_target.x, to_target.z).length()

	var want := Vector3.ZERO
	if stagger > 0.0:
		pass
	elif attack_t >= 0.0:
		_update_attack(delta, dist)
	elif dist < ATTACK_RANGE and attack_cd <= 0.0:
		attack_t = 0.0; hit_done = false
		_play("attack", 0.1, 1.25)
	elif dist < 900.0:
		if repath <= 0.0:
			agent.target_position = target.global_position
			repath = 0.25 if dist < 15.0 else 0.8
		var next := agent.get_next_path_position()
		var d := next - global_position
		d.y = 0.0
		if d.length() < 0.05 or agent.is_navigation_finished():   # no path yet: walk straight at the target
			d = Vector3(to_target.x, 0, to_target.z)
		want = d.normalized() * speed

	# face where we are going, or the survivor while attacking
	var look := want if want.length() > 0.1 else (Vector3(to_target.x, 0, to_target.z) if attack_t >= 0.0 else Vector3.ZERO)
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
			if runner:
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


func _on_velocity(v: Vector3) -> void:
	if dead:
		return
	velocity.x = v.x + knock.x
	velocity.z = v.z + knock.z
	velocity.y = -0.5 if is_on_floor() else velocity.y - GRAVITY * get_physics_process_delta_time()
	move_and_slide()


func _update_attack(delta: float, dist: float) -> void:
	attack_t += delta
	_on_velocity(Vector3.ZERO)
	if not hit_done and attack_t > 0.42:
		hit_done = true
		if dist < ATTACK_RANGE + 0.45 and target.has_method("take_damage"):
			target.take_damage(ATTACK_DAMAGE * (1.3 if runner else 1.0), global_position)
	if attack_t > 0.85:
		attack_t = -1.0
		attack_cd = randf_range(0.6, 1.1)


## Hit by a bullet (or anything else). `from` is where the damage came from.
func take_damage(amount: float, from: Vector3, headshot := false) -> void:
	if dead:
		return
	health -= amount * (3.0 if headshot else 1.0)
	var away := global_position - from; away.y = 0.0
	if health <= 0.0:
		_die(away)
		return
	knock += away.normalized() * (1.6 if not headshot else 2.4)
	stagger = 0.35
	attack_t = -1.0
	_play("hit", 0.05, 1.4)
	_anim_now = ""   # resume locomotion clip after the flinch


## Shoved by the survivor: knocked back and stunned.
func shove(from: Vector3, force := 7.0) -> void:
	if dead:
		return
	var away := global_position - from; away.y = 0.0
	knock += away.normalized() * force
	stagger = 0.9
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
	var q := QuadMesh.new(); q.size = Vector2(1.6, 1.6); q.orientation = PlaneMesh.FACE_Y
	mi.mesh = q
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.09, 0.008, 0.006, 0.85)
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
