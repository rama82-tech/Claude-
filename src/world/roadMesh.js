import * as THREE from 'three';
import { getMaterial } from './materials.js';

const SIDEWALK = 3;

function clip(r, b) {
  const q = { x0: Math.max(r.x0, b.x0), x1: Math.min(r.x1, b.x1), z0: Math.max(r.z0, b.z0), z1: Math.min(r.z1, b.z1) };
  return q.x1 - q.x0 > 1e-6 && q.z1 - q.z0 > 1e-6 ? q : null;
}

/** Axis-aligned ground quads for one chunk: road (lane markings), asphalt (intersections), sidewalk, grass (parks). */
export function roadQuads(layout, cx, cz, chunkSize) {
  const bounds = { x0: cx * chunkSize, x1: (cx + 1) * chunkSize, z0: cz * chunkSize, z1: (cz + 1) * chunkSize };
  const out = { road: [], asphalt: [], sidewalk: [], grass: [] };
  const push = (list, r, extra) => { const q = clip(r, bounds); if (q) list.push({ ...q, ...extra }); };

  const half = new Map(layout.roadNodes.map((n) => [n.id, { hx: 0, hz: 0 }]));
  for (const e of layout.roadEdges) {
    const a = layout.roadNodes[e.a], b = layout.roadNodes[e.b];
    const horizontal = a.z === b.z;
    for (const n of [e.a, e.b]) {
      const h = half.get(n);
      if (horizontal) h.hz = Math.max(h.hz, e.width / 2); else h.hx = Math.max(h.hx, e.width / 2);
    }
  }
  for (const n of layout.roadNodes) {
    const { hx, hz } = half.get(n.id);
    push(out.asphalt, { x0: n.x - hx, x1: n.x + hx, z0: n.z - hz, z1: n.z + hz });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      push(out.sidewalk, {
        x0: sx > 0 ? n.x + hx : n.x - hx - SIDEWALK, x1: sx > 0 ? n.x + hx + SIDEWALK : n.x - hx,
        z0: sz > 0 ? n.z + hz : n.z - hz - SIDEWALK, z1: sz > 0 ? n.z + hz + SIDEWALK : n.z - hz,
      });
    }
  }
  for (const e of layout.roadEdges) {
    const a = layout.roadNodes[e.a], b = layout.roadNodes[e.b], w = e.width / 2;
    if (a.z === b.z) {
      const x0 = a.x + half.get(e.a).hx, x1 = b.x - half.get(e.b).hx;
      push(out.road, { x0, x1, z0: a.z - w, z1: a.z + w }, { along: 'x' });
      push(out.sidewalk, { x0, x1, z0: a.z + w, z1: a.z + w + SIDEWALK });
      push(out.sidewalk, { x0, x1, z0: a.z - w - SIDEWALK, z1: a.z - w });
    } else {
      const z0 = a.z + half.get(e.a).hz, z1 = b.z - half.get(e.b).hz;
      push(out.road, { x0: a.x - w, x1: a.x + w, z0, z1 }, { along: 'z' });
      push(out.sidewalk, { x0: a.x + w, x1: a.x + w + SIDEWALK, z0, z1 });
      push(out.sidewalk, { x0: a.x - w - SIDEWALK, x1: a.x - w, z0, z1 });
    }
  }
  for (const bl of layout.blocks) {
    if (bl.district !== 'park') continue;
    push(out.grass, { x0: bl.x - bl.w / 2, x1: bl.x + bl.w / 2, z0: bl.z - bl.d / 2, z1: bl.z + bl.d / 2 });
  }
  return out;
}

function geometryFrom(quads, yOf, uvScale) {
  const pos = [], uv = [], idx = [];
  for (const q of quads) {
    const base = pos.length / 3;
    const y = yOf(q);
    pos.push(q.x0, y, q.z0, q.x1, y, q.z0, q.x1, y, q.z1, q.x0, y, q.z1);
    const u = (q.x1 - q.x0) / uvScale, v = (q.z1 - q.z0) / uvScale;
    if (q.along === 'x') uv.push(0, 0, 0, (q.x1 - q.x0) / 8, 1, (q.x1 - q.x0) / 8, 1, 0);
    else if (q.along === 'z') uv.push(0, 0, 1, 0, 1, (q.z1 - q.z0) / 8, 0, (q.z1 - q.z0) / 8);
    else uv.push(0, 0, u, 0, u, v, 0, v);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildRoadChunk(layout, cx, cz, chunkSize) {
  const q = roadQuads(layout, cx, cz, chunkSize);
  const group = new THREE.Group();
  const flat = (lift) => (r) => layout.heightAt((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2) + lift;
  const add = (list, mat, lift, uvScale) => {
    if (!list.length) return;
    const m = new THREE.Mesh(geometryFrom(list, flat(lift), uvScale), getMaterial(mat));
    m.receiveShadow = true;
    group.add(m);
  };
  add(q.road, 'road', 0.05, 8);
  add(q.asphalt, 'asphalt', 0.06, 8);
  add(q.sidewalk, 'sidewalk', 0.15, 3);
  add(q.grass, 'grass', 0.1, 8);
  return group;
}
