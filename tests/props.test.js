import { describe, it, expect } from 'vitest';
import { generateCity } from '../src/world/cityGen.js';
import { planProps, PROP_TYPES, harbourShips } from '../src/world/props.js';
import { roadQuads } from '../src/world/roadMesh.js';

const layout = generateCity(7, { size: 800 });
const CS = 128;
const chunks = [];
for (let cx = -3; cx <= 2; cx++) for (let cz = -3; cz <= 3; cz++) chunks.push([cx, cz]);
const all = chunks.flatMap(([cx, cz]) => planProps(layout, cx, cz, CS).map((p) => ({ ...p, cx, cz })));

describe('planProps', () => {
  it('is deterministic for a chunk', () => {
    expect(planProps(layout, 0, 0, CS)).toEqual(planProps(layout, 0, 0, CS));
  });
  it('only emits known prop types, inside the chunk, at finite positions', () => {
    expect(all.length).toBeGreaterThan(50);
    for (const p of all) {
      expect(PROP_TYPES).toContain(p.type);
      expect(Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.yaw) && p.scale > 0).toBe(true);
      expect(Math.floor(p.x / CS)).toBe(p.cx);
      expect(Math.floor(p.z / CS)).toBe(p.cz);
    }
  });
  it('never places a street prop inside a building or on the carriageway', () => {
    const street = all.filter((p) => !['park_tree', 'ship_pinnace', 'dutch_ship_medium'].includes(p.type));
    expect(street.length).toBeGreaterThan(30);
    for (const p of street) {
      for (const b of layout.buildings) {
        const inside = Math.abs(p.x - b.x) < b.w / 2 + 0.3 && Math.abs(p.z - b.z) < b.d / 2 + 0.3;
        expect(inside, `${p.type} at ${p.x.toFixed(1)},${p.z.toFixed(1)} in building ${b.id}`).toBe(false);
      }
      const q = roadQuads(layout, p.cx, p.cz, CS);
      for (const r of q.road) expect(p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1, `${p.type} on road`).toBe(false);
    }
  });
  it('places street lamps at least 15 m apart', () => {
    const lamps = all.filter((p) => p.type === 'street_lamp_01');
    expect(lamps.length).toBeGreaterThan(10);
    for (let i = 0; i < lamps.length; i++) for (let j = i + 1; j < lamps.length; j++) {
      expect(Math.hypot(lamps[i].x - lamps[j].x, lamps[i].z - lamps[j].z)).toBeGreaterThan(15);
    }
  });
  it('plants trees in parks', () => {
    expect(all.some((p) => p.type === 'park_tree')).toBe(true);
  });
});

describe('harbourShips', () => {
  it('floats ships on open water beyond the shoreline', () => {
    const ships = harbourShips(layout);
    expect(ships.length).toBeGreaterThanOrEqual(2);
    for (const s of ships) expect(layout.heightAt(s.x, s.z)).toBeLessThan(layout.waterLevel - 1);
  });
  it('emits each ship once, in the chunk that contains it', () => {
    const ships = harbourShips(layout);
    const n = ships.filter((s) => planProps(layout, Math.floor(s.x / CS), Math.floor(s.z / CS), CS).some((p) => p.type === s.type && Math.abs(p.x - s.x) < 1e-6)).length;
    expect(n).toBe(ships.length);
  });
});
