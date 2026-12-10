extends Control
## Title screen: Enter Sector 09, Settings, Controls, Credits, Quit.

const GAME_SCENE := "res://scenes/sector09.tscn"

var main_col: VBoxContainer
var overlay: Control       # the open Settings / Controls / Credits dialog, if any
var last_focus: Control
var survivor: TextureRect
var _t := 0.0


func _ready() -> void:
	GameSettings.ensure_loaded()
	# screenshot and demo arguments (see sector09.gd) skip the menu
	if not OS.get_cmdline_user_args().is_empty():
		get_tree().change_scene_to_file.call_deferred(GAME_SCENE)
		return
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	theme = UIKit.make_theme()
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	_build()


func _build() -> void:
	# backdrop: the HQ at night, rendered in-engine
	var bg := TextureRect.new()
	bg.texture = load("res://assets/ui/menu_bg.jpg")
	bg.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	bg.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	bg.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	bg.mouse_filter = MOUSE_FILTER_IGNORE
	add_child(bg)

	# drifting fog, a dark band behind the menu and a vignette
	var fx := ColorRect.new()
	fx.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	fx.mouse_filter = MOUSE_FILTER_IGNORE
	var sh := Shader.new()
	sh.code = """
shader_type canvas_item;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void fragment() {
	vec2 uv = UV;
	float t = TIME * 0.025;
	float fog = noise(uv * vec2(3.0, 5.0) + vec2(t, t * 0.3)) * 0.6 + noise(uv * vec2(7.0, 11.0) - vec2(t * 1.7, 0.0)) * 0.4;
	float band = smoothstep(0.62, 0.0, uv.x);                 // darker on the left, behind the menu
	float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.4, 1.0)));
	vec3 col = mix(vec3(0.0), vec3(0.42, 0.5, 0.6) * 0.35, fog * (1.0 - band));
	float a = clamp(band * 0.86 + (1.0 - vig) * 0.75 + fog * 0.12, 0.0, 0.96);
	COLOR = vec4(col, a);
}
"""
	var m := ShaderMaterial.new(); m.shader = sh
	fx.material = m
	add_child(fx)

	# the survivor (Blender render) on the right
	survivor = TextureRect.new()
	survivor.texture = load("res://assets/ui/survivor_front.png")
	survivor.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	survivor.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	survivor.anchor_left = 0.5; survivor.anchor_right = 0.98
	survivor.anchor_top = 0.04; survivor.anchor_bottom = 1.0
	survivor.mouse_filter = MOUSE_FILTER_IGNORE
	add_child(survivor)

	# title + buttons, anchored to the left edge and centred vertically
	main_col = VBoxContainer.new()
	main_col.anchor_left = 0.0; main_col.anchor_right = 0.0
	main_col.anchor_top = 0.5; main_col.anchor_bottom = 0.5
	main_col.offset_left = 90; main_col.offset_top = -270; main_col.offset_bottom = 270
	main_col.grow_vertical = GROW_DIRECTION_BOTH
	main_col.add_theme_constant_override("separation", 12)
	add_child(main_col)

	var kicker := UIKit.label("SECTOR 09 · THE QUARANTINE CROSSROAD", 18, UIKit.WARM)
	main_col.add_child(kicker)
	var title := UIKit.label("THE LAST\nSURVIVOR", 76, Color.WHITE)
	title.add_theme_constant_override("line_spacing", -18)
	title.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.6))
	title.add_theme_constant_override("outline_size", 8)
	main_col.add_child(title)
	main_col.add_child(UIKit.label("Night 1 · Supplies low · Infection spreading", 18, UIKit.DIM))
	var gap := Control.new(); gap.custom_minimum_size = Vector2(0, 26)
	main_col.add_child(gap)

	var play := UIKit.button("ENTER SECTOR 09", _on_play)
	play.add_theme_font_size_override("font_size", 24)
	main_col.add_child(play)
	main_col.add_child(UIKit.button("SETTINGS", func() -> void: _open("SETTINGS", UIKit.settings_form())))
	main_col.add_child(UIKit.button("CONTROLS", func() -> void: _open("CONTROLS", UIKit.controls_list())))
	main_col.add_child(UIKit.button("CREDITS", func() -> void: _open("CREDITS", UIKit.credits_text())))
	if OS.get_name() != "Web":
		main_col.add_child(UIKit.button("QUIT", func() -> void: get_tree().quit()))

	var foot := UIKit.label("Godot 4.7 · Terrain3D · Poly Haven CC0 · Blender", 15, UIKit.DIM)
	foot.set_anchors_and_offsets_preset(PRESET_BOTTOM_LEFT)
	foot.offset_left = 90; foot.offset_top = -48; foot.offset_bottom = -24
	foot.grow_vertical = GROW_DIRECTION_BEGIN
	add_child(foot)

	play.grab_focus.call_deferred()
	# fade in
	modulate = Color(1, 1, 1, 0)
	create_tween().tween_property(self, "modulate:a", 1.0, 0.6)


func _open(title: String, content: Control) -> void:
	_close()
	last_focus = get_viewport().gui_get_focus_owner()
	main_col.visible = false
	overlay = UIKit.dialog(title, content, _close)
	add_child(overlay)
	# focus the first focusable control in the dialog, else Back
	var first: Control = overlay.get_meta("back")
	for c in content.find_children("*", "Control", true, false):
		if (c as Control).focus_mode == FOCUS_ALL:
			first = c; break
	first.grab_focus.call_deferred()


func _close() -> void:
	if overlay:
		overlay.queue_free()
		overlay = null
	main_col.visible = true
	if last_focus and is_instance_valid(last_focus):
		last_focus.grab_focus.call_deferred()


func _unhandled_input(event: InputEvent) -> void:
	if overlay and (event.is_action_pressed("ui_cancel")):
		_close()
		get_viewport().set_input_as_handled()


func _process(delta: float) -> void:
	_t += delta
	if survivor:   # slow idle sway, as if breathing
		survivor.offset_top = sin(_t * 1.3) * 4.0
		survivor.offset_bottom = survivor.offset_top


func _on_play() -> void:
	main_col.visible = false
	var l := UIKit.label("ENTERING SECTOR 09…", 26, Color.WHITE)
	l.set_anchors_and_offsets_preset(PRESET_CENTER)
	l.grow_horizontal = GROW_DIRECTION_BOTH; l.grow_vertical = GROW_DIRECTION_BOTH
	add_child(l)
	var tw := create_tween()
	tw.tween_property(self, "modulate:a", 0.0, 0.35)
	tw.tween_callback(func() -> void: get_tree().change_scene_to_file(GAME_SCENE))
