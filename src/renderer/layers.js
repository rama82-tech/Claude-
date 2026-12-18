// Draws one layer's content in layer space (the context already carries the
// layer's world matrix).
import { valueAt, cssColor } from '../interpolate.js';
import { unitStyles } from '../textanim.js';
import { newCanvas } from './canvas.js';
import { paintAt, mixPaint, canvasPaint, isGradient } from './paint.js';
import { isFancy, outlineAt, shapesToD, shapesBox, trimShapes, svgToShapes } from '../pathops.js';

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

function drawShape(L, lt, x, fps = 30) {
  const g = L.shape;
  const outline = isFancy(g) ? outlineAt(g, lt, fps) : null;
  const d = outline ? shapesToD(outline) : geomD(g.kind, valueAt(g.size, lt), valueAt(g.radius ?? 0, lt), valueAt(g.d, lt));
  const path = new Path2D(d);
  let box;
  const boxOf = () => (box ??= outline ? shapesBox(outline) : g.kind === 'path' ? pathBox(d) : (([w, h]) => [-w / 2, -h / 2, w, h])(valueAt(g.size, lt)));
  const fill = L.fill !== undefined && ((p) => canvasPaint(x, p, isGradient(p) ? boxOf() : null))(paintAt(L.fill, lt));
  let stroke = null;
  if (L.stroke) {
    const s = L.stroke, sp = paintAt(s.color, lt);
    stroke = { style: canvasPaint(x, sp, isGradient(sp) ? boxOf() : null), width: valueAt(s.width ?? 2, lt), path };
    const ts = valueAt(s.trimStart ?? 0, lt), te = valueAt(s.trimEnd ?? 100, lt), trimmed = ts > 0 || te < 100;
    if (s.dash) {
      // Trim first (each subpath, as Lottie does), then dash what is left.
      if (trimmed) stroke.path = new Path2D(shapesToD(trimShapes(outline ?? svgToShapes(d), ts, te)));
      stroke.dash = s.dash;
      stroke.offset = valueAt(s.dashOffset ?? 0, lt);
    } else if (trimmed) {
      const len = pathLength(d);
      const start = (Math.max(0, ts) / 100) * len, end = (Math.min(100, te) / 100) * len;
      if (end <= start) stroke = null;
      else { stroke.dash = [end - start, len + 1]; stroke.offset = -start; }
    }
  }
  const once = () => {
    if (fill) { x.fillStyle = fill; x.fill(path); }
    if (stroke) {
      x.strokeStyle = stroke.style;
      x.lineWidth = stroke.width;
      x.lineCap = L.stroke.cap ?? 'butt';
      x.lineJoin = L.stroke.join ?? 'miter';
      x.setLineDash(stroke.dash ?? []);
      x.lineDashOffset = stroke.offset ?? 0;
      x.stroke(stroke.path);
      x.setLineDash([]);
    }
  };
  if (!L.repeat) return once();
  // Copies, last (furthest along) first so the first copy is in front.
  const r = L.repeat, t = r.transform ?? {};
  const copies = Math.ceil(valueAt(r.copies, lt)), offset = valueAt(r.offset ?? 0, lt);
  const [ax, ay] = valueAt(t.anchor ?? [0, 0], lt), [px, py] = valueAt(t.position ?? [0, 0], lt);
  const [sx, sy] = valueAt(t.scale ?? [100, 100], lt).map((v) => v / 100), rot = (valueAt(t.rotation ?? 0, lt) * Math.PI) / 180;
  const so = valueAt(r.startOpacity ?? 100, lt) / 100, eo = valueAt(r.endOpacity ?? 100, lt) / 100;
  const alpha = x.globalAlpha;
  for (let i = copies - 1; i >= 0; i--) {
    const k = i + offset;
    x.save();
    x.translate(px * k, py * k);
    x.translate(ax, ay);
    x.scale(Math.sign(sx) * Math.abs(sx) ** k, Math.sign(sy) * Math.abs(sy) ** k);
    x.rotate(rot * k);
    x.translate(-ax, -ay);
    x.globalAlpha = alpha * (copies === 1 ? so : so + ((eo - so) * i) / (copies - 1));
    once();
    x.restore();
  }
}

// Browsers snap glyphs to whole pixels, so slowly moving text would jitter.
// Draw it at a whole-pixel offset, then place that image at the exact
// fractional position (image drawing interpolates smoothly).
function drawText(L, lt, x) {
  if (L.animators?.length) return drawTextAt(L, lt, x); // glyphs are placed sub-pixel already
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
  // The words themselves change on whole frames: motion blur samples between
  // frames must not blend two different strings.
  const text = String(valueAt(L.text, Math.round(lt)));
  const size = valueAt(L.fontSize, lt);
  x.font = fontString(L, lt);
  x.letterSpacing = `${valueAt(L.tracking, lt)}px`;
  x.textAlign = 'left';
  x.textBaseline = 'middle';
  const lines = text.split('\n');
  const lh = size * L.lineHeight;
  let budget = Math.round((text.length * Math.max(0, Math.min(100, valueAt(L.reveal, lt)))) / 100);
  // The text's box, which a gradient spans unless it gives its own points.
  const maxW = Math.max(0, ...lines.map((l) => x.measureText(l).width));
  const box = [L.align === 'center' ? -maxW / 2 : L.align === 'right' ? -maxW : 0, -(lines.length * lh) / 2, maxW, lines.length * lh];
  const fillPaint = paintAt(L.color, lt);
  const strokePaint = L.stroke && paintAt(L.stroke.color, lt);
  const strokeWidth = L.stroke && valueAt(L.stroke.width ?? 2, lt);
  if (L.animators?.length) return drawAnimatedText(L, lt, x, { text, lines, lh, shownChars: budget, fillPaint, strokePaint, strokeWidth, box });
  const fill = canvasPaint(x, fillPaint, box);
  const stroke = L.stroke && { color: canvasPaint(x, strokePaint, box), width: strokeWidth };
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

// ---- text animators ------------------------------------------------------------

let sprite = null;
/**
 * Draws one glyph centred on the origin of the current transform. It is
 * rasterised at a whole-pixel origin into a scratch canvas at the device
 * resolution, then drawn as an image, so it moves and rotates smoothly.
 */
function drawGlyph(x, ch, fill, stroke, blurPx) {
  const m = x.getTransform();
  const k = Math.max(0.05, Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)));
  const met = x.measureText(ch);
  const pad = (stroke ? stroke.width : 0) + 2 + blurPx * 3;
  const gx = -met.width / 2; // the glyph is drawn centred on its advance
  const left = met.actualBoundingBoxLeft - gx + pad, right = met.actualBoundingBoxRight + gx + pad;
  const up = met.actualBoundingBoxAscent + pad, down = met.actualBoundingBoxDescent + pad;
  const w = Math.ceil((left + right) * k), h = Math.ceil((up + down) * k);
  if (w <= 0 || h <= 0 || w * h > 16e6) return;
  sprite ??= document.createElement('canvas');
  if (sprite.width < w || sprite.height < h) {
    sprite.width = Math.max(sprite.width, w);
    sprite.height = Math.max(sprite.height, h);
  }
  const s = sprite.getContext('2d');
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.clearRect(0, 0, Math.min(sprite.width, w + 2), Math.min(sprite.height, h + 2)); // smoothing reads one pixel past the edge
  const ox = Math.round(left * k), oy = Math.round(up * k);
  s.setTransform(k, 0, 0, k, ox, oy);
  s.font = x.font;
  s.letterSpacing = '0px';
  s.textAlign = 'left';
  s.textBaseline = 'middle';
  if (stroke) {
    s.strokeStyle = typeof stroke.color === 'function' ? stroke.color(s) : stroke.color;
    s.lineWidth = stroke.width;
    s.lineJoin = 'round';
    s.strokeText(ch, gx, 0);
  }
  s.fillStyle = typeof fill === 'function' ? fill(s) : fill;
  s.fillText(ch, gx, 0);
  x.save();
  x.scale(1 / k, 1 / k);
  if (blurPx > 0) x.filter = `blur(${blurPx * k}px)`;
  x.drawImage(sprite, 0, 0, w, h, -ox, -oy, w, h);
  x.restore();
}

function drawAnimatedText(L, lt, x, { text, lines, lh, shownChars, fillPaint, strokePaint, strokeWidth, box }) {
  const styles = unitStyles(L.animators, text, lt);
  let gi = 0;
  lines.forEach((line, li) => {
    // Advances from prefix widths keep the font's kerning; animator tracking adds to them.
    const adv = [];
    let prev = 0;
    for (let k = 0; k < line.length; k++) {
      const wk = x.measureText(line.slice(0, k + 1)).width;
      adv.push(wk - prev);
      prev = wk;
    }
    const total = adv.reduce((a, b, k) => a + b + styles[gi + k].track, 0);
    let cx = L.align === 'center' ? -total / 2 : L.align === 'right' ? -total : 0;
    const y = (li - (lines.length - 1) / 2) * lh;
    for (let k = 0; k < line.length; k++) {
      const idx = gi + k, st = styles[idx], ch = line[k];
      const mid = cx + adv[k] / 2;
      cx += adv[k] + st.track;
      if (idx >= shownChars || /\s/.test(ch) || st.alpha <= 0) continue;
      let color = fillPaint;
      for (const [c, amt] of st.colors) color = mixPaint(color, c, amt);
      // Each glyph is drawn in its own space; a gradient keeps its layer-space points by mapping them into it.
      const tx = mid + st.dx, ty = y + st.dy, rad = ((st.rot || 0) * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
      const toLocal = ([px, py]) => [(cos * (px - tx) + sin * (py - ty)) / st.sx, (-sin * (px - tx) + cos * (py - ty)) / st.sy];
      const lenScale = 1 / Math.sqrt(Math.abs(st.sx * st.sy) || 1);
      const style = (p) => (isGradient(p) ? (ctx) => canvasPaint(ctx, p, box, toLocal, lenScale) : cssColor(p));
      const stroke = strokePaint && { color: style(strokePaint), width: strokeWidth };
      x.save();
      x.translate(tx, ty);
      if (st.rot) x.rotate((st.rot * Math.PI) / 180);
      if (st.sx !== 1 || st.sy !== 1) x.scale(st.sx, st.sy);
      x.globalAlpha *= st.alpha;
      if (Math.abs(st.sx) > 1e-4 && Math.abs(st.sy) > 1e-4) drawGlyph(x, ch, style(color), stroke, Math.max(0, st.blur));
      x.restore();
    }
    gi += line.length + 1;
  });
}

/**
 * @param env {{image(id): ImageBitmap, videoFrame(L, lt): Promise<ImageBitmap|null>, renderComp(id, frame, scale): Promise<HTMLCanvasElement>, comps, compFps, scale}}
 */
export async function drawContent(L, lt, x, env) {
  switch (L.type) {
    case 'solid':
      x.fillStyle = canvasPaint(x, paintAt(L.color, lt), [0, 0, L.size[0], L.size[1]]);
      x.fillRect(0, 0, L.size[0], L.size[1]);
      break;
    case 'shape':
      drawShape(L, lt, x, env?.comp?.fps);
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
      const innerFrame = L.timeRemap !== undefined ? valueAt(L.timeRemap, lt) * inner.fps : (lt * inner.fps) / env.comp.fps;
      if (innerFrame < 0 || innerFrame >= inner.duration) break;
            // A layer already being sampled turns blur off inside; otherwise the precomp inherits it.
      const opts = env.sampled ? { motionBlur: false, sampled: true } : { inheritBlur: env.inheritBlur };
      x.drawImage(await env.renderComp(L.composition, innerFrame, env.scale, opts), 0, 0, inner.width, inner.height);
      break;
    }
  }
}

/** SVG path bounds [x, y, w, h]. */
function pathBox(d) {
  pathLength('M0,0');
  svgPath.setAttribute('d', d);
  const b = svgPath.getBBox();
  return [b.x, b.y, b.width, b.height];
}

/**
 * Where a layer's picture lies in layer space, [x, y, w, h], for warping it
 * (puppet pins). Includes room for strokes; null for layers without a picture.
 */
export function contentBounds(L, lt, env) {
  switch (L.type) {
    case 'shape': {
      const g = L.shape;
      const sw = L.stroke ? valueAt(L.stroke.width ?? 2, lt) / 2 + 1 : 1;
      const [x, y, w, h] = isFancy(g) ? shapesBox(outlineAt(g, lt, env?.comp?.fps)) : g.kind === 'path' ? pathBox(valueAt(g.d, lt)) : (([w0, h0]) => [-w0 / 2, -h0 / 2, w0, h0])(valueAt(g.size ?? [100, 100], lt));
      return [x - sw, y - sw, w + 2 * sw, h + 2 * sw];
    }
    case 'text': {
      const x = newCanvas(1, 1).getContext('2d');
      const size = valueAt(L.fontSize, lt);
      x.font = fontString(L, lt);
      x.letterSpacing = `${valueAt(L.tracking, lt)}px`;
      const lines = String(valueAt(L.text, Math.round(lt))).split('\n');
      const w = Math.max(1, ...lines.map((s) => x.measureText(s).width));
      const h = lines.length * size * L.lineHeight;
      const m = size * 0.35 + (L.stroke ? valueAt(L.stroke.width ?? 2, lt) : 0);
      const x0 = L.align === 'center' ? -w / 2 : L.align === 'right' ? -w : 0;
      return [x0 - m, -h / 2 - m, w + 2 * m, h + 2 * m];
    }
    case 'null': return null;
    default: return [0, 0, ...contentSize(L, env)];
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
