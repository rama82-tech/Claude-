class_name UIKit
extends RefCounted
## Shared look and panels for the main menu and the pause menu.

const ACCENT := Color(0.42, 0.78, 1.0)
const WARM := Color(1.0, 0.66, 0.3)
const TEXT := Color(0.86, 0.88, 0.9)
const DIM := Color(0.56, 0.6, 0.64)

const CONTROLS := [
	["Move", "W A S D  /  arrow keys"],
	["Sprint", "Shift  (drains the stamina ring)"],
	["Fire", "Left mouse button  (hold for a slower rate)"],
	["Aim", "Right mouse button"],
	["Shove", "Space  (costs 25 stamina)"],
	["Reload", "R"],
	["Flashlight", "F"],
	["Interact", "E  (open the shop at the HQ supply terminal, between waves)"],
	["Eat", "Q  (beans first, then a ration)"],
	["Weapons", "1 pistol · 2 shotgun · 3 machete  /  mouse wheel"],
	["Pick up", "Walk over it (cash, ammo, food; cash vanishes after 10 s)"],
	["Look", "Mouse"],
	["Day / night", "T"],
	["Pause menu", "Esc"],
]


static func make_theme() -> Theme:
	var t := Theme.new()
	t.default_font_size = 20

	var normal := _box(Color(0.05, 0.07, 0.09, 0.78), Color(1, 1, 1, 0.07), 1)
	normal.content_margin_left = 22; normal.content_margin_right = 22
	normal.content_margin_top = 10; normal.content_margin_bottom = 10
	var hover := normal.duplicate() as StyleBoxFlat
	hover.bg_color = Color(0.09, 0.15, 0.2, 0.9)
	hover.border_color = ACCENT
	hover.border_width_left = 4
	var pressed := hover.duplicate() as StyleBoxFlat
	pressed.bg_color = Color(0.14, 0.26, 0.34, 0.95)
	var focus := _box(Color(0, 0, 0, 0), ACCENT, 2)
	focus.draw_center = false
	var disabled := normal.duplicate() as StyleBoxFlat
	disabled.bg_color = Color(0.04, 0.05, 0.06, 0.5)
	for cls in ["Button", "OptionButton", "CheckButton"]:
		t.set_stylebox("normal", cls, normal)
		t.set_stylebox("hover", cls, hover)
		t.set_stylebox("pressed", cls, pressed)
		t.set_stylebox("hover_pressed", cls, pressed)
		t.set_stylebox("focus", cls, focus)
		t.set_stylebox("disabled", cls, disabled)
		t.set_color("font_color", cls, TEXT)
		t.set_color("font_hover_color", cls, Color.WHITE)
		t.set_color("font_focus_color", cls, Color.WHITE)
		t.set_color("font_pressed_color", cls, Color.WHITE)
		t.set_color("font_disabled_color", cls, DIM)

	# a switched-on CheckButton should look like a normal row, not a held button
	t.set_stylebox("pressed", "CheckButton", normal)
	t.set_stylebox("hover_pressed", "CheckButton", hover)
	t.set_color("font_pressed_color", "CheckButton", ACCENT)

	var panel := _box(Color(0.025, 0.035, 0.045, 0.92), Color(ACCENT, 0.35), 1)
	panel.set_content_margin_all(30)
	t.set_stylebox("panel", "PanelContainer", panel)
	t.set_color("font_color", "Label", TEXT)

	var track := _box(Color(1, 1, 1, 0.1), Color(0, 0, 0, 0), 0)
	track.content_margin_top = 3; track.content_margin_bottom = 3
	var fill := _box(Color(ACCENT, 0.75), Color(0, 0, 0, 0), 0)
	fill.content_margin_top = 3; fill.content_margin_bottom = 3
	t.set_stylebox("slider", "HSlider", track)
	t.set_stylebox("grabber_area", "HSlider", fill)
	t.set_stylebox("grabber_area_highlight", "HSlider", fill)

	var bar_bg := _box(Color(1, 1, 1, 0.08), Color(0, 0, 0, 0), 0)
	var bar_fill := _box(ACCENT, Color(0, 0, 0, 0), 0)
	t.set_stylebox("background", "ProgressBar", bar_bg)
	t.set_stylebox("fill", "ProgressBar", bar_fill)
	t.set_color("font_color", "ProgressBar", Color(0, 0, 0, 0))
	return t


static func _box(bg: Color, border: Color, width: int) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.border_color = border
	s.set_border_width_all(width)
	s.set_corner_radius_all(3)
	return s


static func label(text: String, size := 20, color := TEXT) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	return l


static func button(text: String, on_press: Callable, min_width := 320) -> Button:
	var b := Button.new()
	b.text = text
	b.alignment = HORIZONTAL_ALIGNMENT_LEFT
	b.custom_minimum_size = Vector2(min_width, 0)
	b.focus_mode = Control.FOCUS_ALL
	b.pressed.connect(on_press)
	return b


## A centred panel with a title, some content and a Back button. Returns the panel; its
## Back button is in meta "back" so callers can give it focus.
static func dialog(title: String, content: Control, on_back: Callable) -> PanelContainer:
	var p := PanelContainer.new()
	p.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	p.grow_horizontal = Control.GROW_DIRECTION_BOTH
	p.grow_vertical = Control.GROW_DIRECTION_BOTH
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 18)
	p.add_child(v)
	v.add_child(label(title, 34, Color.WHITE))
	var rule := ColorRect.new(); rule.color = Color(ACCENT, 0.5); rule.custom_minimum_size = Vector2(0, 2)
	v.add_child(rule)
	v.add_child(content)
	var back := button("BACK", on_back, 200)
	back.alignment = HORIZONTAL_ALIGNMENT_CENTER
	back.size_flags_horizontal = Control.SIZE_SHRINK_END
	v.add_child(back)
	p.set_meta("back", back)
	return p


## Settings form. Changes apply to GameSettings immediately; `on_change` lets the game react.
static func settings_form(on_change: Callable = Callable()) -> Control:
	var g := GridContainer.new()
	g.columns = 2
	g.add_theme_constant_override("h_separation", 40)
	g.add_theme_constant_override("v_separation", 14)
	var changed := func() -> void:
		GameSettings.apply_display()
		GameSettings.save()
		if on_change.is_valid():
			on_change.call()

	var time := OptionButton.new()
	time.add_item("Night (flashlight)"); time.add_item("Day")
	time.selected = 0 if GameSettings.start_at_night else 1
	time.item_selected.connect(func(i: int) -> void: GameSettings.start_at_night = i == 0; changed.call())
	_row(g, "Start at", time)

	_row(g, "Tycoon mode (floor pads)", _check(GameSettings.tycoon,
		func(on: bool) -> void: GameSettings.tycoon = on; changed.call()))
	_row(g, "Mouse sensitivity", _slider(0.3, 2.5, 0.05, GameSettings.mouse_sens, "%.2f×",
		func(v: float) -> void: GameSettings.mouse_sens = v; changed.call()))
	_row(g, "Field of view", _slider(50, 90, 1, GameSettings.fov, "%d°",
		func(v: float) -> void: GameSettings.fov = v; changed.call()))
	_row(g, "Grass (next map load)", _check(GameSettings.grass,
		func(on: bool) -> void: GameSettings.grass = on; changed.call()))
	_row(g, "Shadows", _check(GameSettings.shadows,
		func(on: bool) -> void: GameSettings.shadows = on; changed.call()))
	_row(g, "Fullscreen", _check(GameSettings.fullscreen,
		func(on: bool) -> void: GameSettings.fullscreen = on; changed.call()))
	_row(g, "V-Sync", _check(GameSettings.vsync,
		func(on: bool) -> void: GameSettings.vsync = on; changed.call()))
	return g


static func _row(g: GridContainer, text: String, c: Control) -> void:
	var l := label(text, 20)
	l.custom_minimum_size = Vector2(260, 0)
	g.add_child(l)
	c.custom_minimum_size.x = max(c.custom_minimum_size.x, 300)
	g.add_child(c)


static func _check(on: bool, cb: Callable) -> CheckButton:
	var c := CheckButton.new()
	c.button_pressed = on
	c.text = "On" if on else "Off"
	c.focus_mode = Control.FOCUS_ALL
	c.toggled.connect(func(v: bool) -> void: c.text = "On" if v else "Off"; cb.call(v))
	return c


static func _slider(lo: float, hi: float, step: float, value: float, fmt: String, cb: Callable) -> Control:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 14)
	var s := HSlider.new()
	s.min_value = lo; s.max_value = hi; s.step = step; s.value = value
	s.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	s.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	s.focus_mode = Control.FOCUS_ALL
	var v := label(fmt % value, 18, ACCENT)
	v.custom_minimum_size = Vector2(64, 0)
	s.value_changed.connect(func(x: float) -> void: v.text = fmt % x; cb.call(x))
	h.add_child(s); h.add_child(v)
	return h


static func controls_list() -> Control:
	var g := GridContainer.new()
	g.columns = 2
	g.add_theme_constant_override("h_separation", 40)
	g.add_theme_constant_override("v_separation", 10)
	for row in CONTROLS:
		var a := label(row[0], 20, ACCENT); a.custom_minimum_size = Vector2(180, 0)
		g.add_child(a)
		g.add_child(label(row[1], 20))
	return g


static func credits_text() -> Control:
	var r := RichTextLabel.new()
	r.bbcode_enabled = true
	r.fit_content = true
	r.custom_minimum_size = Vector2(620, 0)
	r.add_theme_font_size_override("normal_font_size", 19)
	r.add_theme_font_size_override("bold_font_size", 19)
	r.text = """[b]THE LAST SURVIVOR — Sector 09[/b]

[color=#6bc7ff]Engine[/color]  Godot 4.7 (MIT)
[color=#6bc7ff]Terrain[/color]  Terrain3D by Tokisan Games and contributors (MIT)
[color=#6bc7ff]Props[/color]  Poly Haven models, CC0 — street lamps, barriers, covered cars, barrels, barrel stove, crates, fence, trash, hydrants, island trees, stumps and boulders (full list in assets/polyhaven/CREDITS.md)
[color=#6bc7ff]Character[/color]  The Last Survivor, modelled, rigged and animated in Blender by a procedural script
[color=#6bc7ff]Infected[/color]  the same Blender script re-dressing the survivor's rig as a zombie, with its own clips
[color=#6bc7ff]Navigation[/color]  Recast, through Godot's navigation mesh baker
[color=#6bc7ff]Sound[/color]  generated in code
[color=#6bc7ff]Weapons & food[/color]  Scenario 3D models when present (assets/scenario), else built in code
[color=#6bc7ff]Materials[/color]  Poly Haven textures, CC0 — gunmetal, walnut, leather, linen, tin, paper, PVC, precast concrete, burlap
[color=#6bc7ff]Map[/color]  Sector 09 — The Quarantine Crossroad: terrain, textures, HQ, store and yard generated in code"""
	return r
