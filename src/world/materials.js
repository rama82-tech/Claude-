import * as THREE from 'three';

const cache = new Map();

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

const makers = {
  // road: dashed centre line runs along v (texture y)
  road: () => new THREE.MeshStandardMaterial({
    map: canvasTexture(64, 128, (g, w, h) => {
      speckle(g, w, h, '#2b2d31', 90, 900);
      g.fillStyle = '#d9c24a';
      g.fillRect(w / 2 - 1, 0, 2, h * 0.5);
      g.fillStyle = '#9aa0a8';
      g.fillRect(2, 0, 1, h); g.fillRect(w - 3, 0, 1, h);
    }), roughness: 0.95,
  }),
  asphalt: () => new THREE.MeshStandardMaterial({ map: canvasTexture(64, 64, (g, w, h) => speckle(g, w, h, '#2b2d31', 90, 600), [8, 8]), roughness: 0.95 }),
  sidewalk: () => new THREE.MeshStandardMaterial({
    map: canvasTexture(64, 64, (g, w, h) => {
      speckle(g, w, h, '#a7a8a4', 40, 300);
      g.strokeStyle = 'rgba(70,70,70,0.5)'; g.strokeRect(0, 0, w, h);
    }, [1, 1]), roughness: 0.9,
  }),
  grass: () => new THREE.MeshStandardMaterial({ map: canvasTexture(64, 64, (g, w, h) => speckle(g, w, h, '#4f7f3a', 70, 700), [10, 10]), roughness: 1 }),
  sand: () => new THREE.MeshStandardMaterial({ color: 0xcdbb8a, roughness: 1 }),
  concrete: () => new THREE.MeshStandardMaterial({ map: canvasTexture(64, 64, (g, w, h) => speckle(g, w, h, '#9a9c9e', 50, 500)), roughness: 0.9 }),
  brick: () => new THREE.MeshStandardMaterial({
    map: canvasTexture(64, 64, (g, w, h) => {
      g.fillStyle = '#8c4a3a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#c9b8a6'; g.lineWidth = 1;
      for (let y = 0; y < h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (y / 8) % 2 ? 0 : 8; x < w; x += 16) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 8); g.stroke(); } }
    }), roughness: 0.85,
  }),
  glass: () => new THREE.MeshStandardMaterial({
    map: canvasTexture(64, 64, (g, w, h) => {
      g.fillStyle = '#7d8ca0'; g.fillRect(0, 0, w, h);
      for (let y = 4; y < h; y += 16) for (let x = 4; x < w; x += 16) {
        g.fillStyle = Math.random() < 0.25 ? '#f1d98a' : '#b9d6ee'; g.fillRect(x, y, 10, 10);
      }
    }), roughness: 0.25, metalness: 0.4,
  }),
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
