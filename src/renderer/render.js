// Browser-side compositor. Exposed as window.strata by index.html.
// Renders a composition at a frame as a pure function of (scene, frame).
import { valueAt, cssColor, isExpr } from '../interpolate.js';
import { compileScene } from '../expr.js';
import { unitsOf, staggerWindow } from '../textanim.js';
import { layerMatrix, multiply, transformAt, tiltPoint, warpPoint } from '../transform.js';
import { drawContent, contentSize, contentBounds } from './layers.js';
import { drawMesh } from './gl.js';
import { puppetMesh } from '../puppet.js';
import { newCanvas } from './canvas.js';
import { setDepth } from './depth.js';
import { beginAccum } from './accum.js';
import { applyEffects, setPlugins } from './effects.js';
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
    // Footage carries its own blur: every motion-blur sample of a frame shows that frame's picture (never a blend of two).
    const sec = L.timeRemap !== undefined ? valueAt(L.timeRemap, Math.round(lt)) : Math.round(lt) / comp.fps;
    let n = Math.floor(sec * m.fps + 1e-6);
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
    return m.render3d(`${this.compId}\u0000${L.id}`, L, lt, this.scale, this, this.times3d);
  },
  image(id) {
    const b = images.get(id);
    if (!b) throw new Error(`image asset "${id}" is not loaded`);
    return b;
  },
};

/** Swaps in an edited scene that uses the same assets (Studio live editing). */
export function setScene(s) {
  scene = compileScene(s, { contentSize: (L) => contentSize(L, env) });
}

export async function init(s, m) {
  setDepth(s.bitDepth ?? 8);
  scene = compileScene(s, { contentSize: (L) => contentSize(L, env) });
  manifest = m;
  setPlugins(m.assets);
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

const anchorOf = (L, lt) => (L.transform.anchor === null ? contentSize(L, env).map((v) => v / 2) : valueAt(L.transform.anchor, lt));
/** The layer's tilt at layer frame lt, or null when it is flat. */
function tiltOf(L, lt, comp) {
  const t = L.transform;
  if (t.rotationX === undefined && t.rotationY === undefined) return null;
  const v = transformAt(t, lt, anchorOf(L, lt));
  if (!(v.rotationX % 360) && !(v.rotationY % 360)) return null;
  return { ...v, perspective: v.perspective ?? comp.width * 1.39 };
}

function worldMatrix(L, f, byId) {
  const lt = f - L.startOffset;
  const t = L.transform;
  const local = layerMatrix(transformAt(t, lt, anchorOf(L, lt)));
  return L.parent ? multiply(worldMatrix(byId.get(L.parent), f, byId), local) : local;
}

/** Draws one layer (content + masks + effects) into a fresh comp-sized canvas. */
let drawCounts = {};
/** Draw counts per layer id since the last reset (for tests and profiling). */
export function stats(reset = false) {
  const r = drawCounts;
  if (reset) drawCounts = {};
  return r;
}

async function renderLayer(comp, L, f, scale, byId, compId, sampled = false, inheritBlur = null, times3d = null) {
  drawCounts[L.id] = (drawCounts[L.id] ?? 0) + 1;
  const lt = f - L.startOffset;
  const W = comp.width * scale, H = comp.height * scale;
  const c = newCanvas(W, H);
  const x = c.getContext('2d');
  const m = multiply([scale, 0, 0, scale, 0, 0], worldMatrix(L, f, byId));
  x.setTransform(...m);
  const layerEnv = { ...env, comp, compId, scale, f, sampled, inheritBlur, times3d };
  const tilt = L.type !== 'null' && tiltOf(L, lt, comp);
  // Warp bends the content itself (on the mesh, before masks and the other effects).
  const warps = L.effects.filter((e) => e.type === 'warp').map((e) => ({ style: e.style ?? 'arc', bend: valueAt(e.bend ?? 50, lt), horizontal: e.horizontal !== false }))
    .filter((w) => w.bend !== 0);
  if (L.puppet || tilt || warps.length) await drawPuppet(L, lt, x, layerEnv, m, tilt, warps);
  else await drawContent(L, lt, x, layerEnv);
  if (L.masks.length) applyMasks(c, L, lt, m, layerEnv);
  const out = applyEffects(c, L.effects.filter((e) => e.type !== 'warp'), lt, scale, comp.fps);
  return { canvas: out, opacity: Math.max(0, Math.min(100, valueAt(L.transform.opacity, lt))) / 100 };
}

/**
 * Draws the layer's content bent by its puppet pins and/or tilted in 3D: the content is drawn into its own canvas,
 * laid on a mesh, and the mesh is moved by the pins, then turned and seen in perspective.
 */
async function drawPuppet(L, lt, x, layerEnv, m, tilt = null, warps = []) {
  const box = contentBounds(L, lt, layerEnv);
  if (!box || box[2] <= 0 || box[3] <= 0) return;
  // Device pixels per layer unit, so the bent picture is as sharp as an unbent one.
  const k = Math.min(4, Math.max(0.05, Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))));
  const src = newCanvas(Math.max(1, Math.ceil(box[2] * k)), Math.max(1, Math.ceil(box[3] * k)));
  const sx = src.getContext('2d');
  sx.setTransform(k, 0, 0, k, -box[0] * k, -box[1] * k);
  await drawContent(L, lt, sx, layerEnv);
  const pins = L.puppet ? L.puppet.pins.map((p) => ({ from: p.at, to: valueAt(p.position, lt) })) : [];
  const mesh = puppetMesh(box, pins, L.puppet ? { cell: L.puppet.mesh, rigidity: L.puppet.rigidity } : { cell: Math.max(box[2], box[3]) / 24 });
  for (const w of warps) {
    for (let n = 0; n < mesh.moved.length; n += 2) {
      const [px, py] = warpPoint([mesh.moved[n], mesh.moved[n + 1]], box, w.style, w.bend, w.horizontal);
      mesh.moved[n] = px; mesh.moved[n + 1] = py;
    }
  }
  if (tilt || warps.length) {
    // Turn each mesh point in 3D and see it in perspective; the picture is drawn across the moved mesh.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let n = 0; n < mesh.moved.length; n += 2) {
      const [px, py] = tilt ? tiltPoint([mesh.moved[n], mesh.moved[n + 1]], tilt) : [mesh.moved[n], mesh.moved[n + 1]];
      mesh.moved[n] = px; mesh.moved[n + 1] = py;
      minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    mesh.bounds = [minX, minY, maxX - minX, maxY - minY];
  }
  const pad = 2 / k;
  let [bx, by, bw, bh] = mesh.bounds;
  bx -= pad; by -= pad; bw += 2 * pad; bh += 2 * pad;
  const ow = Math.ceil(bw * k), oh = Math.ceil(bh * k);
  if (ow > 8192 || oh > 8192) throw new Error(`layer "${L.id}": ${tilt ? 'the tilt' : 'puppet pins'} pull the picture too far (${ow}x${oh} px)`);
  if (bw <= 0 || bh <= 0 || !Number.isFinite(bw + bh)) return;
  const pos = mesh.moved.map((v, i) => (v - (i % 2 ? by : bx)) * k);
  const warped = drawMesh(src, pos, mesh.uvs, mesh.indices, ow, oh);
  x.drawImage(warped, bx, by, ow / k, oh / k);
}

const active = (L, f) => f >= L.in && f < L.out;

/** A layer with its track matte applied, at comp frame f. */
async function layerWithMatte(comp, L, f, scale, byId, compId, sampled, inheritBlur = null, times3d = null) {
  const r = await renderLayer(comp, L, f, scale, byId, compId, sampled, inheritBlur, times3d);
  if (L.matte) {
    const ML = byId.get(L.matte.layer);
    const matte = ML.type !== 'null' && active(ML, f) ? await renderLayer(comp, ML, f, scale, byId, compId, sampled) : null;
    applyMatte(r.canvas, matte, L.matte.mode);
  }
  return r;
}

// ---- motion blur -----------------------------------------------------------
// A layer is sampled at several moments inside the shutter only when something
// about it changes during that window; otherwise it is drawn once. A precomp
// whose own layer doesn't change passes the blur settings inside, so only its
// moving layers are sampled.

const SCENE3D_KEYS = ['camera', 'environment', 'background', 'exposure', 'fog', 'lights', 'objects'];
/** The layer without its 3D content, to ask whether its 2D side (transform, effects, masks) changes. */
const flat2d = (L) => Object.fromEntries(Object.entries(L).filter(([k]) => !SCENE3D_KEYS.includes(k)));

/** Does a stagger animator on text layer L move during layer frames [a, b]? */
function textStaggers(L, a, b) {
  if (!L.animators.some((A) => A.stagger)) return false;
  const text = String(valueAt(L.text, a));
  return L.animators.some((A) => {
    if (!A.stagger) return false;
    const [s, e] = staggerWindow(A.stagger, unitsOf(text, A.based).count);
    return a < e && b > s;
  });
}

/** Does an animated value change anywhere in layer time [a, b]? */
function propChanges(p, a, b) {
  const k = p.keyframes;
  for (let i = 0; i < k.length - 1; i++) {
    const s = k[i], e = k[i + 1];
    if (JSON.stringify(s.v) === JSON.stringify(e.v)) continue;
    if (s.ease === 'hold' ? a < e.t && b >= e.t : a < e.t && b > s.t) return true;
  }
  return false;
}
function anyChanges(node, a, b) {
  if (!node || typeof node !== 'object') return false;
  if (isExpr(node)) return true; // a formula may change at any time
  if (Array.isArray(node.keyframes)) return propChanges(node, a, b);
  for (const v of Object.values(node)) if (anyChanges(v, a, b)) return true;
  return false;
}
/** Does the layer itself (not a precomp's contents) change during comp frames [a, b]? fps is its comp's. */
function ownChanges(L, a, b, byId, fps) {
  for (let cur = L; cur; cur = byId.get(cur.parent)) {
    if (anyChanges(cur, a - cur.startOffset, b - cur.startOffset)) return true;
    if (cur === L && L.type === 'text' && textStaggers(L, a - L.startOffset, b - L.startOffset)) return true;
  }
  if (!L.matte) return false;
  const ML = byId.get(L.matte.layer);
  return ownChanges(ML, a, b, byId, fps)
    || (ML.type === 'precomp' && compChanges(ML.composition, a - ML.startOffset, b - ML.startOffset, fps));
}
/** Does anything visible inside composition `id` change between outer layer times a and b (at outerFps)? */
function compChanges(id, a, b, outerFps) {
  const comp = scene.compositions[id];
  const r = comp.fps / outerFps;
  const ia = a * r, ib = b * r;
  const byId = new Map(comp.layers.map((l) => [l.id, l]));
  return comp.layers.some((L) => L.visible && L.type !== 'null' && ib >= L.in && ia < L.out
    && (ownChanges(L, ia, ib, byId, comp.fps) || (L.type === 'precomp' && compChanges(L.composition, ia - L.startOffset, ib - L.startOffset, comp.fps))));
}

/** Moments sampled for frame f: evenly spread over the shutter, centred on f, kept inside the layer's life. */
function shutterTimes(mb, L, f) {
  const span = mb.shutter / 360;
  return Array.from({ length: mb.samples }, (_, i) => Math.min(L.out - 1e-3, Math.max(L.in, f + span * ((i + 0.5) / mb.samples - 0.5))));
}

async function blurredLayer(comp, L, times, scale, byId, compId) {
  let acc = null;
  try {
    const W = Math.round(comp.width * scale), H = Math.round(comp.height * scale);
    for (const t of times) {
      const { canvas, opacity } = await layerWithMatte(comp, L, t, scale, byId, compId, true);
      acc ??= beginAccum(canvas.width || W, canvas.height || H);
      acc.add(canvas, opacity / times.length);
    }
    return { canvas: acc.finish(), opacity: 1 };
  } catch (e) {
    if (acc || !/WebGL2/.test(e.message)) throw e;
  }
  return cpuBlurredLayer(comp, L, times, scale, byId, compId);
}

/** Fallback when WebGL2 is missing: the same average, done in JavaScript. */
async function cpuBlurredLayer(comp, L, times, scale, byId, compId) {
  const probe = newCanvas(comp.width * scale, comp.height * scale);
  const W = probe.width, H = probe.height;
  const acc = new Float32Array(W * H * 4);
  const w = 1 / times.length;
  for (const t of times) {
    const { canvas, opacity } = await layerWithMatte(comp, L, t, scale, byId, compId, true);
    const d = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const k = (opacity * w) / 255;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a === 0) continue;
      const pa = a * k;
      acc[i] += d[i] * pa;
      acc[i + 1] += d[i + 1] * pa;
      acc[i + 2] += d[i + 2] * pa;
      acc[i + 3] += pa;
    }
  }
  const img = new ImageData(W, H);
  const o = img.data;
  for (let i = 0; i < acc.length; i += 4) {
    const a = acc[i + 3];
    if (a <= 0) continue;
    o[i] = acc[i] / a;
    o[i + 1] = acc[i + 1] / a;
    o[i + 2] = acc[i + 2] / a;
    o[i + 3] = a * 255;
  }
  probe.getContext('2d').putImageData(img, 0, 0);
  return { canvas: probe, opacity: 1 };
}

/**
 * Renders composition `compId` at comp frame `f`; returns a canvas.
 * opts.motionBlur = false skips motion blur (used inside an already-sampled
 * precomp, and by the Studio during playback).
 */
export async function renderComp(compId, f, scale = 1, opts = {}) {
  const comp = scene.compositions[compId];
  const out = newCanvas(comp.width * scale, comp.height * scale);
  const ctx = out.getContext('2d');
  if (comp.background) {
    ctx.fillStyle = cssColor(comp.background);
    ctx.fillRect(0, 0, out.width, out.height);
  }
  const byId = new Map(comp.layers.map((l) => [l.id, l]));
  const matteSources = new Set(comp.layers.filter((l) => l.matte).map((l) => l.matte.layer));
  const own = opts.motionBlur === false ? null : comp.motionBlur ?? opts.inheritBlur ?? null;
  const mb = own && own.shutter > 0 ? own : null;
  for (let i = comp.layers.length - 1; i >= 0; i--) {
    const L = comp.layers[i];
    if (!L.visible || L.type === 'null' || matteSources.has(L.id) || !active(L, f)) continue;
    const held = steppedFrame(comp, L, f);
    if (held !== f) {
      // Posterized: drawn as at the start of its step, without motion blur (held pictures are crisp).
      const res = L.adjustment ? null : await layerWithMatte(comp, L, held, scale, byId, compId, opts.sampled ?? false);
      if (L.adjustment) await adjustBelow(out, comp, L, held, scale, byId, compId, opts);
      else drawLayer(ctx, res, L);
      continue;
    }
    if (L.adjustment) {
      await adjustBelow(out, comp, L, f, scale, byId, compId, opts);
      continue;
    }
    let res;
    if (mb && L.motionBlur) {
      const times = shutterTimes(mb, L, f);
      const [a, b] = [times[0], times[times.length - 1]];
      if (L.type === 'scene3d' && ownChanges(L, a, b, byId, comp.fps) && !ownChanges(flat2d(L), a, b, byId, comp.fps)) {
        // Only the 3D content moves: the 3D renderer averages the moments itself (much cheaper with depth of field).
        res = await layerWithMatte(comp, L, f, scale, byId, compId, false, null, times.map((t) => t - L.startOffset));
      } else if (ownChanges(L, a, b, byId, comp.fps)) res = await blurredLayer(comp, L, times, scale, byId, compId);
      else res = await layerWithMatte(comp, L, f, scale, byId, compId, false, mb);
    } else res = await layerWithMatte(comp, L, f, scale, byId, compId, opts.sampled ?? false);
    drawLayer(ctx, res, L);
  }
  return out;
}

function drawLayer(ctx, res, L) {
  ctx.globalAlpha = res.opacity;
  ctx.globalCompositeOperation = blendOp(L.blendMode);
  ctx.drawImage(res.canvas, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * The frame a layer is drawn at: with posterizeTime (the layer's, else its composition's) its own time moves in
 * steps of fps / posterizeTime frames, counted from its start, so it animates "on twos" (or threes...).
 */
export function steppedFrame(comp, L, f) {
  const rate = L.posterizeTime ?? comp.posterizeTime;
  if (!rate || rate >= comp.fps) return f;
  const step = comp.fps / rate, lt = f - L.startOffset;
  return L.startOffset + Math.floor(lt / step + 1e-6) * step;
}

/**
 * An adjustment layer: its effects run over everything drawn so far (`out`), and the result replaces it where the
 * layer has content (with its masks, matte and opacity), so a full-frame solid adjusts the whole picture below.
 */
async function adjustBelow(out, comp, L, f, scale, byId, compId, opts) {
  const effects = L.effects.filter((e) => e.type !== 'warp');
  if (!effects.length) return;
  const cover = await layerWithMatte(comp, { ...L, effects: [] }, f, scale, byId, compId, opts.sampled ?? false);
  const below = newCanvas(out.width, out.height);
  below.getContext('2d').drawImage(out, 0, 0);
  const adjusted = applyEffects(below, effects, f - L.startOffset, scale, comp.fps);
  // adjusted, kept where the layer covers; the picture below, kept where it does not.
  const keep = newCanvas(out.width, out.height);
  const k = keep.getContext('2d');
  k.drawImage(adjusted, 0, 0);
  k.globalCompositeOperation = 'destination-in';
  k.globalAlpha = cover.opacity;
  k.drawImage(cover.canvas, 0, 0);
  const x = out.getContext('2d');
  x.globalAlpha = cover.opacity;
  x.globalCompositeOperation = 'destination-out';
  x.drawImage(cover.canvas, 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = 'lighter';
  x.drawImage(keep, 0, 0);
  x.globalCompositeOperation = 'source-over';
}

/**
 * One frame as raw half-float RGBA (straight alpha, 8 bytes a pixel), base64: for deep (16-bit) output, so nothing
 * is rounded to 8 bits on the way to ffmpeg.
 */
export async function renderRaw(frame, scale = 1) {
  const c = await renderComp(scene.main, frame, scale);
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height, { pixelFormat: 'rgba-float16' }).data;
  const bytes = new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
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
