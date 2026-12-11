# Sector 09 (three.js): build

The playable page is `index.html` + `game.min.js` + `assets/`, about 3.6 MB in all, with no network
requests. Serve the folder over HTTP (for example `python3 -m http.server`) and open `index.html`.

- `main.js` is the source. `game.min.js` is `main.js` bundled with three.js r187 by esbuild.
  After editing `main.js`, rebuild:

      cd tools && npm install && npm run build

- The models and textures are the three.js example assets, slimmed for size:
  - `Soldier.glb`: only Idle / Walk / Run kept, unused texture-coordinate sets removed, mesh quantized,
    textures 512 px JPEG (`node slim-model.mjs Soldier.glb out.glb Idle,Walk,Run 512`).
  - `Xbot.glb`: only idle / walk / run kept, mesh quantized (`node slim-model.mjs Xbot.glb out.glb idle,walk,run 0`).
  - Textures: grass 1024 px, brick 512 px, hardwood 1024×512 (`node slim-textures.mjs <src> <out>`).
  Quantized meshes use KHR_mesh_quantization, which three.js's GLTFLoader reads without a decoder.
