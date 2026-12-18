// Animates the scene that `strata import-psd poster.psd` wrote, the way an agent would: by editing the JSON.
// Every layer keeps the position the designer gave it; the animation moves things in from elsewhere and settles there.
// Run it on a fresh import (build.sh does): it edits poster.json in place.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = join(import.meta.dirname, 'poster.json');
const s = JSON.parse(readFileSync(file, 'utf8'));
const comp = s.compositions.main;
comp.duration = 150;
comp.motionBlur = { samples: 10, shutter: 180 };
const W = comp.width, H = comp.height, HORIZON = 470, LAND = 60; // LAND: the frame the title hits
const L = Object.fromEntries(comp.layers.map((l) => [l.id, l]));
const OUT = [0.16, 1, 0.3, 1]; // a quick start that glides to rest
/** Keys `prop` from `from` (an offset added to the layer's own value) to its own value. */
const enter = (layer, prop, offset, t0, t1, ease = OUT) => {
  const v = layer.transform[prop] ?? (prop === 'scale' ? [100, 100] : prop === 'opacity' ? 100 : [0, 0]);
  const start = Array.isArray(v) ? v.map((x, i) => x + offset[i]) : v + offset;
  layer.transform[prop] = { keyframes: [{ t: t0, v: start, ease }, { t: t1, v }] };
};
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

s.assets.split = { type: 'effect', src: '../../plugins/rgb-split.json' };
s.assets.lines = { type: 'effect', src: '../../plugins/scanlines.json' };

// A camera: every layer hangs from this null. It pushes in slowly and kicks when the title lands.
const cam = {
  id: 'cam', type: 'null',
  transform: {
    anchor: [W / 2, H / 2],
    position: { expr: `let k = frame - ${LAND}\nvalue + (k > 0 && k < 18 ? [sin(k * 2.9), cos(k * 3.7)] * 16 * exp(-k * 0.28) : [0, 0])`, value: [W / 2, H / 2] },
    scale: { keyframes: [{ t: 0, v: [100, 100], ease: 'easeInOut' }, { t: 150, v: [105, 105] }] },
  },
};

// The sky breathes in; the sun rises behind the ridges with rolling scanlines and a pulsing glow.
enter(L.sky, 'scale', [8, 8], 0, 150, 'easeOut');
enter(L.sun, 'position', [0, 260], 0, 70);
L.sun.effects = [
  { type: 'plugin', plugin: 'lines', params: { spacing: 5, strength: 0.25, speed: 18 } },
  { type: 'glow', radius: { expr: '40 + 8 * sin(time * 5)', value: 40 }, color: '#ff4f8b', intensity: 0.9 },
];
enter(L['far-ridge'], 'position', [0, 140], 8, 60);
enter(L['near-ridge'], 'position', [0, 180], 14, 66);
L.grid.transform.opacity = { keyframes: [{ t: 6, v: 0, ease: 'easeOut' }, { t: 30, v: 100 }] };

// Stars that twinkle, fading toward the pink of the horizon.
const stars = Array.from({ length: 60 }, (_, i) => {
  const x = rand() * W, y = Math.pow(rand(), 1.4) * 300, r = 1 + rand() * 2.2;
  return {
    id: `star${i}`, type: 'shape', shape: { kind: 'ellipse', size: [r, r] }, fill: '#fff4fb',
    transform: {
      position: [Math.round(x), Math.round(y)],
      opacity: { expr: `linear(frame, 0, 30, 0, 1) * (0.55 + 0.45 * noise(time * 2.5 + ${(i * 7.3).toFixed(1)})) * ${Math.round(100 - y / 3.5)}`, value: 100 },
    },
  };
});
const shootingStar = {
  id: 'shooting-star', type: 'shape', in: 96, out: 124,
  shape: { kind: 'path', d: 'M 0 0 L 360 120' },
  stroke: {
    color: '#ffffff', width: 2.5, cap: 'round',
    trimEnd: { keyframes: [{ t: 96, v: 0, ease: 'easeOut' }, { t: 110, v: 100 }] },
    trimStart: { keyframes: [{ t: 100, v: 0, ease: 'easeIn' }, { t: 122, v: 100 }] },
  },
  transform: { position: [150, 40] },
  effects: [{ type: 'glow', radius: 10, color: '#9fd3ff', intensity: 1.2 }],
};

// The floor rushes toward us: lines across the ground plane, each at depth z, moving closer every frame.
// On screen a line sits at y = horizon + (bottom - horizon) / z, so far lines crowd together and near ones fly past.
const ROWS = 26;
const floor = Array.from({ length: ROWS }, (_, i) => {
  const depth = `let z = 0.92 + ((((${i} - frame * 0.11) % ${ROWS}) + ${ROWS}) % ${ROWS}) / 0.9\nlet d = 1 / z\n`;
  return {
    id: `floor${i}`, type: 'solid', size: [W, 2],
    color: { expr: `${depth}linear(d, 0, 1, '#7a3bff', '#ff4fd8')`, value: '#ff4fd8' },
    transform: {
      position: { expr: `${depth}[${W / 2}, ${HORIZON} + d * ${H - HORIZON}]`, value: [W / 2, H] },
      scale: { expr: `${depth}[100, max(50, d * 150)]`, value: [100, 100] },
      opacity: { expr: `${depth}clamp(d * 5, 0, 1) * layer('grid').opacity`, value: 100 },
    },
  };
});
const horizonGlow = {
  id: 'horizon-glow', type: 'shape', shape: { kind: 'ellipse', size: [1500, 26] }, fill: '#ff4fd8', blendMode: 'add',
  transform: { position: [W / 2, HORIZON + 2], opacity: { expr: 'linear(frame, 20, 60, 0, 1) * (70 + 15 * sin(time * 5))', value: 70 } },
  effects: [{ type: 'blur', radius: 14 }],
};

// The title slams down letter by letter, the RGB split flaring on impact, then settling to a faint edge.
L.headline.animators = [{ stagger: { from: LAND - 14, duration: 9, delay: 1, order: 'center', ease: 'easeIn' }, position: [0, -140], scale: [260, 260], opacity: 0, blur: 16 }];
// After it settles, a neon highlight sweeps across the letters, lifting them as it passes.
L.headline.animators.push({
  range: { start: 0, end: 30, shape: 'smooth', offset: { keyframes: [{ t: 84, v: -30, ease: 'easeInOut' }, { t: 114, v: 100 }] } },
  color: '#3fefff', position: [0, -8],
});
L.headline.effects = [
  { type: 'plugin', plugin: 'split', params: {
    amount: { expr: `linear(frame, ${LAND}, ${LAND + 30}, 46, 3) + (frame % 29 < 2 && frame > ${LAND + 30} ? 12 : 0)` },
    angle: { expr: 'wiggle(1.5, 25)', value: 8 },
  } },
  { type: 'glow', radius: 18, color: '#ff4fd8', intensity: 0.7 },
];
const flash = {
  id: 'flash', type: 'solid', color: '#ffd6f2', blendMode: 'add', in: LAND - 1, out: LAND + 14,
  transform: { position: [W / 2, H / 2], opacity: { keyframes: [{ t: LAND - 1, v: 0 }, { t: LAND, v: 42, ease: 'easeOut' }, { t: LAND + 13, v: 0 }] } },
};
L.tagline.animators = [{ based: 'words', stagger: { from: 80, duration: 16, delay: 3 }, position: [0, 14], opacity: 0, blur: 6 }];

// Stack (index 0 is the top), and hang everything from the camera.
const pick = (...ids) => ids.map((id) => L[id]);
comp.layers = [
  flash, L.tagline, L.headline, shootingStar, horizonGlow,
  ...floor, ...pick('grid', 'mountains', 'near-ridge', 'far-ridge', 'sun'), ...stars, L.sky, cam,
];
for (const l of comp.layers) if (l !== cam && !l.parent) l.parent = 'cam';
writeFileSync(file, `${JSON.stringify(s, null, 2)}\n`);
console.log('animated poster.json');
