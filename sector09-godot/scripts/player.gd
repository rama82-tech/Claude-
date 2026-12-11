extends CharacterBody3D
## The Last Survivor — third-person controller for the Blender character (assets/survivor/last_survivor.glb).
##
## The GLB carries these clips from the Blender rig: Idle, Walk, Run (cycles) and Aim, Reload, Pose_Shove,
## Pose_Front, Pose_Side, Pose_Sprint (poses). An AnimationTree plays the legs from Idle/Walk/Run
## and layers the upper body (Aim, Reload or Shove) on top with a bone filter.
##
## Combat: weapons are hitscan from the centre of the screen (left mouse). The pistol holds 12 rounds;
## the shotgun (a pickup) fires 8 pellets; the machete (a pickup) swings at whatever is in front.
## 1 / 2 / 3 or the mouse wheel switch weapons. Space shoves zombies back. Zombies call
## take_damage() when they land a hit; food pickups call take_item() and heal.

signal hurt(amount: float)
signal hit_enemy(headshot: bool, killed: bool)
signal fired
signal item_taken(id: String)
signal died
signal cash_changed(cash: int)
signal streak_changed(streak: int)
signal message(text: String)
signal ate(id: String)

const WALK_SPEED := 4.2
const AIM_SPEED := 2.6
const RUN_SPEED := 7.5
const ACCEL := 10.0
const GRAVITY := 22.0
const MOUSE_SENS := 0.0025      # times GameSettings.mouse_sens
const MAG_SIZE := 12             # pistol
const WEAPONS := {
	"pistol": {"mag": 12, "delay": 0.22, "damage": 34.0, "pellets": 1, "spread": 0.012, "range": 80.0, "reload": 1.1},
	"shotgun": {"mag": 6, "delay": 0.85, "damage": 16.0, "pellets": 8, "spread": 0.065, "range": 35.0, "reload": 1.6},
	"machete": {"mag": 0, "delay": 0.55, "damage": 60.0, "reach": 2.1},
}
const SHELL_CAP := 60
const PISTOL_CAP := 120
const STREAK_MAX := 10           # 10 kills in a row = the 1.5x cap
const ORDER := ["pistol", "shotgun", "machete"]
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
var weapon := "pistol"
var owned: Array[String] = ["pistol"]
var mags := {"pistol": 12, "shotgun": 0}
var reserves := {"pistol": 60, "shotgun": 0}
var swing_t := 0.0
var _swing_hit := false
var hand_models := {}           # weapon id -> model held in the left hand
## rounds in the magazine / in reserve, for the weapon in hand (0 for the machete)
var ammo: int:
	get: return mags.get(weapon, 0)
	set(v): mags[weapon] = v
var reserve: int:
	get: return reserves.get(weapon, 0)
	set(v): reserves[weapon] = v
var kills := 0
var cash := 0
var streak := 0                  # kills in a row without taking damage
var hunger := 100.0
var speed_mult := 1.0            # tycoon Well-Fed bonus
var hunger_rate := 0.0           # points per second, set by the wave director
var food := {"beans": 0, "ration": 0}
var ui_open := false             # the shop is open: no shooting, no mouse look
var _starve_t := 0.0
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
	PHMat.dress_guns(model)   # Poly Haven gunmetal and grip on the pistol and flashlight
	add_child(model)
	anim = model.find_child("AnimationPlayer", true, false)
	for n in ["Walk", "Run", "Idle"]:
		if anim.has_animation(n):
			anim.get_animation(n).loop_mode = Animation.LOOP_LINEAR
	_build_anim_tree()
	_attach_flashlight()
	pistol = model.find_child("Pistol", true, false) as Node3D
	hand_models["pistol"] = pistol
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
		"sprint": [KEY_SHIFT], "shove": [KEY_SPACE], "reload": [KEY_R], "flashlight": [KEY_F], "eat": [KEY_Q],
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
	for i in 3:
		var act := "weapon_%d" % (i + 1)
		if not InputMap.has_action(act):
			InputMap.add_action(act)
			var wk := InputEventKey.new(); wk.physical_keycode = KEY_1 + i
			InputMap.action_add_event(act, wk)
	for pair in [["aim", MOUSE_BUTTON_RIGHT], ["fire", MOUSE_BUTTON_LEFT], ["weapon_next", MOUSE_BUTTON_WHEEL_DOWN], ["weapon_prev", MOUSE_BUTTON_WHEEL_UP]]:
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
	if ui_open:
		return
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
	if event.is_action_pressed("eat"):
		eat()
	if event.is_action_pressed("reload"):
		start_reload()
	if event.is_action_pressed("fire"):
		try_fire()
	for i in 3:
		if event.is_action_pressed("weapon_%d" % (i + 1)):
			switch_to(ORDER[i])
	if event.is_action_pressed("weapon_next") or event.is_action_pressed("weapon_prev"):
		var i := owned.find(weapon) + (1 if event.is_action_pressed("weapon_next") else -1)
		switch_to(owned[posmod(i, owned.size())])


# ------------------------------------------------------------------ weapons and items
func switch_to(w: String) -> void:
	if not w in owned or w == weapon or dead:
		return
	weapon = w
	reload_t = 0.0; _reloading = false; swing_t = 0.0
	fire_t = 0.25
	for id in hand_models:
		(hand_models[id] as Node3D).visible = id == w
	var s := _sfx()
	if s: s.play("click", -4.0, 0.8)


## Walked over a pickup (pickup.gd). Returns false to leave it on the ground.
func take_item(id: String) -> bool:
	if dead or not Items.DEFS.has(id):
		return false
	var d: Dictionary = Items.DEFS[id]
	var s := _sfx()
	match d.kind:
		"food":
			if health >= max_health and hunger >= 90.0:
				return false
			heal(float(d.heal))
			hunger = minf(hunger + float(d.hunger), 100.0)
		"ammo":
			if not "shotgun" in owned or reserves.shotgun >= SHELL_CAP:
				return false
			reserves.shotgun = mini(reserves.shotgun + int(d.shells), SHELL_CAP)
		"weapon":
			if id in owned:
				if id != "shotgun" or reserves.shotgun >= SHELL_CAP:
					return false
				reserves.shotgun = mini(reserves.shotgun + 12, SHELL_CAP)
			else:
				owned.append(id)
				owned.sort_custom(func(a: String, b: String) -> bool: return ORDER.find(a) < ORDER.find(b))
				_attach_hand_model(id)
				if id == "shotgun":
					mags.shotgun = 6; reserves.shotgun = 12
				switch_to(id)
	if s: s.play("reload", -2.0, 1.3)
	item_taken.emit(id)
	return true


# ------------------------------------------------------------------ economy and hunger
func cash_multiplier() -> float:
	return 1.0 + minf(streak, STREAK_MAX) * 0.05


func add_cash(n: int) -> void:
	cash += n
	cash_changed.emit(cash)


## Spend cash at the shop. False (and nothing taken) when the survivor cannot afford it.
func spend(n: int) -> bool:
	if n > cash:
		return false
	cash -= n
	cash_changed.emit(cash)
	return true


## A zombie died to this survivor: the streak grows.
func register_kill() -> void:
	streak += 1
	streak_changed.emit(streak)


func break_streak() -> void:
	if streak > 0:
		streak = 0
		streak_changed.emit(0)


## Q: eat a can of beans, else a ration pack, from the inventory.
func eat() -> bool:
	if dead:
		return false
	for id in ["beans", "ration"]:
		if int(food[id]) > 0:
			if health >= max_health and hunger >= 99.0:
				message.emit("Not hungry")
				return false
			food[id] = int(food[id]) - 1
			heal(float(Items.DEFS[id].heal))
			hunger = minf(hunger + float(Items.DEFS[id].hunger), 100.0)
			var s := _sfx()
			if s: s.play("reload", -2.0, 1.3)
			ate.emit(id)
			return true
	message.emit("No food - buy some at the supply terminal")
	return false


## Hold a weapon model in the pistol hand, lined up with the pistol (its barrel is the mesh's -Z,
## the slide its +X); item models point along +X with +Y up.
func _attach_hand_model(id: String) -> void:
	if pistol == null:
		return
	var m := Items.model(id)
	var b := pistol.transform.basis.orthonormalized()
	var fwd := b * Vector3(0, 0, -1)
	var up := b * Vector3(1, 0, 0)
	var hb := Basis(fwd, up, fwd.cross(up))
	var grip: Vector3 = Items.DEFS[id].get("grip", Vector3.ZERO)
	m.transform = Transform3D(hb, pistol.transform.origin - hb * grip)
	pistol.get_parent().add_child(m)
	for mi in m.find_children("*", "MeshInstance3D", true, false):
		(mi as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	m.visible = false
	hand_models[id] = m


func _swing() -> void:
	swing_t = 0.42; _swing_hit = false
	fire_t = WEAPONS.machete.delay
	var s := _sfx()
	if s: s.play("shove", -2.0, 1.4)


## The machete lands partway through the swing: every zombie in a short cone in front is hit.
func _swing_land() -> void:
	_swing_hit = true
	var fwd := model.global_basis.z; fwd.y = 0.0; fwd = fwd.normalized()
	var any := false
	for z in get_tree().get_nodes_in_group("zombies"):
		var n := z as Node3D
		if n.get("dead"):
			continue
		var d := n.global_position - global_position; d.y = 0.0
		if d.length() < WEAPONS.machete.reach and (d.length() < 0.7 or fwd.dot(d.normalized()) > 0.4):
			var was_dead: bool = n.get("dead")
			n.take_damage(WEAPONS.machete.damage, global_position, false)
			var killed: bool = n.get("dead") and not was_dead
			if killed:
				kills += 1
			hit_enemy.emit(false, killed)
			_puff(n.global_position + Vector3(0, 1.3, 0), -fwd, Color(0.32, 0.02, 0.02), 16)
			any = true
	var s := _sfx()
	if s and any: s.play("hit", 2.0, 0.8)


func _sfx() -> Node:
	var sc := get_tree().current_scene
	return sc.get_node_or_null("Sfx") if sc else null


func start_reload() -> void:
	if weapon == "machete" or reload_t > 0.0 or ammo >= int(WEAPONS[weapon].mag) or reserve <= 0:
		return
	reload_t = WEAPONS[weapon].reload; _reloading = true
	var s := _sfx()
	if s: s.play("reload")


func try_fire() -> void:
	if dead or fire_t > 0.0 or reload_t > 0.0 or shove_t > 0.0 or swing_t > 0.0:
		return
	if weapon == "machete":
		_swing()
		return
	var w: Dictionary = WEAPONS[weapon]
	if ammo <= 0:
		var s0 := _sfx()
		if s0: s0.play("click")
		fire_t = 0.3
		start_reload()
		return
	ammo -= 1
	fire_t = w.delay
	hipfire_t = 0.6
	var shotgun := weapon == "shotgun"
	recoil = 2.2 if shotgun else 1.0
	yaw += randf_range(-0.002, 0.002)
	fired.emit()
	var s := _sfx()
	if s: s.play("shot", 3.0 if shotgun else 0.0, randf_range(0.62, 0.68) if shotgun else randf_range(0.95, 1.05))

	# hitscan from the centre of the screen; the muzzle only decides where the tracers start
	var from := cam.global_position
	var aimed := Input.is_action_pressed("aim") or auto_aim
	var spread: float = w.spread * (0.75 if aimed else 1.0) if shotgun else (0.0 if aimed else w.spread)
	var best_head := false; var any_kill := false; var any_hit := false
	var muzzle := Vector3.ZERO
	for i in int(w.pellets):
		var dir := (-cam.global_basis.z + cam.global_basis.x * randf_range(-spread, spread) + cam.global_basis.y * randf_range(-spread, spread)).normalized()
		var q := PhysicsRayQueryParameters3D.create(from, from + dir * float(w.range), 1 | 4, [get_rid()])
		var hit := get_world_3d().direct_space_state.intersect_ray(q)
		var end: Vector3 = hit.position if hit else from + dir * float(w.range)
		if i == 0:
			muzzle = _muzzle_pos(end)
		if i < 4:
			_tracer(muzzle, end)
		if not hit:
			continue
		var c: Object = hit.collider
		if c is Node and (c as Node).is_in_group("zombies") and c.has_method("take_damage"):
			var z := c as Node3D
			var head: bool = end.y - z.global_position.y > float(z.get("head_height"))
			var was_dead: bool = z.get("dead")
			z.take_damage(w.damage, global_position, head)
			var killed: bool = z.get("dead") and not was_dead
			if killed:
				kills += 1
			any_hit = true; best_head = best_head or head; any_kill = any_kill or killed
			_puff(end, hit.normal, Color(0.32, 0.02, 0.02), 14 if not shotgun else 6)
		elif i < 3:
			_puff(end, hit.normal, Color(0.45, 0.42, 0.36), 8)
	muzzle_light.global_position = muzzle
	muzzle_light.light_energy = 9.0 if shotgun else 6.0
	if any_hit:
		hit_enemy.emit(best_head, any_kill)
		if s: s.play("hit", 0.0)


func _muzzle_pos(toward: Vector3) -> Vector3:
	var held := hand_models.get(weapon) as Node3D
	if held and held != pistol:
		return held.global_position + (toward - held.global_position).normalized() * 0.75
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
func take_damage(amount: float, from: Vector3, knock := true) -> void:
	if dead:
		return
	health = maxf(health - amount, 0.0)
	break_streak()
	if knock:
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
	if not dead:
		hunger = maxf(hunger - hunger_rate * delta, 0.0)
		if hunger <= 0.0 and hunger_rate > 0.0:   # starving
			_starve_t += delta
			if _starve_t >= 1.0:
				_starve_t = 0.0
				take_damage(2.0, global_position, false)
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
		var take := mini(int(WEAPONS[weapon].mag) - ammo, reserve)
		ammo += take; reserve -= take
	if swing_t > 0.0:
		swing_t -= delta
		if not _swing_hit and swing_t < 0.26:
			_swing_land()
	var input := Input.get_vector("move_left", "move_right", "move_forward", "move_back") + auto_move
	var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	var dir := (right * input.x - fwd * input.y)
	if dir.length() > 1.0:
		dir = dir.normalized()
	var aiming := Input.is_action_pressed("aim") or auto_aim or hipfire_t > 0.0
	var sprint := Input.is_action_pressed("sprint") and dir.length() > 0.1 and not aiming and stamina > 0.0
	var speed := RUN_SPEED if sprint else AIM_SPEED if aiming else WALK_SPEED
	speed *= speed_mult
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
	var want := "shove" if shove_t > 0.0 or swing_t > 0.0 else "reload" if reload_t > 0.0 else "aim"
	if want != upper_state:
		upper_state = want
		tree.set("parameters/upper/transition_request", want)
	# the upper-body layer only takes over to aim, reload or shove; otherwise the arms swing with the legs
	var cur: float = tree.get("parameters/mix/blend_amount")
	var goal := 1.0 if aiming or shove_t > 0.0 or reload_t > 0.0 or swing_t > 0.0 else 0.0
	tree.set("parameters/mix/blend_amount", lerpf(cur, goal, 1.0 - exp(-10.0 * delta)))

	(ring.material_override as ShaderMaterial).set_shader_parameter("stamina", stamina / 100.0)


func _process(_delta: float) -> void:
	pivot.global_position = global_position + Vector3(0, 1.62, 0)
	pivot.rotation = Vector3(pitch, yaw, 0)
	var base_fov := GameSettings.fov
	cam.fov = lerpf(cam.fov, base_fov * 0.78 if (Input.is_action_pressed("aim") or auto_aim) and not dead else base_fov, 0.15)
	pivot.rotation.x += recoil * 0.02
