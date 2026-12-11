import * as THREE from 'three';
import { getMaterial } from './materials.js';

const N = 32; // cells per side -> 33x33 vertices
const grass = new THREE.Color(0x4f7f3a), rock = new THREE.Color(0x77705f), sand = new THREE.Color(0xcdbb8a), ground = new THREE.Color(0x8d8f8c);

export function buildTerrainChunk(layout, cx, cz, chunkSize) {
  const x0 = cx * chunkSize, z0 = cz * chunkSize, step = chunkSize / N;
  const positions = new Float32Array((N + 1) * (N + 1) * 3);
  const colors = new Float32Array((N + 1) * (N + 1) * 3);
  const c = new THREE.Color();
  const plateau = 0.35 * layout.size;
  let k = 0;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const x = x0 + i * step, z = z0 + j * step, y = layout.heightAt(x, z);
      positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z;
      if (y < layout.waterLevel + 1.2) c.copy(sand);
      else if (y > 22) c.copy(rock).lerp(grass, Math.max(0, 1 - (y - 22) / 30));
      else if (Math.max(Math.abs(x), Math.abs(z)) < plateau + 20) c.copy(ground);
      else c.copy(grass);
      const shade = 0.92 + 0.16 * ((Math.sin(x * 0.37) * Math.cos(z * 0.41) + 1) / 2);
      colors[k * 3] = c.r * shade; colors[k * 3 + 1] = c.g * shade; colors[k * 3 + 2] = c.b * shade;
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
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, getMaterial('terrain'));
  mesh.receiveShadow = true;
  return mesh;
}

export function buildWater(layout) {
  const s = layout.size * 3;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s, s), getMaterial('water'));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = layout.waterLevel;
  return mesh;
}
