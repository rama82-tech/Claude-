// Composition viewer: renders the current frame with the real renderer,
// plays back, and lets you drag the selected layer to move it.
import * as R from '../renderer/render.js';
import { valueAt } from '../interpolate.js';
import { layerMatrix, multiply, apply } from '../transform.js';
import * as M from './model.js';
import { h } from './ui.js';

export function createViewer(ctx, root) {
  const { store } = ctx;
  const canvas = h('canvas.view');
  const overlay = h('canvas.overlay');
  const error = h('div.view-error');
  const stage = h('div.stage', {}, h('div.frame', {}, canvas, overlay), error);
  root.append(stage);
  const g = canvas.getContext('2d');
  let busy = false, again = false;

  function fit() {
    const comp = store.ncomp;
    if (!comp) return;
    const pad = 24;
    const w = stage.clientWidth - pad * 2, hgt = stage.clientHeight - pad * 2;
    const s = Math.min(w / comp.width, hgt / comp.height);
    const fw = Math.max(1, Math.floor(comp.width * s)), fh = Math.max(1, Math.floor(comp.height * s));
    for (const c of [canvas, overlay]) Object.assign(c.style, { width: `${fw}px`, height: `${fh}px` });
    overlay.width = fw;
    overlay.height = fh;
    store.viewScale = s;
  }
  new ResizeObserver(() => { fit(); drawOverlay(); }).observe(stage);

  const anchorOf = (L) => {
    if (L.transform.anchor !== null) return null;
    const size = L.type === 'solid' ? L.size
      : L.type === 'precomp' ? [store.norm.compositions[L.composition].width, store.norm.compositions[L.composition].height]
        : L.type === 'video' ? [store.manifest.assets[L.asset]?.width ?? 0, store.manifest.assets[L.asset]?.height ?? 0] : [0, 0];
    return size.map((v) => v / 2);
  };
  function world(L, f, byId) {
    const lt = f - L.startOffset, t = L.transform;
    const m = layerMatrix({
      anchor: anchorOf(L) ?? valueAt(t.anchor, lt), position: valueAt(t.position, lt),
      scale: valueAt(t.scale, lt), rotation: valueAt(t.rotation, lt),
    });
    return L.parent ? multiply(world(byId.get(L.parent), f, byId), m) : m;
  }
  const parentMatrix = (L, byId) => (L.parent ? world(byId.get(L.parent), store.frame, byId) : [1, 0, 0, 1, 0, 0]);

  function drawOverlay() {
    const o = overlay.getContext('2d');
    o.clearRect(0, 0, overlay.width, overlay.height);
    const comp = store.ncomp, L = ctx.selectedNorm();
    if (!comp || !L) return;
    const byId = new Map(comp.layers.map((l) => [l.id, l]));
    let p;
    try {
      p = apply(parentMatrix(L, byId), valueAt(L.transform.position, store.frame - L.startOffset));
    } catch { return; }
    const s = store.viewScale;
    const x = p[0] * s, y = p[1] * s;
    o.strokeStyle = '#ff4f8b';
    o.lineWidth = 1.5;
    o.beginPath();
    o.arc(x, y, 7, 0, Math.PI * 2);
    o.moveTo(x - 13, y); o.lineTo(x + 13, y);
    o.moveTo(x, y - 13); o.lineTo(x, y + 13);
    o.stroke();
    o.font = '11px ui-monospace, monospace';
    o.fillStyle = '#ff4f8b';
    o.fillText(L.id, x + 10, y - 10);
  }

  async function draw() {
    if (busy) { again = true; return; }
    busy = true;
    do {
      again = false;
      const comp = store.ncomp;
      if (!comp) break;
      try {
        // Motion blur multiplies render time, so playback previews without it.
        const c = await R.renderComp(store.compId, store.frame, store.res, { motionBlur: !store.playing });
        if (canvas.width !== c.width || canvas.height !== c.height) {
          canvas.width = c.width;
          canvas.height = c.height;
          fit();
        }
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.drawImage(c, 0, 0);
        error.hidden = true;
      } catch (e) {
        error.textContent = `Can't draw this frame: ${e.message}`;
        error.hidden = false;
      }
      drawOverlay();
    } while (again);
    busy = false;
  }

  // Drag anywhere on the picture to move the selected layer.
  stage.addEventListener('pointerdown', (e) => {
    const L = ctx.selectedNorm();
    if (!L || e.button !== 0 || !store.ncomp) return;
    e.preventDefault();
    stage.setPointerCapture(e.pointerId);
    const byId = new Map(store.ncomp.layers.map((l) => [l.id, l]));
    const [a, b, c, d] = parentMatrix(L, byId);
    const det = a * d - b * c || 1;
    const start = valueAt(L.transform.position, store.frame - L.startOffset);
    const x0 = e.clientX, y0 = e.clientY, s = store.viewScale;
    const key = `drag:${L.id}:${Date.now()}`;
    const move = (ev) => {
      const dx = (ev.clientX - x0) / s, dy = (ev.clientY - y0) / s;
      // Screen delta -> parent space via the inverse of the parent's linear part.
      const lx = (d * dx - c * dy) / det, ly = (-b * dx + a * dy) / det;
      const v = [Math.round(start[0] + lx), Math.round(start[1] + ly)];
      ctx.commit((raw) => M.setValue(ctx.rawLayer(raw, L.id), ['transform', 'position'], store.frame, v), { coalesce: key, live: true });
    };
    const up = () => {
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      ctx.commit(() => {}, { coalesce: key });
    };
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
  });

  let playToken = 0;
  function play() {
    const comp = store.ncomp;
    if (!comp) return;
    store.playing = true;
    const token = ++playToken;
    const t0 = performance.now(), f0 = store.frame;
    const tick = async () => {
      if (!store.playing || token !== playToken) return;
      const c = store.ncomp;
      const f = (f0 + Math.floor(((performance.now() - t0) / 1000) * c.fps)) % c.duration;
      ctx.setFrame(f, { quiet: true });
      await draw();
      requestAnimationFrame(tick);
    };
    ctx.onPlayState();
    tick();
  }
  function stop() {
    store.playing = false;
    playToken++;
    ctx.onPlayState();
    ctx.setFrame(store.frame);
  }

  return { draw, drawOverlay, fit, play, stop, toggle: () => (store.playing ? stop() : play()) };
}
