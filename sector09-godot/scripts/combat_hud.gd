extends CanvasLayer
## Combat HUD: wave counter, health, ammo, crosshair with hit marker, damage flash, wave banner,
## interaction prompt and the game-over screen.

var player: Node              # player.gd
var director: Node            # wave_director.gd
var prompt_text := ""

var _root: Control
var _wave: Label
var _sub: Label
var _banner: Label
var _health: ProgressBar
var _health_txt: Label
var _ammo: Label
var _prompt: Label
var _cross: Control
var _vignette: ColorRect
var _hit_t := 0.0
var _hit_kill := false
var _hurt := 0.0
var _over: Control
var _toast: Label
var _weapons: Label


func _ready() -> void:
	layer = 10
	_root = Control.new()
	_root.theme = UIKit.make_theme()
	_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_root)

	_vignette = ColorRect.new()
	_vignette.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_vignette.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sh := Shader.new()
	sh.code = """
shader_type canvas_item;
uniform float amount = 0.0;
uniform float low = 0.0;
void fragment() {
	float d = length((UV - 0.5) * vec2(1.6, 1.0));
	float edge = smoothstep(0.35, 0.95, d);
	COLOR = vec4(0.55, 0.0, 0.0, edge * clamp(amount + low * (0.55 + 0.25 * sin(TIME * 5.0)), 0.0, 0.9));
}
"""
	var m := ShaderMaterial.new(); m.shader = sh
	_vignette.material = m
	_root.add_child(_vignette)

	# wave counter, top centre
	var top := VBoxContainer.new()
	top.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	top.grow_horizontal = Control.GROW_DIRECTION_BOTH
	top.offset_top = 14
	top.alignment = BoxContainer.ALIGNMENT_CENTER
	top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.add_child(top)
	_wave = _outlined(UIKit.label("", 26, UIKit.WARM))
	_sub = _outlined(UIKit.label("", 16, UIKit.TEXT))
	for l in [_wave, _sub]:
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		top.add_child(l)

	_banner = _outlined(UIKit.label("", 54, Color(0.92, 0.25, 0.18)))
	_banner.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	_banner.grow_horizontal = Control.GROW_DIRECTION_BOTH; _banner.grow_vertical = Control.GROW_DIRECTION_BOTH
	_banner.offset_top = -170; _banner.offset_bottom = -110
	_banner.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_banner.modulate.a = 0.0
	_root.add_child(_banner)

	# health, bottom left
	var hb := VBoxContainer.new()
	hb.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	hb.grow_vertical = Control.GROW_DIRECTION_BEGIN
	hb.offset_left = 28; hb.offset_bottom = -26
	hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.add_child(hb)
	_health_txt = _outlined(UIKit.label("HEALTH 100", 16, UIKit.TEXT))
	hb.add_child(_health_txt)
	_health = ProgressBar.new()
	_health.custom_minimum_size = Vector2(300, 12)
	_health.max_value = 100.0; _health.show_percentage = false
	var fill := StyleBoxFlat.new(); fill.bg_color = Color(0.78, 0.2, 0.16)
	var bg := StyleBoxFlat.new(); bg.bg_color = Color(0, 0, 0, 0.55); bg.border_color = Color(1, 1, 1, 0.25)
	bg.set_border_width_all(1)
	_health.add_theme_stylebox_override("fill", fill)
	_health.add_theme_stylebox_override("background", bg)
	hb.add_child(_health)

	# ammo, bottom right
	_ammo = _outlined(UIKit.label("12 / 60", 34, Color.WHITE))
	_ammo.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
	_ammo.grow_horizontal = Control.GROW_DIRECTION_BEGIN; _ammo.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_ammo.offset_right = -30; _ammo.offset_bottom = -22
	_ammo.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_root.add_child(_ammo)

	_weapons = _outlined(UIKit.label("", 15, UIKit.DIM))
	_weapons.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
	_weapons.grow_horizontal = Control.GROW_DIRECTION_BEGIN; _weapons.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_weapons.offset_right = -30; _weapons.offset_bottom = -70
	_weapons.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_root.add_child(_weapons)

	_toast = _outlined(UIKit.label("", 22, Color(0.75, 1.0, 0.7)))
	_toast.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	_toast.grow_horizontal = Control.GROW_DIRECTION_BOTH; _toast.grow_vertical = Control.GROW_DIRECTION_BOTH
	_toast.offset_top = 60; _toast.offset_bottom = 100
	_toast.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_toast.modulate.a = 0.0
	_root.add_child(_toast)

	_prompt = _outlined(UIKit.label("", 19, UIKit.ACCENT))
	_prompt.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_prompt.grow_horizontal = Control.GROW_DIRECTION_BOTH; _prompt.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_prompt.offset_bottom = -110
	_prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_root.add_child(_prompt)

	_cross = Control.new()
	_cross.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_cross.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_cross.draw.connect(_draw_cross)
	_root.add_child(_cross)

	if player:
		player.hurt.connect(func(a: float) -> void: _hurt = minf(_hurt + a / 25.0, 1.0))
		player.hit_enemy.connect(func(head: bool, killed: bool) -> void:
			_hit_t = 0.25 if killed or head else 0.14
			_hit_kill = killed or head)
		player.died.connect(_game_over)
	if director:
		director.wave_started.connect(func(n: int) -> void: _show_banner("WAVE %d" % n))
		director.wave_cleared.connect(func(n: int) -> void: _show_banner("WAVE %d CLEARED" % n, UIKit.ACCENT))


func _outlined(l: Label) -> Label:
	l.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.85))
	l.add_theme_constant_override("outline_size", 7)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _show_banner(text: String, col := Color(0.92, 0.25, 0.18)) -> void:
	_banner.text = text
	_banner.add_theme_color_override("font_color", col)
	var tw := create_tween()
	tw.tween_property(_banner, "modulate:a", 1.0, 0.25)
	tw.tween_interval(1.8)
	tw.tween_property(_banner, "modulate:a", 0.0, 0.8)


## A short line of text under the crosshair, e.g. "+ Shotgun".
func toast(text: String) -> void:
	_toast.text = text
	var tw := create_tween()
	tw.tween_property(_toast, "modulate:a", 1.0, 0.15)
	tw.tween_interval(1.4)
	tw.tween_property(_toast, "modulate:a", 0.0, 0.6)


func _process(delta: float) -> void:
	if player == null:
		return
	var hp: float = player.health
	_health.value = hp
	_health_txt.text = "HEALTH  %d" % ceili(hp)
	var reload: bool = player.reload_t > 0.0
	var w: String = player.weapon
	if w == "machete":
		_ammo.text = "MACHETE"
		_ammo.add_theme_color_override("font_color", Color.WHITE)
	else:
		_ammo.text = ("RELOADING   " if reload else "") + "%d / %d" % [player.ammo, player.reserve]
		_ammo.add_theme_color_override("font_color", Color(0.95, 0.4, 0.3) if player.ammo == 0 else Color.WHITE)
	var parts: Array[String] = []
	for i in player.ORDER.size():
		var id: String = player.ORDER[i]
		if id in player.owned:
			parts.append(("[%d %s]" if id == w else "%d %s") % [i + 1, id.to_upper()])
	_weapons.text = "   ".join(parts) if parts.size() > 1 else ""
	if director:
		if director.wave == 0:
			_wave.text = "SECTOR 09"
			_sub.text = "They are coming. First wave in %d s" % ceili(maxf(director.break_t, 0.0)) if director.active else ""
		else:
			_wave.text = "WAVE %d" % director.wave
			if director.remaining() > 0:
				_sub.text = "%d infected left · %d kills" % [director.remaining(), director.kills]
			else:
				_sub.text = "Next wave in %d s · %d kills" % [ceili(maxf(director.break_t, 0.0)), director.kills]
	_prompt.text = prompt_text
	_hit_t -= delta
	_hurt = maxf(_hurt - delta * 1.2, 0.0)
	var m := _vignette.material as ShaderMaterial
	m.set_shader_parameter("amount", _hurt)
	m.set_shader_parameter("low", clampf((35.0 - hp) / 35.0, 0.0, 1.0) if hp > 0.0 else 0.0)
	_cross.queue_redraw()


func _draw_cross() -> void:
	if player == null or player.dead or _over:
		return
	var c := _cross.size * 0.5
	var aiming: bool = Input.is_action_pressed("aim") or player.auto_aim
	var gap := 5.0 if aiming else 9.0
	var col := Color(1, 1, 1, 0.85)
	for d in [Vector2(1, 0), Vector2(-1, 0), Vector2(0, 1), Vector2(0, -1)]:
		_cross.draw_line(c + d * gap, c + d * (gap + 7.0), Color(0, 0, 0, 0.6), 4.0)
		_cross.draw_line(c + d * gap, c + d * (gap + 7.0), col, 2.0)
	if _hit_t > 0.0:
		var hc := Color(1.0, 0.25, 0.2) if _hit_kill else Color.WHITE
		for d in [Vector2(1, 1), Vector2(-1, 1), Vector2(1, -1), Vector2(-1, -1)]:
			_cross.draw_line(c + d * 6.0, c + d * 13.0, hc, 2.5)


func _game_over() -> void:
	await get_tree().create_timer(1.6).timeout
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	var waves: int = director.wave - (1 if director.remaining() > 0 else 0) if director else 0
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	v.add_child(UIKit.label("The survivor fell in wave %d." % (director.wave if director else 0), 20, UIKit.TEXT))
	v.add_child(UIKit.label("Waves survived: %d      Infected killed: %d" % [waves, director.kills if director else 0], 20, UIKit.WARM))
	var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 14)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	var retry := UIKit.button("RETRY", func() -> void: get_tree().reload_current_scene(), 200)
	var menu := UIKit.button("MAIN MENU", func() -> void: get_tree().change_scene_to_file("res://scenes/main_menu.tscn"), 200)
	row.add_child(retry); row.add_child(menu)
	v.add_child(row)
	_over = UIKit.dialog("YOU DIDN'T MAKE IT", v, func() -> void: pass)
	var back := _over.get_meta("back", null) as Button
	if back:
		back.visible = false
	_root.add_child(_over)
	_over.modulate.a = 0.0
	create_tween().tween_property(_over, "modulate:a", 1.0, 0.6)
	retry.grab_focus()
