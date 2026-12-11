import * as THREE from 'three';

const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('style') : null;
/** 'ps2' (default): PlayStation 2 era look. 'hd' (?style=hd): the PBR renderer. */
export const STYLE = q === 'hd' ? 'hd' : 'ps2';
export const PS2 = STYLE === 'ps2';
/** Internal render height in pixels (PS2 games ran at 448 lines); the canvas is upscaled without smoothing. */
export const PS2_HEIGHT = 448;
export const PS2_TEXTURE = 128;

/** A low-resolution, bilinear, mip-less copy of a texture, like the 128 px textures of the PS2 era. */
export function lowRes(tex, size = PS2_TEXTURE) {
  if (!tex?.image || typeof document === 'undefined') return tex;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').drawImage(tex.image, 0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = tex.colorSpace;
  t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  t.flipY = tex.flipY;
  t.generateMipmaps = false;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.anisotropy = 1;
  return t;
}

/** Turns glTF PBR materials into plain Lambert materials with low-res textures (skinning and instancing keep working). */
export function psxify(root) {
  if (!PS2) return root;
  const cache = new Map();
  const convert = (m) => {
    if (!m.isMeshStandardMaterial) return m;
    if (!cache.has(m)) {
      cache.set(m, new THREE.MeshLambertMaterial({
        name: m.name, color: m.color.clone(), map: m.map ? lowRes(m.map) : null, emissive: m.emissive.clone(),
        vertexColors: m.vertexColors, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side,
      }));
    }
    return cache.get(m);
  };
  root.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material); });
  return root;
}
