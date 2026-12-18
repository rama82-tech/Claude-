// Writes three animated print-style posters (1080x1350): overprint.json, sticker.json and rings.json.
// Each design is a composition "art"; "main" shows it through the Print plugin (paper grain, ink that did not
// quite take, folds), so the whole poster reads as a printed sheet. Run: node make.mjs
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const W = 1080, H = 1350, FPS = 30, DUR = 180;
const POP = [0.34, 1.56, 0.64, 1]; // overshoot
const OUT = [0.16, 1, 0.3, 1];
let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const r1 = (n) => Math.round(n * 10) / 10;

const fonts = {
  anton: { type: 'font', src: 'fonts/Anton.ttf', family: 'Anton', weight: 400 },
  abril: { type: 'font', src: 'fonts/AbrilFatface.ttf', family: 'Abril Fatface', weight: 400 },
  shrikhand: { type: 'font', src: 'fonts/Shrikhand.ttf', family: 'Shrikhand', weight: 400 },
  oswald: { type: 'font', src: 'fonts/Oswald-Bold.ttf', family: 'Oswald', weight: 700 },
};

function scene(name, { paper, layers, print, assets = {}, comps = {} }) {
  const s = {
    version: 1, main: 'main',
    assets: { ...fonts, print: { type: 'effect', src: '../../plugins/print.json' }, ...assets },
    compositions: {
      art: { width: W, height: H, fps: FPS, duration: DUR, background: paper, motionBlur: { samples: 8, shutter: 180 }, layers },
      ...comps,
      main: {
        width: W, height: H, fps: FPS, duration: DUR, background: paper,
        layers: [{ id: 'poster', type: 'precomp', composition: 'art', effects: [{ type: 'plugin', plugin: 'print', params: { paper, ...print } }] }],
      },
    },
  };
  writeFileSync(join(import.meta.dirname, `${name}.json`), `${JSON.stringify(s, null, 2)}\n`);
  console.log(`wrote ${name}.json`);
}
const text = (id, str, font, size, color, pos, extra = {}) => ({
  id, type: 'text', text: str, fontFamily: fonts[font].family, fontWeight: fonts[font].weight, fontSize: size, color,
  ...extra, transform: { position: pos, ...(extra.transform ?? {}) },
});

// ---------------------------------------------------------------- 1. Overprint
// A tall green word on cream stock, two fern fronds printed over it in red and mustard. Where inks cross they
// multiply into darker tones, as two passes of a screen print do.
function frond({ length, curl, leaf, count, heading = -90 }) {
  // A stem that curls as it grows, with leaflets alternating left and right, shorter toward the tip.
  const pts = [];
  let x = 0, y = 0, a = (heading * Math.PI) / 180;
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    pts.push([x, y, a]);
    a += (curl * Math.PI) / 180 / steps * (0.4 + 1.2 * (i / steps));
    x += (Math.cos(a) * length) / steps; y += (Math.sin(a) * length) / steps;
  }
  const sub = [];
  // The stem: a thin tapering strip.
  const left = [], right = [];
  pts.forEach(([px, py, pa], i) => {
    const w = 7 * (1 - i / steps) + 1;
    left.push([px + Math.cos(pa - Math.PI / 2) * w, py + Math.sin(pa - Math.PI / 2) * w]);
    right.push([px + Math.cos(pa + Math.PI / 2) * w, py + Math.sin(pa + Math.PI / 2) * w]);
  });
  sub.push(`M ${[...left, ...right.reverse()].map(([u, v]) => `${r1(u)} ${r1(v)}`).join(' L ')} Z`);
  for (let k = 0; k < count; k++) {
    const s = 0.06 + (0.92 * k) / count;
    const [bx, by, ba] = pts[Math.round(s * steps)];
    for (const side of [-1, 1]) {
      const la = ba + side * (0.95 - 0.35 * s) + (rand() - 0.5) * 0.15;
      const len = leaf * (1 - 0.75 * s) * (0.85 + rand() * 0.3);
      const tx = bx + Math.cos(la) * len, ty = by + Math.sin(la) * len;
      const w = len * 0.09, nx = -Math.sin(la) * w, ny = Math.cos(la) * w;
      const mx = (bx + tx) / 2, my = (by + ty) / 2;
      sub.push(`M ${r1(bx)} ${r1(by)} Q ${r1(mx + nx)} ${r1(my + ny)} ${r1(tx)} ${r1(ty)} Q ${r1(mx - nx)} ${r1(my - ny)} ${r1(bx)} ${r1(by)} Z`);
    }
  }
  return sub.join(' ');
}
const growing = (id, d, color, pos, rot, t0, reach) => ({
  id, type: 'shape', shape: { kind: 'path', d }, fill: color, blendMode: 'multiply',
  transform: { position: pos, rotation: { expr: 'wiggle(0.35, 1.2)', value: rot } },
  masks: [{ path: { kind: 'ellipse', position: [0, 0], size: { keyframes: [{ t: t0, v: [0, 0], ease: 'easeInOut' }, { t: t0 + 70, v: [reach, reach] }] } }, feather: 50 }],
});
scene('overprint', {
  paper: '#ece3cf',
  print: { grain: 0.45, speckle: 0.45, wear: 0.35 },
  layers: [
    text('caption', 'TO THE QUIET MONTHS', 'oswald', 22, '#1e4635', [960, 1300], { align: 'right', tracking: 3,
      transform: { opacity: { keyframes: [{ t: 120, v: 0, ease: 'easeOut' }, { t: 140, v: 100 }] } } }),
    growing('fern-gold', frond({ length: 1500, curl: 60, leaf: 300, count: 40, heading: -108 }), '#cf9f3a', [900, 1480], 0, 115, 3600),
    growing('fern-red', frond({ length: 1600, curl: -75, leaf: 320, count: 42, heading: -66 }), '#e4532f', [120, 1500], 0, 70, 3800),
    text('word', 'HUSH', 'anton', 470, '#1e4635', [540, 700], {
      tracking: -4,
      transform: { scale: [100, 255] },
      animators: [{ stagger: { from: 4, duration: 34, delay: 6, ease: OUT }, position: [0, 700] }],
    }),
  ],
});

// ---------------------------------------------------------------- 2. Sticker
// Bubbly pink type on blue stock, and a halftone planet cut out of a magazine and stuck on, slightly crooked.
const torn = (rad) => {
  const pts = [];
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2, r = rad + (rand() - 0.5) * 9 + Math.sin(a * 7) * 3;
    pts.push(`${r1(Math.cos(a) * r)} ${r1(Math.sin(a) * r)}`);
  }
  return `M ${pts.join(' L ')} Z`;
};
const ring = (id, front) => ({
  id, type: 'shape', parent: 'sticker', shape: { kind: 'ellipse', size: [1000, 235] },
  stroke: { color: '#19a05a', width: 36 }, transform: { position: [0, 20], rotation: -14 },
  // The front copy keeps only the half of the ring that passes in front of the planet.
  ...(front ? { masks: [{ path: { kind: 'rect', size: [1200, 260], position: [0, 130] } }] } : {}),
});
scene('sticker', {
  paper: '#1c3fd0',
  print: { paper: '#1c3fd0', grain: 0.5, speckle: 0.3, folds: 1, wear: 0.4 },
  assets: { halftone: { type: 'effect', src: '../../plugins/halftone.json' } },
  layers: [
    text('caption', 'SATURDAY NIGHT RADIO  ·  VOL. 07', 'oswald', 30, '#f3ede0', [80, 1265], { align: 'left', tracking: 4,
      reveal: { keyframes: [{ t: 70, v: 0 }, { t: 110, v: 100 }] } }),
    text('side', 'ORBIT ORBIT ORBIT ORBIT ORBIT', 'shrikhand', 150, '#ff5fa8', [985, 700], {
      transform: { rotation: 90, position: { expr: 'value + [0, -frame * 2.2]', value: [985, 760] },
        opacity: { keyframes: [{ t: 40, v: 0 }, { t: 56, v: 100 }] } } }),
    { id: 'ring-front', ...ring('ring-front', true) },
    { id: 'planet', type: 'scene3d', parent: 'sticker', size: [780, 780], transform: { position: [0, 0] },
      camera: { position: [0, 0, 6], fov: 22 }, environment: { preset: 'none' },
      lights: [
        { type: 'ambient', intensity: 0.15 },
        { type: 'directional', intensity: 3.2, position: { expr: '[cos(time * 0.9 + 2.4) * 6, 4, sin(time * 0.9 + 2.4) * 6 + 2]', value: [-4, 4, 4] } },
      ],
      objects: [{ id: 'ball', geometry: { type: 'sphere', radius: 1.05 }, material: { color: '#ffffff', roughness: 0.75 } }],
      effects: [{ type: 'plugin', plugin: 'halftone', params: { size: 13, angle: 45, ink: '#141414', paper: '#f4f0e6' } }] },
    { id: 'ring-back', ...ring('ring-back', false) },
    { id: 'cutout', type: 'shape', parent: 'sticker', shape: { kind: 'path', d: torn(428) }, fill: '#f6f2ea',
      effects: [{ type: 'dropShadow', offset: [10, 16], blur: 18, color: '#00000066' }] },
    { id: 'sticker', type: 'null', transform: {
      position: { expr: 'wiggle(0.5, 7)', value: [480, 730] },
      rotation: { keyframes: [{ t: 18, v: -28, ease: POP }, { t: 36, v: -5 }] },
      scale: { keyframes: [{ t: 18, v: [0, 0], ease: POP }, { t: 36, v: [100, 100] }] },
    } },
    text('word', 'ORBIT', 'shrikhand', 250, '#ff5fa8', [470, 215], {
      tracking: -4,
      animators: [{ stagger: { from: 2, duration: 14, delay: 4, ease: POP }, scale: [0, 0], rotation: -25 }],
    }),
  ],
});

// ---------------------------------------------------------------- 3. Rings
// Red stock, rings rippling out from a corner with a dotted shadow printed over them, a big serif date.
const RINGS = 9, GAP = 120;
const ringsLayers = Array.from({ length: RINGS }, (_, i) => {
  const r = `let r = ((${i * GAP} + frame * 2.4) % ${RINGS * GAP}) + 60\n`;
  return {
    id: `ring${i}`, type: 'shape', parent: 'origin', shape: { kind: 'ellipse', size: { expr: `${r}[r * 2, r * 2]`, value: [100, 100] } },
    stroke: { color: i % 2 ? '#f3e9d6' : '#163a2b', width: { expr: `${r}12 + r * 0.06`, value: 30 } },
    transform: { opacity: { expr: `${r}linear(r, 60, 140, 0, 100) * linear(frame, 0, 24, 0, 1)`, value: 100 } },
  };
});
scene('rings', {
  paper: '#e3271d',
  print: { paper: '#e3271d', grain: 0.45, speckle: 0.4, wear: 0.4 },
  assets: { halftone: { type: 'effect', src: '../../plugins/halftone.json' } },
  comps: {
    shade: {
      width: W, height: H, fps: FPS, duration: DUR, background: '#ffffff',
      layers: [{ id: 'blob', type: 'shape', shape: { kind: 'ellipse', size: [1300, 1300] }, fill: '#000000',
        transform: { position: [820, 1080], opacity: 85 }, effects: [{ type: 'blur', radius: 220 }],
        masks: [{ path: { kind: 'ellipse', size: [700, 700], position: [0, 0] }, mode: 'add', inverted: true, feather: 160 }] }],
    },
  },
  layers: [
    text('info', 'DOORS 22:00 — 04:00   ·   HALL 3   ·   BY INVITATION', 'oswald', 24, '#f3e9d6', [1020, 1300], {
      align: 'right', tracking: 3, effects: [{ type: 'dropShadow', offset: [3, 3], blur: 0, color: '#163a2b' }], reveal: { keyframes: [{ t: 90, v: 0 }, { t: 130, v: 100 }] } }),
    text('year', '2026', 'abril', 120, '#d9b04a', [1020, 1160], { align: 'right',
      transform: { opacity: { keyframes: [{ t: 80, v: 0, ease: 'easeOut' }, { t: 100, v: 100 }] } } }),
    text('show', 'LATE SHOW', 'anton', 165, '#f3e9d6', [1030, 1010], { align: 'right', tracking: 2,
      animators: [{ stagger: { from: 50, duration: 18, delay: 3, ease: OUT }, position: [0, 90], opacity: 0 }] }),
    text('date', { expr: "pad(round(linear(frame, 10, 64, 1, 31)), 2)" }, 'abril', 430, '#f3e9d6', [800, 250], {
      effects: [{ type: 'dropShadow', offset: [10, 10], blur: 0, color: '#d9b04a' }] }),
    text('month', 'MIDNIGHT', 'abril', 210, '#f3e9d6', [140, 690], {
      effects: [{ type: 'dropShadow', offset: [8, 8], blur: 0, color: '#163a2b' }],
      transform: { rotation: -90, position: { keyframes: [{ t: 0, v: [140, 1300], ease: OUT }, { t: 40, v: [140, 690] }] } } }),
    { id: 'dots', type: 'precomp', composition: 'shade', blendMode: 'multiply',
      effects: [{ type: 'plugin', plugin: 'halftone', params: { size: 12, angle: 30, ink: '#3a0907', paper: '#ffffff' } }],
      transform: { opacity: 80 } },
    ...ringsLayers,
    { id: 'origin', type: 'null', transform: { position: [820, 1080] } },
  ],
});
