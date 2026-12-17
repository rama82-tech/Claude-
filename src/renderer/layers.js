// Draws one layer's content in layer space (the context already carries the
// layer's world matrix).
import { valueAt, cssColor } from '../interpolate.js';
import { newCanvas } from './canvas.js';

const GENERIC_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);

/** SVG path data for a rect/ellipse centered on the origin, or the given d string. */
export function geomD(kind, size = [100, 100], radius = 0, d = '') {
  if (kind === 'path') return d;
  const [w, h] = size;
  if (kind === 'ellipse') {
    const rx = w / 2, ry = h / 2;
    return `M${-rx},0A${rx},${ry} 0 1 0 ${rx},0A${rx},${ry} 0 1 0 ${-rx},0Z`;
  }
  const x = -w / 2, y = -h / 2;
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (r === 0) return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
  return `M${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h - r}A${r},${r} 0 0 1 ${x + w - r},${y + h}`
    + `H${x + r}A${r},${r} 0 0 1 ${x},${y + h - r}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}Z`;
}

let svgPath = null;
export function pathLength(d) {
  if (!svgPath) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.appendChild(svgPath);
    document.body.appendChild(svg);
  }
  svgPath.setAttribute('d', d);
  return svgPath.getTotalLength();
}

function fontString(L, lt) {
  const fam = L.fontFamily.includes(',') || GENERIC_FONTS.has(L.fontFamily) ? L.fontFamily : `"${L.fontFamily}"`;
  return `${L.fontStyle} ${L.fontWeight} ${valueAt(L.fontSize, lt)}px ${fam}`;
}

function drawShape(L, lt, x) {
  const g = L.shape;
  const d = geomD(g.kind, valueAt(g.size, lt), valueAt(g.radius ?? 0, lt), valueAt(g.d, lt));
  const path = new Path2D(d);
  if (L.fill !== undefined) {
    x.fillStyle = cssColor(valueAt(L.fill, lt));
    x.fill(path);
  }
  if (L.stroke) {
    const s = L.stroke;
    const ts = valueAt(s.trimStart ?? 0, lt), te = valueAt(s.trimEnd ?? 100, lt);
    x.strokeStyle = cssColor(valueAt(s.color, lt));
    x.lineWidth = valueAt(s.width ?? 2, lt);
    x.lineCap = s.cap ?? 'butt';
    x.lineJoin = s.join ?? 'miter';
    if (ts > 0 || te < 100) {
      const len = pathLength(d);
      const start = (Math.max(0, ts) / 100) * len, end = (Math.min(100, te) / 100) * len;
      if (end <= start) return;
      x.setLineDash([end - start, len + 1]);
      x.lineDashOffset = -start;
    }
    x.stroke(path);
    x.setLineDash([]);
  }
}

// Browsers snap glyphs to whole pixels, so slowly moving text would jitter.
// Draw it at a whole-pixel offset, then place that image at the exact
// fractional position (image drawing interpolates smoothly).
function drawText(L, lt, x) {
  const m = x.getTransform();
  const fx = m.e - Math.round(m.e), fy = m.f - Math.round(m.f);
  if (Math.abs(fx) < 1e-3 && Math.abs(fy) < 1e-3) return drawTextAt(L, lt, x);
  const off = newCanvas(x.canvas.width, x.canvas.height);
  const o = off.getContext('2d');
  o.setTransform(m.a, m.b, m.c, m.d, m.e - fx, m.f - fy);
  drawTextAt(L, lt, o);
  x.save();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.drawImage(off, fx, fy);
  x.restore();
}

function drawTextAt(L, lt, x) {
  const text = String(valueAt(L.text, lt));
  const size = valueAt(L.fontSize, lt);
  x.font = fontString(L, lt);
  x.letterSpacing = `${valueAt(L.tracking, lt)}px`;
  x.textAlign = 'left';
  x.textBaseline = 'middle';
  const lines = text.split('\n');
  const lh = size * L.lineHeight;
  let budget = Math.round((text.length * Math.max(0, Math.min(100, valueAt(L.reveal, lt)))) / 100);
  const fill = cssColor(valueAt(L.color, lt));
  const stroke = L.stroke && { color: cssColor(valueAt(L.stroke.color, lt)), width: valueAt(L.stroke.width ?? 2, lt) };
  lines.forEach((line, i) => {
    // Lay out from the full line so a typewriter reveal never shifts the text.
    const w = x.measureText(line).width;
    const x0 = L.align === 'center' ? -w / 2 : L.align === 'right' ? -w : 0;
    const y = (i - (lines.length - 1) / 2) * lh;
    const shown = line.slice(0, Math.max(0, budget));
    budget -= line.length + 1;
    if (!shown) return;
    if (stroke) {
      x.strokeStyle = stroke.color;
      x.lineWidth = stroke.width;
      x.lineJoin = 'round';
      x.strokeText(shown, x0, y);
    }
    x.fillStyle = fill;
    x.fillText(shown, x0, y);
  });
}

/**
 * @param env {{image(id): ImageBitmap, videoFrame(L, lt): Promise<ImageBitmap|null>, renderComp(id, frame, scale): Promise<HTMLCanvasElement>, comps, compFps, scale}}
 */
export async function drawContent(L, lt, x, env) {
  switch (L.type) {
    case 'solid':
      x.fillStyle = cssColor(valueAt(L.color, lt));
      x.fillRect(0, 0, L.size[0], L.size[1]);
      break;
    case 'shape':
      drawShape(L, lt, x);
      break;
    case 'text':
      drawText(L, lt, x);
      break;
    case 'image':
      x.drawImage(env.image(L.asset), 0, 0);
      break;
    case 'video': {
      const bmp = await env.videoFrame(L, lt);
      if (bmp) x.drawImage(bmp, 0, 0);
      break;
    }
    case 'scene3d':
      x.drawImage(await env.render3d(L, lt), 0, 0, L.size[0], L.size[1]);
      break;
    case 'precomp': {
      const inner = env.comps[L.composition];
      const innerFrame = (lt * inner.fps) / env.comp.fps;
      if (innerFrame < 0 || innerFrame >= inner.duration) break;
            // A layer already being sampled turns blur off inside; otherwise the precomp inherits it.
      const opts = env.sampled ? { motionBlur: false, sampled: true } : { inheritBlur: env.inheritBlur };
      x.drawImage(await env.renderComp(L.composition, innerFrame, env.scale, opts), 0, 0, inner.width, inner.height);
      break;
    }
  }
}

/** Natural content box size, used when anchor is null (auto-center). */
export function contentSize(L, env) {
  switch (L.type) {
    case 'solid': case 'scene3d': return L.size;
    case 'image': { const b = env.image(L.asset); return [b.width, b.height]; }
    case 'video': { const m = env.manifest.assets[L.asset]; return [m.width, m.height]; }
    case 'precomp': { const c = env.comps[L.composition]; return [c.width, c.height]; }
    default: return [0, 0];
  }
}
