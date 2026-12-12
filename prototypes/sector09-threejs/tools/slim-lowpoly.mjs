// Shrinks flat-shaded, vertex-coloured low-poly GLBs (the Polyfork map props) for the web build.
// Usage: node slim-lowpoly.mjs out-dir in1.glb [in2.glb ...]
//
// - NORMAL is dropped: the game draws these with material.flatShading, which derives face
//   normals on the GPU, so the stored per-face normals are redundant.
// - Without normals, the split flat-shading vertices weld back together.
// - Meshes are merged per material (fewer draw calls), quantized, then meshopt-compressed
//   (EXT_meshopt_compression). The game registers three.js's MeshoptDecoder on GLTFLoader.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, weld, prune, quantize, reorder, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import path from 'node:path';

const [outDir, ...inputs] = process.argv.slice(2);
if (!outDir || inputs.length === 0) { console.error('usage: node slim-lowpoly.mjs out-dir in.glb ...'); process.exit(1); }
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

for (const input of inputs) {
  const doc = await io.read(input);
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const n = prim.getAttribute('NORMAL');
      if (n) prim.setAttribute('NORMAL', null);
    }
  }
  await doc.transform(
    dedup(),
    flatten(),
    join({ keepNamed: false }),
    weld(),
    prune(),
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 14, quantizeColor: 8 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const out = path.join(outDir, path.basename(input));
  await io.write(out, doc);
  console.log(path.basename(input));
}
