import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadOzz } from '../src/anim/ozz.js';

const bytes = (name) => new Uint8Array(readFileSync(new URL(`../public/models/${name}`, import.meta.url)));

let skeleton;
const anims = {};
beforeAll(async () => {
  const ozz = await loadOzz();
  skeleton = ozz.loadSkeleton(bytes('character.skel.ozz'));
  for (const n of ['idle', 'walk', 'run', 'aim', 'drive', 'death']) anims[n] = skeleton.loadAnimation(bytes(`${n}.anim.ozz`));
});

// model matrix (column-major) of a named joint, copied out of the shared result buffer
const joint = (mats, name) => {
  const i = skeleton.jointNames.indexOf(name);
  return Array.from(mats.slice(i * 16, i * 16 + 16));
};
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

describe('ozz-animation runtime (WASM)', () => {
  it('loads the skeleton with 7 joints including leftLeg', () => {
    expect(skeleton.jointNames).toHaveLength(7);
    expect(skeleton.jointNames).toContain('leftLeg');
  });
  it('walk lasts about one second', () => {
    expect(anims.walk.duration).toBeGreaterThan(0.95);
    expect(anims.walk.duration).toBeLessThan(1.05);
  });
  it('walk at ratio 0 and 0.25 poses leftLeg differently', () => {
    const inst = skeleton.createInstance();
    const a = joint(inst.evaluate([{ animation: anims.walk, ratio: 0, weight: 1 }]), 'leftLeg');
    const b = joint(inst.evaluate([{ animation: anims.walk, ratio: 0.25, weight: 1 }]), 'leftLeg');
    expect(dist(a, b)).toBeGreaterThan(0.05);
  });
  it('a 50/50 blend of idle and walk lies between the two poses', () => {
    const inst = skeleton.createInstance();
    const idle = joint(inst.evaluate([{ animation: anims.idle, ratio: 0, weight: 1 }]), 'leftLeg');
    const walk = joint(inst.evaluate([{ animation: anims.walk, ratio: 0, weight: 1 }]), 'leftLeg');
    const mix = joint(inst.evaluate([
      { animation: anims.idle, ratio: 0, weight: 0.5 },
      { animation: anims.walk, ratio: 0, weight: 0.5 },
    ]), 'leftLeg');
    const full = dist(idle, walk);
    expect(full).toBeGreaterThan(0.1); // the two poses must actually differ for the blend to mean anything
    expect(dist(idle, mix)).toBeGreaterThan(0.1 * full);
    expect(dist(idle, mix)).toBeLessThan(0.9 * full);
    expect(dist(walk, mix)).toBeLessThan(0.9 * full);
  });
  it('ratio 1.0 equals ratio 0.0 (walk loops)', () => {
    const inst = skeleton.createInstance();
    const a = joint(inst.evaluate([{ animation: anims.walk, ratio: 0, weight: 1 }]), 'leftLeg');
    const b = joint(inst.evaluate([{ animation: anims.walk, ratio: 1, weight: 1 }]), 'leftLeg');
    expect(dist(a, b)).toBeLessThan(0.01);
  });
  it('evaluate with no weighted layers returns the rest pose (finite numbers)', () => {
    const inst = skeleton.createInstance();
    const m = inst.evaluate([]);
    expect(m.length).toBe(7 * 16);
    expect(Array.from(m).every(Number.isFinite)).toBe(true);
  });
});
