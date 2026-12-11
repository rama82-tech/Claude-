import { buildingsInChunk } from '../world/buildingMesh.js';

const TERRAIN_CELLS = 16;

/** Static colliders for one chunk: a box per building plus a terrain triangle mesh. Returns the body ids. */
export function addChunkColliders(physics, layout, cx, cz, chunkSize) {
  const ids = [];
  for (const b of buildingsInChunk(layout, cx, cz, chunkSize)) {
    const base = layout.heightAt(b.x, b.z) - 0.1;
    ids.push(physics.addStaticBox({ x: b.x, y: base + b.h / 2, z: b.z }, { x: b.w / 2, y: b.h / 2, z: b.d / 2 }));
  }
  const n = TERRAIN_CELLS, step = chunkSize / n, x0 = cx * chunkSize, z0 = cz * chunkSize;
  const pos = new Float32Array((n + 1) * (n + 1) * 3);
  let k = 0;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = x0 + i * step, z = z0 + j * step;
    pos[k++] = x; pos[k++] = layout.heightAt(x, z); pos[k++] = z;
  }
  const idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, d = a + n + 1, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  ids.push(physics.addStaticMesh(pos, idx));
  return ids;
}
