import { describe, it, expect, beforeAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import { loadCharacterFactory } from '../src/entities/characterModel.js';
import { loadVehicleModels } from '../src/entities/vehicleModels.js';

const io = { bytes: async (name) => new Uint8Array(await readFile(new URL(`../public/models/${name}`, import.meta.url))) };
let make;
beforeAll(async () => { make = await loadCharacterFactory(io); });

const colors = { shirt: 0xff0000, pants: 0x0000ff, skin: 0xe0b090 };

describe('ozz-driven character', () => {
  it('walking swings the legs; idle leaves them still', () => {
    const c = make(colors);
    c.play('walk');
    const seen = [];
    for (let i = 0; i < 20; i++) { c.update(0.05); seen.push(c.jointAngle('leftLeg')); }
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.5);
    const d = make(colors);
    for (let i = 0; i < 20; i++) d.update(0.05);
    expect(Math.abs(d.jointAngle('leftLeg'))).toBeLessThan(0.05);
  });
  it('cross-fades: right after play(run) the pose is between walk and run', () => {
    const c = make(colors);
    c.play('walk'); for (let i = 0; i < 10; i++) c.update(0.05);
    const before = c.jointAngle('rightArm');
    c.play('aim'); c.update(0.05);
    const mid = c.jointAngle('rightArm');
    for (let i = 0; i < 10; i++) c.update(0.05);
    const after = c.jointAngle('rightArm');
    expect(Math.abs(after - (-1.5))).toBeLessThan(0.05);
    expect(Math.abs(mid - after)).toBeGreaterThan(0.02);
    expect(Math.abs(mid - before)).toBeGreaterThan(0.0);
  });
  it('applies per-instance colours without touching other instances', () => {
    const a = make(colors), b = make({ ...colors, shirt: 0x00ff00 });
    const shirt = (c) => { let col; c.root.traverse((o) => { if (o.isMesh) [].concat(o.material).forEach((m) => { if (m.name === 'shirt') col = m.color.getHex(); }); }); return col; };
    expect(shirt(a)).toBe(0xff0000);
    expect(shirt(b)).toBe(0x00ff00);
  });
  it('throws for an unknown clip', () => {
    expect(() => make(colors).play('moonwalk')).toThrow(/moonwalk/);
  });
  it('death clamps at its last pose', () => {
    const c = make(colors);
    c.play('death'); for (let i = 0; i < 40; i++) c.update(0.05);
    const a = c.jointAngle('root');
    for (let i = 0; i < 20; i++) c.update(0.05);
    expect(Math.abs(a + Math.PI / 2)).toBeLessThan(0.05);
    expect(c.jointAngle('root')).toBeCloseTo(a, 3);
  });
});

describe('vehicle GLBs', () => {
  it('load with four wheel pivots and spin nodes each', async () => {
    const models = await loadVehicleModels(io);
    for (const t of ['sedan', 'sports', 'truck']) {
      for (let i = 0; i < 4; i++) {
        expect(models[t].getObjectByName(`wheel${i}`), `${t} wheel${i}`).toBeTruthy();
        expect(models[t].getObjectByName(`wheel${i}spin`), `${t} wheel${i}spin`).toBeTruthy();
      }
    }
  });
});
