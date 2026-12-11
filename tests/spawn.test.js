import { describe, it, expect } from 'vitest';
import { generateCity } from '../src/world/cityGen.js';
import { mulberry32 } from '../src/world/noise.js';
import { findSafeSpawn, SafePointTracker, RespawnMonitor, insideAnyBuilding } from '../src/entities/spawn.js';

describe('findSafeSpawn', () => {
  it('never lands inside a building (1 m margin) or in water, over 200 seeds', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const l = generateCity(seed, { size: 600 });
      const p = findSafeSpawn(l, mulberry32(seed));
      for (const b of l.buildings) {
        const inside = p.x > b.x - b.w / 2 - 1 && p.x < b.x + b.w / 2 + 1 && p.z > b.z - b.d / 2 - 1 && p.z < b.z + b.d / 2 + 1;
        expect(inside).toBe(false);
      }
      expect(p.y).toBeGreaterThan(l.waterLevel);
    }
  });
});

describe('insideAnyBuilding', () => {
  const l = generateCity(5, { size: 600 });
  it('is true at a building centre below its roof and false above it or on a road', () => {
    const b = l.buildings[0];
    expect(insideAnyBuilding(l, b.x, l.heightAt(b.x, b.z) + 1, b.z)).toBe(true);
    expect(insideAnyBuilding(l, b.x, l.heightAt(b.x, b.z) + b.h + 2, b.z)).toBe(false);
    const n = l.roadNodes[0];
    expect(insideAnyBuilding(l, n.x, 3, n.z)).toBe(false);
  });
});

describe('SafePointTracker', () => {
  it('records only when grounded and returns the latest', () => {
    const t = new SafePointTracker({ waterLevel: 0, initial: { x: 0, y: 2, z: 0 } });
    t.record({ x: 1, y: 2, z: 1 }, false);
    expect(t.last().x).toBe(0);
    t.record({ x: 5, y: 2, z: 5 }, true);
    expect(t.last().x).toBe(5);
    t.record({ x: 9, y: 2, z: 9 }, true);
    expect(t.last().x).toBe(9);
  });
  it('ignores points at or below the water level and waits for the interval', () => {
    const t = new SafePointTracker({ waterLevel: 0, interval: 2, initial: { x: 0, y: 2, z: 0 } });
    t.record({ x: 3, y: -1, z: 3 }, true, 2);
    expect(t.last().x).toBe(0);
    t.record({ x: 4, y: 2, z: 4 }, true, 1);
    expect(t.last().x).toBe(0);
    t.record({ x: 4, y: 2, z: 4 }, true, 1.1);
    expect(t.last().x).toBe(4);
  });
});

describe('RespawnMonitor', () => {
  const ok = { y: 2, groundY: 2, waterLevel: 0, insideBuilding: false };
  it('is quiet in normal play', () => {
    const m = new RespawnMonitor();
    expect(m.update(1, ok)).toBe(false);
  });
  it('triggers at once when more than 5 m under the ground', () => {
    expect(new RespawnMonitor().update(0.016, { ...ok, y: -4 })).toBe(true);
  });
  it('triggers after 3 s in water deeper than 1.5 m and resets when leaving', () => {
    const m = new RespawnMonitor();
    const deep = { ...ok, y: -1.6, groundY: -6 };
    expect(m.update(2.9, deep)).toBe(false);
    expect(m.update(0.2, deep)).toBe(true);
    const m2 = new RespawnMonitor();
    m2.update(2.5, deep); m2.update(0.1, ok);
    expect(m2.update(1, deep)).toBe(false);
  });
  it('triggers when stuck inside a building', () => {
    expect(new RespawnMonitor().update(0.016, { ...ok, insideBuilding: true })).toBe(true);
  });
});
