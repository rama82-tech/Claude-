# Claude-
## Assets and credits

Everything is original or CC0; there are no Rockstar names, maps or assets.

- **Poly Haven (CC0, https://polyhaven.com)** supplies the PBR ground and wall textures (`asphalt_02`, `concrete_pavement`, `brick_wall_005`, `concrete_wall_004`, `bitumen`, `grass_ground`, `coast_sand_01`) and the street props and harbour ships (`street_lamp_01`, `fire_hydrant`, `metal_trash_can`, `utility_box_01`, `painted_wooden_bench`, `ship_pinnace`, `dutch_ship_medium`). Poly Haven has no drivable cars or people, so those are authored here.
- **Blender 5.3** (headless `bpy`) authors the character (rigged, six clips), the three cars, the park tree and imports/decimates the Poly Haven props: `blender/*.py`, run with `npm run blender`.
- **meshoptimizer** compresses every GLB (`npm run models`); **ozz-animation** (built to WebAssembly) samples and blends the character clips at runtime; **Jolt Physics**, **Recast Navigation** (WASM), **FastNoiseLite** as described in the design doc.

Rebuilding assets: `npm run fetch:polyhaven`, `npm run textures`, `BPY_PYTHON=.venv-bpy/bin/python npm run blender`, `GLTF2OZZ=/path/to/gltf2ozz npm run models`. Committed outputs mean a plain `npm install && npm run dev` needs none of these.
