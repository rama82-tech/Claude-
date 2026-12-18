// The motion-design course poster, rebuilt in Strata chapter by chapter (1920 x 1920). Run `node make.mjs` to write
// poster.json (build.sh renders it).
//
// Chapter 1, INTRO: the word is turned into one shape layer per letter (text to shapes); each letter smears in
// (its outline keyed three times: squashed off screen, a long thin whip, the letter), lands with an overshoot,
// and the letters start one after another (sequence layers). Then the null they hang from hops: fast up, a hang,
// a slam back down.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { textToShapes } from '../../src/textshapes.js';
import { sequenceLayers } from '../../src/sequence.js';
import { svgToShapes, shapesToD, shapesBox } from '../../src/pathops.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const S = 1920, FPS = 30, DUR = 96;
const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const PALETTE = ['#2b59c3', '#e4572e', '#f3b700', '#29a36a', '#2b59c3']; // I N T R O

let scene = {
  version: 1, main: 'main',
  assets: { heavy: { type: 'font', src: '../step6/fonts/DMSans-Medium.ttf', family: 'DM Sans', weight: 500 } },
  compositions: { main: { width: S, height: S, fps: FPS, duration: DUR, background: '#f7f5f0', layers: [
    { id: 'intro', type: 'text', text: 'INTRO', fontFamily: 'DM Sans', fontWeight: 500, fontSize: 420, tracking: -8, color: '#111111',
      transform: { position: [S / 2, S / 2 - 40], rotation: -3 } },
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

writeFileSync(join(HERE, 'poster.json'), JSON.stringify(scene, null, 2) + '\n');
