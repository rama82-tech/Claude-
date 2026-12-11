import * as THREE from 'three';
import { PS2, lowRes } from '../engine/style.js';

/** Real-world size in metres that one repeat of each Poly Haven (CC0) PBR texture covers. */
export const TEXTURE_METERS = { road: 3.2, sidewalk: 2, brick: 1.3, concrete: 1.8, roof: 3, grass: 4, sand: 5, rock: 6 };

const loaded = new Map();

function load(loader, url, srgb, anisotropy) {
  return loader.loadAsync(url).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = anisotropy;
    return t;
  });
}

/** Loads every PBR set (diffuse, normal, roughness). A set that fails to load is skipped: the canvas fallbacks stay in use. */
export async function preloadTextures(base = (import.meta.env?.BASE_URL ?? '/'), anisotropy = 8) {
  if (typeof document === 'undefined') return;
  const loader = new THREE.TextureLoader();
  await Promise.all(Object.keys(TEXTURE_METERS).map(async (name) => {
    try {
      const dir = `${base}textures/${name}`;
      if (PS2) { // diffuse only, shrunk to 128 px: no normal or roughness maps on this hardware
        const map = lowRes(await load(loader, `${dir}/diff.jpg`, true, 1));
        loaded.set(name, { map });
        return;
      }
      const [map, normalMap, roughnessMap] = await Promise.all([
        load(loader, `${dir}/diff.jpg`, true, anisotropy), load(loader, `${dir}/nor.jpg`, false, anisotropy), load(loader, `${dir}/rough.jpg`, false, anisotropy),
      ]);
      loaded.set(name, { map, normalMap, roughnessMap });
    } catch (err) { console.warn(`texture set ${name} unavailable`, err); }
  }));
}

/** The loaded PBR maps for a material name, or null. */
export const pbr = (name) => loaded.get(name) ?? null;

/** 'polyhaven' once the real textures are loaded for this material, 'canvas' while the generated fallback is used. */
export const textureSource = (name) => (loaded.has(name) ? 'polyhaven' : 'canvas');
