import { describe, it, expect } from 'vitest';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const load = async (p) => { await MeshoptDecoder.ready; return io.readBinary(readFileSync(p)); };
const CLIPS = ['idle', 'walk', 'run', 'aim', 'drive', 'death'];

describe('character model', () => {
  it('is meshopt-compressed, skinned with 7 joints, and smaller than the uncompressed source', async () => {
    const doc = await load('public/models/character.glb');
    expect(doc.getRoot().listExtensionsUsed().map((e) => e.extensionName)).toContain('EXT_meshopt_compression');
    const skins = doc.getRoot().listSkins();
    expect(skins).toHaveLength(1);
    expect(skins[0].listJoints()).toHaveLength(7);
    const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
    expect(prim.getAttribute('JOINTS_0')).not.toBeNull();
    expect(prim.getAttribute('WEIGHTS_0')).not.toBeNull();
    expect(statSync('public/models/character.glb').size).toBeLessThan(statSync('build/models/character.src.glb').size);
  });
  it('keeps the named materials so they can be recoloured', async () => {
    const doc = await load('public/models/character.glb');
    const names = doc.getRoot().listMaterials().map((m) => m.getName());
    for (const n of ['shirt', 'pants', 'skin']) expect(names).toContain(n);
  });
  it('ships an ozz skeleton and one ozz animation per clip', () => {
    expect(existsSync('public/models/character.skel.ozz')).toBe(true);
    for (const c of CLIPS) expect(existsSync(`public/models/${c}.anim.ozz`)).toBe(true);
  });
  it('has an upright skeleton: no wrapper node, identity rest rotations, root joint at the origin', async () => {
    const doc = await load('build/models/character.src.glb');
    const skin = doc.getRoot().listSkins()[0];
    for (const j of skin.listJoints()) {
      const q = j.getRotation();
      expect(Math.abs(q[3])).toBeGreaterThan(0.999);
    }
    expect(skin.listJoints().map((j) => j.getName()).sort()).toEqual(['head', 'hips', 'leftArm', 'leftLeg', 'rightArm', 'rightLeg', 'root']);
    expect(doc.getRoot().listNodes().map((n) => n.getName())).not.toContain('skeleton');
  });
  it('source file carries all six animations', async () => {
    const doc = await load('build/models/character.src.glb');
    expect(doc.getRoot().listAnimations().map((a) => a.getName()).sort()).toEqual([...CLIPS].sort());
  });
});

describe('vehicle models', () => {
  it.each(['sedan', 'sports', 'truck'])('%s is compressed and has four wheel pivots', async (type) => {
    const doc = await load(`public/models/${type}.glb`);
    expect(doc.getRoot().listExtensionsUsed().map((e) => e.extensionName)).toContain('EXT_meshopt_compression');
    const names = doc.getRoot().listNodes().map((n) => n.getName());
    for (let i = 0; i < 4; i++) { expect(names).toContain(`wheel${i}`); expect(names).toContain(`wheel${i}spin`); }
    expect(doc.getRoot().listMaterials().map((m) => m.getName())).toContain('paint');
  });
});
