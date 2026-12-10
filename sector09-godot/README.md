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

## Run

Open the folder in Godot 4.7 (Forward+) and press F5, or `godot --path .`.

The game opens on the title menu (Enter Sector 09, Settings, Controls, Credits, Quit). A loading
screen shows progress while the terrain is generated. In game, Esc opens the pause menu
(Resume, Settings, Controls, Main menu, Quit). Settings are saved to `user://settings.cfg`:
start at night or day, mouse sensitivity, field of view, grass, shadows, fullscreen and v-sync.

WASD move · Shift sprint · right mouse aim · Space shove · R reload · F flashlight · T day/night · Esc pause.

`tests/menu_screenshots.gd` clicks through every menu and saves screenshots to `shots/`
(run windowed: `godot --path . --script res://tests/menu_screenshots.gd`).

Arguments after `--` skip the menu and are for screenshots: `--day`, `--view=overview|hq|store|yard|park|hwy|char`,
`--demo` (walk forward), `--run`, `--aim`. For example:

```
godot --path . --write-movie shots/f.png --quit-after 60 -- --day --view=char --demo
```
