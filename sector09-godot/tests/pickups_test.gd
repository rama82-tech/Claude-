extends SceneTree
## Headless check of pickups and weapons: food heals (and is left alone at full health), the
## shotgun and machete are picked up, switched to and kill zombies, shells and the supply
## terminal shop sells ammo. Exits 1 on failure.
##   godot --headless --path . --script res://tests/pickups_test.gd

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


## Put a pickup under the survivor's feet and give it a moment.
func _walk_onto(map, id: String) -> Node:
	var pl = map.player
	var pk = map.spawn_pickup(id, pl.global_position + Vector3(0.3, 0, 0))
	await _wait(0.3)
	return pk if is_instance_valid(pk) else null


func _spawn_zombie(map, offset: Vector3) -> Node3D:
	var z: CharacterBody3D = load("res://scripts/zombie.gd").new()
	z.target = map.player
	map.add_child(z)
	var p: Vector3 = map.player.global_position + offset
	z.global_position = Vector3(p.x, map.ground_y(p.x, p.z) + 0.1, p.z)
	return z


func _aim_at(pl, at: Vector3) -> void:
	for i in 2:
		var v: Vector3 = at - pl.cam.global_position
		pl.yaw = atan2(-v.x, -v.z)
		pl.pitch = clampf(atan2(v.y, Vector2(v.x, v.z).length()), -1.1, 0.6)
		await process_frame
		await physics_frame


func _run() -> void:
	GameSettings.loaded = true; GameSettings.tycoon = false   # these tests cover the classic terminal shop
	change_scene_to_file("res://scenes/sector09.tscn")
	var t0 := Time.get_ticks_msec()
	while not (current_scene and current_scene.get("director")) and Time.get_ticks_msec() - t0 < 60000:
		await process_frame
	var map = current_scene
	var pl = map.player
	map.director.active = false
	await _wait(0.5)
	var n := get_nodes_in_group("pickups").size()
	_check(n >= 6, "start pickups placed around the zones (%d)" % n)

	# food
	var full = await _walk_onto(map, "beans")
	_check(is_instance_valid(full) and pl.health == 100.0, "food left on the ground at full health")
	pl.health = 40.0
	await _wait(0.3)
	_check(pl.health == 55.0 and not is_instance_valid(full), "beans healed 15 (health %.0f)" % pl.health)
	pl.health = 40.0
	await _walk_onto(map, "ration")
	_check(pl.health == 70.0, "ration healed 30 (health %.0f)" % pl.health)

	# shotgun
	await _walk_onto(map, "shotgun")
	_check("shotgun" in pl.owned and pl.weapon == "shotgun", "shotgun picked up and in hand")
	_check(pl.ammo == 6 and pl.reserve == 12, "shotgun loaded 6 / 12 (%d / %d)" % [pl.ammo, pl.reserve])
	_check(pl.hand_models.has("shotgun") and pl.hand_models.shotgun.visible and not pl.pistol.visible, "shotgun model in hand, pistol hidden")
	var z := _spawn_zombie(map, -pl.model.global_basis.z * -6.0)
	await _wait(0.2)
	await _aim_at(pl, z.global_position + Vector3(0, 1.2, 0))
	pl.auto_aim = true
	var shots := 0
	while is_instance_valid(z) and not z.dead and shots < 4:
		await _aim_at(pl, z.global_position + Vector3(0, 1.2, 0))
		pl.fire_t = 0.0
		pl.try_fire()
		shots += 1
		await _wait(0.15)
	_check(is_instance_valid(z) and z.dead, "shotgun killed a zombie in %d shots" % shots)
	pl.auto_aim = false

	# shells
	var before: int = pl.reserves.shotgun
	await _walk_onto(map, "shells")
	_check(pl.reserves.shotgun == before + 12, "shells added 12 (%d -> %d)" % [before, pl.reserves.shotgun])

	# machete
	await _walk_onto(map, "machete")
	_check(pl.weapon == "machete" and pl.ammo == 0, "machete picked up and in hand")
	var z2 := _spawn_zombie(map, pl.model.global_basis.z * 1.3)
	await _wait(0.2)
	var swings := 0
	while is_instance_valid(z2) and not z2.dead and swings < 4:
		z2.global_position = pl.global_position + pl.model.global_basis.z * 1.2
		pl.fire_t = 0.0
		pl.try_fire()
		swings += 1
		await _wait(0.6)
	_check(is_instance_valid(z2) and z2.dead, "machete killed a zombie in %d swings" % swings)

	# switching
	pl.switch_to("pistol")
	_check(pl.weapon == "pistol" and pl.pistol.visible and not pl.hand_models.machete.visible, "switched back to the pistol")
	pl.switch_to("shotgun")
	_check(pl.weapon == "shotgun", "switched to the shotgun")

	# terminal shop
	pl.reserves.pistol = 3
	pl.cash = 100
	_check(map.shop.buy("pistol_ammo") and pl.reserves.pistol == 27 and pl.cash == 80, "the shop sells pistol ammo ($20 for 24)")
	print("pickups test: %s" % ("OK" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)
