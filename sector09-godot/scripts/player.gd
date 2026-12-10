extends CharacterBody3D
## The Last Survivor — third-person controller for the Blender character (assets/survivor/last_survivor.glb).
##
## The GLB carries these clips from the Blender rig: Idle, Walk, Run (cycles) and Aim, Reload, Pose_Shove,
## Pose_Front, Pose_Side, Pose_Sprint (poses). An AnimationTree plays the legs from Idle/Walk/Run
## and layers the upper body (Aim, Reload or Shove) on top with a bone filter.

const WALK_SPEED := 4.2
const AIM_SPEED := 2.6
const RUN_SPEED := 7.5
const ACCEL := 10.0
const GRAVITY := 22.0
const MOUSE_SENS := 0.0025      # times GameSettings.mouse_sens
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


func _ready() -> void:
	_setup_input()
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
	if not InputMap.has_action("aim"):
		InputMap.add_action("aim")
		var mb := InputEventMouseButton.new(); mb.button_index = MOUSE_BUTTON_RIGHT
		InputMap.action_add_event("aim", mb)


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
	if event.is_action_pressed("flashlight"):
		flashlight.visible = not flashlight.visible
	if event.is_action_pressed("shove") and shove_t <= 0.0 and stamina >= 25.0:
		shove_t = 0.45; stamina -= 25.0
	if event.is_action_pressed("reload") and reload_t <= 0.0:
		reload_t = 1.1


func _physics_process(delta: float) -> void:
	var input := Input.get_vector("move_left", "move_right", "move_forward", "move_back") + auto_move
	var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	var dir := (right * input.x - fwd * input.y)
	if dir.length() > 1.0:
		dir = dir.normalized()
	var aiming := Input.is_action_pressed("aim") or auto_aim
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
	cam.fov = lerpf(cam.fov, base_fov * 0.78 if Input.is_action_pressed("aim") or auto_aim else base_fov, 0.15)
