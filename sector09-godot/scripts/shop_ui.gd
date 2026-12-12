extends CanvasLayer
## The supply terminal's shop. It opens with E at the terminal, only in the 25 s between waves, and
## closes by itself when the next wave starts. Food, ammo, weapons and the gate defences are bought
## here; every purchase rebuilds the page so prices and stock stay true.

const PRICES := {
	"beans": 15, "ration": 35, "pistol_ammo": 20, "shells": 30, "shotgun": 150, "machete": 60,
}
const PISTOL_ROUNDS := 24
const SHELL_COUNT := 12
const FOOD_CAP := 5

var player: Node              # player.gd
var director: Node            # wave_director.gd
var shelter: Node             # shelter.gd

var _root: Control
var _body: VBoxContainer
var _cash: Label
var _timer: Label
var _msg: Label
var _open := false


func _ready() -> void:
	layer = 12
	process_mode = Node.PROCESS_MODE_ALWAYS
	_root = Control.new()
	_root.theme = UIKit.make_theme()
	_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_root.visible = false
	add_child(_root)
	var dim := ColorRect.new()
	dim.color = Color(0.0, 0.01, 0.02, 0.62)
	dim.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_root.add_child(dim)
	var panel := PanelContainer.new()
	panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	panel.grow_horizontal = Control.GROW_DIRECTION_BOTH; panel.grow_vertical = Control.GROW_DIRECTION_BOTH
	_root.add_child(panel)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	panel.add_child(v)
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 40)
	v.add_child(head)
	head.add_child(UIKit.label("SUPPLY TERMINAL", 30, Color.WHITE))
	_cash = UIKit.label("", 26, Color(0.55, 1.0, 0.6))
	head.add_child(_cash)
	_timer = UIKit.label("", 20, UIKit.WARM)
	head.add_child(_timer)
	var rule := ColorRect.new(); rule.color = Color(UIKit.ACCENT, 0.5); rule.custom_minimum_size = Vector2(0, 2)
	v.add_child(rule)
	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation", 6)
	v.add_child(_body)
	_msg = UIKit.label("", 17, UIKit.DIM)
	v.add_child(_msg)
	var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 14)
	row.alignment = BoxContainer.ALIGNMENT_END
	v.add_child(row)
	row.add_child(UIKit.button("CALL NEXT WAVE", func() -> void:
		if director:
			director.call_next_wave()
		close(), 260))
	row.add_child(UIKit.button("CLOSE  (Esc)", close, 220))
	if player:
		player.cash_changed.connect(func(_c: int) -> void: _refresh_cash())
	if director:
		director.wave_started.connect(func(_n: int) -> void: close())
	if player:
		player.died.connect(close)


func is_open() -> bool:
	return _open


func open() -> void:
	if _open or director == null or not director.intermission() or player.dead:
		return
	_open = true
	player.ui_open = true
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_msg.text = "Walk away from the terminal and the shop stays open until the next wave starts."
	_root.visible = true
	_rebuild()


func close() -> void:
	if not _open:
		return
	_open = false
	_root.visible = false
	if player:
		player.ui_open = false
		if not player.dead:
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _input(event: InputEvent) -> void:
	if _open and event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_ESCAPE:
		close()
		get_viewport().set_input_as_handled()   # Esc closes the shop, not the pause menu


func _process(_delta: float) -> void:
	if not _open:
		return
	_timer.text = "Next wave in %d s" % ceili(maxf(director.break_t, 0.0))
	_refresh_cash()


func _refresh_cash() -> void:
	_cash.text = "$%d" % player.cash


# ------------------------------------------------------------------ purchases
## Buy one thing. `item`: beans, ration, pistol_ammo, shells, shotgun, machete, barricade, repair,
## trap or turret (the last four need a gate 0-3). Returns true when it was bought.
func buy(item: String, gate := -1) -> bool:
	var price := price_of(item, gate)
	var why := can_buy(item, gate)
	if why != "":
		_say(why)
		return false
	if not player.spend(price):
		_say("Not enough cash")
		return false
	match item:
		"beans", "ration":
			player.food[item] = int(player.food[item]) + 1
		"pistol_ammo":
			player.reserves.pistol = mini(player.reserves.pistol + PISTOL_ROUNDS, player.PISTOL_CAP)
		"shells":
			player.reserves.shotgun = mini(player.reserves.shotgun + SHELL_COUNT, player.SHELL_CAP)
		"shotgun", "machete":
			player.take_item(item)
		"barricade":
			shelter.build_barricade(gate)
		"repair":
			shelter.repair_barricade(gate)
		"trap":
			shelter.build_trap(gate)
		"turret":
			shelter.build_turret(gate)
	var sfx := get_tree().current_scene.get_node_or_null("Sfx")
	if sfx:
		sfx.play("build" if item in ["barricade", "repair", "trap", "turret"] else "cash", -3.0)
	if _open:
		_rebuild()
	return true


func price_of(item: String, gate := -1) -> int:
	match item:
		"barricade": return shelter.COST.barricade
		"trap": return shelter.COST.trap
		"turret": return shelter.COST.turret
		"repair": return shelter.repair_cost(gate) if gate >= 0 else 0
	return int(PRICES.get(item, 0))


## "" when the purchase is allowed, otherwise why it is not (not counting cash).
func can_buy(item: String, gate := -1) -> String:
	match item:
		"beans", "ration":
			if int(player.food[item]) >= FOOD_CAP:
				return "You cannot carry more"
		"pistol_ammo":
			if player.reserves.pistol >= player.PISTOL_CAP:
				return "Pistol ammo is full"
		"shells":
			if not "shotgun" in player.owned:
				return "You need a shotgun first"
			if player.reserves.shotgun >= player.SHELL_CAP:
				return "Shells are full"
		"shotgun", "machete":
			if item in player.owned:
				return "Already owned"
		"barricade":
			if shelter.has_barricade(gate):
				return "The gate already has a barricade"
		"repair":
			if shelter.repair_cost(gate) <= 0:
				return "Nothing to repair"
		"trap":
			if shelter.has_trap(gate):
				return "Already a spike trap here"
		"turret":
			if shelter.has_turret(gate):
				return "Already a turret here"
	return ""


func _say(t: String) -> void:
	_msg.text = t


# ------------------------------------------------------------------ page
func _rebuild() -> void:
	for c in _body.get_children():
		c.queue_free()
	_refresh_cash()
	_body.add_child(UIKit.label("SUPPLIES   (eat with Q)", 17, UIKit.ACCENT))
	var g := GridContainer.new(); g.columns = 3
	g.add_theme_constant_override("h_separation", 12); g.add_theme_constant_override("v_separation", 6)
	_body.add_child(g)
	g.add_child(_item("Beans  (+15 HP, +35 food)  have %d" % player.food.beans, "beans"))
	g.add_child(_item("Ration  (+30 HP, +70 food)  have %d" % player.food.ration, "ration"))
	g.add_child(_item("Pistol ammo x%d  (%d)" % [PISTOL_ROUNDS, player.reserves.pistol], "pistol_ammo"))
	g.add_child(_item("Shotgun shells x%d  (%d)" % [SHELL_COUNT, player.reserves.shotgun], "shells"))
	if not "shotgun" in player.owned:
		g.add_child(_item("Shotgun", "shotgun"))
	if not "machete" in player.owned:
		g.add_child(_item("Machete", "machete"))
	_body.add_child(UIKit.label("DEFENCES   (per gate)", 17, UIKit.ACCENT))
	var d := GridContainer.new(); d.columns = 4
	d.add_theme_constant_override("h_separation", 12); d.add_theme_constant_override("v_separation", 6)
	_body.add_child(d)
	for i in 4:
		d.add_child(UIKit.label("%s gate" % shelter.GATES[i].name, 19, UIKit.WARM))
		if shelter.has_barricade(i):
			var cost: int = shelter.repair_cost(i)
			var hp: int = int(shelter.barricades[i].hp)
			d.add_child(_item("Repair  (%d / %d)" % [hp, shelter.barricades[i].MAX_HP], "repair", i, cost))
		else:
			d.add_child(_item("Wooden barricade", "barricade", i))
		d.add_child(_item("Spike trap" + ("  (%d left)" % shelter.traps[i].charges if shelter.has_trap(i) else ""), "trap", i))
		d.add_child(_item("Sentry turret", "turret", i))


func _item(text: String, item: String, gate := -1, price := -1) -> Button:
	var p := price if price >= 0 else price_of(item, gate)
	var why := can_buy(item, gate)
	var b := UIKit.button("%s   $%d" % [text, p] if why == "" else "%s   ·  %s" % [text, why], func() -> void: buy(item, gate), 250)
	b.disabled = why != "" or p > player.cash
	b.tooltip_text = "Not enough cash" if p > player.cash and why == "" else why
	return b
