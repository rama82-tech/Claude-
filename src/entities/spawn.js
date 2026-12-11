import { buildingsInChunk } from '../world/buildingMesh.js';

const CHUNK = 128;

/** True when (x,y,z) is inside a building's box (checks the chunk and its neighbours). */
export function insideAnyBuilding(layout, x, y, z) {
  const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    for (const b of buildingsInChunk(layout, cx + i, cz + j, CHUNK)) {
      if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) {
        const base = layout.heightAt(b.x, b.z) - 0.1;
        if (y > base - 0.5 && y < base + b.h) return true;
      }
    }
  }
  return false;
}

/** A random sidewalk point (nearest to `near` out of 40 candidates) that is outside every building and above water. */
export function findSafeSpawn(layout, rand, near = { x: 0, z: 0 }) {
  let best = null, bd = Infinity;
  for (let i = 0; i < 40; i++) {
    const e = layout.roadEdges[Math.floor(rand() * layout.roadEdges.length)];
    const a = layout.roadNodes[e.a], b = layout.roadNodes[e.b];
    const t = 0.25 + rand() * 0.5, side = rand() < 0.5 ? -1 : 1, off = e.width / 2 + 1.5;
    const horizontal = a.z === b.z;
    const x = horizontal ? a.x + (b.x - a.x) * t : a.x + side * off;
    const z = horizontal ? a.z + side * off : a.z + (b.z - a.z) * t;
    const y = layout.heightAt(x, z);
    if (y <= layout.waterLevel + 0.5 || insideAnyBuilding(layout, x, y + 1, z)) continue;
    const d = Math.hypot(x - near.x, z - near.z);
    if (d < bd) { bd = d; best = { x, y, z }; }
  }
  if (!best) { const n = layout.roadNodes[0]; best = { x: n.x, y: layout.heightAt(n.x, n.z), z: n.z }; }
  return best;
}

/** Remembers the last grounded, dry position (sampled every `interval` seconds) to respawn at. */
export class SafePointTracker {
  constructor({ waterLevel, interval = 2, initial }) {
    this.waterLevel = waterLevel; this.interval = interval;
    this.point = { ...initial }; this.timer = 0;
  }
  record(pos, grounded, dt = this.interval) {
    this.timer += dt;
    if (this.timer < this.interval) return;
    this.timer = 0;
    if (!grounded || pos.y <= this.waterLevel + 0.2) return;
    this.point = { x: pos.x, y: pos.y, z: pos.z };
  }
  last() { return { ...this.point }; }
}

/** Decides when the player is out of the world: far below ground, drowning, or stuck in a building. */
export class RespawnMonitor {
  constructor() { this.deepTime = 0; }
  update(dt, { y, groundY, waterLevel, insideBuilding }) {
    if (y < groundY - 5 || insideBuilding) return true;
    if (y < waterLevel - 1.5) this.deepTime += dt; else this.deepTime = 0;
    return this.deepTime >= 3;
  }
  reset() { this.deepTime = 0; }
}
