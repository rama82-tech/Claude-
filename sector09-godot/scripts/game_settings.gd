class_name GameSettings
extends RefCounted
## Player settings, kept in static vars so they survive scene changes, saved to user://settings.cfg.

const PATH := "user://settings.cfg"

static var loaded := false
static var start_at_night := true
static var mouse_sens := 1.0        # multiplier on the base look speed
static var fov := 62.0
static var grass := true            # grass cards on the terrain (applies when the map loads)
static var shadows := true
static var fullscreen := false
static var vsync := true
static var tycoon := true           # floor Drop-Pads instead of the supply-terminal shop


static func ensure_loaded() -> void:
	if loaded:
		return
	loaded = true
	var cf := ConfigFile.new()
	if cf.load(PATH) == OK:
		start_at_night = cf.get_value("game", "start_at_night", start_at_night)
		mouse_sens = cf.get_value("controls", "mouse_sens", mouse_sens)
		fov = cf.get_value("video", "fov", fov)
		grass = cf.get_value("video", "grass", grass)
		shadows = cf.get_value("video", "shadows", shadows)
		fullscreen = cf.get_value("video", "fullscreen", fullscreen)
		vsync = cf.get_value("video", "vsync", vsync)
		tycoon = cf.get_value("game", "tycoon", tycoon)
	apply_display()


static func save() -> void:
	var cf := ConfigFile.new()
	cf.set_value("game", "start_at_night", start_at_night)
	cf.set_value("game", "tycoon", tycoon)
	cf.set_value("controls", "mouse_sens", mouse_sens)
	cf.set_value("video", "fov", fov)
	cf.set_value("video", "grass", grass)
	cf.set_value("video", "shadows", shadows)
	cf.set_value("video", "fullscreen", fullscreen)
	cf.set_value("video", "vsync", vsync)
	cf.save(PATH)


## Window mode and v-sync; the game reads the rest itself.
static func apply_display() -> void:
	if DisplayServer.get_name() == "headless":
		return
	var want := DisplayServer.WINDOW_MODE_FULLSCREEN if fullscreen else DisplayServer.WINDOW_MODE_WINDOWED
	if DisplayServer.window_get_mode() != want:
		DisplayServer.window_set_mode(want)
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_ENABLED if vsync else DisplayServer.VSYNC_DISABLED)
