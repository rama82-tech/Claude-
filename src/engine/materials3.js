import * as THREE from 'three';
import { PS2 } from './style.js';

/** Plain Lambert in the PS2 look, a mild PBR material in HD. */
export function surface(color, extra = {}) {
  if (PS2) {
    const { roughness, metalness, ...rest } = extra;
    return new THREE.MeshLambertMaterial({ color, ...rest });
  }
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.05, ...extra });
}
