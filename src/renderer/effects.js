// Layer effects, applied to a comp-sized canvas holding the layer's pixels.
// Pixel sizes (blur radius, offsets) are in comp pixels, multiplied by the preview scale.
import { valueAt, cssColor, isHexColor, parseColor } from '../interpolate.js';
import { shaderPass } from './gl.js';
import { newCanvas } from './canvas.js';
import { isDeep } from './depth.js';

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

/**
 * The adjust effect on half-float pixels, for 16-bit scenes: Chromium runs CSS colour filters at 8 bits even on a
 * float canvas. Same maths and order as the CSS filter functions (brightness, contrast, saturate, hue-rotate on
 * straight colour, each clamped to 0..1).
 */
function adjustDeep(src, b, c, s, hue) {
  const w = src.width, h = src.height;
  const img = src.getContext('2d').getImageData(0, 0, w, h, { pixelFormat: 'rgba-float16' });
  const d = img.data;
  const k = Math.cos(hue), n = Math.sin(hue);
  const S = [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
  const H = [0.213 + k * 0.787 - n * 0.213, 0.715 - k * 0.715 - n * 0.715, 0.072 - k * 0.072 + n * 0.928,
    0.213 - k * 0.213 + n * 0.143, 0.715 + k * 0.285 + n * 0.140, 0.072 - k * 0.072 - n * 0.283,
    0.213 - k * 0.213 - n * 0.787, 0.715 - k * 0.715 + n * 0.715, 0.072 + k * 0.928 + n * 0.072];
  const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const doSat = s !== 1, doHue = hue !== 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] <= 0) continue;
    let r = cl((cl(d[i] * b) - 0.5) * c + 0.5), g = cl((cl(d[i + 1] * b) - 0.5) * c + 0.5), bl = cl((cl(d[i + 2] * b) - 0.5) * c + 0.5);
    if (doSat) [r, g, bl] = [cl(S[0] * r + S[1] * g + S[2] * bl), cl(S[3] * r + S[4] * g + S[5] * bl), cl(S[6] * r + S[7] * g + S[8] * bl)];
    if (doHue) [r, g, bl] = [cl(H[0] * r + H[1] * g + H[2] * bl), cl(H[3] * r + H[4] * g + H[5] * bl), cl(H[6] * r + H[7] * g + H[8] * bl)];
    d[i] = r; d[i + 1] = g; d[i + 2] = bl;
  }
  const out = newCanvas(w, h);
  out.getContext('2d').putImageData(img, 0, 0);
  return out;
}

const rgb01 = (hex) => parseColor(hex).slice(0, 3).map((v) => v / 255);
const pct = (v) => Math.max(0, Math.min(100, v)) / 100;

// ---- plugins: GLSL effect() functions wrapped into a full shader --------------------------------------------
let plugins = {};
/** Called with the asset manifest: effect assets carry their parsed plugin definition. */
export function setPlugins(assets) {
  plugins = Object.fromEntries(Object.entries(assets).filter(([, a]) => a.type === 'effect').map(([id, a]) => [id, a.def]));
}
const GLSL_TYPE = { number: 'float', color: 'vec4', vec2: 'vec2', choice: 'float' };
const pluginShaders = new Map();
function pluginShader(id, def) {
  if (!pluginShaders.has(id)) {
    const decl = Object.entries(def.params ?? {}).map(([n, p]) => `uniform ${GLSL_TYPE[p.type]} ${n};`).join('\n');
    pluginShaders.set(id, `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D src; uniform vec2 resolution; uniform float time; uniform float scale;
${decl}
out vec4 o;
vec4 pixel(vec2 at) { return texture(src, at); }
${def.shader}
void main() { vec4 c = clamp(effect(uv), 0.0, 1.0); o = vec4(c.rgb * c.a, c.a); }`);
  }
  return pluginShaders.get(id);
}


// ---- texture and edge effects ---------------------------------------------
// All work in comp pixels (p = pixel / scale), so a preview at any scale shows the same pattern.
const NOISE_LIB = `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// Fractal noise in 0..1: octaves of value noise, each twice as fine and half as strong.
float fbm(vec3 p, float octaves) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  for (int i = 0; i < 10; i++) {
    if (float(i) >= octaves) break;
    sum += vnoise(p) * amp; norm += amp; amp *= 0.5; p = p * 2.03 + vec3(11.7, 5.3, 0.0);
  }
  return sum / norm;
}`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D src; uniform vec2 resolution; uniform float scale; out vec4 o;`;

const NOISE = `${HEAD}
uniform float amount; uniform float colored; uniform float seed;
${NOISE_LIB}
void main() {
  vec4 c = texture(src, uv);
  vec2 px = floor(uv * resolution);
  vec3 n = vec3(hash3(vec3(px, seed)), hash3(vec3(px + 37.0, seed + 3.1)), hash3(vec3(px + 71.0, seed + 7.7)));
  if (colored < 0.5) n = vec3(n.x);
  vec3 col = clamp(c.rgb + (n - 0.5) * amount, 0.0, 1.0);
  o = vec4(col * c.a, c.a);
}`;

const TURBULENT = `${HEAD}
uniform float amount; uniform float size; uniform float complexity; uniform float evolution;
${NOISE_LIB}
void main() {
  vec2 p = uv * resolution / scale;
  vec3 q = vec3(p / max(size, 1.0), evolution);
  vec2 d = vec2(fbm(q, complexity), fbm(q + vec3(19.1, 7.3, 0.0), complexity)) - 0.5;
  vec2 at = (p + d * 2.0 * amount) * scale / resolution;
  vec4 c = texture(src, at);
  o = vec4(c.rgb * c.a, c.a);
}`;

const ROUGHEN = `${HEAD}
uniform float border; uniform float sharpness; uniform float size; uniform float complexity; uniform float evolution;
${NOISE_LIB}
void main() {
  vec2 p = uv * resolution / scale;
  vec4 c = texture(src, uv);
  // How much of the neighbourhood is solid: about 0.5 on an edge, 1 inside, 0 outside.
  float sum = c.a, n = 1.0, best = c.a; vec4 bestC = c;
  for (int ring = 1; ring <= 2; ring++) {
    float r = border * float(ring) * 0.5;
    for (int k = 0; k < 10; k++) {
      float a = 6.2831853 * (float(k) + 0.5 * float(ring)) / 10.0;
      vec4 s = texture(src, (p + r * vec2(cos(a), sin(a))) * scale / resolution);
      sum += s.a; n += 1.0;
      if (s.a > best) { best = s.a; bestC = s; }
    }
  }
  float cover = sum / n;
  float nz = fbm(vec3(p / max(size, 1.0), evolution), complexity);
  float v = cover + (nz - 0.5) * 1.3 * (1.0 - abs(cover * 2.0 - 1.0));
  float w = 0.5 / (1.0 + sharpness * 3.0);
  float a = smoothstep(0.5 - w, 0.5 + w, v) * max(c.a, best);
  vec3 col = c.a > 0.01 ? c.rgb : bestC.rgb;
  o = vec4(col * a, a);
}`;

const BLINDS = `${HEAD}
uniform float completion; uniform float direction; uniform float width; uniform float feather;
void main() {
  vec2 p = uv * resolution / scale;
  float a = radians(direction);
  float s = dot(p, vec2(-sin(a), cos(a)));
  float t = fract(s / max(width, 0.5));
  float f = max(feather / max(width, 0.5), 0.5 / max(width * scale, 1.0));
  float keep = smoothstep(completion - f, completion + f, t);
  if (completion <= 0.0) keep = 1.0;
  if (completion >= 1.0) keep = 0.0;
  vec4 c = texture(src, uv);
  float al = c.a * keep;
  o = vec4(c.rgb * al, al);
}`;

// Comic dot shading: the picture becomes a screen of dots on a grid turned by `angle`, each dot as big as the
// picture is dark (luma) or solid (alpha) at its cell's centre.
const HALFTONE = `${HEAD}
uniform float size; uniform float angle; uniform float useLuma; uniform float hasInk; uniform vec4 ink;
void main() {
  vec2 p = uv * resolution / scale;
  float a = radians(angle); mat2 rot = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 q = transpose(rot) * p;
  vec2 cq = (floor(q / size) + 0.5) * size;
  vec4 c = texture(src, (rot * cq) * scale / resolution);
  float y = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float v = clamp(c.a * (useLuma > 0.5 ? 1.0 - y : 1.0), 0.0, 1.0);
  // A dot covers as much of its cell as the picture is dark; past a round dot touching its neighbours (78.5%) it
  // grows on into the corners until the cell is solid.
  float r = v <= 0.7854 ? sqrt(v / 3.14159265) * size : mix(0.5, 0.7072, (v - 0.7854) / 0.2146) * size;
  float aa = 0.75 / scale;
  float dot_ = 1.0 - smoothstep(r - aa, r + aa, length(q - cq));
  if (v < 0.002) dot_ = 0.0;
  vec3 col = hasInk > 0.5 ? ink.rgb : c.rgb;
  float al = dot_ * (hasInk > 0.5 ? ink.a : 1.0);
  o = vec4(col * al, al);
}`;

// Out-of-register print: red and blue pulled apart in opposite directions.
const RGB_SPLIT = `${HEAD}
uniform vec2 offset;
void main() {
  vec2 d = offset * scale / resolution;
  vec4 r = texture(src, uv + d), g = texture(src, uv), b = texture(src, uv - d);
  float al = max(max(r.a, g.a), b.a);
  o = vec4(r.r * r.a, g.g * g.a, b.b * b.a, al);
}`;

const EFFECTS = {
  noise(c, e, lt, s) {
    const amount = pct(valueAt(e.amount ?? 10, lt));
    return amount > 0 ? shaderPass(c, NOISE, { resolution: [c.width, c.height], scale: s, amount, colored: e.colored ? 1 : 0, seed: Math.round(lt) % 9973 }) : c;
  },
  turbulentDisplace(c, e, lt, s) {
    const v = (k, d) => valueAt(e[k] ?? d, lt);
    return shaderPass(c, TURBULENT, { resolution: [c.width, c.height], scale: s, amount: v('amount', 50), size: v('size', 100),
      complexity: Math.max(1, Math.min(10, v('complexity', 1))), evolution: v('evolution', 0) / 90 });
  },
  roughenEdges(c, e, lt, s) {
    const v = (k, d) => valueAt(e[k] ?? d, lt);
    return shaderPass(c, ROUGHEN, { resolution: [c.width, c.height], scale: s, border: Math.max(0.5, v('border', 8)), sharpness: Math.max(0, v('sharpness', 1)),
      size: v('size', 30), complexity: Math.max(1, Math.min(10, v('complexity', 3))), evolution: v('evolution', 0) / 90 });
  },
  venetianBlinds(c, e, lt, s) {
    const v = (k, d) => valueAt(e[k] ?? d, lt);
    const completion = pct(v('completion', 0));
    if (completion <= 0) return c;
    return shaderPass(c, BLINDS, { resolution: [c.width, c.height], scale: s, completion, direction: v('direction', 0), width: v('width', 20), feather: v('feather', 0) });
  },
  halftone(c, e, lt, s) {
    const ink = e.color !== undefined ? valueAt(e.color, lt) : null;
    return shaderPass(c, HALFTONE, { resolution: [c.width, c.height], scale: s, size: Math.max(1, valueAt(e.size ?? 10, lt)), angle: valueAt(e.angle ?? 45, lt),
      useLuma: (e.source ?? 'luma') === 'luma' ? 1 : 0, hasInk: ink ? 1 : 0, ink: ink ? [...rgb01(ink), parseColor(ink)[3]] : [0, 0, 0, 1] });
  },
  rgbSplit(c, e, lt, s) {
    const [dx, dy] = valueAt(e.offset ?? [6, 0], lt);
    return dx || dy ? shaderPass(c, RGB_SPLIT, { resolution: [c.width, c.height], scale: s, offset: [dx, dy] }) : c;
  },
  plugin(c, e, lt, s, fps) {
    const def = plugins[e.plugin];
    if (!def) throw new Error(`plugin "${e.plugin}" is not loaded`);
    const u = { resolution: [c.width, c.height], time: lt / fps, scale: s };
    for (const [n, p] of Object.entries(def.params ?? {})) {
      const v = valueAt(e.params?.[n] ?? p.default, lt);
      u[n] = p.type === 'color' ? [...rgb01(v), parseColor(v)[3]] : p.type === 'choice' ? Math.max(0, p.options.indexOf(v)) : v;
    }
    try {
      return shaderPass(c, pluginShader(e.plugin, def), u);
    } catch (err) {
      throw new Error(`plugin "${e.plugin}": ${String(err.message).trim()}`);
    }
  },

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
    if (isDeep()) {
      return adjustDeep(c, v('brightness', 100) / 100, v('contrast', 100) / 100, v('saturation', 100) / 100, (v('hueRotate', 0) * Math.PI) / 180);
    }
    return filtered(c, `brightness(${v('brightness', 100)}%) contrast(${v('contrast', 100)}%) saturate(${v('saturation', 100)}%) hue-rotate(${v('hueRotate', 0)}deg)`);
  },
  fill(c, e, lt) {
    return tint(c, cssColor(valueAt(e.color, lt)));
  },
};

/** Runs effects in order; returns the resulting canvas (may be `c` itself). */
export function applyEffects(c, effects, lt, scale, fps = 30) {
  return effects.reduce((cur, e) => EFFECTS[e.type](cur, e, lt, scale, fps), c);
}
