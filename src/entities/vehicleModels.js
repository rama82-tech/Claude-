import * as THREE from 'three';
import { browserIO, parseGlb } from './assets.js';

const TYPES = ['sedan', 'sports', 'truck'];

/** Loads the meshopt-compressed vehicle GLBs. Resolves to { sedan, sports, truck } scene roots. */
export async function loadVehicleModels(io = browserIO) {
  const entries = await Promise.all(TYPES.map(async (t) => [t, (await parseGlb(await io.bytes(`${t}.glb`))).scene]));
  return Object.fromEntries(entries);
}

/** Clones a vehicle model into the { root, wheels:[{pivot, spin}] } shape Vehicle uses; paint takes spec.color. */
export function instantiateVehicleModel(template, spec) {
  const root = template.clone(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.material = o.material.clone();
    if (o.material.name === 'paint') o.material.color.set(spec.color);
  });
  const wheels = [0, 1, 2, 3].map((i) => ({ pivot: root.getObjectByName(`wheel${i}`), spin: root.getObjectByName(`wheel${i}spin`) }));
  return { root, wheels };
}
