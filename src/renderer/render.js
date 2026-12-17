// Browser-side compositor. Exposed as window.strata by index.html.
// Renders a composition at a frame as a pure function of (scene, frame).
import { valueAt, cssColor } from '../interpolate.js';
import { layerMatrix, multiply } from '../transform.js';
import { drawContent, contentSize } from './layers.js';
import { newCanvas } from './canvas.js';
import { applyEffects } from './effects.js';
import { applyMasks, applyMatte } from './masks.js';

let scene = null;
let manifest = null;
const images = new Map();
const videoCache = new Map(); // url -> ImageBitmap, LRU by insertion order
const VIDEO_CACHE_SIZE = 64;

async function loadBitmap(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not load ${url} (${res.status})`);
  const blob = await res.blob();
  if (blob.type !== 'image/svg+xml') return createImageBitmap(blob);
  // createImageBitmap refuses SVG blobs; decode through an <img> first.
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  try { await img.decode(); return await createImageBitmap(img); } finally { URL.revokeObjectURL(img.src); }
}

// three.js is only loaded once a scene actually has a 3D layer.
let three3d = null;
const get3d = () => (three3d ??= import('./three3d.js'));

const env = {
  get comps() { return scene.compositions; },
  get manifest() { return manifest; },
  renderComp: (...a) => renderComp(...a),
  /** Bitmap of the video frame shown at layer time lt, or null before the clip starts. */
  async videoFrame(L, lt) {
    const m = manifest.assets[L.asset];
    const comp = this.comp;
    let n = Math.floor((lt / comp.fps) * m.fps + 1e-6);
    if (n < 0) return null;
    n = L.loop ? n % m.count : Math.min(n, m.count - 1);
    const url = `${m.url}${n}.png`;
    let bmp = videoCache.get(url);
    if (bmp) videoCache.delete(url);
    else bmp = await loadBitmap(url);
    videoCache.set(url, bmp);
    if (videoCache.size > VIDEO_CACHE_SIZE) {
      const [oldUrl, old] = videoCache.entries().next().value;
      videoCache.delete(oldUrl);
      old.close();
    }
    return bmp;
  },
  async render3d(L, lt) {
    const m = await get3d();
    return m.render3d(`${this.compId}\u0000${L.id}`, L, lt, this.scale, this);
  },
  image(id) {
    const b = images.get(id);
    if (!b) throw new Error(`image asset "${id}" is not loaded`);
    return b;
  },
};

/** Swaps in an edited scene that uses the same assets (Studio live editing). */
export function setScene(s) {
  scene = s;
}

export async function init(s, m) {
  scene = s;
  manifest = m;
  images.clear();
  videoCache.clear();
  if (three3d) (await three3d).reset();
  for (const [id, a] of Object.entries(m.assets)) {
    if (a.type === 'image') images.set(id, await loadBitmap(a.url));
    if (a.type === 'font') {
      const desc = {};
      if (a.weight !== undefined) desc.weight = String(a.weight);
      if (a.style !== undefined) desc.style = a.style;
      const face = new FontFace(a.family, `url(${a.url})`, desc);
      document.fonts.add(await face.load());
    }
  }
  await document.fonts.ready;
}


const BLEND = { normal: 'source-over', add: 'lighter' };
const blendOp = (m) => BLEND[m] ?? m.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());

function worldMatrix(L, f, byId) {
  const lt = f - L.startOffset;
  const t = L.transform;
  const anchor = t.anchor === null ? contentSize(L, env).map((v) => v / 2) : valueAt(t.anchor, lt);
  const local = layerMatrix({ anchor, position: valueAt(t.position, lt), scale: valueAt(t.scale, lt), rotation: valueAt(t.rotation, lt) });
  return L.parent ? multiply(worldMatrix(byId.get(L.parent), f, byId), local) : local;
}

/** Draws one layer (content + masks + effects) into a fresh comp-sized canvas. */
async function renderLayer(comp, L, f, scale, byId, compId) {
  const lt = f - L.startOffset;
  const W = comp.width * scale, H = comp.height * scale;
  const c = newCanvas(W, H);
  const x = c.getContext('2d');
  const m = multiply([scale, 0, 0, scale, 0, 0], worldMatrix(L, f, byId));
  x.setTransform(...m);
  const layerEnv = { ...env, comp, compId, scale, f };
  await drawContent(L, lt, x, layerEnv);
  if (L.masks.length) applyMasks(c, L, lt, m, layerEnv);
  const out = applyEffects(c, L.effects, lt, scale);
  return { canvas: out, opacity: Math.max(0, Math.min(100, valueAt(L.transform.opacity, lt))) / 100 };
}

const active = (L, f) => f >= L.in && f < L.out;

/** Renders composition `compId` at comp frame `f`; returns a canvas. */
export async function renderComp(compId, f, scale = 1) {
  const comp = scene.compositions[compId];
  const out = newCanvas(comp.width * scale, comp.height * scale);
  const ctx = out.getContext('2d');
  if (comp.background) {
    ctx.fillStyle = cssColor(comp.background);
    ctx.fillRect(0, 0, out.width, out.height);
  }
  const byId = new Map(comp.layers.map((l) => [l.id, l]));
  const matteSources = new Set(comp.layers.filter((l) => l.matte).map((l) => l.matte.layer));
  for (let i = comp.layers.length - 1; i >= 0; i--) {
    const L = comp.layers[i];
    if (!L.visible || L.type === 'null' || matteSources.has(L.id) || !active(L, f)) continue;
    const { canvas, opacity } = await renderLayer(comp, L, f, scale, byId, compId);
    if (L.matte) {
      const ML = byId.get(L.matte.layer);
      const matte = ML.type !== 'null' && active(ML, f) ? await renderLayer(comp, ML, f, scale, byId, compId) : null;
      applyMatte(canvas, matte, L.matte.mode);
    }
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = blendOp(L.blendMode);
    ctx.drawImage(canvas, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  return out;
}

export async function renderPng(frame, scale = 1) {
  return (await renderComp(scene.main, frame, scale)).toDataURL('image/png');
}

export async function contactSheet(frames, scale = 0.5, columns = null) {
  const comp = scene.compositions[scene.main];
  const cols = columns ?? Math.ceil(Math.sqrt(frames.length));
  const rows = Math.ceil(frames.length / cols);
  const cw = Math.max(1, Math.round(comp.width * scale)), ch = Math.max(1, Math.round(comp.height * scale));
  const gap = 4;
  const sheet = newCanvas(cols * cw + (cols + 1) * gap, rows * ch + (rows + 1) * gap);
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#2a2a2a';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const label = Math.max(10, Math.min(18, Math.round(ch / 10)));
  for (let i = 0; i < frames.length; i++) {
    const x0 = gap + (i % cols) * (cw + gap), y0 = gap + Math.floor(i / cols) * (ch + gap);
    ctx.drawImage(await renderComp(scene.main, frames[i], scale), x0, y0);
    const text = `f${frames[i]}`;
    ctx.font = `${label}px monospace`;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(x0, y0, ctx.measureText(text).width + 8, label + 6);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'top';
    ctx.fillText(text, x0 + 4, y0 + 3);
  }
  return sheet.toDataURL('image/png');
}
