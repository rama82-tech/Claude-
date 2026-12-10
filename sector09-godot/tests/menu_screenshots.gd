extends SceneTree
## Screenshots of the menus. Run windowed (xvfb), not headless.
var out := "res://shots/"

func _init() -> void:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(out))
func _initialize() -> void:
	_run.call_deferred()
func _snap(name: String) -> void:
	for i in 4: await process_frame
	root.get_texture().get_image().save_png(out + name + ".png")
	print("saved ", name)
func _run() -> void:
	change_scene_to_file("res://scenes/main_menu.tscn")
	for i in 50: await process_frame
	await _snap("m1_title")
	var m = current_scene
	m._open("SETTINGS", UIKit.settings_form()); await _snap("m2_settings")
	m._close(); m._open("CONTROLS", UIKit.controls_list()); await _snap("m3_controls")
	m._close(); m._open("CREDITS", UIKit.credits_text()); await _snap("m4_credits")
	m._close()
	m._on_play()
	for i in 12: await process_frame
	await _snap("m5_loading")
	var t0 := Time.get_ticks_msec()
	while not (current_scene and current_scene.get("pause_menu")) and Time.get_ticks_msec() - t0 < 60000:
		await process_frame
	for i in 40: await process_frame
	await _snap("m6_game")
	current_scene.pause_menu.open(); await _snap("m7_pause")
	print("paused=", paused)
	current_scene.pause_menu.close(); await _snap("m8_resumed")
	print("paused=", paused)
	quit()
