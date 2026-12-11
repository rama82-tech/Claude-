// Builds the GLB models and, when gltf2ozz is available, the ozz skeleton/animation files.
// Usage: node scripts/models/build-models.mjs   (env GLTF2OZZ=/path/to/gltf2ozz)
import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, dedup } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { buildCharacter } from './character.mjs';
import { buildVehicle } from './vehicles.mjs';

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
mkdirSync('build/models', { recursive: true });
mkdirSync('public/models', { recursive: true });

const compress = async (doc) => { await doc.transform(dedup(), meshopt({ encoder: MeshoptEncoder, level: 'high' })); return doc; };
const size = (b) => `${(b.length / 1024).toFixed(1)} KB`;

// character: uncompressed source with animations (ozz input) + compressed runtime mesh
const src = await io.writeBinary(buildCharacter({ withAnimations: true }));
writeFileSync('build/models/character.src.glb', src);
const rt = await io.writeBinary(await compress(buildCharacter({ withAnimations: false })));
writeFileSync('public/models/character.glb', rt);
console.log(`character: source ${size(src)} -> runtime ${size(rt)}`);

for (const type of ['sedan', 'sports', 'truck']) {
  const raw = await io.writeBinary(buildVehicle(type));
  const bin = await io.writeBinary(await compress(buildVehicle(type)));
  writeFileSync(`public/models/${type}.glb`, bin);
  console.log(`${type}: ${size(raw)} -> ${size(bin)}`);
}

const gltf2ozz = process.env.GLTF2OZZ;
if (gltf2ozz && existsSync(gltf2ozz)) {
  const config = { skeleton: { filename: 'public/models/character.skel.ozz' }, animations: [{ clip: '*', filename: 'public/models/*.anim.ozz', optimize: false }] };
  execFileSync(gltf2ozz, ['--file=build/models/character.src.glb', `--config=${JSON.stringify(config)}`], { stdio: 'inherit' });
  console.log('ozz files:', readdirSync('public/models').filter((f) => f.endsWith('.ozz')).join(', '));
} else {
  console.log('GLTF2OZZ not set: keeping the committed .ozz files');
}
