// Fills and strokes: a colour, or a linear/radial gradient whose points are in layer space.
import { valueAt, cssColor, lerp } from '../interpolate.js';

export const isGradient = (p) => p !== null && typeof p === 'object' && typeof p.gradient === 'string';

/** A fill or stroke value at layer time `lt`: a colour, or a gradient with every field evaluated. */
export function paintAt(p, lt) {
  if (!isGradient(p)) return valueAt(p, lt);
  const out = { gradient: p.gradient, stops: p.stops.map((s) => ({ at: valueAt(s.at, lt), color: valueAt(s.color, lt) })) };
  for (const k of ['start', 'end', 'center', 'radius']) if (p[k] !== undefined) out[k] = valueAt(p[k], lt);
  return out;
}

/** Moves a resolved paint toward colour `c` by `u` (0..1): every stop of a gradient moves. */
export function mixPaint(p, c, u) {
  if (u <= 0) return p;
  return isGradient(p) ? { ...p, stops: p.stops.map((s) => ({ ...s, color: lerp(s.color, c, u) })) } : lerp(p, c, u);
}

/**
 * A canvas style for a resolved paint. `box` [x, y, w, h] is the content's box in layer space, used for the points a
 * gradient leaves out. `toLocal` maps layer-space points into the space `x` draws in (and `k` scales lengths), for
 * pieces drawn on their own, such as animated glyphs.
 */
export function canvasPaint(x, p, box, toLocal = (q) => q, k = 1) {
  if (!isGradient(p)) return cssColor(p);
  const [bx, by, bw, bh] = box;
  let g;
  if (p.gradient === 'linear') {
    const [s, e] = [p.start ?? [bx, by + bh / 2], p.end ?? [bx + bw, by + bh / 2]].map(toLocal);
    g = x.createLinearGradient(s[0], s[1], e[0], e[1]);
  } else {
    const c = toLocal(p.center ?? [bx + bw / 2, by + bh / 2]);
    const r = Math.max(1e-3, (p.radius ?? Math.max(bw, bh) / 2) * k);
    g = x.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
  }
  for (const s of [...p.stops].sort((a, b) => a.at - b.at)) g.addColorStop(Math.max(0, Math.min(100, s.at)) / 100, cssColor(s.color));
  return g;
}
