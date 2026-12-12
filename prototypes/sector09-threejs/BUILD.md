# Sector 09 (three.js): build

The playable page is `index.html` + `game.min.js` + `assets/`, about 3.8 MB in all, with no network
requests. Serve the folder over HTTP (for example `python3 -m http.server`) and open `index.html`.

- `main.js` is the source. `game.min.js` is `main.js` bundled with three.js r187 by esbuild.
  After editing `main.js`, rebuild:

      cd tools && npm install && npm run build

- The map props (`assets/map/`, 30 files, 283 KB) are free Polyfork models (https://polyfork.dev, CC BY 4.0),
  downloaded as GLB from `https://polyfork.dev/cdn/<id>.glb` and shrunk from 4.3 MB with

      node slim-lowpoly.mjs ../assets/map downloads/*.glb

  which drops normals (the game sets `flatShading`), welds, merges meshes per material, quantizes and
  meshopt-compresses them. The bundle includes three.js's MeshoptDecoder, so nothing is fetched at
  runtime. The layout lives in `layoutMap()` in `main.js`; each model is drawn as instanced meshes.
- The survivor and the textures are three.js example assets; the infected is the Godot project's own
  model; the guns are from Poly Haven. All were slimmed for size:
  - `Soldier.glb`: only Idle / Walk / Run kept, unused texture-coordinate sets removed, mesh quantized,
    textures 512 px JPEG (`node slim-model.mjs Soldier.glb out.glb Idle,Walk,Run 512`).
  - `zombie.glb`: copied unchanged from `sector09-godot/assets/zombie/zombie.glb` (1.1 MB, one skin,
    six clips ZIdle, ZWalk, ZRun, ZAttack, ZHit, ZDeath). Quantizing it split the skin, so it is left as is.
  - `pistol.glb` and `rifle.glb`: Poly Haven's Service Pistol and Bolt Action Rifle 7.62 (glTF download),
    meshes simplified to 20 %, textures 256 px WebP, then the display extras removed and the model centred:

        node slim-model.mjs service_pistol.gltf p.glb none 256 0.2 webp
        node strip-nodes.mjs p.glb pistol.glb '_a$|magazine|bullet'   # keeps the wooden-grip pistol
        node slim-model.mjs bolt_action_rifle_7_62.gltf r.glb none 256 0.2 webp
        node strip-nodes.mjs r.glb rifle.glb 'bullet'

    Both commands reproduce the shipped files byte for byte. WebP uses EXT_texture_webp, which GLTFLoader reads natively.
  - Textures: grass 1024 px, brick 512 px, hardwood 1024×512 (`node slim-textures.mjs <src> <out>`).
  Quantized meshes use KHR_mesh_quantization, which three.js's GLTFLoader reads without a decoder.
