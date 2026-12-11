// Turns the Blender-authored GLBs in build/blender into runtime assets:
//   character  -> build/models/character.src.glb (clips kept, input for gltf2ozz) + public/models/character.glb (meshopt)
//   vehicles   -> public/models/<type>.glb (meshopt)
//   props, scenes -> public/models/{props,scenes}/*.glb (meshopt)
// and, when env GLTF2OZZ points at the ozz-animation gltf2ozz tool, public/models/*.ozz.
// Usage: node scripts/models/build-models.mjs
import { mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, dedup, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { flattenArmature } from './normalize.mjs';

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
for (const d of ['build/models', 'public/models', 'public/models/props', 'public/models/scenes']) mkdirSync(d, { recursive: true });

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const read = (p) => io.read(p);
const compress = async (doc) => { await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' })); return doc; };

// character: uncompressed source with animations (ozz input) + compressed runtime mesh without them
const character = flattenArmature(await read('build/blender/character.glb'));
const src = await io.writeBinary(character);
writeFileSync('build/models/character.src.glb', src);
for (const a of character.getRoot().listAnimations()) a.dispose();
const rt = await io.writeBinary(await compress(character));
writeFileSync('public/models/character.glb', rt);
console.log(`character: source ${kb(src.length)} -> runtime ${kb(rt.length)}`);

for (const [dir, out] of [['build/blender', 'public/models'], ['build/blender/props', 'public/models/props'], ['build/blender/scenes', 'public/models/scenes']]) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.glb') && !(dir === 'build/blender' && n === 'character.glb'))) {
    const before = statSync(`${dir}/${f}`).size;
    const doc = await compress(await read(`${dir}/${f}`));
    const bin = await io.writeBinary(doc);
    writeFileSync(`${out}/${f}`, bin);
    console.log(`${out}/${f}: ${kb(before)} -> ${kb(bin.length)}`);
  }
}

const gltf2ozz = process.env.GLTF2OZZ;
if (gltf2ozz && existsSync(gltf2ozz)) {
  const config = { skeleton: { filename: 'public/models/character.skel.ozz' }, animations: [{ clip: '*', filename: 'public/models/*.anim.ozz', optimize: false }] };
  execFileSync(gltf2ozz, ['--file=build/models/character.src.glb', `--config=${JSON.stringify(config)}`], { stdio: 'inherit' });
  console.log('ozz files:', readdirSync('public/models').filter((f) => f.endsWith('.ozz')).join(', '));
} else {
  console.log('GLTF2OZZ not set: keeping the committed .ozz files');
}
