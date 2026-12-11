extends SceneTree
## Headless check of the tycoon layer: pad reveal order, costs, passive machines, gates, foundry,
## bio-processor, districts, wrecked machine + repair pad, helipad. Exits 1 on failure.
##   godot --headless --path . --script res://tests/tycoon_test.gd

var fails := 0


func _initialize() -> void:
	_run.call_deferred()


func _check(ok: bool, what: String) -> void:
	print(("PASS  " if ok else "FAIL  ") + what)
	if not ok:
		fails += 1


func _wait(sec: float) -> void:
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < sec * 1000.0:
		await physics_frame


func _run() -> void:
	GameSettings.loaded = true; GameSettings.tycoon = true
	change_scene_to_file("res://scenes/sector09.tscn")
	var map: Node = null
	for i in 600:
		await physics_frame
		map = current_scene
		if map != null and map.get("director") != null and map.get("tycoon") != null:
			break
	_check(map != null and map.get("tycoon") != null, "tycoon layer is created in tycoon mode")
	if map == null or map.get("tycoon") == null:
		quit(1); return
	var ty = map.tycoon
	var player = map.player
	map.director.active = false          # no waves: this test drives the economy by hand
	await _wait(1.0)

	_check(ty.visible_pad_ids() == ["press"], "only the Scrap Press pad shows at the start: %s" % [ty.visible_pad_ids()])
	player.cash = 0; player.cash_changed.emit(0)
	_check(not ty.try_buy("press"), "cannot buy the press with $0")
	player.add_cash(50)
	_check(ty.try_buy("press") and player.cash == 0, "press bought for $50")
	_check(ty.working("press"), "press machine exists")
	_check(ty.visible_pad_ids() == ["kitchen"], "kitchen pad appears after the press: %s" % [ty.visible_pad_ids()])

	# stepping on the pad buys it: walk the survivor there
	player.add_cash(100)
	var kp: Vector3 = ty.pads["kitchen"].global_position
	player.global_position = Vector3(kp.x, kp.y + 0.1, kp.z)
	await _wait(1.0)
	_check(ty.owned.get("kitchen", false), "standing on the kitchen pad builds it")

	# press pays automatically
	var c0: int = player.cash
	ty._press_t = 2.99
	await _wait(0.3)
	_check(player.cash == c0 + 5, "press pays $5 (%d -> %d)" % [c0, player.cash])
	_check(ty.auto_total >= 5, "auto income is tracked")

	var gates := ["gate0", "gate1", "gate2", "gate3"]
	for g in gates:
		_check(ty.pads.has(g), "%s pad appears after the kitchen" % g)
	_check(not ty.pads.has("foundry"), "foundry hidden until a gate is built")
	player.add_cash(75 * 4 + 220 + 400)
	for g in gates:
		ty.try_buy(g)
	_check(map.shelter.has_barricade(0) and map.shelter.has_barricade(3), "gate pads build barricades")
	_check(ty.pads.has("foundry"), "foundry pad appears")
	ty.try_buy("foundry")
	_check(map.shelter.has_turret(0) and map.shelter.has_turret(2), "foundry builds the sentries")
	player.reserves.pistol = 0
	player.global_position = Vector3(0, map.ground_y(0, 8), 8)
	await _wait(0.6)
	_check(player.reserves.pistol > 0, "foundry refills ammo inside the HQ")
	_check(ty.pads.has("bio"), "bio pad appears after the foundry")
	ty.try_buy("bio")
	_check(ty.working("bio"), "bio-processor built")
	for d in ["claimNW", "claimNE", "claimSW", "claimSE"]:
		_check(ty.pads.has(d), "%s claim pad appears after the bio-processor" % d)

	# gate auto-repair between waves
	var bar = map.shelter.barricades[0]
	bar.damage(100.0)
	var hp0: float = bar.hp
	map.director.break_t = 20.0
	await _wait(1.0)
	_check(bar.hp > hp0, "gates self-repair between waves (%.0f -> %.0f)" % [hp0, bar.hp])

	# bio: a kill near the HQ pays automatically with the bonus and drops no bill
	var z: CharacterBody3D = load("res://scripts/zombie.gd").new()
	z.target = player; z.kind = "walker"
	map.add_child(z)
	z.global_position = Vector3(10, map.ground_y(10, 10), 10)
	await _wait(0.3)
	var cash_before: int = player.cash
	var bills_before := get_nodes_in_group("cash").size()
	z.take_damage(9999.0, Vector3(10, 1, 12), true)
	await _wait(0.2)
	map.on_zombie_killed(z)      # (the director does this for zombies it spawned)
	await _wait(0.2)
	_check(player.cash >= cash_before + 15, "bio kill pays instantly with +$15 (%d -> %d)" % [cash_before, player.cash])
	_check(get_nodes_in_group("cash").size() <= bills_before, "bio kill drops no bill")

	# districts
	player.add_cash(500 + 750 + 1000 + 1500)
	for d in ["claimNW", "claimNE", "claimSW", "claimSE"]:
		_check(ty.try_buy(d), "%s bought" % d)
	_check(ty.working("greenhouse") and ty.working("refinery") and ty.working("solar") and ty.working("helipad"), "all four district machines stand")
	map.director.blackout_blocked = false
	await _wait(0.3)
	_check(map.director.blackout_blocked, "solar array blocks the blackout")
	_check(is_equal_approx(player.speed_mult, 1.2), "greenhouse gives +20% speed")
	player.hunger = 10.0
	await _wait(0.3)
	_check(player.hunger >= 99.0, "greenhouse holds hunger at full")
	ty._press_t = 2.99
	var c1: int = player.cash
	await _wait(0.3)
	_check(player.cash == c1 + 50, "refinery makes the press pay $50 (%d -> %d)" % [c1, player.cash])

	# wrecked machine -> repair pad -> back online, income paused meanwhile
	ty.machines["press"].damage(9999.0)
	await _wait(0.2)
	_check(not ty.working("press") and ty.pads.has("fixm_press"), "wrecked press shows a repair pad")
	ty._press_t = 2.99
	var c2: int = player.cash
	await _wait(0.3)
	_check(player.cash == c2, "wrecked press pays nothing")
	_check(ty.try_buy("fixm_press") and ty.working("press"), "repair pad restores the press for $25")

	# a destroyed gate gets a rebuild pad
	map.shelter.barricades[1].damage(9999.0)
	await _wait(0.9)
	_check(ty.pads.has("fixgate1"), "destroyed gate shows a rebuild pad")
	_check(ty.try_buy("fixgate1") and map.shelter.has_barricade(1), "rebuild pad puts the gate back")

	# helipad
	_check(ty.pads.has("heli"), "helipad launch pad is available")
	player.cash = 4999; player.cash_changed.emit(4999)
	_check(not ty.try_buy("heli"), "cannot launch with $4999")
	player.add_cash(1)
	_check(ty.try_buy("heli") and ty.launched, "launch for $5000")

	print("tycoon_test: ", "OK" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
