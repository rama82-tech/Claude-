import * as THREE from 'three';
import { buildTerrainChunk } from './terrainMesh.js';
import { buildRoadChunk } from './roadMesh.js';
import { buildBuildingChunk } from './buildingMesh.js';

export function chunkKey(x, z, chunkSize) {
  return `${Math.floor(x / chunkSize)},${Math.floor(z / chunkSize)}`;
}

export function chunksAround(x, z, radius, chunkSize) {
  const cx = Math.floor(x / chunkSize), cz = Math.floor(z / chunkSize);
  const keys = [];
  for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++) keys.push(`${cx + i},${cz + j}`);
  return keys;
}

const parse = (key) => key.split(',').map(Number);

export class ChunkManager {
  /** builders: (layout,cx,cz,chunkSize) => Object3D, added to every chunk group. */
  constructor(ctx, { chunkSize = 128, radius = 3, builders = [buildTerrainChunk, buildRoadChunk, buildBuildingChunk] } = {}) {
    this.ctx = ctx;
    this.chunkSize = chunkSize;
    this.radius = radius;
    this.builders = builders;
    this.loaded = new Map();
    this.loadHandlers = [];
    this.unloadHandlers = [];
    this.root = new THREE.Group();
    ctx.scene.add(this.root);
  }

  onLoad(fn) { this.loadHandlers.push(fn); }
  onUnload(fn) { this.unloadHandlers.push(fn); }
  has(x, z) { return this.loaded.has(chunkKey(x, z, this.chunkSize)); }

  setRadius(r) { this.radius = r; }

  /** Loads up to `budget` missing chunks (nearest first) and unloads those beyond radius+1. */
  update(pos, budget = 2) {
    const cs = this.chunkSize;
    const wanted = chunksAround(pos.x, pos.z, this.radius, cs);
    const pcx = Math.floor(pos.x / cs), pcz = Math.floor(pos.z / cs);
    const missing = wanted.filter((k) => !this.loaded.has(k)).sort((a, b) => {
      const [ax, az] = parse(a), [bx, bz] = parse(b);
      return Math.hypot(ax - pcx, az - pcz) - Math.hypot(bx - pcx, bz - pcz);
    });
    for (const key of missing.slice(0, budget)) {
      const [cx, cz] = parse(key);
      const group = new THREE.Group();
      for (const build of this.builders) group.add(build(this.ctx.layout, cx, cz, cs));
      this.root.add(group);
      this.loaded.set(key, group);
      for (const fn of this.loadHandlers) fn(key, cx, cz);
    }
    for (const [key, group] of [...this.loaded]) {
      const [cx, cz] = parse(key);
      if (Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) > this.radius + 1) {
        for (const fn of this.unloadHandlers) fn(key, cx, cz);
        this.root.remove(group);
        group.traverse((o) => o.geometry?.dispose());
        this.loaded.delete(key);
      }
    }
  }
}
