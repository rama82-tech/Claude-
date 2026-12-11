import * as THREE from 'three';
import { getMaterial } from './materials.js';

const N = 32; // cells per side -> 33x33 vertices
const smoothstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Material weights at a terrain point (they sum to 1): beach sand at the waterline, rock on high hills, plateau ground in the city, grass elsewhere. */
export function terrainSplat(layout, x, z, y) {
  const plateau = 0.35 * layout.size;
  const sand = 1 - smoothstep(layout.waterLevel + 0.2, layout.waterLevel + 1.4, y);
  const rock = (1 - sand) * smoothstep(18, 28, y);
  const ground = (1 - sand - rock) * (1 - smoothstep(plateau + 20, plateau + 60, Math.max(Math.abs(x), Math.abs(z))));
  return { grass: Math.max(0, 1 - sand - rock - ground), sand, rock, ground };
}

export function buildTerrainChunk(layout, cx, cz, chunkSize) {
  const x0 = cx * chunkSize, z0 = cz * chunkSize, step = chunkSize / N;
  const positions = new Float32Array((N + 1) * (N + 1) * 3);
  const colors = new Float32Array((N + 1) * (N + 1) * 3);
  const splat = new Float32Array((N + 1) * (N + 1) * 4);
  let k = 0;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const x = x0 + i * step, z = z0 + j * step, y = layout.heightAt(x, z);
      positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z;
      const w = terrainSplat(layout, x, z, y);
      splat.set([w.grass, w.sand, w.rock, w.ground], k * 4);
      // large-scale tint variation plus damp, darker sand at the waterline
      const wet = 1 - 0.3 * (1 - smoothstep(layout.waterLevel, layout.waterLevel + 0.7, y));
      const shade = (0.88 + 0.24 * ((Math.sin(x * 0.037) * Math.cos(z * 0.041) + 1) / 2)) * wet;
      colors[k * 3] = shade; colors[k * 3 + 1] = shade; colors[k * 3 + 2] = shade;
      k++;
    }
  }
  const indices = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1;
    indices.push(a, d, b, b, d, e);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, getMaterial('terrain'));
  mesh.receiveShadow = true;
  return mesh;
}
