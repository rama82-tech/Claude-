import { describe, it, expect } from 'vitest';
import { chunkKey, chunksAround } from '../src/world/chunks.js';
import { buildTerrainChunk } from '../src/world/terrainMesh.js';
import { roadQuads } from '../src/world/roadMesh.js';
import { generateCity } from '../src/world/cityGen.js';

describe('chunk keys', () => {
  it('maps positions to chunk keys', () => {
    expect(chunkKey(0, 0, 128)).toBe('0,0');
    expect(chunkKey(-1, -1, 128)).toBe('-1,-1');
    expect(chunkKey(127.9, 128, 128)).toBe('0,1');
  });
  it('lists the 3x3 neighbourhood for radius 1', () => {
    const keys = chunksAround(0, 0, 1, 128);
    expect(keys).toHaveLength(9);
    expect(new Set(keys).size).toBe(9);
    expect(keys).toContain('-1,-1');
    expect(keys).toContain('1,1');
  });
});

describe('terrain chunk', () => {
  const layout = generateCity(3, { size: 600 });
  it('has a 33x33 grid that follows heightAt and stays inside the chunk', () => {
    const mesh = buildTerrainChunk(layout, 1, -1, 128);
    const pos = mesh.geometry.getAttribute('position');
    expect(pos.count).toBe(33 * 33);
    expect(mesh.geometry.getAttribute('color')).toBeDefined();
    for (let i = 0; i < pos.count; i += 7) {
      const x = pos.getX(i), z = pos.getZ(i);
      expect(x).toBeGreaterThanOrEqual(128 - 1e-6); expect(x).toBeLessThanOrEqual(256 + 1e-6);
      expect(z).toBeGreaterThanOrEqual(-128 - 1e-6); expect(z).toBeLessThanOrEqual(0 + 1e-6);
      expect(pos.getY(i)).toBeCloseTo(layout.heightAt(x, z), 5);
    }
  });
});

describe('road quads', () => {
  const layout = generateCity(3, { size: 600 });
  it('stay inside their chunk and exist where a road node is', () => {
    const node = layout.roadNodes[Math.floor(layout.roadNodes.length / 2)];
    const cx = Math.floor(node.x / 128), cz = Math.floor(node.z / 128);
    const q = roadQuads(layout, cx, cz, 128);
    expect(q.asphalt.length).toBeGreaterThan(0);
    expect(q.sidewalk.length).toBeGreaterThan(0);
    for (const list of Object.values(q)) for (const r of list) {
      expect(r.x0).toBeGreaterThanOrEqual(cx * 128 - 1e-6); expect(r.x1).toBeLessThanOrEqual((cx + 1) * 128 + 1e-6);
      expect(r.z0).toBeGreaterThanOrEqual(cz * 128 - 1e-6); expect(r.z1).toBeLessThanOrEqual((cz + 1) * 128 + 1e-6);
      expect(r.x1).toBeGreaterThan(r.x0); expect(r.z1).toBeGreaterThan(r.z0);
    }
  });
  it('draw park blocks as grass', () => {
    const l = generateCity(1337);
    const park = l.blocks.find((b) => b.district === 'park');
    expect(park).toBeDefined();
    const q = roadQuads(l, Math.floor(park.x / 128), Math.floor(park.z / 128), 128);
    expect(q.grass.length).toBeGreaterThan(0);
  });
});
