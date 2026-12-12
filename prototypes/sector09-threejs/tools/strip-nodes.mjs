// Removes display extras from a glTF (spare parts laid out beside the model) and centres it.
// Usage: node strip-nodes.mjs in.glb out.glb "regexOfNodesToDrop"
// The model is moved so its bounding-box centre sits at the origin.
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const [input, output, drop] = process.argv.slice(2);
if (!input || !output || !drop) { console.error('usage: node strip-nodes.mjs in.glb out.glb "regex"'); process.exit(1); }
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const re = new RegExp(drop);
for (const n of doc.getRoot().listNodes()) {
  if (re.test(n.getName()) || (n.getMesh() && re.test(n.getMesh().getName()))) { console.log('drop', n.getName()); n.dispose(); }
}
await doc.transform(prune());
const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
const { min, max } = getBounds(scene);
const c = min.map((v, i) => (v + max[i]) / 2);
for (const n of scene.listChildren()) {
  const t = n.getTranslation();
  n.setTranslation([t[0] - c[0], t[1] - c[1], t[2] - c[2]]);
}
const b = getBounds(scene);
console.log('bounds', b.min.map((v) => v.toFixed(3)), b.max.map((v) => v.toFixed(3)));
await io.write(output, doc);
