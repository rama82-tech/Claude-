extends SceneTree
## Headless combat check: zombies spawn, path to the survivor, take bullets and die, hurt the
## survivor, and the game-over screen comes up. Exits 1 on failure.
##   godot --headless --path . --script res://tests/combat_test.gd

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
	GameSettings.loaded = true; GameSettings.tycoon = false   # these tests cover the classic terminal shop
	change_scene_to_file("res://scenes/sector09.tscn")
	var t0 := Time.get_ticks_msec()
	while not (current_scene and current_scene.get("director")) and Time.get_ticks_msec() - t0 < 60000:
		await process_frame
	var map = current_scene
	var dir = map.director
	var pl = map.player
	_check(dir != null and pl != null, "map built with a wave director and a player")
	_check(map.get_node_or_null("Sfx") != null, "Sfx node present")

	# first wave, spawned close by
	dir.spawn_near = true
	dir.break_t = 0.0
	await _wait(4.0)
	_check(dir.wave == 1, "wave 1 started (wave=%d)" % dir.wave)
	var zs := get_nodes_in_group("zombies")
	_check(zs.size() > 0, "zombies spawned (%d)" % zs.size())
	_check(map.nav_region.navigation_mesh != null and map.nav_region.navigation_mesh.get_polygon_count() > 100, "navmesh baked")

	# they come for the survivor
	var z0: Node3D = zs[0]
	var d0: float = z0.global_position.distance_to(pl.global_position)
	await _wait(3.0)
	var d1: float = z0.global_position.distance_to(pl.global_position) if is_instance_valid(z0) else 0.0
	_check(d1 < d0 - 0.5, "a zombie closed in (%.1f m -> %.1f m)" % [d0, d1])

	# shoot the nearest zombie in the head: aim the camera at it and fire
	var target: Node3D = null
	for z in get_nodes_in_group("zombies"):
		if not z.dead and (target == null or z.global_position.distance_to(pl.global_position) < target.global_position.distance_to(pl.global_position)):
			target = z
	var kills_before: int = dir.kills
	var shots := 0
	while is_instance_valid(target) and not target.dead and shots < 12:
		var aim_at: Vector3 = target.global_position + Vector3(0, 1.55 * target.model.scale.y, 0)
		var v: Vector3 = aim_at - pl.cam.global_position
		pl.yaw = atan2(-v.x, -v.z)
		await physics_frame
		await process_frame
		v = aim_at - pl.cam.global_position
		pl.yaw = atan2(-v.x, -v.z)
		pl.pitch = clampf(atan2(v.y, Vector2(v.x, v.z).length()), -1.1, 0.6)
		pl.auto_aim = true
		await process_frame
		pl.fire_t = 0.0; pl.reload_t = 0.0; pl.shove_t = 0.0
		pl.try_fire()
		shots += 1
		await _wait(0.1)
	_check(dir.kills > kills_before, "shot a zombie dead in %d shots (kills %d)" % [shots, dir.kills])
	_check(pl.ammo < 12, "ammo used (%d/%d)" % [pl.ammo, pl.reserve])

	# reload
	pl.reload_t = 0.0
	pl.start_reload()
	await _wait(1.4)
	_check(pl.ammo == 12, "reload refilled the magazine (%d/%d)" % [pl.ammo, pl.reserve])

	# let them reach the survivor
	pl.health = 100.0
	var waited := 0.0
	while pl.health >= 100.0 and waited < 25.0:
		await _wait(0.5); waited += 0.5
	_check(pl.health < 100.0, "zombies hurt the survivor (health %.0f after %.1f s)" % [pl.health, waited])

	# death and the game-over screen
	pl.take_damage(500.0, pl.global_position + Vector3(1, 0, 0))
	await _wait(2.5)
	_check(pl.dead, "survivor died")
	_check(map.combat_hud._over != null, "game-over screen shown")
	_check(not dir.active, "waves stopped")

	print("combat test: %s" % ("OK" if fails == 0 else "%d FAILED" % fails))
	quit(1 if fails > 0 else 0)
