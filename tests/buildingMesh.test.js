import { describe, it, expect } from 'vitest';
import { bucketBuildings, buildBuildingChunk } from '../src/world/buildingMesh.js';
import { sunState } from '../src/engine/sky.js';
import { generateCity } from '../src/world/cityGen.js';

describe('bucketBuildings', () => {
  it('puts a building at (130,5) in chunk "1,0"', () => {
    const m = bucketBuildings([{ id: 0, x: 130, z: 5 }], 128);
    expect(m.get('1,0')).toHaveLength(1);
  });
  it('places every building in exactly one bucket', () => {
    const l = generateCity(2, { size: 600 });
    const m = bucketBuildings(l.buildings, 128);
    let n = 0; for (const list of m.values()) n += list.length;
    expect(n).toBe(l.buildings.length);
  });
});

describe('buildBuildingChunk', () => {
  it('gives every building walls and a roof; larger buildings add a parapet and rooftop plant', () => {
    const l = generateCity(2, { size: 600 });
    const key = [...bucketBuildings(l.buildings, 128).keys()][0];
    const [cx, cz] = key.split(',').map(Number);
    const list = bucketBuildings(l.buildings, 128).get(key);
    const group = buildBuildingChunk(l, cx, cz, 128);
    let verts = 0;
    group.traverse((o) => { if (o.geometry) verts += o.geometry.getAttribute('position').count; });
    const houses = list.filter((b) => b.style === 'house').length;
    const others = list.length - houses;
    expect(verts).toBeGreaterThanOrEqual(houses * 20 + others * (20 + 4 * 16 + 20));
    group.traverse((o) => { if (o.geometry) expect(o.geometry.getAttribute('color').count).toBe(o.geometry.getAttribute('position').count); });
  });
  it('returns an empty group for a chunk with no buildings', () => {
    const l = generateCity(2, { size: 600 });
    expect(buildBuildingChunk(l, 40, 40, 128).children).toHaveLength(0);
  });
});

describe('sunState', () => {
  it('is overhead at noon, on the horizon at 6 and 18, below at midnight', () => {
    expect(sunState(12).elevation).toBeCloseTo(Math.PI / 2, 5);
    expect(sunState(6).elevation).toBeCloseTo(0, 5);
    expect(sunState(18).elevation).toBeCloseTo(0, 5);
    expect(sunState(0).elevation).toBeLessThan(0);
    expect(sunState(12).intensity).toBeGreaterThan(sunState(0).intensity);
    expect(sunState(0).intensity).toBe(0);
  });
});
