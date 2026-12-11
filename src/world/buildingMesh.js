import * as THREE from 'three';
import { getMaterial } from './materials.js';
import { chunkKey } from './chunks.js';
import { TEXTURE_METERS } from './textures.js';

const WALL = { house: ['brick', TEXTURE_METERS.brick], apartment: ['glass', 12], warehouse: ['concrete', TEXTURE_METERS.concrete], tower: ['glass', 12] };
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
  constructor() { this.pos = []; this.uv = []; this.idx = []; }
  quad(p, uvs) {
    const base = this.pos.length / 3;
    for (const v of p) this.pos.push(...v);
    for (const t of uvs) this.uv.push(...t);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

function addBox(walls, roofs, b, y0, tile) {
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, y1 = y0 + b.h;
  const v = b.h / tile;
  // counter-clockwise seen from outside
  walls.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[0, 0], [b.w / tile, 0], [b.w / tile, v], [0, v]]); // +z
  walls.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[0, 0], [b.w / tile, 0], [b.w / tile, v], [0, v]]); // -z
  walls.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[0, 0], [b.d / tile, 0], [b.d / tile, v], [0, v]]); // +x
  walls.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[0, 0], [b.d / tile, 0], [b.d / tile, v], [0, v]]); // -x
  const rt = TEXTURE_METERS.roof;
  roofs.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [[x0 / rt, z1 / rt], [x1 / rt, z1 / rt], [x1 / rt, z0 / rt], [x0 / rt, z0 / rt]]);
}

export function buildBuildingChunk(layout, cx, cz, chunkSize) {
  const group = new THREE.Group();
  const list = bucketsFor(layout, chunkSize).get(`${cx},${cz}`);
  if (!list) return group;
  const roofs = new Soup();
  const walls = { brick: new Soup(), glass: new Soup(), concrete: new Soup() };
  for (const b of list) {
    const [mat, tile] = WALL[b.style];
    addBox(walls[mat], roofs, b, layout.heightAt(b.x, b.z) - 0.1, tile);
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
