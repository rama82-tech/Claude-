# Poly Haven models

All models in this folder come from [Poly Haven](https://polyhaven.com/models) and are
released under **CC0** (public domain): no attribution required, credited here anyway.

Downloaded through the Poly Haven API (glTF, 1k textures), textures reduced to 512 px and
each model packed into one GLB with gltfpack (`-noq -kn`; `island_tree_01` also simplified
with `-si 0.06 -sa`).

| File | Poly Haven asset | Used for |
|---|---|---|
| Barrel_01.glb | [Barrel 01](https://polyhaven.com/a/Barrel_01) | explosive barrels |
| barrel_03.glb | [Barrel 03](https://polyhaven.com/a/barrel_03) | rusty drums next to them |
| barrel_stove.glb | [Barrel Stove](https://polyhaven.com/a/barrel_stove) | HQ fire drum |
| concrete_road_barrier.glb | [Concrete Road Barrier](https://polyhaven.com/a/concrete_road_barrier) | highway blockade |
| concrete_road_barrier_02.glb | [Concrete Road Barrier 02](https://polyhaven.com/a/concrete_road_barrier_02) | spare variant |
| street_lamp_01.glb | [Street Lamp 01](https://polyhaven.com/a/street_lamp_01) | streetlights |
| covered_car.glb | [Covered Car](https://polyhaven.com/a/covered_car) | highway wrecks |
| wooden_crate_01.glb | [Wooden Crate 01](https://polyhaven.com/a/wooden_crate_01) | HQ supplies |
| wooden_military_crate.glb | [Wooden Military Crate](https://polyhaven.com/a/wooden_military_crate) | HQ and yard |
| old_military_crate.glb | [Old Military Crate](https://polyhaven.com/a/old_military_crate) | HQ and yard |
| portable_generator.glb | [Portable Generator](https://polyhaven.com/a/portable_generator) | HQ and yard |
| propane_tank.glb | [Propane Tank](https://polyhaven.com/a/propane_tank) | HQ and yard |
| metal_jerrycan.glb | [Metal Jerrycan](https://polyhaven.com/a/metal_jerrycan) | HQ and yard |
| security_light.glb | [Security Light](https://polyhaven.com/a/security_light) | HQ wall corners |
| old_tyre.glb | [Old Tyre](https://polyhaven.com/a/old_tyre) | yard stacks, highway debris |
| modular_chainlink_fence.glb | [Modular Chainlink Fence](https://polyhaven.com/a/modular_chainlink_fence) | yard fence |
| cardboard_box_01.glb | [Cardboard Box 01](https://polyhaven.com/a/cardboard_box_01) | store, HQ |
| WetFloorSign_01.glb | [Wet Floor Sign 01](https://polyhaven.com/a/WetFloorSign_01) | store |
| trashbag.glb | [Trashbag](https://polyhaven.com/a/trashbag) | streets, store front |
| metal_trash_can.glb | [Metal Trash Can](https://polyhaven.com/a/metal_trash_can) | streets, store front |
| fire_hydrant.glb | [Fire Hydrant](https://polyhaven.com/a/fire_hydrant) | streets |
| utility_box_01.glb | [Utility Box 01](https://polyhaven.com/a/utility_box_01) | streets |
| island_tree_01.glb | [Island Tree 01](https://polyhaven.com/a/island_tree_01) | park trees |
| dead_tree_trunk.glb | [Dead Tree Trunk](https://polyhaven.com/a/dead_tree_trunk) | park |
| tree_stump_01.glb | [Tree Stump 01](https://polyhaven.com/a/tree_stump_01) | park |
| rock_moss_set_01.glb | [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01) | park, hills |
| boulder_01.glb | [Boulder 01](https://polyhaven.com/a/boulder_01) | hills |

The full-size Poly Haven pines (`pine_tree_01`, `fir_tree_01`) were left out: their geometry is
0.5–1 GB. The hill forest uses `fir_sapling_medium` instead (below).

| File | Poly Haven asset | Used for |
|---|---|---|
| fir_sapling_medium.glb, _lod1, _lod2 | [Fir Sapling Medium](https://polyhaven.com/a/fir_sapling_medium) | the 1500 firs of the hill forest: three variants, each as LOD0-LOD2 (simplified with gltfpack, 512 px textures, needle alpha cut out of the black background) loaded as Terrain3D instancer assets by `scripts/ph_trees.gd` |
| island_tree_02.glb | [Island Tree 02](https://polyhaven.com/a/island_tree_02) | park trees, next to island_tree_01 |

## Textures (`textures/`, CC0)

PBR sets (colour, OpenGL normal, roughness), downloaded at 1k. The shelter textures stay at
1024 px; the item textures are downsized to 512 px. They are applied in `scripts/ph_materials.gd`.

| set | Poly Haven page | used for |
|-----|-----------------|----------|
| metal_plate | [Metal Plate](https://polyhaven.com/a/metal_plate) | gunmetal: pistol, shotgun, flashlight; machete blade (lighter tint) |
| american_walnut_veneer | [American Walnut Veneer](https://polyhaven.com/a/american_walnut_veneer) | shotgun stock and pump |
| fabric_leather_02 | [Fabric Leather 02](https://polyhaven.com/a/fabric_leather_02) | pistol grip, machete handle |
| rough_linen | [Rough Linen](https://polyhaven.com/a/rough_linen) | machete cord wrap (olive tint) |
| rusty_metal_04 | [Rusty Metal 04](https://polyhaven.com/a/rusty_metal_04) | tin can of beans |
| decrepit_wallpaper | [Decrepit Wallpaper](https://polyhaven.com/a/decrepit_wallpaper) | worn paper labels: beans, shell box |
| weathered_pvc_tank | [Weathered PVC Tank](https://polyhaven.com/a/weathered_pvc_tank) | ration pouch (olive tint) |
| concrete_slab_wall | [Concrete Slab Wall](https://polyhaven.com/a/concrete_slab_wall) | HQ shelter T-walls |
| brushed_concrete | [Brushed Concrete](https://polyhaven.com/a/brushed_concrete) | HQ wall caps |
| hessian_230 | [Hessian 230](https://polyhaven.com/a/hessian_230) | HQ sandbags |
| rusty_painted_metal | [Rusty Painted Metal](https://polyhaven.com/a/rusty_painted_metal) | HQ supply terminal |
| old_planks_02 | [Old Planks 02](https://polyhaven.com/a/old_planks_02) | wooden barricades at the HQ gates |

### Terrain textures (`terrain/`)

Downloaded at 1k and channel-packed with numpy/Pillow the way the Terrain3D docs ask
(`*_alb.png` = albedo RGB + displacement in alpha; `*_nrm.png` = OpenGL normal RGB + roughness in
alpha), imported as VRAM compressed with mipmaps and Normal Map disabled. `PH_UV` in
`scripts/sector09.gd` sets how many metres one tile covers.

| slot | Poly Haven page | used for |
|---|---|---|
| grass | [Forrest Ground 01](https://polyhaven.com/a/forrest_ground_01) | open ground, park |
| dirt | [Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry) | yard, highway zone, store lot, bare patches |
| asphalt | [Asphalt 02](https://polyhaven.com/a/asphalt_02) | roads and the highway blockade |
| concrete | [Concrete Floor Worn 001](https://polyhaven.com/a/concrete_floor_worn_001) | HQ floor |
| rock | [Gray Rocks](https://polyhaven.com/a/gray_rocks) | hill slopes |
| tile | [Patterned Concrete Pavers](https://polyhaven.com/a/patterned_concrete_pavers) | store floor |
