// Keyframe evaluation and easing. Shared by Node and the browser renderer:
// keep this file free of Node or DOM APIs.

export const EASE_PRESETS = {
  linear: [0, 0, 1, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
};

/** Returns f(x) for a CSS-style cubic-bezier timing curve, x and f(x) in [0,1]. */
export function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t) => ((ax * t + bx) * t + cx) * t;
  const sy = (t) => ((ay * t + by) * t + cy) * t;
  const dx = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-9) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-9) break;
      t -= err / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 60; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-9) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

export function isAnimated(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.keyframes);
}

const HEX = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function isHexColor(v) {
  return typeof v === 'string' && HEX.test(v);
}

/** '#rgb' | '#rgba' | '#rrggbb' | '#rrggbbaa' -> [r, g, b, a] with a in [0,1]. */
export function parseColor(hex) {
  let h = hex.slice(1);
  if (h.length <= 4) h = [...h].map((c) => c + c).join('');
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
}

export function formatColor([r, g, b, a]) {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(4)})`;
}

export function toHex([r, g, b, a]) {
  const p = (x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return '#' + p(r) + p(g) + p(b) + (a < 1 ? p(a * 255) : '');
}

/** Any CSS color string the canvas accepts; hex colors get normalised to rgba(). */
export function cssColor(c) {
  return isHexColor(c) ? formatColor(parseColor(c)) : c;
}

export function easeFn(ease) {
  if (Array.isArray(ease)) return cubicBezier(...ease);
  const p = EASE_PRESETS[ease ?? 'linear'];
  return p === EASE_PRESETS.linear ? (x) => x : cubicBezier(...p);
}

export function lerp(a, b, u) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * u;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((x, i) => lerp(x, b[i], u));
  if (isHexColor(a) && isHexColor(b)) {
    const ca = parseColor(a), cb = parseColor(b);
    return toHex(ca.map((x, i) => x + (cb[i] - x) * u));
  }
  return u < 1 ? a : b;
}

/** An expression-driven value: {expr, value?, keyframes?}. */
export function isExpr(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.expr === 'string';
}

// Compiled expressions, attached by expr.js compileScene(). Kept outside the
// scene objects so scenes stay plain JSON.
const compiled = new WeakMap();
export function attachExpr(node, fn) {
  compiled.set(node, fn);
}

/** The value before any expression: keyframes at `frame`, else the plain value. */
export function baseValue(prop, frame) {
  return isExpr(prop) && !isAnimated(prop) ? prop.value : keyValueAt(prop, frame);
}

/**
 * Evaluates a constant, {keyframes:[{t,v,ease}]} or {expr, ...} at layer frame
 * `frame`. Keyframes must be sorted by t. An expression that was never compiled
 * (e.g. in the editor's own model code) yields its base value.
 */
export function valueAt(prop, frame) {
  if (isExpr(prop)) {
    const fn = compiled.get(prop);
    return fn ? fn(frame) : baseValue(prop, frame);
  }
  return keyValueAt(prop, frame);
}

/** Keyframe interpolation only (no expression). */
export function keyValueAt(prop, frame) {
  if (!isAnimated(prop)) return prop;
  const k = prop.keyframes;
  if (k.length === 0) return undefined;
  if (frame <= k[0].t) return k[0].v;
  const last = k[k.length - 1];
  if (frame >= last.t) return last.v;
  let i = 0;
  while (frame >= k[i + 1].t) i++;
  const a = k[i], b = k[i + 1];
  if (a.ease === 'hold') return a.v;
  const u = easeFn(a.ease)((frame - a.t) / (b.t - a.t));
  return lerp(a.v, b.v, u);
}
