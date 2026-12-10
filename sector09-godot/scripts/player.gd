extends CharacterBody3D
## The Last Survivor — third-person controller for the Blender character (assets/survivor/last_survivor.glb).
##
## The GLB carries these clips from the Blender rig: Idle, Walk, Run (cycles) and Aim, Reload, Pose_Shove,
## Pose_Front, Pose_Side, Pose_Sprint (poses). An AnimationTree plays the legs from Idle/Walk/Run
## and layers the upper body (Aim, Reload or Shove) on top with a bone filter.
##
## Combat: the pistol is hitscan from the centre of the screen (left mouse), 12 rounds a magazine;
## Space shoves zombies in front back; zombies call take_damage() when they land a hit.

signal hurt(amount: float)
signal hit_enemy(headshot: bool, killed: bool)
signal fired
signal died

const WALK_SPEED := 4.2
const AIM_SPEED := 2.6
const RUN_SPEED := 7.5
const ACCEL := 10.0
const GRAVITY := 22.0
const MOUSE_SENS := 0.0025      # times GameSettings.mouse_sens
const MAG_SIZE := 12
const FIRE_DELAY := 0.22
const RANGE := 80.0
const DAMAGE := 34.0
const LOWER_BONES := ["hips", "thigh.L", "shin.L", "foot.L", "thigh.R", "shin.R", "foot.R"]

var model: Node3D
var anim: AnimationPlayer
var tree: AnimationTree
var pivot: Node3D
var spring: SpringArm3D
var cam: Camera3D
var flashlight: SpotLight3D
var ring: MeshInstance3D
var yaw := PI
var pitch := -0.22
var facing := 0.0
var shove_t := 0.0
var reload_t := 0.0
var upper_state := "aim"
var stamina := 100.0
## scripted input for demos and screenshots (see sector09.gd --demo)
var auto_move := Vector2.ZERO
var auto_aim := false
var auto_fire := false

var max_health := 100.0
var health := 100.0
var dead := false
var ammo := MAG_SIZE
var reserve := 60
var kills := 0
var fire_t := 0.0
var hipfire_t := 0.0
var recoil := 0.0
var pistol: Node3D
var muzzle_light: OmniLight3D
var _reloading := false


func _ready() -> void:
	_setup_input()
	add_to_group("player")
	collision_layer = 2                  # player
	collision_mask = 1 | 4               # world, enemies
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new(); cap.radius = 0.35; cap.height = 1.8
	col.shape = cap; col.position.y = 0.9
	add_child(col)
	floor_snap_length = 0.4
	floor_max_angle = deg_to_rad(50)

	model = (load("res://assets/survivor/last_survivor.glb") as PackedScene).instantiate()
	model.name = "Survivor"
	add_child(model)
	anim = model.find_child("AnimationPlayer", true, false)
	for n in ["Walk", "Run", "Idle"]:
		if anim.has_animation(n):
			anim.get_animation(n).loop_mode = Animation.LOOP_LINEAR
	_build_anim_tree()
	_attach_flashlight()
	pistol = model.find_child("Pistol", true, false) as Node3D
	muzzle_light = OmniLight3D.new()
	muzzle_light.light_color = Color(1.0, 0.75, 0.4); muzzle_light.omni_range = 7.0
	muzzle_light.light_energy = 0.0; muzzle_light.shadow_enabled = false
	add_child(muzzle_light)
	for mi in model.find_children("*", "MeshInstance3D", true, false):
		(mi as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON

	# shoulder camera
	pivot = Node3D.new(); pivot.position = Vector3(0, 1.62, 0); pivot.top_level = true
	add_child(pivot)
	spring = SpringArm3D.new(); spring.spring_length = 3.4; spring.position = Vector3(0.55, 0.1, 0); spring.margin = 0.2
	spring.add_excluded_object(get_rid())
	pivot.add_child(spring)
	cam = Camera3D.new(); cam.fov = 62.0; cam.far = 700.0
	spring.add_child(cam)
	cam.make_current()

	ring = _make_ring()
	add_child(ring)
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _setup_input() -> void:
	var keys := {
		"move_forward": [KEY_W, KEY_UP], "move_back": [KEY_S, KEY_DOWN], "move_left": [KEY_A, KEY_LEFT], "move_right": [KEY_D, KEY_RIGHT],
		"sprint": [KEY_SHIFT], "shove": [KEY_SPACE], "reload": [KEY_R], "flashlight": [KEY_F],
	}
	for action in keys:
		if InputMap.has_action(action):
			continue
		InputMap.add_action(action)
		for k in keys[action]:
			var ev := InputEventKey.new(); ev.physical_keycode = k
			InputMap.action_add_event(action, ev)
	if not InputMap.has_action("interact"):
		InputMap.add_action("interact")
		var ek := InputEventKey.new(); ek.physical_keycode = KEY_E
		InputMap.action_add_event("interact", ek)
	for pair in [["aim", MOUSE_BUTTON_RIGHT], ["fire", MOUSE_BUTTON_LEFT]]:
		if not InputMap.has_action(pair[0]):
			InputMap.add_action(pair[0])
			var mb := InputEventMouseButton.new(); mb.button_index = pair[1]
			InputMap.action_add_event(pair[0], mb)


func _build_anim_tree() -> void:
	tree = AnimationTree.new()
	model.add_child(tree)
	tree.anim_player = tree.get_path_to(anim)
	var bt := AnimationNodeBlendTree.new()

	var lower := AnimationNodeBlendSpace1D.new()
	lower.add_blend_point(_clip("Idle"), 0.0, -1, &"idle")
	lower.add_blend_point(_clip("Walk"), 1.0, -1, &"walk")
	lower.add_blend_point(_clip("Run"), 2.0, -1, &"run")
	bt.add_node("lower", lower, Vector2(0, 0))
	bt.add_node("pace", AnimationNodeTimeScale.new(), Vector2(200, 0))
	bt.connect_node("pace", 0, "lower")

	var up := AnimationNodeTransition.new()
	up.xfade_time = 0.12
	var names := ["aim", "reload", "shove"]
	var clips := ["Aim", "Reload", "Pose_Shove"]
	up.input_count = names.size()
	for i in names.size():
		up.set_input_name(i, names[i])
		bt.add_node(names[i], _clip(clips[i]), Vector2(0, 200 + i * 120))
	bt.add_node("upper", up, Vector2(200, 200))
	for i in names.size():
		bt.connect_node("upper", i, names[i])

	# upper body on top of the legs, filtered to every bone except hips + legs
	var mix := AnimationNodeBlend2.new()
	mix.filter_enabled = true
	var aim_anim := anim.get_animation("Aim")
	for i in aim_anim.get_track_count():
		var path := aim_anim.track_get_path(i)
		if not (path.get_concatenated_subnames() in LOWER_BONES):
			mix.set_filter_path(path, true)
	bt.add_node("mix", mix, Vector2(400, 100))
	bt.connect_node("mix", 0, "pace")
	bt.connect_node("mix", 1, "upper")
	bt.connect_node("output", 0, "mix")
	tree.tree_root = bt
	tree.active = true
	tree.set("parameters/mix/blend_amount", 0.0)


func _clip(n: String) -> AnimationNodeAnimation:
	var a := AnimationNodeAnimation.new()
	a.animation = n
	return a


func _attach_flashlight() -> void:
	var fl := model.find_child("Flashlight", true, false) as Node3D
	flashlight = SpotLight3D.new()
	flashlight.light_color = Color(1.0, 0.94, 0.8)
	flashlight.light_energy = 9.0
	flashlight.spot_range = 32.0
	flashlight.spot_angle = 22.0
	flashlight.spot_angle_attenuation = 0.6
	flashlight.shadow_enabled = true
	flashlight.light_volumetric_fog_energy = 2.0
	# the lens points along the flashlight's local +X; a SpotLight3D shines along its -Z
	flashlight.position = Vector3(0.12, 0, 0)
	flashlight.rotation_degrees = Vector3(0, -90, 0)
	if fl:
		fl.add_child(flashlight)
	else:
		flashlight.position = Vector3(0.2, 1.3, 0.4); flashlight.rotation_degrees = Vector3(-8, 180, 0)
		model.add_child(flashlight)


## Glowing HUD ring at the feet, as on the character sheet.
func _make_ring() -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var pm := PlaneMesh.new(); pm.size = Vector2(1.9, 1.9)
	mi.mesh = pm
	var sh := Shader.new()
	sh.code = """
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled;
uniform float stamina = 1.0;
void fragment() {
	vec2 d = UV - 0.5;
	float r = length(d) * 2.0;
	float a = atan(d.y, d.x) / 6.2831853 + 0.5;
	float ring1 = smoothstep(0.035, 0.0, abs(r - 0.92));
	float ring2 = smoothstep(0.025, 0.0, abs(r - 0.78)) * step(a, stamina);
	float ticks = smoothstep(0.03, 0.0, abs(r - 1.0)) * step(0.97, fract(a * 4.0 + 0.015)) * 2.0;
	vec3 c = vec3(0.35, 0.62, 1.0) * ring1 + vec3(0.35, 0.85, 1.0) * ring2 + vec3(0.6, 0.8, 1.0) * ticks;
	ALBEDO = c * 1.6;
	ALPHA = clamp(ring1 + ring2 + ticks, 0.0, 1.0);
}
"""
	var mat := ShaderMaterial.new(); mat.shader = sh
	mi.material_override = mat
	mi.position.y = 0.06
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


func apply_settings() -> void:
	flashlight.shadow_enabled = GameSettings.shadows


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var k := MOUSE_SENS * GameSettings.mouse_sens
		yaw -= event.relative.x * k
		pitch = clampf(pitch - event.relative.y * k, -1.1, 0.6)
	elif event is InputEventMouseButton and event.pressed and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED   # Esc (pause menu) frees the mouse
	if dead:
		return
	if event.is_action_pressed("flashlight"):
		flashlight.visible = not flashlight.visible
	if event.is_action_pressed("shove") and shove_t <= 0.0 and stamina >= 25.0:
		shove_t = 0.45; stamina -= 25.0
		_do_shove()
	if event.is_action_pressed("reload"):
		start_reload()
	if event.is_action_pressed("fire"):
		try_fire()


func _sfx() -> Node:
	var sc := get_tree().current_scene
	return sc.get_node_or_null("Sfx") if sc else null


func start_reload() -> void:
	if reload_t > 0.0 or ammo >= MAG_SIZE or reserve <= 0:
		return
	reload_t = 1.1; _reloading = true
	var s := _sfx()
	if s: s.play("reload")


func try_fire() -> void:
	if dead or fire_t > 0.0 or reload_t > 0.0 or shove_t > 0.0:
		return
	if ammo <= 0:
		var s0 := _sfx()
		if s0: s0.play("click")
		fire_t = 0.3
		start_reload()
		return
	ammo -= 1
	fire_t = FIRE_DELAY
	hipfire_t = 0.6
	recoil = 1.0
	yaw += randf_range(-0.002, 0.002)
	fired.emit()
	var s := _sfx()
	if s: s.play("shot", 0.0, randf_range(0.95, 1.05))

	# hitscan from the centre of the screen; the muzzle only decides where the tracer starts
	var from := cam.global_position
	var dir := -cam.global_basis.z
	var spread := 0.0 if Input.is_action_pressed("aim") or auto_aim else 0.012
	dir = (dir + cam.global_basis.x * randf_range(-spread, spread) + cam.global_basis.y * randf_range(-spread, spread)).normalized()
	var q := PhysicsRayQueryParameters3D.create(from, from + dir * RANGE, 1 | 4, [get_rid()])
	var hit := get_world_3d().direct_space_state.intersect_ray(q)
	var end: Vector3 = hit.position if hit else from + dir * RANGE
	var muzzle := _muzzle_pos(end)
	muzzle_light.global_position = muzzle
	muzzle_light.light_energy = 6.0
	_tracer(muzzle, end)
	if hit:
		var c: Object = hit.collider
		if c is Node and (c as Node).is_in_group("zombies") and c.has_method("take_damage"):
			var z := c as Node3D
			var head: bool = end.y - z.global_position.y > float(z.get("head_height"))
			var was_dead: bool = z.get("dead")
			z.take_damage(DAMAGE, global_position, head)
			var killed: bool = z.get("dead") and not was_dead
			if killed:
				kills += 1
			hit_enemy.emit(head, killed)
			_puff(end, hit.normal, Color(0.32, 0.02, 0.02), 14)
			if s: s.play_at("hit", end, 2.0)
		else:
			_puff(end, hit.normal, Color(0.45, 0.42, 0.36), 8)


func _muzzle_pos(toward: Vector3) -> Vector3:
	if pistol is MeshInstance3D:
		var mi := pistol as MeshInstance3D
		var c := mi.global_transform * mi.get_aabb().get_center()
		return c + (toward - c).normalized() * 0.14
	return global_position + Vector3(0, 1.35, 0) + model.global_basis.z * 0.5


func _tracer(a: Vector3, b: Vector3) -> void:
	var len := a.distance_to(b)
	if len < 0.5:
		return
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new(); bm.size = Vector3(0.012, 0.012, minf(len, 6.0))
	mi.mesh = bm
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = Color(1.0, 0.85, 0.5); m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	get_parent().add_child(mi)
	mi.look_at_from_position(a, b, Vector3.UP if absf((b - a).normalized().y) < 0.99 else Vector3.RIGHT)
	mi.global_position = a + (b - a).normalized() * minf(len, 6.0) * 0.5
	var tw := mi.create_tween()
	tw.tween_property(mi, "global_position", b - (b - a).normalized() * minf(len, 6.0) * 0.5, minf(len / 220.0, 0.12))
	tw.parallel().tween_property(m, "albedo_color:a", 0.0, 0.12)
	tw.tween_callback(mi.queue_free)


## A short burst of particles where a bullet lands (dust on the world, blood on a zombie).
func _puff(p: Vector3, normal: Vector3, col: Color, n: int) -> void:
	var fx := CPUParticles3D.new()
	fx.one_shot = true; fx.emitting = true; fx.amount = n; fx.lifetime = 0.5; fx.explosiveness = 1.0
	fx.direction = normal; fx.spread = 40.0
	fx.initial_velocity_min = 1.0; fx.initial_velocity_max = 3.0
	fx.gravity = Vector3(0, -9, 0)
	fx.scale_amount_min = 0.5; fx.scale_amount_max = 1.2
	var sm := SphereMesh.new(); sm.radius = 0.025; sm.height = 0.05; sm.radial_segments = 6; sm.rings = 3
	var m := StandardMaterial3D.new(); m.albedo_color = col; m.roughness = 0.6
	sm.material = m
	fx.mesh = sm
	get_parent().add_child(fx)
	fx.global_position = p + normal * 0.05
	get_tree().create_timer(1.2).timeout.connect(fx.queue_free)


## Space: push every zombie in a cone in front of the survivor back and stun it.
func _do_shove() -> void:
	var s := _sfx()
	if s: s.play("shove")
	var fwd := model.global_basis.z; fwd.y = 0.0; fwd = fwd.normalized()
	for z in get_tree().get_nodes_in_group("zombies"):
		var n := z as Node3D
		if n.get("dead"):
			continue
		var d := n.global_position - global_position; d.y = 0.0
		if d.length() < 2.2 and (d.length() < 0.6 or fwd.dot(d.normalized()) > 0.35):
			n.shove(global_position, 7.0)


## Called by zombies when an attack lands.
func take_damage(amount: float, from: Vector3) -> void:
	if dead:
		return
	health = maxf(health - amount, 0.0)
	var away := global_position - from; away.y = 0.0
	velocity += away.normalized() * 2.5
	hurt.emit(amount)
	var s := _sfx()
	if s: s.play("hurt")
	if health <= 0.0:
		_die()


func heal(amount: float) -> void:
	if not dead:
		health = minf(health + amount, max_health)


func _die() -> void:
	dead = true
	flashlight.visible = false
	tree.active = false
	anim.play("Idle")
	anim.pause()
	_fall_basis = model.basis
	create_tween().set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN).tween_method(_fall, 0.0, 1.0, 0.9)
	died.emit()


var _fall_basis := Basis()


func _fall(k: float) -> void:
	model.basis = Basis(_fall_basis.x.normalized(), k * 1.45) * _fall_basis


func _physics_process(delta: float) -> void:
	fire_t -= delta; hipfire_t -= delta
	recoil = maxf(recoil - delta * 6.0, 0.0)
	muzzle_light.light_energy = maxf(muzzle_light.light_energy - delta * 90.0, 0.0)
	if dead:
		velocity.x = lerpf(velocity.x, 0.0, 0.2); velocity.z = lerpf(velocity.z, 0.0, 0.2)
		velocity.y = -0.5 if is_on_floor() else velocity.y - GRAVITY * delta
		move_and_slide()
		return
	if auto_fire or (Input.is_action_pressed("fire") and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED and fire_t < -0.15):
		try_fire()   # holding the trigger keeps firing at a slower pace
	if _reloading and reload_t <= 0.05:
		_reloading = false
		var take := mini(MAG_SIZE - ammo, reserve)
		ammo += take; reserve -= take
	var input := Input.get_vector("move_left", "move_right", "move_forward", "move_back") + auto_move
	var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	var dir := (right * input.x - fwd * input.y)
	if dir.length() > 1.0:
		dir = dir.normalized()
	var aiming := Input.is_action_pressed("aim") or auto_aim or hipfire_t > 0.0
	var sprint := Input.is_action_pressed("sprint") and dir.length() > 0.1 and not aiming and stamina > 0.0
	var speed := RUN_SPEED if sprint else AIM_SPEED if aiming else WALK_SPEED
	if shove_t > 0.0:
		speed *= 0.5
	stamina = clampf(stamina + (-28.0 if sprint else 22.0) * delta, 0.0, 100.0)

	var target := dir * speed
	velocity.x = lerpf(velocity.x, target.x, 1.0 - exp(-ACCEL * delta))
	velocity.z = lerpf(velocity.z, target.z, 1.0 - exp(-ACCEL * delta))
	if is_on_floor():
		velocity.y = -0.5
	else:
		velocity.y -= GRAVITY * delta
	move_and_slide()
	# fell through before terrain collision was ready: put back on the ground
	if global_position.y < -40.0:
		global_position.y = 20.0; velocity = Vector3.ZERO

	# facing: toward the camera while aiming, otherwise toward the direction of travel
	var hv := Vector2(velocity.x, velocity.z)
	var back := false
	if aiming:
		facing = yaw + PI
		back = hv.length() > 0.3 and Vector2(fwd.x, fwd.z).dot(hv) < -0.2
	elif hv.length() > 0.4:
		facing = atan2(velocity.x, velocity.z)
	model.rotation.y = lerp_angle(model.rotation.y, facing, 1.0 - exp(-12.0 * delta))

	# animation
	shove_t -= delta; reload_t -= delta
	var spd := hv.length()
	var blend := 0.0 if spd < 0.3 else (spd / WALK_SPEED if not sprint else 1.0 + clampf((spd - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0.0, 1.0))
	tree.set("parameters/lower/blend_position", clampf(blend, 0.0, 2.0))
	tree.set("parameters/pace/scale", (-1.0 if back else 1.0) * (1.0 if spd < 0.3 else clampf(spd / (RUN_SPEED if sprint else WALK_SPEED), 0.6, 1.4) * 1.25))
	var want := "shove" if shove_t > 0.0 else "reload" if reload_t > 0.0 else "aim"
	if want != upper_state:
		upper_state = want
		tree.set("parameters/upper/transition_request", want)
	# the upper-body layer only takes over to aim, reload or shove; otherwise the arms swing with the legs
	var cur: float = tree.get("parameters/mix/blend_amount")
	var goal := 1.0 if aiming or shove_t > 0.0 or reload_t > 0.0 else 0.0
	tree.set("parameters/mix/blend_amount", lerpf(cur, goal, 1.0 - exp(-10.0 * delta)))

	(ring.material_override as ShaderMaterial).set_shader_parameter("stamina", stamina / 100.0)


func _process(_delta: float) -> void:
	pivot.global_position = global_position + Vector3(0, 1.62, 0)
	pivot.rotation = Vector3(pitch, yaw, 0)
	var base_fov := GameSettings.fov
	cam.fov = lerpf(cam.fov, base_fov * 0.78 if (Input.is_action_pressed("aim") or auto_aim) and not dead else base_fov, 0.15)
	pivot.rotation.x += recoil * 0.02
