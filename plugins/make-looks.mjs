// Writes the photo-look plugins (film, flash, cinematic, mono-grid). Run: node plugins/make-looks.mjs
import { writeFileSync } from 'node:fs';
const HASH = `float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;
const write = (id, p) => writeFileSync(`${import.meta.dirname}/${id}.json`, JSON.stringify(p, null, 2) + '\n');

write('film', {
  name: 'Film',
  description: 'Analogue film: a soft filmic curve, the colour of a film stock, red halation around highlights, grain that changes every frame, vignette and an optional light leak.',
  params: {
    stock: { type: 'choice', options: ['warm 400', 'cool 800', 'faded'], default: 'warm 400' },
    grain: { type: 'number', default: 0.5, min: 0, max: 1 },
    halation: { type: 'number', default: 0.5, min: 0, max: 1, description: 'red glow bleeding around bright areas' },
    fade: { type: 'number', default: 0.2, min: 0, max: 1, description: 'lifted blacks' },
    vignette: { type: 'number', default: 0.4, min: 0, max: 1 },
    leak: { type: 'number', default: 0, min: 0, max: 1, description: 'warm light leak drifting in from the edge' },
  },
  shader: `${HASH}
vec4 effect(vec2 uv) {
  vec4 c = pixel(uv);
  vec3 col = c.rgb;
  // Halation: bright neighbours bleed a red-orange glow, as light scatters back through the film base.
  vec2 px = scale / resolution;
  vec3 h = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    float a = float(i) * 2.39996, r = sqrt(float(i) + 0.5) / 4.9 * 16.0;
    vec3 s = pixel(uv + vec2(cos(a), sin(a)) * r * px).rgb;
    h += vec3(1.0, 0.32, 0.12) * max(luma(s) - 0.68, 0.0) / 0.32;
  }
  col += halation * h / 24.0 * 0.7;
  float l = luma(col);
  if (stock < 0.5) { col *= vec3(1.06, 1.0, 0.88); col = mix(col, col * vec3(0.9, 1.03, 0.97), (1.0 - l) * 0.8); }
  else if (stock < 1.5) { col *= vec3(0.93, 1.0, 1.08); col = mix(col, col * vec3(1.0, 0.95, 1.08), (1.0 - l) * 0.8); }
  else { col = mix(vec3(l), col, 0.65) * vec3(1.05, 1.0, 0.92); }
  col = clamp(col, 0.0, 1.0);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.55);               // gentle S curve
  float lift = (fade + (stock > 1.5 ? 0.5 : 0.0)) * 0.13;
  col = mix(vec3(lift), vec3(1.0 - lift * 0.4), col);                 // lifted blacks, soft whites
  // Light leak: a warm glow drifting along the right edge.
  float t = time * 0.35;
  vec2 lp = vec2(1.05, 0.35 + 0.25 * sin(t));
  float lk = exp(-length((uv - lp) * vec2(2.2, 1.4)) * 2.6);
  col = 1.0 - (1.0 - col) * (1.0 - leak * lk * vec3(1.0, 0.45, 0.15) * 1.3);
  // Vignette.
  vec2 d = uv - 0.5;
  col *= 1.0 - vignette * 0.9 * dot(d, d) * 1.6;
  // Grain: strongest in the midtones, a new pattern every frame.
  vec2 gp = floor(uv * resolution / scale / 1.4);
  float f = floor(time * 24.0);
  float g = hash(gp + f * vec2(13.1, 7.7)) + hash(gp * 1.37 + 5.3 + f) - 1.0;
  col += g * grain * 0.13 * (1.0 - abs(luma(col) - 0.5) * 1.1);
  return vec4(clamp(col, 0.0, 1.0), c.a);
}`,
});

write('flash', {
  name: 'Direct flash',
  description: 'On-camera flash at night: the subject is lit hard and bright, the background falls to dark, colours and skin pop, edges get crisp.',
  params: {
    center: { type: 'vec2', default: [0.5, 0.42], description: 'where the flash hits hardest (0–1 of the frame, from top left)' },
    power: { type: 'number', default: 0.7, min: 0, max: 1 },
    falloff: { type: 'number', default: 0.85, min: 0, max: 1, description: 'how fast the background goes dark' },
    pop: { type: 'number', default: 0.6, min: 0, max: 1, description: 'contrast, saturation and sharpness' },
    warmth: { type: 'number', default: 0.3, min: -1, max: 1 },
  },
  shader: `${HASH}
vec4 effect(vec2 uv) {
  vec4 c = pixel(uv);
  vec2 px = scale / resolution;
  // Sharpen: subtract a small blur.
  vec3 b = (pixel(uv + vec2(px.x, 0.0)).rgb + pixel(uv - vec2(px.x, 0.0)).rgb + pixel(uv + vec2(0.0, px.y)).rgb + pixel(uv - vec2(0.0, px.y)).rgb) * 0.25;
  vec3 col = c.rgb + (c.rgb - b) * pop * 1.4;
  // The flash: bright near the subject, falling off with distance as the inverse square law does.
  vec2 d = (uv - center) * vec2(resolution.x / resolution.y, 1.0);
  float r = length(d);
  float light = (1.0 + power * 0.55 * exp(-r * r * 5.0)) * mix(1.0, 0.1, falloff * smoothstep(0.1, 0.65, r));
  col *= light;
  // Punchy contrast and saturation; highlights roll off toward the hot white of a flash.
  float l = luma(col);
  col = mix(vec3(l), col, 1.0 + pop * 0.45);
  col = (col - 0.5) * (1.0 + pop * 0.35) + 0.5;
  col = (1.0 - exp(-max(col, 0.0) * 1.6)) / (1.0 - exp(-1.6));
  col *= vec3(1.0 + warmth * 0.06, 1.0, 1.0 - warmth * 0.08);
  return vec4(clamp(col, 0.0, 1.0), c.a);
}`,
});

write('cinematic', {
  name: 'Cinematic',
  description: 'A film grade: teal shadows and warm highlights with skin tones protected, a contrast curve, letterbox bars, blue anamorphic streaks on bright lights, vignette.',
  params: {
    grade: { type: 'number', default: 0.7, min: 0, max: 1, description: 'strength of the teal and orange split' },
    contrast: { type: 'number', default: 0.5, min: 0, max: 1 },
    aspect: { type: 'number', default: 0, min: 0, max: 4, description: 'letterbox bars for this aspect ratio, e.g. 2.39; 0 for none' },
    streaks: { type: 'number', default: 0.5, min: 0, max: 1, description: 'horizontal flares from bright lights' },
    vignette: { type: 'number', default: 0.5, min: 0, max: 1 },
  },
  shader: `${HASH}
vec4 effect(vec2 uv) {
  vec4 c = pixel(uv);
  vec3 col = c.rgb;
  float l = luma(col);
  // Skin (orange hues) keeps its colour; everything else is split toward teal shadows and warm highlights.
  float skin = smoothstep(0.08, 0.0, abs(atan(col.g - col.b, col.r - col.g) - 0.75)) * smoothstep(0.05, 0.2, col.r - col.b);
  // Split toning: shadows pushed toward teal, highlights toward orange.
  float sh = 1.0 - smoothstep(0.0, 0.6, l), hi = smoothstep(0.4, 1.0, l);
  vec3 tone = vec3(-0.10, 0.03, 0.10) * sh * 1.6 + vec3(0.10, 0.02, -0.09) * hi * 1.2;
  col = mix(vec3(l), col, 0.85) + tone * grade * (1.0 - skin * 0.6);
  // Contrast curve around the middle grey.
  col = clamp(col, 0.0, 1.0);
  col = mix(col, col * col * (3.0 - 2.0 * col), contrast);
  // Anamorphic streaks: bright points smeared sideways in blue.
  vec2 px = scale / resolution;
  vec3 s = vec3(0.0);
  for (int i = -12; i <= 12; i++) {
    vec3 q = pixel(uv + vec2(float(i) * 14.0 * px.x, 0.0)).rgb;
    s += max(luma(q) - 0.8, 0.0) * (1.0 - abs(float(i)) / 13.0);
  }
  col += streaks * s * vec3(0.25, 0.5, 1.0) * 0.35;
  vec2 d = uv - 0.5;
  col *= 1.0 - vignette * 0.8 * dot(d * vec2(1.0, 1.3), d * vec2(1.0, 1.3)) * 2.0;
  // Letterbox.
  if (aspect > 0.0) {
    float h = (resolution.x / resolution.y) / aspect;
    if (abs(uv.y - 0.5) > h * 0.5) col = vec3(0.0);
  }
  return vec4(clamp(col, 0.0, 1.0), c.a);
}`,
});

write('mono-grid', {
  name: 'Mono grid',
  description: 'Hard black-and-white, optionally inverted like a negative, with a soft glow and a technical grid of lines, crosses and dots on top.',
  params: {
    invert: { type: 'number', default: 0, min: 0, max: 1, description: '1 shows the picture as a negative' },
    contrast: { type: 'number', default: 0.6, min: 0, max: 1 },
    glow: { type: 'number', default: 0.4, min: 0, max: 1 },
    grid: { type: 'number', default: 40, min: 4, max: 400, description: 'grid spacing in px' },
    lines: { type: 'number', default: 0.12, min: 0, max: 1, description: 'opacity of the grid' },
  },
  shader: `${HASH}
vec4 effect(vec2 uv) {
  vec4 c = pixel(uv);
  vec2 px = scale / resolution;
  float l = luma(c.rgb);
  // Glow: the bright parts spread softly.
  float g = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996, r = sqrt(float(i) + 0.5) * 6.0;
    g += luma(pixel(uv + vec2(cos(a), sin(a)) * r * px).rgb);
  }
  g /= 16.0;
  l = (l - 0.5) * (1.0 + contrast * 1.8) + 0.5;
  l = clamp(l, 0.0, 1.0);
  l = mix(l, 1.0 - l, invert);
  float gg = mix(g, 1.0 - g, invert);
  l = 1.0 - (1.0 - l) * (1.0 - glow * smoothstep(0.45, 1.0, gg) * 0.8);
  // Film-like speckle so flat areas are not dead.
  l += (hash(floor(uv * resolution / scale)) - 0.5) * 0.05;
  // Grid: thin lines, a cross at every other intersection, a dot in every other cell.
  vec2 p = uv * resolution / scale;
  vec2 m = mod(p, grid);
  float line = step(min(m.x, m.y), 1.0);
  vec2 cell = floor(p / grid);
  vec2 q = p - (floor(p / (grid * 2.0) + 0.5) * grid * 2.0);
  float cross = step(abs(q.x), 1.0) * step(abs(q.y), 7.0) + step(abs(q.y), 1.0) * step(abs(q.x), 7.0);
  vec2 cc = m - grid * 0.5;
  float dotm = step(length(cc), 1.6) * step(0.5, mod(cell.x + cell.y, 2.0));
  float mark = max(line * 0.5, max(min(cross, 1.0), dotm));
  l = mix(l, 1.0, mark * lines * 2.5 * (1.0 - l * 0.5));
  return vec4(vec3(clamp(l, 0.0, 1.0)), c.a);
}`,
});
console.log('ok');
