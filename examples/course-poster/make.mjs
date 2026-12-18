// The motion-design course poster, rebuilt in Strata chapter by chapter (1920 x 1920). Run `node make.mjs` to write
// poster.json (build.sh renders it).
//
// Chapter 1, INTRO: the word is turned into one shape layer per letter (text to shapes); each letter smears in
// (its outline keyed three times: squashed off screen, a long thin whip, the letter), lands with an overshoot,
// and the letters start one after another (sequence layers). Then the null they hang from hops: fast up, a hang,
// a slam back down.
//
// Chapter 2, TO: the T's stem rides a spiral path in (turning with the path), lands on its foot with a squash, its
// crossbar arms grow out both ways; the O drops in and bounces, squashing on each landing and stretching as it
// falls, then flips round like a coin (3D tilt).
//
// 2021 (from chapter 5): each digit stands up from flat on the floor, hinged at its foot (3D tilt), one after another.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { textToShapes } from '../../src/textshapes.js';
import { sequenceLayers } from '../../src/sequence.js';
import { svgToShapes, shapesToD, shapesBox } from '../../src/pathops.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const S = 1920, FPS = 30, DUR = 210;
const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const PALETTE = ['#2b59c3', '#e4572e', '#f3b700', '#29a36a', '#2b59c3']; // I N T R O

let scene = {
  version: 1, main: 'main',
  assets: { heavy: { type: 'font', src: '../step6/fonts/DMSans-Medium.ttf', family: 'DM Sans', weight: 500 } },
  compositions: { main: { width: S, height: S, fps: FPS, duration: DUR, background: '#f7f5f0', layers: [
    { id: 'intro', type: 'text', text: 'INTRO', fontFamily: 'DM Sans', fontWeight: 500, fontSize: 420, tracking: -8, color: '#111111',
      transform: { position: [S / 2, 520], rotation: -3 } },
    { id: 'year', type: 'text', text: '2021', fontFamily: 'DM Sans', fontWeight: 500, fontSize: 330, tracking: -6, color: '#111111',
      transform: { position: [S / 2, 1560] } },
  ] } },
};

// One layer per letter, under a null called "intro".
const made = textToShapes(scene, { layer: 'intro', baseDir: HERE });
scene = made.scene;
const layers = scene.compositions.main.layers;

// The smear: the letter's own outline with its points dragged. Same points in every key, so each moves straight on.
const move = (d, fn) => shapesToD(svgToShapes(d).map((s) => ({ c: s.c, v: s.v.map(fn), i: s.i, o: s.o })));
made.layers.forEach((id, n) => {
  const L = layers.find((l) => l.id === id);
  const d = L.shape.d;
  const [, top, , h] = shapesBox(svgToShapes(d));
  const bottom = top + h;
  const squashed = move(d, ([x, y]) => [x * 0.55, 1150 + (y - bottom) * 0.12]); // off screen below, flattened
  const whip = move(d, ([x, y]) => [x * 0.7, y > 0 ? y * 3.6 + 40 : y * 1.08]); // top arriving, thin, the base trailing far below
  L.shape.d = k([0, squashed, [0.5, 0, 0.9, 0.6]], [3, whip, [0.2, 0.7, 0.3, 1]], [9, d]);
  L.fill = PALETTE[n];
  const at = L.transform.position;
  // Lands, dips a little under its weight, settles.
  L.transform.position = k([3, at, [0.1, 0.9, 0.4, 1]], [9, [at[0], at[1] + 16], 'easeInOut'], [15, at]);
});
// Letters one after another, I first, from frame 5.
scene = sequenceLayers(scene, { children: 'intro', step: 3, from: 5 });

// The hop on the null: up and tilted fast, a long hang, then a slam back down.
const nul = scene.compositions.main.layers.find((l) => l.id === 'intro');
const [px, py] = nul.transform.position;
nul.transform.position = k([44, [px, py], [0.1, 0.8, 0.3, 1]], [56, [px, py - 90], [0.7, 0, 0.95, 0.4]], [64, [px, py]]);
nul.transform.rotation = k([44, -3, [0.1, 0.8, 0.3, 1]], [52, -6.5, [0.7, 0, 0.95, 0.4]], [64, -3]);

// ---- Chapter 2: TO ------------------------------------------------------------
const INK = '#111111', BLUE = '#2b59c3', RED = '#e4572e';
const W = 54, H = 330, FLOOR = 1230; // stroke weight, letter height, the line both letters stand on
const TX = 740, OX = 1190;
const T0 = 96; // chapter start
// The stem: in on an inward spiral from the left, turning with the path, its foot arriving straight down onto the floor.
const spiral = `M-200,1500 C200,1700 700,1500 820,1150 C900,900 600,700 480,900 C400,1050 620,1100 ${TX},${FLOOR - 420} L${TX},${FLOOR}`;
scene.compositions.main.layers.push(
  { id: 'T-stem', type: 'shape', fill: BLUE, shape: { kind: 'rect', size: [W, H] },
    transform: {
      anchor: [0, H / 2], rotation: -90, // the stem's foot is its anchor; along the path it lies on its side, so -90 stands it up at the end (heading down)
      motionPath: { d: spiral, orient: true, progress: k([T0, 0, [0.3, 0, 0.2, 1]], [T0 + 26, 100]) },
      scale: k([T0 + 24, [86, 118]], [T0 + 26, [132, 74], [0.2, 0.8, 0.3, 1]], [T0 + 31, [94, 106], 'easeInOut'], [T0 + 36, [100, 100]]),
    },
    in: T0 },
);
// Arms, children of the stem, grow out both ways from the top, overshooting a touch.
for (const [id, side] of [['T-armL', -1], ['T-armR', 1]]) {
  scene.compositions.main.layers.push({ id, type: 'shape', fill: BLUE, parent: 'T-stem', in: T0 + 30, shape: { kind: 'rect', size: [130, W] },
    transform: { anchor: [-side * 65, 0], position: [0, -H / 2 + W / 2],
      scale: k([T0 + 30, [0, 100], [0.2, 0.9, 0.3, 1.15]], [T0 + 40, [100, 100]]) } });
}
// The O: falls, stretches; lands, squashes; three bounces, each lower and quicker; then a coin flip.
const R = (H - W) / 2; // ring radius to the middle of the stroke
const drops = [[T0 + 8, -400], [T0 + 20, FLOOR], [T0 + 29, FLOOR - 170], [T0 + 38, FLOOR], [T0 + 44, FLOOR - 60], [T0 + 49, FLOOR], [T0 + 52, FLOOR - 24], [T0 + 55, FLOOR]];
const up = [0.2, 0.6, 0.4, 1], down = [0.6, 0, 0.8, 0.4];
const fall = [86, 116], squash = [120, 82];
scene.compositions.main.layers.push({ id: 'O', type: 'shape', shape: { kind: 'ellipse', size: [2 * R, 2 * R] }, stroke: { color: RED, width: W }, in: T0 + 8,
  transform: {
    anchor: [0, R + W / 2],
    position: k(...drops.map(([t, y], i) => [t, [OX, y], i % 2 ? up : down])),
    scale: k([T0 + 8, fall], [T0 + 19, fall], [T0 + 20, squash, up], [T0 + 25, [96, 104]], [T0 + 29, [100, 100], down], [T0 + 37, [92, 108]], [T0 + 38, [112, 90], up],
      [T0 + 43, [100, 100]], [T0 + 49, [108, 92], up], [T0 + 54, [100, 100]]),
    rotationY: k([T0 + 70, 0, [0.6, 0, 0.3, 1]], [T0 + 92, 360]),
  } });

// ---- 2021: digits standing up off the floor --------------------------------------
const yr = textToShapes(scene, { layer: 'year', baseDir: HERE });
scene = yr.scene;
const YC = ['#29a36a', '#f3b700', '#2b59c3', '#e4572e'];
yr.layers.forEach((id, n) => {
  const L = scene.compositions.main.layers.find((l) => l.id === id);
  const [, top, , h] = shapesBox(svgToShapes(L.shape.d));
  const foot = top + h;
  L.fill = YC[n];
  L.transform.anchor = [0, foot];
  L.transform.position = [L.transform.position[0], L.transform.position[1] + foot];
  // Flat on the floor (edge on), swings up past upright, settles.
  L.transform.rotationX = k([0, 90, [0.25, 0.8, 0.35, 1]], [12, -14, 'easeInOut'], [19, 4, 'easeInOut'], [24, 0]);
});
scene = sequenceLayers(scene, { children: 'year', step: 4, from: T0 + 40 });

writeFileSync(join(HERE, 'poster.json'), JSON.stringify(scene, null, 2) + '\n');
