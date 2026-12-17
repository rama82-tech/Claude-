// Layer effects, applied to a comp-sized canvas holding the layer's pixels.
// Pixel sizes (blur radius, offsets) are in comp pixels, multiplied by the preview scale.
import { valueAt, cssColor, isHexColor, parseColor } from '../interpolate.js';
import { shaderPass } from './gl.js';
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

// ---- keying -----------------------------------------------------------------
// Color difference keyer: "screen-ness" r = (P[d] - max(other two)) / (K[d] - max(other two of K)),
// where d is the key color's dominant channel. r = 1 is pure screen, 0 is neutral; pixels of
// other hues (yellow or cyan against green) score 0 and are kept.
const CHROMA_KEY = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D src;
uniform vec3 key; uniform vec3 sel; uniform float lo; uniform float hi; uniform float spill; uniform float strength;
out vec4 o;
float screenness(vec3 c) {
  float d = dot(c, sel);
  vec3 rest = c * (1.0 - sel);
  float m = max(max(rest.r, rest.g), rest.b);
  return d - m;
}
void main() {
  vec4 c = texture(src, uv);
  float r = screenness(c.rgb) / max(screenness(key), 0.05);
  float a = c.a * (1.0 - smoothstep(lo, hi, r) * strength);
  vec3 col = c.rgb;
  // spill: pull the key channel down toward the others. Up to 50 the cap is the stronger other channel (keeps
  // yellows and cyans); toward 100 it moves to their average, which also clears edges where a coloured light met the screen.
  vec3 rest = col * (1.0 - sel);
  float lim = mix(max(max(rest.r, rest.g), rest.b), (rest.r + rest.g + rest.b) * 0.5, clamp(spill * 2.0 - 1.0, 0.0, 1.0));
  float d = dot(col, sel);
  col = col - sel * (d - mix(d, min(d, lim), spill));
  o = vec4(col * a, a);
}`;

const LUMA_KEY = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D src;
uniform float lo; uniform float hi; uniform float dark;
out vec4 o;
void main() {
  vec4 c = texture(src, uv);
  float y = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float keep = smoothstep(lo, hi, y);
  if (dark < 0.5) keep = 1.0 - keep;
  float a = c.a * keep;
  o = vec4(c.rgb * a, a);
}`;

const rgb01 = (hex) => parseColor(hex).slice(0, 3).map((v) => v / 255);
const pct = (v) => Math.max(0, Math.min(100, v)) / 100;

const EFFECTS = {
  chromaKey(c, e, lt) {
    const color = valueAt(e.color ?? '#00ff00', lt);
    const key = isHexColor(color) ? rgb01(color) : [0, 1, 0];
    const dom = key.indexOf(Math.max(...key));
    const sel = [0, 0, 0];
    sel[dom] = 1;
    const tol = pct(valueAt(e.tolerance ?? 30, lt)), soft = pct(valueAt(e.softness ?? 20, lt));
    // r >= 1 - tol is removed; it fades back in over `soft` below that.
    const hi = 1 - tol, lo = hi - Math.max(soft, 0.001);
    return shaderPass(c, CHROMA_KEY, { key, sel, lo, hi, spill: pct(valueAt(e.spill ?? 50, lt)), strength: 1 });
  },
  lumaKey(c, e, lt) {
    const t = pct(valueAt(e.threshold ?? 50, lt)), soft = pct(valueAt(e.softness ?? 10, lt));
    const dark = (e.remove ?? 'dark') === 'dark';
    // remove dark: keep luminance above the threshold; remove light: keep below.
    const lo = t - soft / 2, hi = lo + Math.max(soft, 0.001);
    return shaderPass(c, LUMA_KEY, { lo, hi, dark: dark ? 1 : 0 });
  },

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
