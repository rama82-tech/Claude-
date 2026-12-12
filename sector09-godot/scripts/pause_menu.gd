extends CanvasLayer
## Esc pauses the game: Resume, Settings, Controls, Main menu, Quit.

const MENU_SCENE := "res://scenes/main_menu.tscn"

signal settings_changed

var root: Control
var col: VBoxContainer
var overlay: Control
var last_focus: Control


func _ready() -> void:
	layer = 20
	process_mode = Node.PROCESS_MODE_ALWAYS
	root = Control.new()
	root.theme = UIKit.make_theme()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(root)
	var dim := ColorRect.new()
	dim.color = Color(0.0, 0.01, 0.02, 0.72)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.add_child(dim)

	col = VBoxContainer.new()
	col.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	col.grow_horizontal = Control.GROW_DIRECTION_BOTH
	col.grow_vertical = Control.GROW_DIRECTION_BOTH
	col.add_theme_constant_override("separation", 12)
	root.add_child(col)
	col.add_child(UIKit.label("PAUSED", 48, Color.WHITE))
	col.add_child(UIKit.label("Sector 09 · The Quarantine Crossroad", 17, UIKit.WARM))
	var gap := Control.new(); gap.custom_minimum_size = Vector2(0, 14)
	col.add_child(gap)
	col.add_child(UIKit.button("RESUME", close))
	col.add_child(UIKit.button("SETTINGS", func() -> void:
		_open("SETTINGS", UIKit.settings_form(func() -> void: settings_changed.emit()))))
	col.add_child(UIKit.button("CONTROLS", func() -> void: _open("CONTROLS", UIKit.controls_list())))
	col.add_child(UIKit.button("MAIN MENU", _to_menu))
	if OS.get_name() != "Web":
		col.add_child(UIKit.button("QUIT TO DESKTOP", func() -> void: get_tree().quit()))
	visible = false


func open() -> void:
	visible = true
	get_tree().paused = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	(col.get_child(3) as Control).grab_focus.call_deferred()


func close() -> void:
	_close_dialog()
	visible = false
	get_tree().paused = false
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _open(title: String, content: Control) -> void:
	_close_dialog()
	last_focus = root.get_viewport().gui_get_focus_owner()
	col.visible = false
	overlay = UIKit.dialog(title, content, _close_dialog)
	root.add_child(overlay)
	var first: Control = overlay.get_meta("back")
	for c in content.find_children("*", "Control", true, false):
		if (c as Control).focus_mode == Control.FOCUS_ALL:
			first = c; break
	first.grab_focus.call_deferred()


func _close_dialog() -> void:
	if overlay:
		overlay.queue_free()
		overlay = null
	col.visible = true
	if last_focus and is_instance_valid(last_focus):
		last_focus.grab_focus.call_deferred()
		last_focus = null


func _to_menu() -> void:
	get_tree().paused = false
	get_tree().change_scene_to_file(MENU_SCENE)


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_ESCAPE):
		return
	if not visible:
		open()
	elif overlay:
		_close_dialog()
	else:
		close()
	get_viewport().set_input_as_handled()
