import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

/**
 * Canvas-built facade maps for one repeat of a building wall: diffuse, roughness and emissive (night windows).
 * 4 floors x 4 bays; `kind` 'glass' is a curtain wall, 'apartment' has punched windows in plaster.
 */
export function buildFacadeTextures(kind, outSize = 512) {
  if (typeof document === 'undefined') return null;
  const size = 512; // always drawn at 512 and shrunk, so line widths stay proportional
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const [cd, cr, ce] = [mk(), mk(), mk()];
  const [d, r, e] = [cd, cr, ce].map((c) => c.getContext('2d'));
  const R = rng(kind === 'glass' ? 11 : 29);
  const floors = 4, bays = 4, fw = size / bays, fh = size / floors;
  const glassWall = kind === 'glass';
  d.fillStyle = glassWall ? '#27323d' : '#b9b3a6'; d.fillRect(0, 0, size, size);
  r.fillStyle = glassWall ? '#2a2a2a' : '#d0d0d0'; r.fillRect(0, 0, size, size);
  e.fillStyle = '#000'; e.fillRect(0, 0, size, size);
  for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) {
    const x = b * fw, y = f * fh;
    const m = glassWall ? 3 : fw * 0.2, top = glassWall ? 4 : fh * 0.22, bot = glassWall ? fh * 0.2 : fh * 0.18;
    const wx = x + m, wy = y + top, ww = fw - 2 * m, wh = fh - top - bot;
    // glass: sky-reflection gradient with per-pane variation
    const g = d.createLinearGradient(0, wy, 0, wy + wh);
    const tint = R() * 0.12;
    g.addColorStop(0, `rgb(${Math.round(120 + 40 * tint * 8)},${Math.round(150 + 40 * tint * 8)},${Math.round(175 + 30 * tint * 8)})`);
    g.addColorStop(1, glassWall ? '#2c3d50' : '#3a4b5c');
    const blinds = !glassWall && R() < 0.3, lit = R() < 0.3;
    d.fillStyle = blinds ? '#cdbf9f' : g; d.fillRect(wx, wy, ww, wh);
    r.fillStyle = blinds ? '#bdbdbd' : '#1c1c1c'; r.fillRect(wx, wy, ww, wh);
    if (lit) { e.fillStyle = `rgb(${200 + R() * 55},${160 + R() * 50},${90 + R() * 40})`; e.fillRect(wx + 1, wy + 1, ww - 2, wh - 2); }
    // frame
    d.strokeStyle = glassWall ? '#11161b' : '#3b3a38'; d.lineWidth = glassWall ? 2 : 4; d.strokeRect(wx, wy, ww, wh);
    d.lineWidth = 2; d.beginPath(); d.moveTo(wx + ww / 2, wy); d.lineTo(wx + ww / 2, wy + wh); d.stroke();
    if (!glassWall) { // sill + slab edge line
      d.fillStyle = '#d6d1c6'; d.fillRect(wx - 3, wy + wh, ww + 6, 4);
      r.fillStyle = '#9a9a9a'; r.fillRect(wx - 3, wy + wh, ww + 6, 4);
    }
  }
  if (glassWall) { // slab bands
    d.fillStyle = '#1b2229'; for (let f = 0; f < floors; f++) d.fillRect(0, f * fh + fh - fh * 0.2, size, fh * 0.2 - 2);
  } else { // subtle plaster noise
    for (let i = 0; i < 2500; i++) { const v = 150 + R() * 60; d.fillStyle = `rgba(${v},${v - 6},${v - 14},0.08)`; d.fillRect(R() * size, R() * size, 3, 3); }
  }
  const shrink = (c) => {
    if (outSize >= size) return c;
    const o = document.createElement('canvas'); o.width = o.height = outSize;
    o.getContext('2d').drawImage(c, 0, 0, outSize, outSize);
    return o;
  };
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(shrink(c));
    if (outSize < size) { t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; }
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };
  return { map: tex(cd, true), roughnessMap: tex(cr, false), emissiveMap: tex(ce, true) };
}
