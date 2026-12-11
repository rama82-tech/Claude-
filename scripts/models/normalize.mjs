import { quat, vec3 } from 'gl-matrix';

/**
 * Blender's glTF exporter wraps an armature in a node and rotates the root bone to cancel it.
 * This moves the armature's children up to the scene, baking the wrapper's transform into them (and into
 * their animation channels), so the skeleton ends up in plain Y-up space with identity rest rotations.
 */
export function flattenArmature(doc) {
  const scene = doc.getRoot().listScenes()[0];
  const done = new Set(); // exporters share identical accessors between channels: transform each only once
  for (const wrapper of doc.getRoot().listNodes().filter((n) => n.listChildren().some((c) => c.getSkin()) && n.getMesh() === null && n.getName() === 'skeleton')) {
    const wq = wrapper.getRotation(), wt = wrapper.getTranslation();
    for (const child of wrapper.listChildren()) {
      wrapper.removeChild(child);
      scene.addChild(child);
      if (child.getSkin()) { child.setRotation([0, 0, 0, 1]).setTranslation([0, 0, 0]); continue; } // a skinned mesh's own transform is ignored
      const q = quat.multiply(quat.create(), wq, child.getRotation());
      const t = vec3.add(vec3.create(), vec3.transformQuat(vec3.create(), child.getTranslation(), wq), wt);
      child.setRotation(q).setTranslation(t);
      for (const anim of doc.getRoot().listAnimations()) {
        for (const ch of anim.listChannels().filter((c) => c.getTargetNode() === child)) {
          const out = ch.getSampler().getOutput();
          if (done.has(out)) continue;
          done.add(out);
          const arr = out.getArray();
          if (ch.getTargetPath() === 'rotation') {
            for (let i = 0; i < arr.length; i += 4) {
              const r = quat.multiply(quat.create(), wq, arr.subarray(i, i + 4));
              arr.set(r, i);
            }
          } else if (ch.getTargetPath() === 'translation') {
            for (let i = 0; i < arr.length; i += 3) arr.set(vec3.transformQuat(vec3.create(), arr.subarray(i, i + 3), wq), i);
          }
          out.setArray(arr);
        }
      }
    }
    wrapper.dispose();
  }
  return doc;
}
