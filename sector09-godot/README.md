# Sector 09 — The Quarantine Crossroad (Godot 4.7 + Terrain3D)

The Sector 09 map and The Last Survivor character from the browser game, rebuilt in Godot on a
[Terrain3D](https://github.com/TokisanGames/Terrain3D) landscape (addon v1.1.0, in `addons/terrain_3d`).

- **Terrain:** a 512 × 512 m heightmap generated at start-up with FastNoiseLite: the 160 m quarantine zone
  is graded flat for the roads, HQ, store, yard and highway, the park rolls in mounds, and wooded hills
  ring the zone. Six generated textures (grass, dirt, asphalt, concrete, rock, tile) are painted per zone;
  outside the zone Terrain3D's auto shader puts rock on slopes and grass on flat ground. Grass cards come
  from the Terrain3D instancer.
- **Props:** [Poly Haven](https://polyhaven.com/models) CC0 models (`assets/polyhaven`, see its
  CREDITS.md): street lamps, concrete barriers, covered cars, explosive barrels, the barrel stove, crates,
  fuel, generator, fence, trash, hydrants, island trees, stumps and boulders. The HQ walls, store,
  containers and hill forest are built in code.
- **Character:** `assets/survivor/last_survivor.glb`, exported from `../blender-survivor/build_survivor.py`
  (clips Idle, Walk, Run, Aim, Reload and the sheet poses). `scripts/player.gd` blends legs and upper body
  with an AnimationTree, with a shoulder camera, flashlight and stamina ring.
- **Zombies:** `assets/zombie/zombie.glb`, built by the same Blender script with `--zombie`: the survivor's
  rig re-dressed as an infected (grey-green skin, torn bloody shirt, no pack or gear) with its own clips
  ZIdle, ZWalk (dragging foot), ZRun, ZAttack, ZHit and ZDeath. `scripts/zombie.gd` chases the survivor
  over a navigation mesh, attacks in reach, flinches when shot or shoved, and falls when killed.
- **Waves:** `scripts/wave_director.gd` sends wave n with 4 + 3n infected (at most 14 at once) along the
  four roads, out of sight of the survivor. From wave 2 some are runners, and each wave has 10 % more
  health. There is a 12 s break between waves. The navigation mesh is baked at start-up with Recast,
  Godot's built-in navmesh baker, from the Terrain3D surface plus every prop collider; it takes about 0.2 s.
- **Weapons and food:** pickups float over a glowing ring; walk over one to take it. The shotgun lies
  in the yard: 8 pellets a shot, 6 shells a load, and shell boxes top it up. The machete is in the
  store: a melee swing for 60 damage. Cans of beans heal 25 and ration packs heal 50; food stays on
  the ground while you are at full health. More food, and shells once you have the shotgun, appear
  after each wave. Switch weapons with 1 / 2 / 3 or the mouse wheel. Models come from
  `assets/scenario/*.glb` when present (see [its README](assets/scenario/README.md) for the
  Scenario prompts); until then the stand-ins are built in `scripts/items.gd`.
- **Materials:** Poly Haven PBR textures (`assets/polyhaven/textures`, CC0) on the guns (gunmetal,
  walnut stock, leather grip), the machete, the food (rusty tin, worn paper labels, olive PVC
  ration pouch) and the HQ shelter (precast concrete walls, brushed concrete caps, burlap
  sandbags, rusty painted supply terminal). `scripts/ph_materials.gd` maps them triplanar, so they
  tile at real-world size on the code-built meshes.
- **Combat:** a hitscan pistol from the centre of the screen. It does 34 damage, and a headshot does
  triple. A magazine holds 12 rounds, with 60 in reserve. The HQ supply terminal refills the reserve (E).
  Resting by the HQ fire heals you while no infected is near. The HUD shows the wave, health, ammo, a
  crosshair with a hit marker, and a red flash when you are hurt. When the survivor dies, a game-over
  screen offers Retry or Main menu. Sounds are generated in code (`scripts/sfx.gd`).

## Run

Open the folder in Godot 4.7 (Forward+) and press F5, or `godot --path .`.

The game opens on the title menu (Enter Sector 09, Settings, Controls, Credits, Quit). A loading
screen shows progress while the terrain is generated. In game, Esc opens the pause menu
(Resume, Settings, Controls, Main menu, Quit). Settings are saved to `user://settings.cfg`:
start at night or day, mouse sensitivity, field of view, grass, shadows, fullscreen and v-sync.

WASD move · Shift sprint · left mouse fire · right mouse aim · 1 / 2 / 3 or wheel weapons · Space shove ·
R reload · E use · F flashlight · T day/night · Esc pause.

`tests/pickups_test.gd` checks food, the shotgun, the machete, shells, switching and the terminal.
`tests/combat_test.gd` is a headless check of the fight. It checks that zombies spawn and close in, a
shot kills one, reload works, they hurt the survivor, and the game-over screen appears. Run it with
`godot --headless --path . --script res://tests/combat_test.gd`; it exits with 1 on a failure.

`tests/menu_screenshots.gd` clicks through every menu and saves screenshots to `shots/`
(run windowed: `godot --path . --script res://tests/menu_screenshots.gd`).

Arguments after `--` skip the menu and are for screenshots: `--day`, `--view=overview|hq|store|yard|park|hwy|char`,
`--demo` (walk forward), `--run`, `--aim`, `--fire` (keep shooting), `--wave-now` (first wave at once, close
by and in front of the camera), `--wave=N` (start at wave N), `--nozombies`, `--give=shotgun,machete` (start with items), `--clean` (no HUD); `--view=items` lays out
one of each pickup for a close-up. For example:

```
godot --path . --write-movie shots/f.png --quit-after 60 -- --day --view=char --demo
```

## Your own models (Meshy or any GLB)

Put models in `assets/meshy/` and Godot imports them the next time the editor opens (or
`godot --headless --path . --import`). See [assets/meshy/README.md](assets/meshy/README.md).

- **Enemy:** name it `assets/meshy/enemy.glb` and every zombie uses it instead of the Blender one. It is
  scaled to 1.8 m. Clips are found by name (idle, walk, run, attack, hit, death; Meshy's rigged
  exports use names like these). A missing clip is skipped, and a missing run uses walk.
- **Prop or building:** add a section for it to `assets/meshy/props.cfg` (copy `props.cfg.example`)
  with the zone it goes in. It is placed on the ground, scaled to the height you give, gets a box
  collider, and is part of the zombies' navigation mesh.
