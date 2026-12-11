import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadOzz } from '../anim/ozz.js';
import { browserIO, parseGlb } from './assets.js';

const CLIPS = ['idle', 'walk', 'run', 'aim', 'drive', 'death'];
const FADE = 0.15;
const ONCE = new Set(['death']);

/**
 * Loads character.glb (meshopt-compressed skinned mesh) plus the ozz skeleton and clips, and returns
 * make({shirt, pants, skin}) which builds an independent character whose pose is sampled and blended
 * by the ozz-animation runtime.
 */
export async function loadCharacterFactory(io = browserIO) {
  const [ozz, glb, skelBytes, ...clipBytes] = await Promise.all([
    loadOzz(), io.bytes('character.glb').then(parseGlb), io.bytes('character.skel.ozz'),
    ...CLIPS.map((c) => io.bytes(`${c}.anim.ozz`)),
  ]);
  const skeleton = ozz.loadSkeleton(skelBytes);
  const animations = Object.fromEntries(CLIPS.map((c, i) => [c, skeleton.loadAnimation(clipBytes[i])]));

  return function make(colors) {
    const root = cloneSkinned(glb.scene);
    root.name = 'characterRoot';
    const bones = {};
    root.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isMesh) {
        o.castShadow = true;
        o.frustumCulled = false; // bones move outside the bind-pose bounds
        o.material = [].concat(o.material).map((m) => {
          const c = m.clone();
          if (colors?.[m.name] !== undefined) c.color.set(colors[m.name]);
          return c;
        });
        if (o.material.length === 1) o.material = o.material[0];
      }
    });
    const names = skeleton.jointNames;
    const instance = skeleton.createInstance();
    const parentIndex = names.map((n) => names.indexOf(bones[n]?.parent?.isBone ? bones[n].parent.name : ''));

    // per-clip playback state: weight cross-fades toward the target, time loops (or clamps for one-shots)
    const state = Object.fromEntries(CLIPS.map((c) => [c, { t: 0, w: 0 }]));
    let target = 'idle';
    state.idle.w = 1;
    let models = new Float32Array(names.length * 16);

    const m = new THREE.Matrix4(), p = new THREE.Matrix4(), local = new THREE.Matrix4();
    const apply = () => {
      const layers = [];
      for (const c of CLIPS) if (state[c].w > 1e-4) layers.push({ animation: animations[c], ratio: state[c].t, weight: state[c].w });
      models = instance.evaluate(layers);
      names.forEach((name, i) => {
        const bone = bones[name];
        if (!bone) return;
        m.fromArray(models, i * 16);
        if (parentIndex[i] >= 0) { p.fromArray(models, parentIndex[i] * 16); local.copy(p).invert().multiply(m); } else local.copy(m);
        local.decompose(bone.position, bone.quaternion, bone.scale);
      });
    };

    const api = {
      root,
      play(name) {
        if (!animations[name]) throw new Error(`Unknown animation: ${name}`);
        if (target === name) return;
        target = name;
        if (ONCE.has(name) || state[name].w === 0) state[name].t = 0;
      },
      update(dt) {
        const step = dt / FADE;
        for (const c of CLIPS) {
          const s = state[c];
          s.w = c === target ? Math.min(1, s.w + step) : Math.max(0, s.w - step);
          if (s.w > 0) {
            const next = s.t + dt / animations[c].duration;
            s.t = ONCE.has(c) ? Math.min(1, next) : next % 1;
          }
        }
        apply();
      },
      /** Rotation of a joint about X in model space, in radians (for tests and debugging). */
      jointAngle(name) {
        const i = names.indexOf(name);
        if (i < 0) throw new Error(`Unknown joint: ${name}`);
        return Math.atan2(models[i * 16 + 6], models[i * 16 + 5]);
      },
    };
    apply();
    return api;
  };
}
