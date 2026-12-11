import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, quantize, resample, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';

// usage: node slim-model.mjs in.glb out.glb Idle,Walk,Run 512
const [,, input, output, keepCsv, texSize] = process.argv;
const keep = new Set(keepCsv.split(','));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();

// keep only the animations the game plays
for (const a of root.listAnimations()) if (!keep.has(a.getName())) a.dispose();
// drop texture coordinate sets the materials never read (TEXCOORD_1 and up)
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives())
  for (const sem of prim.listSemantics()) if (/^TEXCOORD_[1-9]/.test(sem)) prim.setAttribute(sem, null);

const steps = [dedup(), resample(), prune(), quantize()];
if (+texSize > 0) steps.push(textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [+texSize, +texSize], quality: 80 }));
await doc.transform(...steps);
await io.write(output, doc);
