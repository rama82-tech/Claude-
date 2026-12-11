import { Document } from '@gltf-transform/core';
import { VEHICLE_TYPES } from '../../src/entities/vehicleTypes.js';
import { box, cylinderX, merge } from './geometry.mjs';

const hex = (c) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

/** Car body, cabin, lights and four wheel pivots (wheelN > wheelNspin). Origin is the chassis centre; +z is forward. */
export function buildVehicle(type) {
  const s = VEHICLE_TYPES[type], h = s.half;
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(type);
  const mat = (name, rgb, extra = {}) => {
    const m = doc.createMaterial(name).setBaseColorFactor([...rgb, 1]).setRoughnessFactor(extra.roughness ?? 0.55).setMetallicFactor(extra.metallic ?? 0.2);
    if (extra.emissive) m.setEmissiveFactor(extra.emissive);
    return m;
  };
  const materials = {
    paint: mat('paint', hex(s.color)), glass: mat('glass', [0.11, 0.15, 0.2], { roughness: 0.2, metallic: 0.6 }),
    headlight: mat('headlight', [1, 0.95, 0.75], { emissive: [0.9, 0.85, 0.55] }), taillight: mat('taillight', [0.67, 0.07, 0.07], { emissive: [0.4, 0, 0] }),
    tire: mat('tire', [0.08, 0.08, 0.1], { roughness: 0.9, metallic: 0 }),
  };
  const prim = (g, material) => {
    const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
    return doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(g.positions)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(g.normals)))
      .setIndices(acc('SCALAR', new Uint16Array(g.indices))).setMaterial(material);
  };

  const body = doc.createMesh('body')
    .addPrimitive(prim(merge([box(0, -h.y * 0.1, 0, h.x * 2, h.y * 1.4, h.z * 2)]), materials.paint))
    .addPrimitive(prim(merge([box(0, h.y * 0.6 + s.cabin.h / 2 - 0.05, s.cabin.back, h.x * 1.8, s.cabin.h, s.cabin.len)]), materials.glass))
    .addPrimitive(prim(merge([-0.6, 0.6].map((x) => box(x * h.x, 0, h.z + 0.01, 0.28, 0.14, 0.05))), materials.headlight))
    .addPrimitive(prim(merge([-0.6, 0.6].map((x) => box(x * h.x, 0, -h.z - 0.01, 0.28, 0.12, 0.05))), materials.taillight));
  scene.addChild(doc.createNode('body').setMesh(body));

  const wheelMesh = doc.createMesh('wheel').addPrimitive(prim(cylinderX(s.radius, 0.28), materials.tire));
  for (let i = 0; i < 4; i++) {
    const pivot = doc.createNode(`wheel${i}`);
    pivot.addChild(doc.createNode(`wheel${i}spin`).setMesh(wheelMesh));
    scene.addChild(pivot);
  }
  return doc;
}
