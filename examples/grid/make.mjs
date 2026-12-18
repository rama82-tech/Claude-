// Writes grid.json: a seamless 8-second loop of flat colour tiles, each with its own geometric motif
// (looping squiggles, scrolling hatching, a turning letterform, a slider, pulsing dots, spinning arcs).
// Every motion repeats a whole number of times in 240 frames, so the end joins the start. Run: node make.mjs
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const W = 1920, H = 1080, FPS = 30, DUR = 240;
const C = {
  lavender: '#c9bffb', blue: '#5450f7', violet: '#9a5cf6', deep: '#6b36d6',
  lime: '#e8f8a6', magenta: '#ff1ad9', black: '#0b0b0b', white: '#ffffff',
};
const r1 = (n) => Math.round(n * 10) / 10;
const comps = {};
const layers = [];

/** A tile is its own composition, so whatever moves inside it is clipped to its edges. */
function tile(id, [x, y, w, h], bg, inner = []) {
  comps[id] = { width: w, height: h, fps: FPS, duration: DUR, background: bg, motionBlur: { samples: 8, shutter: 180 }, layers: inner };
  layers.unshift({ id, type: 'precomp', composition: id, transform: { position: [x + w / 2, y + h / 2] } });
}

// Looping squiggle: a prolate trochoid (x = a·t − b·sin t, y = −b·cos t, with b > a) draws a row of loops.
function squiggle(wave, b, from, to) {
  const a = wave / (2 * Math.PI), pts = [];
  for (let t = (from / wave) * 2 * Math.PI; t <= (to / wave) * 2 * Math.PI; t += 0.06) pts.push([a * t - b * Math.sin(t), -b * Math.cos(t)]);
  return `M ${pts.map(([x, y]) => `${r1(x)} ${r1(y)}`).join(' L ')}`;
}
const squiggleLayers = (w, h, wave, b, rot, speedPerLoop) => {
  const d = squiggle(wave, b, -2 * wave, w + 3 * wave);
  // Scroll by exactly one wavelength every `speedPerLoop` frames (a divisor of 240): the loop is seamless.
  // Scrolling the anchor moves the squiggle along its own (tilted) direction, so it never leaves the tile.
  const anchor = { expr: `[${w / 2} + (frame % ${speedPerLoop}) / ${speedPerLoop} * ${wave}, 0]`, value: [0, 0] };
  const base = { type: 'shape', shape: { kind: 'path', d }, transform: { position: [w / 2, h / 2], rotation: rot, anchor } };
  return [
    { ...base, id: 'line', stroke: { color: C.deep, width: 7, cap: 'round', join: 'round' } },
    { ...base, id: 'band', stroke: { color: C.violet, width: b * 0.58, cap: 'round', join: 'round' } },
  ];
};

// Diagonal hatching that slides along by one spacing per cycle.
const hatch = (w, h, color, spacing = 26) => {
  const segs = [];
  for (let x = -h - spacing * 2; x < w + spacing * 2; x += spacing) segs.push(`M ${x} ${h + 4} L ${x + h + 8} -4`);
  return [{ id: 'hatch', type: 'shape', shape: { kind: 'path', d: segs.join(' ') }, stroke: { color, width: 6 },
    transform: { position: { expr: `[(frame % 60) / 60 * ${spacing}, 0]`, value: [0, 0] } } }];
};

// ---- top row
tile('top', [0, 0, 680, 120], C.lavender);
tile('dots', [680, 0, 120, 120], C.white, [0, 1, 2, 3].map((i) => ({
  id: `dot${i}`, type: 'shape', shape: { kind: 'ellipse', size: [44, 44] }, fill: C.blue,
  transform: {
    position: [30 + (i % 2) * 60, 30 + Math.floor(i / 2) * 60],
    scale: { expr: `let s = max(0, sin((time - ${[0, 1, 3, 2][i] * 0.25}) * PI))\n[1, 1] * (55 + 55 * pow(s, 3))`, value: [100, 100] },
  },
})));
tile('hatch1', [0, 120, 800, 60], C.lime, hatch(800, 60, '#b4a6f2'));
tile('squiggle1', [0, 180, 800, 380], C.blue, squiggleLayers(800, 380, 360, 150, -10, 120));
// The letterform: a fat lime U with a black line inside, turning over and back every four seconds.
const U = 'M -190 -520 L -190 40 A 190 190 0 0 0 190 40 L 190 -520';
tile('letter', [800, 0, 800, 560], C.black, [
  { id: 'u-line', type: 'shape', shape: { kind: 'path', d: U }, stroke: { color: C.black, width: 46 } },
  { id: 'u', type: 'shape', shape: { kind: 'path', d: U }, stroke: { color: C.lime, width: 250 } },
].map((l) => ({ ...l, transform: {
  position: [400, 250],
  rotation: { keyframes: [{ t: 20, v: 0, ease: [0.7, 0, 0.2, 1] }, { t: 50, v: 180 }, { t: 140, v: 180, ease: [0.7, 0, 0.2, 1] }, { t: 170, v: 360 }] },
} })));
tile('side', [1600, 0, 320, 560], C.lavender, [
  { id: 'bar', type: 'solid', color: C.blue, size: [320, 120],
    transform: { position: { keyframes: [{ t: 60, v: [160, -60], ease: [0.7, 0, 0.2, 1] }, { t: 90, v: [160, 500] }, { t: 200, v: [160, 500], ease: [0.7, 0, 0.2, 1] }, { t: 230, v: [160, 620] }] } } },
]);

// ---- bottom row
tile('left', [0, 560, 320, 520], C.lavender, [
  { id: 'pill', type: 'shape', shape: { kind: 'rect', size: [120, 360], radius: 60 }, fill: C.violet,
    transform: { position: [160, 260], rotation: { keyframes: [{ t: 100, v: 0, ease: [0.7, 0, 0.2, 1] }, { t: 130, v: 90 }, { t: 210, v: 90, ease: [0.7, 0, 0.2, 1] }, { t: 240, v: 180 }] } } },
]);
tile('hatch2', [320, 600, 1180, 140], C.lime, hatch(1180, 140, '#b4a6f2'));
tile('base', [320, 740, 880, 340], C.lime, [
  { id: 'inner', type: 'shape', shape: { kind: 'ellipse', size: [300, 300] }, stroke: { color: C.blue, width: 70, trimEnd: 72 },
    transform: { position: [440, 420], rotation: { expr: '-time * 90', value: 0 } } },
  { id: 'outer', type: 'shape', shape: { kind: 'ellipse', size: [520, 520] }, stroke: { color: C.black, width: 70, trimEnd: 82 },
    transform: { position: [440, 420], rotation: { expr: 'time * 45', value: 0 } } },
]);
tile('corner', [1200, 740, 440, 340], C.lavender);
tile('squiggle2', [1640, 560, 280, 520], C.blue, squiggleLayers(280, 520, 360, 150, -62, 80));
tile('end', [1500, 600, 140, 140], C.magenta, [
  { id: 'eye', type: 'shape', shape: { kind: 'ellipse', size: [40, 40] }, fill: C.lime,
    transform: { position: [70, 70], scale: { expr: 'let k = (frame + 240 - 120) % 240\n[1, 1] * (100 + (k < 20 ? 90 * exp(-k * 0.2) * cos(k * 0.6) : 0))', value: [100, 100] } } },
]);
// The slider: a line with a knob that glides to the end and back.
layers.unshift(
  { id: 'track', type: 'solid', color: C.magenta, size: [1280, 16], transform: { position: [880, 670] } },
  { id: 'knob', type: 'shape', shape: { kind: 'ellipse', size: [130, 130] }, fill: C.magenta,
    transform: { position: { keyframes: [{ t: 0, v: [240, 670], ease: [0.65, 0, 0.35, 1] }, { t: 120, v: [1440, 670], ease: [0.65, 0, 0.35, 1] }, { t: 240, v: [240, 670] }] } } },
);

const scene = {
  version: 1, main: 'main',
  compositions: { ...comps, main: { width: W, height: H, fps: FPS, duration: DUR, background: C.lavender, motionBlur: { samples: 8, shutter: 180 }, layers } },
};
writeFileSync(join(import.meta.dirname, 'grid.json'), `${JSON.stringify(scene, null, 2)}\n`);
console.log('wrote grid.json');
