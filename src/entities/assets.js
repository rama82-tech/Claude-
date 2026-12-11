import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { psxify } from '../engine/style.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** Default byte source: files under public/models served next to the page. */
export const browserIO = {
  async bytes(name) {
    const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
    const res = await fetch(`${base}models/${name}`);
    if (!res.ok) throw new Error(`Failed to load model asset ${name} (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  },
};

/** Parses a (meshopt-compressed) GLB. Resolves to the glTF result ({scene, animations, ...}). */
export function parseGlb(bytes) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return new Promise((resolve, reject) => loader.parse(buf, '', (gltf) => { psxify(gltf.scene); resolve(gltf); }, reject));
}

export { THREE };
