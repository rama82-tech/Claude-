import * as THREE from 'three';
import { pbr, TEXTURE_METERS } from './textures.js';
import { buildFacadeTextures } from './facade.js';
import { PS2 } from '../engine/style.js';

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
  if (t && PS2) return new THREE.MeshLambertMaterial({ map: t.map, ...(extra.color !== undefined ? { color: extra.color } : {}), vertexColors: !!extra.vertexColors });
  return t ? new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(1, 1), roughnessMap: t.roughnessMap, roughness: 1, ...extra }) : fallback();
}

function facadeMaterial(kind, extra) {
  const t = buildFacadeTextures(kind, PS2 ? 128 : 512);
  if (PS2) return new THREE.MeshLambertMaterial({ ...(t ? { map: t.map, emissiveMap: t.emissiveMap } : { color: 0x7d8ca0 }), emissive: t ? 0xffffff : 0x000000, emissiveIntensity: nightGlow, vertexColors: true });
  return new THREE.MeshStandardMaterial({ ...(t ?? { color: 0x7d8ca0 }), emissive: t ? 0xffffff : 0x000000, emissiveIntensity: nightGlow, vertexColors: true, ...extra });
}

/** Terrain blends four Poly Haven sets (grass, sand, rock, ground) per fragment using the per-vertex `splat` weights. */
function terrainMaterial() {
  const m = PS2 ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const sets = { tGrass: pbr('grass'), tSand: pbr('sand'), tRock: pbr('rock'), tGround: pbr('concrete') };
  if (!Object.values(sets).every(Boolean)) { m.color.set(0x6a8a50); return m; } // textures unavailable: plain tinted terrain
  m.onBeforeCompile = (shader) => {
    for (const [k, v] of Object.entries(sets)) shader.uniforms[k] = { value: v.map };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 splat; varying vec4 vSplat; varying vec3 vWorldPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat = splat; vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tGrass; uniform sampler2D tSand; uniform sampler2D tRock; uniform sampler2D tGround;
        varying vec4 vSplat; varying vec3 vWorldPos;
        // two scales multiplied together break up visible tiling
        vec3 layer(sampler2D t, float metres) { vec2 p = vWorldPos.xz; vec3 detail = texture2D(t, p / (metres * 4.7) + 0.37).rgb; return texture2D(t, p / metres).rgb * (0.55 + 0.9 * dot(detail, vec3(0.333))); }`)
      .replace('#include <map_fragment>', `vec3 splatCol = vSplat.x * layer(tGrass, ${TEXTURE_METERS.grass.toFixed(1)}) * vec3(0.72, 0.95, 0.55)
          + vSplat.y * layer(tSand, ${TEXTURE_METERS.sand.toFixed(1)}) * vec3(1.7, 1.5, 1.2)
          + vSplat.z * layer(tRock, ${TEXTURE_METERS.rock.toFixed(1)})
          + vSplat.w * layer(tGround, ${TEXTURE_METERS.concrete.toFixed(1)});
        diffuseColor.rgb *= splatCol;`);
  };
  return m;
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
  terrain: terrainMaterial,
};

export function getMaterial(name) {
  if (!cache.has(name)) {
    if (!makers[name]) throw new Error(`Unknown material: ${name}`);
    cache.set(name, makers[name]());
  }
  return cache.get(name);
}
