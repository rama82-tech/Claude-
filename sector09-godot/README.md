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
- **Four kinds of infected** (`scripts/zombie.gd`, KINDS table):

  | Kind | Behaviour | HP | Drop | Counter |
  |---|---|---|---|---|
  | Walker | slow, comes in swarms, goes for the nearest barricade or the survivor | 100 | $10 | pistol headshots, wooden barricades |
  | Runner | fast, weaves, rushes any gate with no barricade | 55 | $20 | shove (Space) + shotgun, spike traps |
  | Breacher | huge, slow, barely flinches, does 3x damage to barricades | 520 | $50 | focus fire before it reaches the wall |
  | Spitter | stops outside sentry range and lobs acid over the wall | 70 | $35 | run out of the gate and flank it |

  Each wave also has 6 % more health than the last. Acid leaves a puddle that burns you and eats barricades.
- **Waves 1-10** (`scripts/wave_director.gd`, gates 0 N / 1 E / 2 S / 3 W). Zombies spawn on the roads
  44 m out, at least 25 m from the survivor; 25 s of intermission between waves.

  | Wave | What comes |
  |---|---|
  | 1-2 Warm-up | walkers only, from 1-2 gates; about $240 to buy the first barricades and beans |
  | 3-4 Flanking | runners join and attack from all four gates; hunger starts to drain |
  | 5 The Siege | the first breacher with a walker swarm |
  | 6-8 The Blackout | streetlights die one by one, spitters appear in the dark: use the flashlight (F) to see the acid coming |
  | 9 | lights back on, two breachers |
  | 10 Blood Moon | red sky, double spawn rate, three breachers, double cash on every kill |

  Clear wave 10 for the victory screen, then keep fighting through endless, tougher waves. The navigation
  mesh is baked at start-up with Recast, Godot's built-in navmesh baker, from the Terrain3D surface plus
  every prop collider.
- **Economy.** Dead zombies drop cash bills (`scripts/cash_bill.gd`) that blink at 7 s and vanish at 10 s.
  Kills without taking damage build a streak: +5 % per kill up to **1.5x**. A kill made outside the HQ walls
  pays **2x** (the Danger Bonus, e.g. flanking a spitter), and a Blood Moon doubles everything again.
  Hunger drains from wave 3 (Q eats; at 0 you starve). Between waves a 25 s countdown runs and the supply
  terminal (E) opens the shop: beans $15, rations $35, pistol ammo $20, shells $30, shotgun $150,
  machete $60, and per gate a wooden barricade $40 (repair $3-30), a spike trap $60 and a sentry turret $220
  (`scripts/shop_ui.gd`, `scripts/shelter.gd`). The shop locks again when the next wave starts. The four
  concrete HQ walls are fixed; the gates are the weak points. Barricades block zombies but not the survivor.
- **Tycoon mode (default; Settings > "Tycoon mode", or `-- --classic` for the terminal shop).** The supply
  terminal goes offline and the HQ floor grows glowing **Drop-Pads**: stand on one with enough cash for
  0.35 s and it builds. Order: Scrap Press $50 (+$5 / 3 s) -> Field Kitchen $100 (a can of food every 15 s)
  -> four Gate pads $75 (self-repairing barricades, +5 HP/s between waves) -> Ammo & Turret Foundry $220
  (sentries at every gate, free ammo in the HQ) -> Zombie Bio-Processor $400 (kills within 34 m of the HQ pay
  +$15 straight into your wallet, no bill). Then four district claims outside the walls: Convenience Store
  $500 (greenhouse: no hunger, +20 % speed), Industrial Yard $750 (refinery: the press pays $50, plus Tesla
  coils at the gates), Overgrown Park $1,000 (solar: no Blackout, sentries fire 1.6x faster) and Highway
  Blockade $1,500 (helipad). The Helicopter pad is $5,000: escape, or take **Endless Prestige** (2x income).
  Breachers hunt machines; a wrecked one pays nothing until its $25 repair pad is used (a lost gate shows a $25
  rebuild pad). The panel on the left shows passive $/s and the manual-vs-auto income split.
  Logic: `scripts/tycoon.gd`, `tycoon_pad.gd`, `tycoon_machine.gd`; numbers mirror `prototypes/zombie-tycoon`.
  Demo flags: `--build=press,kitchen,gate0,...` buys pads for screenshots. `tests/tycoon_test.gd` covers it.
- **Weapons and food:** pickups float over a glowing ring; walk over one to take it. The shotgun lies
  in the yard: 8 pellets a shot, 6 shells a load, and shell boxes top it up. The machete is in the
  store: a melee swing for 60 damage. Cans of beans heal 15 (+35 food) and ration packs heal 30 (+70 food); food stays on
  the ground while you are full. A little more food, and shells once you have the shotgun, appear
  after each wave, and the shop sells the rest. Switch weapons with 1 / 2 / 3 or the mouse wheel. Models come from
  `assets/scenario/*.glb` when present (see [its README](assets/scenario/README.md) for the
  Scenario prompts); until then the stand-ins are built in `scripts/items.gd`.
- **Terrain and trees:** the ground uses six Poly Haven PBR textures (grass, dirt, asphalt, concrete, rock, pavers)
  packed for Terrain3D, and the hills carry 1500 Poly Haven firs placed with the Terrain3D instancer, which swaps
  three levels of detail by distance (`scripts/ph_trees.gd`). Park trees are Poly Haven island trees.
- **Materials:** Poly Haven PBR textures (`assets/polyhaven/textures`, CC0) on the guns (gunmetal,
  walnut stock, leather grip), the machete, the food (rusty tin, worn paper labels, olive PVC
  ration pouch) and the HQ shelter (precast concrete walls, brushed concrete caps, burlap
  sandbags, rusty painted supply terminal). `scripts/ph_materials.gd` maps them triplanar, so they
  tile at real-world size on the code-built meshes.
- **Combat:** a hitscan pistol from the centre of the screen. It does 34 damage, and a headshot does
  triple. A magazine holds 12 rounds, with 60 in reserve; the shop sells more.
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
R reload · Q eat · E use / shop · F flashlight · T day/night · Esc pause.

`tests/tycoon_test.gd` checks the tycoon pads, machines, repairs and helipad. The older tests run in classic (shop) mode.
`tests/pickups_test.gd` checks food, the shotgun, the machete, shells, switching and the terminal shop.
`tests/economy_test.gd` checks the four kinds, the wave plan, cash drops and decay, the multipliers, hunger, the
shop, barricade chewing, acid, the Blackout and the Blood Moon.
`tests/combat_test.gd` is a headless check of the fight. It checks that zombies spawn and close in, a
shot kills one, reload works, they hurt the survivor, and the game-over screen appears. Run it with
`godot --headless --path . --script res://tests/combat_test.gd`; it exits with 1 on a failure.

`tests/menu_screenshots.gd` clicks through every menu and saves screenshots to `shots/`
(run windowed: `godot --path . --script res://tests/menu_screenshots.gd`).

Arguments after `--` skip the menu and are for screenshots: `--day`, `--view=overview|hq|store|yard|park|hwy|char|gate|zoo`,
`--demo` (walk forward), `--run`, `--aim`, `--fire` (keep shooting), `--wave-now` (first wave at once, close
by and in front of the camera), `--wave=N` (start at wave N), `--nozombies`, `--give=shotgun,machete` (start with items), `--cash=N`, `--clean` (no HUD); `--view=items` lays out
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
