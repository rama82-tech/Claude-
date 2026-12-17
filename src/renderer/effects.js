// Layer effects, applied to a comp-sized canvas holding the layer's pixels.
// Pixel sizes (blur radius, offsets) are in comp pixels, multiplied by the preview scale.
import { valueAt, cssColor } from '../interpolate.js';
import { newCanvas } from './canvas.js';

function filtered(src, filter) {
  const out = newCanvas(src.width, src.height);
  const x = out.getContext('2d');
  x.filter = filter;
  x.drawImage(src, 0, 0);
  return out;
}

function tint(src, color) {
  const out = newCanvas(src.width, src.height);
  const x = out.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, out.width, out.height);
  return out;
}

const EFFECTS = {
  blur(c, e, lt, s) {
    const r = valueAt(e.radius, lt) * s;
    return r > 0 ? filtered(c, `blur(${r}px)`) : c;
  },
  dropShadow(c, e, lt, s) {
    const [dx, dy] = valueAt(e.offset ?? [8, 8], lt);
    const blur = valueAt(e.blur ?? 8, lt);
    const color = cssColor(valueAt(e.color ?? '#00000099', lt));
    return filtered(c, `drop-shadow(${dx * s}px ${dy * s}px ${(blur * s) / 2}px ${color})`);
  },
  glow(c, e, lt, s) {
    const r = valueAt(e.radius ?? 12, lt) * s;
    const intensity = Math.max(0, valueAt(e.intensity ?? 1, lt));
    let halo = filtered(c, `blur(${r}px)`);
    if (e.color !== undefined) halo = tint(halo, cssColor(valueAt(e.color, lt)));
    const out = newCanvas(c.width, c.height);
    const x = out.getContext('2d');
    x.drawImage(c, 0, 0);
    x.globalCompositeOperation = 'lighter';
    for (let k = 0; k < intensity; k++) {
      x.globalAlpha = Math.min(1, intensity - k);
      x.drawImage(halo, 0, 0);
    }
    x.globalAlpha = 1;
    x.globalCompositeOperation = 'source-over';
    return out;
  },
  adjust(c, e, lt) {
    const v = (p, d) => valueAt(e[p] ?? d, lt);
    return filtered(c, `brightness(${v('brightness', 100)}%) contrast(${v('contrast', 100)}%) saturate(${v('saturation', 100)}%) hue-rotate(${v('hueRotate', 0)}deg)`);
  },
  fill(c, e, lt) {
    return tint(c, cssColor(valueAt(e.color, lt)));
  },
};

/** Runs effects in order; returns the resulting canvas (may be `c` itself). */
export function applyEffects(c, effects, lt, scale) {
  return effects.reduce((cur, e) => EFFECTS[e.type](cur, e, lt, scale), c);
}
