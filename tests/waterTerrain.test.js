import { describe, it, expect } from 'vitest';
import { generateCity } from '../src/world/cityGen.js';
import { waterDepthGrid } from '../src/world/water.js';
import { terrainSplat } from '../src/world/terrainMesh.js';

const layout = generateCity(5, { size: 800 });

describe('waterDepthGrid', () => {
  const g = waterDepthGrid(layout, 64, layout.size * 0.75);
  it('is 0 on land and increases out to sea', () => {
    expect(g.data).toHaveLength(64 * 64);
    const at = (x, z) => g.data[Math.round(((z + g.extent) / (2 * g.extent)) * 63) * 64 + Math.round(((x + g.extent) / (2 * g.extent)) * 63)];
    expect(at(0, 0)).toBe(0);
    expect(at(0, layout.size * 0.7)).toBeGreaterThan(at(0, layout.size * 0.42));
    expect(at(0, layout.size * 0.7)).toBeGreaterThan(100);
  });
});

describe('terrainSplat', () => {
  it('returns weights that sum to 1', () => {
    for (const [x, z] of [[0, 0], [100, 300], [0, 380], [-390, -390], [250, -120]]) {
      const y = layout.heightAt(x, z);
      const s = terrainSplat(layout, x, z, y);
      expect(s.grass + s.sand + s.rock + s.ground).toBeCloseTo(1, 5);
      for (const v of Object.values(s)) expect(v).toBeGreaterThanOrEqual(0);
    }
  });
  it('is sand at the waterline, ground on the plateau, rock on high hills', () => {
    expect(terrainSplat(layout, 0, 0, layout.waterLevel + 0.2).sand).toBeGreaterThan(0.9);
    expect(terrainSplat(layout, 0, 0, 2).ground).toBeGreaterThan(0.9);
    expect(terrainSplat(layout, 700, 700, 40).rock).toBeGreaterThan(0.9);
  });
});
