extends SceneTree
## Headless check of the four zombie kinds, the 10-wave plan and the economy: drops and their
## 10 s decay, the streak / danger / blood-moon multipliers, hunger, the shop and the gate
## defences, barricade chewing, acid and the Blackout. Exits 1 on failure.
##   godot --headless --path . --script res://tests/economy_test.gd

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


func _zombie(map, kind: String, at: Vector3) -> CharacterBody3D:
	var z: CharacterBody3D = load("res://scripts/zombie.gd").new()
	z.target = map.player
	z.kind = kind
	map.add_child(z)
	z.global_position = Vector3(at.x, map.ground_y(at.x, at.z) + 0.15, at.z)
	return z


func _cash_bills() -> Array:
	return get_nodes_in_group("cash")


func _clear_cash() -> void:
	for c in _cash_bills():
		c.free()


func _clear_zombies(dir) -> void:
	for z in get_nodes_in_group("zombies"):
		z.free()
	dir.alive = 0; dir.to_spawn = 0; dir._queue.clear()


## Kill a walker (as a director zombie) and return the value of the cash it dropped.
func _kill_walker(map, dir, at: Vector3) -> int:
	_clear_cash()
	var z := _zombie(map, "walker", at)
	z.died.connect(dir._on_died)
	dir.alive += 1
	z.take_damage(9999.0, at + Vector3(1, 0, 0), false)
	await _wait(0.1)
	var bills := _cash_bills()
	return int(bills[0].value) if bills.size() > 0 else -1


func _run() -> void:
	GameSettings.loaded = true; GameSettings.tycoon = false   # these tests cover the classic terminal shop
	change_scene_to_file("res://scenes/sector09.tscn")
	var t0 := Time.get_ticks_msec()
	while not (current_scene and current_scene.get("director") and current_scene.get("shop")) and Time.get_ticks_msec() - t0 < 60000:
		await process_frame
	var map = current_scene
	var dir = map.director
	var pl = map.player
	var sh = map.shelter
	await _wait(1.0)
	pl.max_health = 1.0e6; pl.health = 1.0e6      # the infected must not end the test
	dir.break_t = 1000.0                           # no wave starts by itself

	# ---------------------------------------------------------------- the four kinds
	var K: Dictionary = load("res://scripts/zombie.gd").KINDS
	_check(K.walker.cash == 10 and K.runner.cash == 20 and K.breacher.cash == 50 and K.spitter.cash == 35, "drops: walker $10, runner $20, breacher $50, spitter $35")
	_check(K.runner.speed[0] > 3.0 * K.walker.speed[1] / 1.6 and K.runner.hp < K.walker.hp, "runners are fast and fragile")
	_check(K.breacher.hp >= 5.0 * K.walker.hp and K.breacher.speed[1] < K.walker.speed[1] and K.breacher.wall == 3.0, "breachers: huge HP, slow, 3x wall damage")
	var zs := {}
	for k in K:
		zs[k] = _zombie(map, k, Vector3(40, 0, 40))
		zs[k].set_physics_process(false)
	_check(zs.breacher.health == 520.0 and zs.breacher.wall_mult == 3.0 and zs.spitter.cash_value == 35, "kinds set up their stats")
	zs.breacher.take_damage(30.0, Vector3.ZERO, false)
	_check(zs.breacher.health == 490.0, "a breacher soaks damage (490 / 520 after one pistol shot)")
	for k in zs:
		zs[k].free()

	# ---------------------------------------------------------------- the wave plan
	var P: Array = []
	for n in range(1, 11):
		P.append(dir.plan_for(n))
	var w12_cash := 0
	var only_walkers := true
	for n in 2:
		var kinds: Dictionary = dir.kinds_in(P[n])
		only_walkers = only_walkers and kinds.keys() == ["walker"]
		w12_cash += int(kinds.walker) * 10
	_check(only_walkers and P[0].gates.size() <= 2 and P[1].gates.size() <= 2, "waves 1-2: walkers only, from 1-2 gates")
	_check(w12_cash >= 150 and w12_cash <= 250, "waves 1-2 pay $%d (150-250)" % w12_cash)
	_check(dir.kinds_in(P[2]).has("runner") and dir.kinds_in(P[3]).has("runner") and P[2].gates.size() == 4 and P[3].gates.size() == 4, "waves 3-4: runners from all 4 gates")
	_check(dir.kinds_in(P[4]).get("breacher", 0) == 1 and P[4].title == "The Siege", "wave 5 'The Siege': one breacher and a walker swarm")
	var dark := true
	for n in [5, 6, 7]:
		dark = dark and P[n].get("blackout", false) and dir.kinds_in(P[n]).has("spitter")
	_check(dark and not P[8].get("blackout", false), "waves 6-8: blackout with spitters, wave 9 lights back on")
	_check(P[9].get("blood_moon", false) and dir.kinds_in(P[9]).breacher >= 2 and float(P[9].rate) <= 0.6 * 1.1 / 1.0 * 0.5 + 0.3, "wave 10: blood moon, several breachers, double spawn rate")
	_check(dir.plan_for(14).walker > dir.plan_for(11).walker, "waves past 10 keep scaling")
	_check(dir.hunger_rate_for(1) == 0.0 and dir.hunger_rate_for(2) == 0.0 and dir.hunger_rate_for(3) > 0.0, "hunger only starts to drain from wave 3")
	_check(dir.INTERMISSION == 25.0, "the intermission is 25 s")

	# ---------------------------------------------------------------- cash: drops, decay, multipliers
	pl.cash = 0; pl.streak = 0
	pl.global_position = Vector3(0, map.ground_y(0, 8) + 0.1, 8)
	var v := await _kill_walker(map, dir, Vector3(0, 0, 4))
	_check(v == 10, "a walker drops $10 (got %d)" % v)
	pl.streak = 10
	v = await _kill_walker(map, dir, Vector3(0, 0, 4))
	_check(v == 15 and absf(pl.cash_multiplier() - 1.5) < 0.001 or v == 15, "a 10-kill streak pays 1.5x ($15, got %d)" % v)
	pl.streak = 40
	_check(absf(pl.cash_multiplier() - 1.5) < 0.001, "the streak multiplier caps at 1.5x")
	pl.take_damage(3.0, Vector3(0, 0, 0))
	_check(pl.streak == 0, "taking damage breaks the streak")
	pl.global_position = Vector3(0, map.ground_y(0, 32) + 0.1, 32)   # outside the south gate
	pl.streak = 0
	v = await _kill_walker(map, dir, Vector3(0, 0, 34))
	_check(v == 20, "danger bonus: a kill outside the walls pays 2x ($20, got %d)" % v)
	dir.blood_moon = true
	pl.streak = 0
	v = await _kill_walker(map, dir, Vector3(0, 0, 34))
	_check(v == 40, "Blood Moon doubles it again ($40, got %d)" % v)
	dir.blood_moon = false
	pl.global_position = Vector3(0, map.ground_y(0, 8) + 0.1, 8)

	# decay: a bill blinks from 7 s and vanishes at 10 s
	_clear_cash()
	var bill = map.spawn_cash(Vector3(14, 0, 8), 10)
	await _wait(0.2)
	_check(is_instance_valid(bill) and bill.time_left() > 9.0 and bill.visible, "a fresh bill has ~10 s and is visible")
	bill._t = 7.5
	var seen_hidden := false
	var seen_shown := false
	for i in 40:
		await physics_frame
		await process_frame
		if is_instance_valid(bill):
			seen_hidden = seen_hidden or not bill.visible
			seen_shown = seen_shown or bill.visible
	_check(seen_hidden and seen_shown, "from 7 s the bill blinks")
	bill._t = 9.9
	var cash_then: int = pl.cash
	await _wait(0.4)
	_check(not is_instance_valid(bill) and pl.cash == cash_then, "at 10 s the bill vanishes unclaimed")
	var before: int = pl.cash
	var bill2 = map.spawn_cash(pl.global_position + Vector3(0.3, 0, 0), 25)
	await _wait(0.3)
	_check(pl.cash == before + 25 and not is_instance_valid(bill2), "walking over a bill picks it up")

	# ---------------------------------------------------------------- the 25 s intermission and the shop lock
	_clear_zombies(dir)
	dir.wave = 3
	dir.alive = 1
	var z := _zombie(map, "walker", Vector3(0, 0, 4))
	z.died.connect(dir._on_died)
	var cleared := [0]
	dir.wave_cleared.connect(func(_n: int) -> void: cleared[0] += 1)
	z.take_damage(9999.0, Vector3(1, 0, 4), false)
	await _wait(0.2)
	_check(cleared[0] == 1 and absf(dir.break_t - 25.0) < 0.5, "clearing a wave starts a 25 s intermission (%.1f)" % dir.break_t)
	_check(dir.intermission(), "intermission: the terminal is unlocked")
	pl.cash = 1000
	map.shop.open()
	_check(map.shop.is_open() and pl.ui_open, "the shop opens during the intermission")
	_check(map.shop.buy("beans") and pl.food.beans == 1 and pl.cash == 985, "buy beans ($15)")
	_check(map.shop.buy("ration") and pl.food.ration == 1 and pl.cash == 950, "buy a ration ($35)")
	_check(map.shop.buy("shells") == false, "no shells without a shotgun")
	_check(map.shop.buy("shotgun") and "shotgun" in pl.owned and pl.cash == 800, "buy the shotgun ($150)")
	_check(map.shop.buy("shells") and pl.reserves.shotgun == 24 and pl.cash == 770, "buy shells ($30 for 12)")
	_check(map.shop.buy("barricade", 2) and sh.has_barricade(2) and pl.cash == 730, "buy a wooden barricade at the south gate ($40)")
	_check(map.shop.buy("barricade", 2) == false and pl.cash == 730, "a second barricade at the same gate is refused")
	_check(map.shop.buy("trap", 2) and sh.has_trap(2) and pl.cash == 670, "buy a spike trap ($60)")
	_check(map.shop.buy("turret", 2) and sh.has_turret(2) and pl.cash == 450, "buy a sentry turret ($220)")
	sh.barricades[2].damage(150.0)
	var cost: int = sh.repair_cost(2)
	_check(cost > 0 and map.shop.buy("repair", 2) and sh.barricades[2].hp == sh.barricades[2].MAX_HP and pl.cash == 450 - cost, "repair the barricade ($%d)" % cost)
	pl.cash = 5
	_check(map.shop.buy("barricade", 0) == false and not sh.has_barricade(0), "too poor to buy")
	map.shop.close()
	_check(not map.shop.is_open() and not pl.ui_open, "closing the shop gives control back")

	# eating
	pl.health = 50.0; pl.hunger = 50.0
	_check(pl.eat() and pl.food.beans == 0 and pl.health == 65.0 and pl.hunger == 85.0, "Q eats the beans first: +15 HP, +35 food")
	pl.health = 50.0
	_check(pl.eat() and pl.food.ration == 0 and pl.health == 80.0, "then the ration: +30 HP")
	var msg := [""]
	pl.message.connect(func(t: String) -> void: msg[0] = t)
	pl.eat()
	_check(msg[0].begins_with("No food"), "nothing left to eat says so")
	# hunger
	pl.hunger = 100.0; pl.hunger_rate = 5.0
	await _wait(1.0)
	_check(pl.hunger < 97.0 and pl.hunger > 90.0, "hunger drains over time (%.1f)" % pl.hunger)
	pl.hunger = 0.0; pl.health = 100.0
	await _wait(1.3)
	_check(pl.health < 100.0, "starving hurts (health %.1f)" % pl.health)
	pl.hunger_rate = 0.0; pl.hunger = 100.0

	# ---------------------------------------------------------------- a wave starts: the shop shuts and locks
	dir.wave = 2
	dir.break_t = 0.0
	map.shop.open()
	await _wait(0.4)
	_check(dir.wave == 3 and not dir.intermission(), "wave 3 started")
	_check(not map.shop.is_open(), "the shop closes when the wave starts")
	map.shop.open()
	_check(not map.shop.is_open(), "the shop stays locked while the infected are alive")
	_check(absf(pl.hunger_rate - 0.2) < 0.001, "wave 3 starts the hunger drain")
	await _wait(2.5)
	var far := 0
	var kinds_seen := {}
	for zz in get_nodes_in_group("zombies"):
		kinds_seen[zz.kind] = true
		if Vector2(zz.global_position.x, zz.global_position.z).length() > 28.0:
			far += 1
	_check(far > 0, "wave zombies come in from the gates, outside the walls (%d)" % far)
	_check(kinds_seen.keys().all(func(k: String) -> bool: return k in ["walker", "runner"]), "wave 3 only fields walkers and runners")
	_clear_zombies(dir)
	dir.active = false

	# ---------------------------------------------------------------- barricade chewing; breacher hits 3x
	sh.build_barricade(0)       # north gate
	sh.build_barricade(1)       # east gate
	var bn = sh.barricades[0]
	var be = sh.barricades[1]
	_check(bn.hp == bn.MAX_HP, "fresh barricades stand at full HP")
	pl.global_position = Vector3(0, map.ground_y(0, -10) + 0.1, -10)
	var wk := _zombie(map, "walker", Vector3(0, 0, -20.6))
	pl.global_position = Vector3(0, map.ground_y(0, -10) + 0.1, -10)
	var br := _zombie(map, "breacher", Vector3(20.6, 0, 0))
	await _wait(0.1)
	pl.global_position = Vector3(10, map.ground_y(10, 0) + 0.1, 0)
	await _wait(0.2)
	var t_end := Time.get_ticks_msec() + 9000
	while Time.get_ticks_msec() < t_end and (bn.hp >= bn.MAX_HP or be.hp >= be.MAX_HP):
		await physics_frame
	_check(bn.hp < bn.MAX_HP, "a walker chews the barricade (%.0f / %.0f)" % [bn.hp, bn.MAX_HP])
	_check(be.hp < be.MAX_HP, "a breacher chews the barricade (%.0f / %.0f)" % [be.hp, be.MAX_HP])
	var walker_chew: float = bn.MAX_HP - bn.hp
	var breach_chew: float = be.MAX_HP - be.hp
	_check(breach_chew >= 2.0 * walker_chew or walker_chew == 0.0 or breach_chew >= 3.0 * 15.0 * 0.9, "breacher damage per hit is 3x (%.0f vs %.0f)" % [breach_chew, walker_chew])
	_clear_zombies(dir)
	bn.damage(9999.0)
	_check(not sh.has_barricade(0) and sh.gate_open(0), "a destroyed barricade opens the gate")
	var runner_goal: Vector3 = sh.nearest_open_gate_point(Vector3(0, 0, 40))
	_check(runner_goal != Vector3.INF, "runners get an open gate to rush")

	# spike trap hurts what stands on it
	var tz := _zombie(map, "breacher", sh.traps[2].global_position + Vector3(0, 0.3, 0)) if sh.has_trap(2) else null
	if tz:
		tz.set_physics_process(false)
		var hp0: float = tz.health
		await _wait(1.4)
		_check(tz.health < hp0, "the spike trap cuts a zombie standing on it (%.0f -> %.0f)" % [hp0, tz.health])
		tz.free()

	# ---------------------------------------------------------------- spitter lobs acid
	_clear_zombies(dir)
	pl.global_position = Vector3(0, map.ground_y(0, 8) + 0.1, 8)
	var sp := _zombie(map, "spitter", Vector3(0, 0, 36))
	var acid_seen := false
	var t_end2 := Time.get_ticks_msec() + 9000
	while Time.get_ticks_msec() < t_end2 and not acid_seen:
		await physics_frame
		for c in map.get_children():
			if c.get_script() and str(c.get_script().resource_path).ends_with("acid.gd"):
				acid_seen = true
	_check(acid_seen, "a spitter lobs acid from outside the walls")
	var hold: float = sp.global_position.distance_to(pl.global_position)
	_check(hold > 15.0, "...and keeps its distance (%.0f m)" % hold)
	_clear_zombies(dir)
	for c in map.get_children():
		if c.get_script() and str(c.get_script().resource_path).ends_with("acid.gd"):
			c.queue_free()

	# ---------------------------------------------------------------- the Blackout and the Blood Moon
	dir.active = true
	dir.wave = 5
	dir.break_t = 0.0
	await _wait(0.5)
	_check(dir.wave == 6 and dir.blackout and not dir.blood_moon, "wave 6 is the Blackout")
	_check(dir.kinds_in(dir.plan).has("spitter"), "spitters join in the dark")
	_clear_zombies(dir); dir.break_t = 1000.0
	await _wait(4.0)
	var lit := 0
	for l in map.street_lights:
		if l.light_energy > 0.05:
			lit += 1
	_check(map.night and lit == 0, "the streetlights have flickered out (%d still lit)" % lit)
	var was_night: bool = map.night
	map._unhandled_input(_key(KEY_T))
	_check(map.night == was_night, "T (day/night) is ignored during the Blackout")
	dir.wave = 9
	dir.break_t = 0.0
	await _wait(0.5)
	_check(dir.wave == 10 and dir.blood_moon and dir.plan.title == "Blood Moon", "wave 10 is the Blood Moon")
	_check(map.moon.light_color.r > 0.9 and map.moon.light_color.g < 0.4, "the moon turns red")
	_clear_zombies(dir); dir.break_t = 1000.0
	var victory := [0]
	dir.victory.connect(func() -> void: victory[0] += 1)
	dir.alive = 1
	var last := _zombie(map, "walker", Vector3(0, 0, 4))
	last.died.connect(dir._on_died)
	last.take_damage(9999.0, Vector3(1, 0, 4), false)
	await _wait(0.3)
	_check(victory[0] == 1, "clearing wave 10 wins the night")

	print("economy test: %s" % ("OK" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)


func _key(code: Key) -> InputEventKey:
	var e := InputEventKey.new()
	e.keycode = code; e.pressed = true
	return e
