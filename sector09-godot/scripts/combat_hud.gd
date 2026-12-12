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
var _cash: Label
var _tags: Label
var _hunger: ProgressBar
var _food: Label
var _moon_tag: Label
var _won: Control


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
	_cash = _outlined(UIKit.label("$0", 34, Color(0.55, 1.0, 0.6)))
	hb.add_child(_cash)
	_tags = _outlined(UIKit.label("", 15, Color(1.0, 0.85, 0.4)))
	hb.add_child(_tags)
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
	_food = _outlined(UIKit.label("FOOD", 15, UIKit.TEXT))
	hb.add_child(_food)
	_hunger = ProgressBar.new()
	_hunger.custom_minimum_size = Vector2(300, 8)
	_hunger.max_value = 100.0; _hunger.show_percentage = false
	var hfill := StyleBoxFlat.new(); hfill.bg_color = Color(0.9, 0.62, 0.2)
	_hunger.add_theme_stylebox_override("fill", hfill)
	_hunger.add_theme_stylebox_override("background", bg)
	hb.add_child(_hunger)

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

	_moon_tag = _outlined(UIKit.label("", 22, Color(1.0, 0.3, 0.2)))
	_moon_tag.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	_moon_tag.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_moon_tag.offset_top = 82
	_moon_tag.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_root.add_child(_moon_tag)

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
		director.wave_started.connect(func(n: int) -> void:
			var t: String = director.plan.get("title", "")
			var hot: bool = director.blood_moon
			_show_banner("WAVE %d  ·  %s" % [n, t.to_upper()] if t != "" and n > 2 else "WAVE %d" % n,
				Color(1.0, 0.15, 0.1) if hot else Color(0.92, 0.25, 0.18)))
		director.wave_cleared.connect(func(n: int) -> void: _show_banner("WAVE %d CLEARED" % n, UIKit.ACCENT))
		director.victory.connect(_victory)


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
			var title: String = director.plan.get("title", "")
			_wave.text = "WAVE %d  ·  %s" % [director.wave, title.to_upper()] if title != "" else "WAVE %d" % director.wave
			if director.remaining() > 0:
				_sub.text = "%d infected left · %d kills" % [director.remaining(), director.kills]
			elif director.active:
				_sub.text = "INTERMISSION  %d s  ·  supply terminal open (E)  ·  %d kills" % [ceili(maxf(director.break_t, 0.0)), director.kills]
			else:
				_sub.text = "%d kills" % director.kills
		_moon_tag.text = "BLOOD MOON  ·  2x CASH" if director.blood_moon else "BLACKOUT  ·  use your flashlight" if director.blackout else ""
	_prompt.text = prompt_text
	_cash.text = "$%d" % player.cash
	var tags: Array[String] = []
	if player.streak >= 2:
		tags.append("STREAK %d  x%.2f" % [player.streak, player.cash_multiplier()])
	if director and director.blood_moon:
		tags.append("BLOOD MOON x2")
	_tags.text = "   ".join(tags)
	_hunger.value = player.hunger
	_food.text = "FOOD  %d%s      Q eat: %d beans · %d rations" % [ceili(player.hunger), "  STARVING" if player.hunger <= 0.0 else "", player.food.beans, player.food.ration]
	_food.add_theme_color_override("font_color", Color(1.0, 0.4, 0.3) if player.hunger < 20.0 else UIKit.TEXT)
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


## The tycoon helicopter launched: escape, or stay on for Endless Prestige (2x income).
func escape(on_prestige: Callable) -> void:
	if player.dead or _over:
		return
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	player.ui_open = true
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	v.add_child(UIKit.label("The helicopter lifts off. You made it out of Sector 09.", 20, UIKit.TEXT))
	v.add_child(UIKit.label("Infected killed: %d      Cash: $%d" % [director.kills, player.cash], 20, UIKit.WARM))
	var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 14)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	var go_on: Button
	go_on = UIKit.button("ENDLESS PRESTIGE  (2x cash)", func() -> void:
		_won.queue_free(); _won = null
		player.ui_open = false
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		on_prestige.call(), 320)
	var menu := UIKit.button("MAIN MENU", func() -> void: get_tree().change_scene_to_file("res://scenes/main_menu.tscn"), 200)
	row.add_child(go_on); row.add_child(menu)
	v.add_child(row)
	_won = UIKit.dialog("ESCAPED", v, func() -> void: pass)
	var back := _won.get_meta("back", null) as Button
	if back:
		back.visible = false
	_root.add_child(_won)
	go_on.grab_focus()


## Wave 10 cleared.
func _victory() -> void:
	await get_tree().create_timer(1.5).timeout
	if player.dead or _over:
		return
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	player.ui_open = true
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	v.add_child(UIKit.label("The Blood Moon is over. Sector 09 holds.", 20, UIKit.TEXT))
	v.add_child(UIKit.label("Infected killed: %d      Cash: $%d" % [director.kills, player.cash], 20, UIKit.WARM))
	var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 14)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	var go_on: Button
	go_on = UIKit.button("KEEP FIGHTING", func() -> void:
		_won.queue_free(); _won = null
		player.ui_open = false
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		director.continue_endless(), 220)
	var menu := UIKit.button("MAIN MENU", func() -> void: get_tree().change_scene_to_file("res://scenes/main_menu.tscn"), 200)
	row.add_child(go_on); row.add_child(menu)
	v.add_child(row)
	_won = UIKit.dialog("YOU SURVIVED THE NIGHT", v, func() -> void: pass)
	var back := _won.get_meta("back", null) as Button
	if back:
		back.visible = false
	_root.add_child(_won)
	go_on.grab_focus()
