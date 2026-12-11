import * as THREE from 'three';
import { getMaterial } from './materials.js';
import { TEXTURE_METERS } from './textures.js';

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

/** Flat quads with continuous world-scale UVs (one texture repeat = `meters` metres). */
function geometryFrom(quads, yOf, meters) {
  const pos = [], uv = [], idx = [];
  for (const q of quads) {
    const base = pos.length / 3;
    const y = yOf(q);
    pos.push(q.x0, y, q.z0, q.x1, y, q.z0, q.x1, y, q.z1, q.x0, y, q.z1);
    uv.push(q.x0 / meters, q.z0 / meters, q.x1 / meters, q.z0 / meters, q.x1 / meters, q.z1 / meters, q.x0 / meters, q.z1 / meters);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Lane markings for the road quads: a dashed centre line and solid edge lines. Each is a rect with `uvLen` metres per dash repeat. */
export function markingQuads(roadList) {
  const dashed = [], solid = [];
  for (const q of roadList) {
    if (q.along === 'x') {
      const zc = (q.z0 + q.z1) / 2;
      dashed.push({ x0: q.x0, x1: q.x1, z0: zc - 0.1, z1: zc + 0.1, along: 'x' });
      solid.push({ x0: q.x0, x1: q.x1, z0: q.z0 + 0.35, z1: q.z0 + 0.5 }, { x0: q.x0, x1: q.x1, z0: q.z1 - 0.5, z1: q.z1 - 0.35 });
    } else {
      const xc = (q.x0 + q.x1) / 2;
      dashed.push({ x0: xc - 0.1, x1: xc + 0.1, z0: q.z0, z1: q.z1, along: 'z' });
      solid.push({ x0: q.x0 + 0.35, x1: q.x0 + 0.5, z0: q.z0, z1: q.z1 }, { x0: q.x1 - 0.5, x1: q.x1 - 0.35, z0: q.z0, z1: q.z1 });
    }
  }
  return { dashed, solid };
}

function dashGeometry(quads, yOf) {
  const pos = [], uv = [], idx = [];
  const PERIOD = 6; // metres per dash repeat
  for (const q of quads) {
    const base = pos.length / 3;
    const y = yOf(q);
    pos.push(q.x0, y, q.z0, q.x1, y, q.z0, q.x1, y, q.z1, q.x0, y, q.z1);
    if (q.along === 'x') uv.push(q.x0 / PERIOD, 0, q.x1 / PERIOD, 0, q.x1 / PERIOD, 1, q.x0 / PERIOD, 1);
    else uv.push(0, q.z0 / PERIOD, 1, q.z0 / PERIOD, 1, q.z1 / PERIOD, 0, q.z1 / PERIOD);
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
  const add = (list, mat, lift, geo = geometryFrom) => {
    if (!list.length) return;
    const m = new THREE.Mesh(geo(list, flat(lift), TEXTURE_METERS[mat === 'asphalt' ? 'road' : mat]), getMaterial(mat));
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  add(q.road, 'road', 0.05);
  add(q.asphalt, 'asphalt', 0.06);
  add(q.sidewalk, 'sidewalk', 0.15);
  add(q.grass, 'grass', 0.1);
  const marks = markingQuads(q.road);
  const mk = (list, mat) => {
    if (!list.length) return;
    const m = new THREE.Mesh(dashGeometry(list, flat(0.07)), getMaterial(mat));
    m.receiveShadow = true; m.renderOrder = 1;
    group.add(m);
  };
  mk(marks.dashed, 'marking');
  mk(marks.solid, 'markingSolid');
  return group;
}
