import { describe, it, expect } from 'vitest';
import { generateCity } from '../src/world/cityGen.js';
import { buildAdjacency, nearestNode, findRoute } from '../src/world/roadGraph.js';

const small = (seed) => generateCity(seed, { size: 600 });
const strip = (l) => JSON.stringify(l);

function roadRect(l, e) {
  const a = l.roadNodes[e.a], b = l.roadNodes[e.b], hw = e.width / 2;
  return { x0: Math.min(a.x, b.x) - hw, x1: Math.max(a.x, b.x) + hw, z0: Math.min(a.z, b.z) - hw, z1: Math.max(a.z, b.z) + hw };
}
const bRect = (b) => ({ x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 });
const overlap = (p, q) => p.x0 < q.x1 && p.x1 > q.x0 && p.z0 < q.z1 && p.z1 > q.z0;

describe('generateCity', () => {
  it('is deterministic for a seed (data and heightAt)', () => {
    const a = small(11), b = small(11);
    expect(strip(a)).toBe(strip(b));
    for (let i = 0; i < 50; i++) {
      const x = (i * 53.3) % 600 - 300, z = (i * 17.9) % 600 - 300;
      expect(a.heightAt(x, z)).toBe(b.heightAt(x, z));
    }
  });
  it('different seeds give different cities', () => {
    expect(strip(small(1))).not.toBe(strip(small(2)));
  });
  it('keeps every building inside bounds and above water', () => {
    const l = small(3);
    for (const b of l.buildings) {
      const r = bRect(b);
      expect(r.x0).toBeGreaterThanOrEqual(-300); expect(r.x1).toBeLessThanOrEqual(300);
      expect(r.z0).toBeGreaterThanOrEqual(-300); expect(r.z1).toBeLessThanOrEqual(300);
      expect(l.heightAt(b.x, b.z)).toBeGreaterThan(l.waterLevel);
    }
  });
  it('has no building overlapping a road or another building', () => {
    const l = small(4);
    const roads = l.roadEdges.map((e) => roadRect(l, e));
    const rects = l.buildings.map(bRect);
    for (const r of rects) for (const q of roads) expect(overlap(r, q)).toBe(false);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j])).toBe(false);
  });
  it('references existing blocks', () => {
    const l = small(5);
    const ids = new Set(l.blocks.map((b) => b.id));
    for (const b of l.buildings) expect(ids.has(b.block)).toBe(true);
  });
  it('keeps heights in style ranges and towers downtown only', () => {
    const l = small(6);
    const range = { house: [4, 9], apartment: [12, 35], warehouse: [6, 12], tower: [60, 200] };
    const district = new Map(l.blocks.map((b) => [b.id, b.district]));
    for (const b of l.buildings) {
      expect(b.h).toBeGreaterThanOrEqual(range[b.style][0]);
      expect(b.h).toBeLessThanOrEqual(range[b.style][1]);
      if (b.style === 'tower') expect(district.get(b.block)).toBe('downtown');
    }
  });
  it('has a connected road network', () => {
    const l = small(7);
    const adj = buildAdjacency(l);
    const seen = new Set([0]); const q = [0];
    while (q.length) for (const { to } of adj.get(q.shift())) if (!seen.has(to)) { seen.add(to); q.push(to); }
    expect(seen.size).toBe(l.roadNodes.length);
  });
  it('builds a 2000 m city with a sensible building count', () => {
    const l = generateCity(1337);
    expect(l.size).toBe(2000);
    expect(l.buildings.length).toBeGreaterThanOrEqual(2000);
    expect(l.buildings.length).toBeLessThanOrEqual(12000);
  });
});

describe('road graph', () => {
  it('routes along edges between far nodes', () => {
    const l = small(8);
    const a = l.roadNodes[0], b = l.roadNodes[l.roadNodes.length - 1];
    const route = findRoute(l, { x: a.x, y: 0, z: a.z }, { x: b.x, y: 0, z: b.z });
    expect(route.length).toBeGreaterThan(2);
    const edgeKeys = new Set(l.roadEdges.flatMap((e) => [`${e.a}-${e.b}`, `${e.b}-${e.a}`]));
    for (let i = 0; i + 1 < route.length; i++) {
      const p = nearestNode(l, route[i].x, route[i].z), q = nearestNode(l, route[i + 1].x, route[i + 1].z);
      expect(edgeKeys.has(`${p.id}-${q.id}`)).toBe(true);
    }
  });
  it('snaps a destination in the water to the nearest road node', () => {
    const l = small(9);
    const water = { x: 0, y: 0, z: 290 };
    const route = findRoute(l, { x: l.roadNodes[0].x, y: 0, z: l.roadNodes[0].z }, water);
    const last = route[route.length - 1];
    const near = nearestNode(l, water.x, water.z);
    expect(last.x).toBe(near.x); expect(last.z).toBe(near.z);
  });
});
