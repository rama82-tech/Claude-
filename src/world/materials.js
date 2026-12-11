import * as THREE from 'three';
import { pbr } from './textures.js';
import { buildFacadeTextures } from './facade.js';

const cache = new Map();
let nightGlow = 0;

/** 0 (day) to 1 (night): how brightly the lit windows of the facade materials glow. */
export function setNightGlow(v) {
  nightGlow = v;
  for (const n of ['glass', 'apartment']) if (cache.has(n)) cache.get(n).emissiveIntensity = v;
}

function canvasTexture(w, h, draw, repeat) {
  if (typeof document === 'undefined') return null; // no canvas in Node (unit tests)
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}

function speckle(g, w, h, base, amount, count) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const v = Math.floor(128 + (Math.random() - 0.5) * amount);
    g.fillStyle = `rgba(${v},${v},${v},0.25)`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

/** Poly Haven PBR material when its textures are loaded, otherwise the supplied canvas-textured fallback. */
function pbrOr(name, fallback, extra = {}) {
  const t = pbr(name);
  return t ? new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.roughnessMap, roughness: 1, ...extra }) : fallback();
}

function facadeMaterial(kind, extra) {
  const t = buildFacadeTextures(kind);
  return new THREE.MeshStandardMaterial({ ...(t ?? { color: 0x7d8ca0 }), emissive: t ? 0xffffff : 0x000000, emissiveIntensity: nightGlow, vertexColors: true, ...extra });
}

const makers = {
  // road surface (world-scale UVs); lane markings are a separate decal layer
  road: () => pbrOr('road', () => new THREE.MeshStandardMaterial({ map: canvasTexture(64, 64, (g, w, h) => speckle(g, w, h, '#2b2d31', 90, 600)), roughness: 0.95 })),
  marking: () => new THREE.MeshStandardMaterial({
    map: canvasTexture(8, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#e8d44a'; g.fillRect(0, 0, w, h * 0.5); }),
    transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false,
  }),
  markingSolid: () => new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  asphalt: () => getMaterial('road'),
  sidewalk: () => pbrOr('sidewalk', () => new THREE.MeshStandardMaterial({
    map: canvasTexture(64, 64, (g, w, h) => {
      speckle(g, w, h, '#a7a8a4', 40, 300);
      g.strokeStyle = 'rgba(70,70,70,0.5)'; g.strokeRect(0, 0, w, h);
    }, [1, 1]), roughness: 0.9,
  })),
  grass: () => pbrOr('grass', () => new THREE.MeshStandardMaterial({ map: canvasTexture(64, 64, (g, w, h) => speckle(g, w, h, '#4f7f3a', 70, 700), [10, 10]), roughness: 1 }), { color: 0xa8cf86 }),
  sand: () => new THREE.MeshStandardMaterial({ color: 0xcdbb8a, roughness: 1 }),
  concrete: () => pbrOr('concrete', () => new THREE.MeshStandardMaterial({ map: canvasTexture(64, 64, (g, w, h) => speckle(g, w, h, '#9a9c9e', 50, 500)), roughness: 0.9, vertexColors: true }), { vertexColors: true }),
  roof: () => pbrOr('roof', () => getMaterial('concrete'), { vertexColors: true }),
  brick: () => pbrOr('brick', () => new THREE.MeshStandardMaterial({
    vertexColors: true, map: canvasTexture(64, 64, (g, w, h) => {
      g.fillStyle = '#8c4a3a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#c9b8a6'; g.lineWidth = 1;
      for (let y = 0; y < h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (y / 8) % 2 ? 0 : 8; x < w; x += 16) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 8); g.stroke(); } }
    }), roughness: 0.85,
  }), { vertexColors: true }),
  glass: () => facadeMaterial('glass', { roughness: 1, metalness: 0.35 }),
  apartment: () => facadeMaterial('apartment', { roughness: 1, metalness: 0.05 }),
  water: () => new THREE.MeshStandardMaterial({ color: 0x2a6f97, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.88 }),
  terrain: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
};

export function getMaterial(name) {
  if (!cache.has(name)) {
    if (!makers[name]) throw new Error(`Unknown material: ${name}`);
    cache.set(name, makers[name]());
  }
  return cache.get(name);
}
