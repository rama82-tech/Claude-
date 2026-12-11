import { Document } from '@gltf-transform/core';
import { box, merge } from './geometry.mjs';

export const JOINTS = ['root', 'hips', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];
const HIPS_Y = 0.92;
// local translation of each joint relative to its parent
const LOCAL = {
  root: [0, 0, 0], hips: [0, HIPS_Y, 0], head: [0, 0.62, 0],
  leftArm: [-0.27, 0.56, 0], rightArm: [0.27, 0.56, 0], leftLeg: [-0.11, 0, 0], rightLeg: [0.11, 0, 0],
};
const PARENT = { hips: 'root', head: 'hips', leftArm: 'hips', rightArm: 'hips', leftLeg: 'hips', rightLeg: 'hips' };

const worldPos = (name) => {
  const t = LOCAL[name].slice();
  for (let p = PARENT[name]; p; p = PARENT[p]) for (let i = 0; i < 3; i++) t[i] += LOCAL[p][i];
  return t;
};
const qx = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];

/** Clips as { node: { rotX?: [angles], pos?: [[x,y,z]...] } } with shared times. */
export function clipDefs() {
  const swing = (amp, phase = 1) => [amp * phase, -amp * phase, amp * phase];
  const cycle = (amp, period) => ({
    duration: period, times: [0, period / 2, period],
    tracks: {
      leftLeg: { rotX: swing(amp, 1) }, rightLeg: { rotX: swing(amp, -1) },
      leftArm: { rotX: swing(amp * 0.8, -1) }, rightArm: { rotX: swing(amp * 0.8, 1) },
    },
  });
  const pose = (rot, hipsY) => ({
    duration: 1, times: [0, 1],
    tracks: { ...Object.fromEntries(Object.entries(rot).map(([k, v]) => [k, { rotX: [v, v] }])), ...(hipsY ? { hips: { pos: [[0, hipsY, 0], [0, hipsY, 0]] } } : {}) },
  });
  return {
    idle: { duration: 2, times: [0, 1, 2], tracks: { hips: { pos: [[0, 0.92, 0], [0, 0.935, 0], [0, 0.92, 0]] }, leftArm: { rotX: swing(0.04, 1) }, rightArm: { rotX: swing(0.04, -1) } } },
    walk: cycle(0.55, 1.0),
    run: cycle(1.0, 0.6),
    aim: pose({ rightArm: -1.5, leftArm: -1.35, leftLeg: 0.1, rightLeg: -0.1 }),
    drive: pose({ leftLeg: -1.4, rightLeg: -1.4, leftArm: -0.9, rightArm: -0.9 }, 0.55),
    death: { duration: 0.7, times: [0, 0.7], tracks: { root: { rotX: [0, -Math.PI / 2] } } },
  };
}

/** A skinned low-poly person (7 joints). withAnimations adds the six clips (used as ozz input). */
export function buildCharacter({ withAnimations }) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('character');
  const mat = (name, rgb) => doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setRoughnessFactor(0.8).setMetallicFactor(0);
  const mats = { shirt: mat('shirt', [0.85, 0.63, 0.1]), pants: mat('pants', [0.16, 0.23, 0.35]), skin: mat('skin', [0.88, 0.69, 0.56]) };

  const nodes = {};
  for (const j of JOINTS) nodes[j] = doc.createNode(j).setTranslation(LOCAL[j]);
  for (const [c, p] of Object.entries(PARENT)) nodes[p].addChild(nodes[c]);
  scene.addChild(nodes.root);

  const part = (center, size, joint) => ({ ...box(...center, ...size), joint: JOINTS.indexOf(joint) });
  const groups = {
    shirt: [part([0, HIPS_Y + 0.3, 0], [0.42, 0.6, 0.22], 'hips'),
      part([-0.27, HIPS_Y + 0.56 - 0.27, 0], [0.1, 0.55, 0.1], 'leftArm'), part([0.27, HIPS_Y + 0.56 - 0.27, 0], [0.1, 0.55, 0.1], 'rightArm')],
    pants: [part([-0.11, HIPS_Y - 0.45, 0], [0.16, 0.9, 0.16], 'leftLeg'), part([0.11, HIPS_Y - 0.45, 0], [0.16, 0.9, 0.16], 'rightLeg')],
    skin: [part([0, HIPS_Y + 0.62 + 0.13, 0], [0.22, 0.26, 0.22], 'head')],
  };

  const mesh = doc.createMesh('person');
  for (const [name, parts] of Object.entries(groups)) {
    const g = merge(parts);
    const n = g.positions.length / 3;
    const joints = new Uint16Array(n * 4); const weights = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { joints[i * 4] = g.joints[i]; weights[i * 4] = 1; }
    const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
    mesh.addPrimitive(doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(g.positions)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(g.normals)))
      .setAttribute('JOINTS_0', acc('VEC4', joints))
      .setAttribute('WEIGHTS_0', acc('VEC4', weights))
      .setIndices(acc('SCALAR', new Uint16Array(g.indices)))
      .setMaterial(mats[name]));
  }

  const ibm = new Float32Array(JOINTS.length * 16);
  JOINTS.forEach((j, i) => {
    const w = worldPos(j);
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -w[0], -w[1], -w[2], 1], i * 16);
  });
  const skin = doc.createSkin('skin').setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buffer));
  for (const j of JOINTS) skin.addJoint(nodes[j]);
  skin.setSkeleton(nodes.root);
  scene.addChild(doc.createNode('person').setMesh(mesh).setSkin(skin));

  if (withAnimations) {
    for (const [name, clip] of Object.entries(clipDefs())) {
      const anim = doc.createAnimation(name);
      const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(clip.times)).setBuffer(buffer);
      for (const [joint, track] of Object.entries(clip.tracks)) {
        const add = (path, type, arr) => {
          const out = doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buffer);
          const sampler = doc.createAnimationSampler().setInput(input).setOutput(out).setInterpolation('LINEAR');
          anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes[joint]).setTargetPath(path).setSampler(sampler));
        };
        if (track.rotX) add('rotation', 'VEC4', track.rotX.flatMap(qx));
        if (track.pos) add('translation', 'VEC3', track.pos.flat());
      }
    }
  }
  return doc;
}
