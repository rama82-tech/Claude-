// usage: node slim-model.mjs in.glb|in.gltf out.glb <animations to keep, comma list or "none"> <texture px, 0 = keep> [simplify ratio, e.g. 0.25] [jpeg|webp]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, quantize, resample, textureCompress, weld, simplify } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [,, input, output, keepCsv, texSize, ratio, fmt = 'jpeg'] = process.argv;
const keep = new Set(keepCsv.split(','));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();

// keep only the animations the game plays
for (const a of root.listAnimations()) if (!keep.has(a.getName())) a.dispose();
// drop texture coordinate sets the materials never read (TEXCOORD_1 and up)
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives())
  for (const sem of prim.listSemantics()) if (/^TEXCOORD_[1-9]/.test(sem)) prim.setAttribute(sem, null);

const steps = [dedup(), resample()];
if (+ratio > 0) {
  await MeshoptSimplifier.ready;
  steps.push(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: +ratio, error: 0.002 }));
}
steps.push(prune(), quantize());
if (+texSize > 0) steps.push(textureCompress({ encoder: sharp, targetFormat: fmt, resize: [+texSize, +texSize], quality: 80 }));
await doc.transform(...steps);
await io.write(output, doc);
