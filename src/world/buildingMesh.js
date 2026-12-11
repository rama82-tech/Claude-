import * as THREE from 'three';
import { getMaterial } from './materials.js';
import { chunkKey } from './chunks.js';
import { TEXTURE_METERS } from './textures.js';

const FACADE_TILE = 14; // metres per facade texture repeat (4 floors x 4 bays)
const WALL = { house: ['brick', TEXTURE_METERS.brick], apartment: ['apartment', FACADE_TILE], warehouse: ['concrete', TEXTURE_METERS.concrete], tower: ['glass', FACADE_TILE] };
const bucketCache = new WeakMap();

export function bucketBuildings(buildings, chunkSize) {
  const m = new Map();
  for (const b of buildings) {
    const k = chunkKey(b.x, b.z, chunkSize);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(b);
  }
  return m;
}

function bucketsFor(layout, chunkSize) {
  let byLayout = bucketCache.get(layout);
  if (!byLayout) { byLayout = new Map(); bucketCache.set(layout, byLayout); }
  if (!byLayout.has(chunkSize)) byLayout.set(chunkSize, bucketBuildings(layout.buildings, chunkSize));
  return byLayout.get(chunkSize);
}

class Soup {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.idx = []; this.tint = [1, 1, 1]; }
  quad(p, uvs) {
    const base = this.pos.length / 3;
    for (const v of p) { this.pos.push(...v); this.col.push(...this.tint); }
    for (const t of uvs) this.uv.push(...t);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** Deterministic 0..1 value for a building, so repainting a chunk gives the same look. */
const hash = (b, k) => { const v = Math.sin(b.x * 12.9898 + b.z * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };

/** Four wall quads (outside faces) and optionally a roof quad for the box x0..x1, y0..y1, z0..z1. */
function prism(walls, roofs, x0, x1, z0, z1, y0, y1, tile, roofTile) {
  const w = x1 - x0, d = z1 - z0, v = (y1 - y0) / tile;
  // counter-clockwise seen from outside; u runs in world metres so the texture phase is continuous around corners
  walls.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[0, 0], [w / tile, 0], [w / tile, v], [0, v]]); // +z
  walls.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[0, 0], [w / tile, 0], [w / tile, v], [0, v]]); // -z
  walls.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[0, 0], [d / tile, 0], [d / tile, v], [0, v]]); // +x
  walls.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[0, 0], [d / tile, 0], [d / tile, v], [0, v]]); // -x
  if (roofs) roofs.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [[x0 / roofTile, z1 / roofTile], [x1 / roofTile, z1 / roofTile], [x1 / roofTile, z0 / roofTile], [x0 / roofTile, z0 / roofTile]]);
}

function addBuilding(walls, concrete, roofs, b, y0, tile) {
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, y1 = y0 + b.h;
  const rt = TEXTURE_METERS.roof;
  prism(walls, roofs, x0, x1, z0, z1, y0, y1, tile, rt);
  // parapet ring and rooftop plant on the larger buildings
  if (b.style === 'house') return;
  const t = 0.35, ph = 0.9;
  for (const [a0, a1, c0, c1] of [[x0, x1, z0, z0 + t], [x0, x1, z1 - t, z1], [x0, x0 + t, z0 + t, z1 - t], [x1 - t, x1, z0 + t, z1 - t]]) {
    prism(concrete, null, a0, a1, c0, c1, y1, y1 + ph, TEXTURE_METERS.concrete);
  }
  const units = 1 + Math.floor(hash(b, 1) * 3);
  for (let i = 0; i < units; i++) {
    const w = 1.5 + hash(b, 2 + i) * 3, d = 1.5 + hash(b, 5 + i) * 3, h = 1 + hash(b, 8 + i) * 2.2;
    const cx = x0 + 1 + w / 2 + hash(b, 11 + i) * Math.max(0, b.w - w - 2), cz = z0 + 1 + d / 2 + hash(b, 14 + i) * Math.max(0, b.d - d - 2);
    prism(concrete, roofs, cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, y1, y1 + h, TEXTURE_METERS.concrete, rt);
  }
}

export function buildBuildingChunk(layout, cx, cz, chunkSize) {
  const group = new THREE.Group();
  const list = bucketsFor(layout, chunkSize).get(`${cx},${cz}`);
  if (!list) return group;
  const roofs = new Soup();
  const walls = { brick: new Soup(), glass: new Soup(), apartment: new Soup(), concrete: new Soup() };
  for (const b of list) {
    const [mat, tile] = WALL[b.style];
    // a little per-building variation in lightness and hue so streets do not read as copies of one block
    const k = 0.82 + hash(b, 0) * 0.3, warm = (hash(b, 20) - 0.5) * 0.08;
    walls[mat].tint = mat === 'glass' ? [0.75 + hash(b, 21) * 0.5, 0.85 + hash(b, 22) * 0.35, 1] : [k + warm, k, k - warm];
    roofs.tint = [k, k, k]; walls.concrete.tint = [0.85 + hash(b, 23) * 0.2, 0.85 + hash(b, 23) * 0.2, 0.85 + hash(b, 23) * 0.2];
    addBuilding(walls[mat], walls.concrete, roofs, b, layout.heightAt(b.x, b.z) - 0.1, tile);
  }
  const mesh = (soup, mat) => {
    const m = new THREE.Mesh(soup.geometry(), getMaterial(mat));
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  };
  for (const [name, soup] of Object.entries(walls)) if (soup.pos.length) mesh(soup, name);
  mesh(roofs, 'roof');
  return group;
}

export function buildingsInChunk(layout, cx, cz, chunkSize) {
  return bucketsFor(layout, chunkSize).get(`${cx},${cz}`) ?? [];
}
