// The course poster, INTRO TO MOTION GRAPHICS 2021, as a printed two-ink poster, built and animated in Strata
// (1920 x 1920). Run `node make.mjs` to write poster.json and poster-comic.json (build.sh renders the videos).
//
// Warm paper, near-black ink and one vermilion, Inter Display Black set edge to edge on a margin grid, small type on
// hairline rules, a paper grain over everything. Each row is one chapter of the course, cut from the real letterforms:
//   1 INTRO     each letter smears in (its outline keyed: squashed below, a long thin whip, the letter), dips on
//               landing; the letters start one after another; near the end the word hops.
//   2 TO        the T's stem rides a spiral path in, turning with it, lands on its foot with a squash, and its
//               crossbar grows out both ways; the O drops in and bounces, squash and stretch; later a coin flip.
//   3 MOTION    letters rise out of the baseline through a track matte, one after another, with an overshoot.
//   4 GRAPHICS  outline letters spin and scale in, fast to slow, then share one wiggle that settles down.
//   5 2021      the footer rule draws across; a red outline set stands up off it, hinged at the foot (3D tilt),
//               and the ink digits follow six frames behind. The mark beside it pops in, bending as it overshoots.
// Effects, as the course uses them: a vermilion band with roughened, crawling edges grows behind MOTION; a solid
// copy of GRAPHICS sits behind the outlines and fills in with diagonal venetian blinds; the mark inflates and bends
// with warp; an adjustment layer over everything adds a fine turbulent wobble (ink spreading into paper);
// and the paper texture is three stills looped with time remapping and loopOut().
// After the build it stays alive (the word hops, the O flips, the digits nod in a ripple, the hatching breathes, the
// mark wobbles), then every row leaves its own way and the poster ends on the blank paper it started from, so the
// 12 seconds loop seamlessly.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';
import { textToShapes } from '../../src/textshapes.js';
import { sequenceLayers } from '../../src/sequence.js';
import { svgToShapes, shapesToD, shapesBox } from '../../src/pathops.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const S = 1920, FPS = 30, DUR = 360, M = 96, WIDE = S - 2 * M;
const PAPER = '#ece6da', INK = '#1a1814', RED = '#e2462a';
const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const OUT = [0.2, 0.8, 0.3, 1], IN = [0.6, 0, 0.8, 0.4];
const CAP = 364 / 500; // Inter Display Black cap height per px of font size

let scene = {
  version: 1, main: 'main',
  assets: {
    black: { type: 'font', src: '../promo/fonts/InterDisplay-Black.otf', family: 'Inter Display', weight: 900 },
    medium: { type: 'font', src: '../promo/fonts/InterDisplay-Medium.otf', family: 'Inter Display', weight: 500 },
    grain: { type: 'image', src: 'grain.png' },
  },
  compositions: { main: { width: S, height: S, fps: FPS, duration: DUR, background: PAPER, layers: [] } },
};
const layers = () => scene.compositions.main.layers;
const byId = (id) => layers().find((l) => l.id === id);
const finalD = (L) => (typeof L.shape.d === 'string' ? L.shape.d : L.shape.d.keyframes.at(-1).v);
const box = (L) => shapesBox(svgToShapes(finalD(L)));

// ---- setting the words -------------------------------------------------------------
/** A word as one shape layer per letter under a null `id`, sized to `fit` px wide or `cap` px cap height. */
function measure(text, sz, tracking) {
  const s = structuredClone(scene);
  s.compositions.main.layers.push({ id: '_m', type: 'text', text, fontFamily: 'Inter Display', fontWeight: 900, fontSize: sz,
    tracking: tracking * sz, align: 'left', color: INK, transform: { position: [0, 0] } });
  const r = textToShapes(s, { layer: '_m', baseDir: HERE });
  const bs = r.layers.map((lid) => {
    const L = r.scene.compositions.main.layers.find((l) => l.id === lid);
    const [bx, by, bw, bh] = box(L);
    return [L.transform.position[0] + bx, L.transform.position[1] + by, bw, bh];
  });
  const x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1]));
  return { x0, y0, w: Math.max(...bs.map((b) => b[0] + b[2])) - x0 };
}
function word(id, text, { size, x = M, top, tracking = -0.02, fill = INK }) {
  const e = measure(text, size, tracking);
  scene.compositions.main.layers.push({ id, type: 'text', text, fontFamily: 'Inter Display', fontWeight: 900, fontSize: size,
    tracking: tracking * size, align: 'left', color: fill, transform: { position: [x - e.x0, top - e.y0] } });
  const r = textToShapes(scene, { layer: id, baseDir: HERE });
  scene = r.scene;
  return { letters: r.layers, origin: byId(id).transform.position, w: e.w, cap: size * CAP };
}
const widthAt500 = (text) => measure(text, 500, -0.02).w;

// The grid: four rows between the header rule and the footer rule, the last row (2021 and the mark) standing on it.
const TOP = 196, BASE = 1756, WORD_GAP = 0.32; // gap between TO and MOTION, in cap heights
const sIntro = 500 * WIDE / widthAt500('INTRO');
const wTo = widthAt500('TO'), wMotion = widthAt500('MOTION');
const sRow2 = 500 * WIDE / (wTo + wMotion + WORD_GAP * 500 * CAP);
const sGraphics = 500 * WIDE / measure('GRAPHICS', 500, 0.015).w; // outline letters need air between them
const r2021 = widthAt500('2021') / 500; // width per px of size
const sYear = (WIDE - 56) / (r2021 + CAP); // 2021, a 56 px gap, then a mark as wide as the cap height
const caps = [sIntro, sRow2, sGraphics, sYear].map((v) => v * CAP);
const GAP = (BASE - TOP - caps.reduce((a, b) => a + b)) / 3;
const tops = caps.reduce((acc, c, i) => [...acc, i ? acc[i - 1] + caps[i - 1] + GAP : TOP], []);

const intro = word('intro', 'INTRO', { size: sIntro, top: tops[0] });
const to = word('to', 'TO', { size: sRow2, top: tops[1], fill: RED });
const motion = word('motion', 'MOTION', { size: sRow2, top: tops[1], x: M + to.w + WORD_GAP * caps[1] });
const graphics = word('graphics', 'GRAPHICS', { size: sGraphics, top: tops[2], tracking: 0.015 });
const yearRed = word('year-echo', '2021', { size: sYear, top: tops[3], fill: RED });
const year = word('year', '2021', { size: sYear, top: tops[3] });

// ---- 1 INTRO: smear in, sequenced; a hop near the end -------------------------------
const moveD = (d, fn) => shapesToD(svgToShapes(d).map((s) => ({ c: s.c, v: s.v.map(fn), i: s.i, o: s.o })));
for (const id of intro.letters) {
  const L = byId(id), d = L.shape.d;
  const [, top, , h] = box(L);
  const squashed = moveD(d, ([x, y]) => [x * 0.55, 1300 + (y - top - h) * 0.12]);
  const whip = moveD(d, ([x, y]) => [x * 0.7, y > 0 ? y * 3.4 + 40 : y * 1.08]);
  L.shape.d = k([0, squashed, [0.5, 0, 0.9, 0.6]], [3, whip, [0.2, 0.7, 0.3, 1]], [9, d]);
  const at = L.transform.position;
  L.transform.position = k([3, at, [0.1, 0.9, 0.4, 1]], [9, [at[0], at[1] + 18], 'easeInOut'], [15, at]);
}
scene = sequenceLayers(scene, { children: 'intro', step: 3, from: 4 });
{
  const n = byId('intro'), [px, py] = n.transform.position;
  n.transform.position = k([178, [px, py], OUT], [188, [px, py - 70], IN], [195, [px, py], OUT], [201, [px, py + 6], 'easeInOut'], [206, [px, py]]);
  n.transform.rotation = k([178, 0, OUT], [185, -2.5, IN], [195, 0]);
}

// ---- 2 TO: the T rebuilt as stem + arms at the font's own weights; the O bounces ------
const T = byId('to-T'), O = byId('to-O');
const [tbx, tby, tw, th] = box(T);
const tx0 = T.transform.position[0] + tbx, ty0 = T.transform.position[1] + tby;
const stemW = box(byId('intro-I'))[2] * th / (intro.cap * 375 / 364); // the I's stem, at this size
const barH = stemW * 0.9;
const TX = tx0 + tw / 2, FLOOR = ty0 + th; // stem centre line and the baseline, in the "to" null's space
const u = th / 400; // path sizes were drawn for a 400 px cap
scene.compositions.main.layers.splice(layers().indexOf(T), 1);
const T0 = 26;
const P = (dx, dy) => `${(TX + dx * u).toFixed(1)},${(FLOOR + dy * u).toFixed(1)}`;
const spiral = `M${P(-1400, 900)} C${P(-900, 1100)} ${P(700, 800)} ${P(560, -150)} C${P(450, -700)} ${P(-380, -640)} ${P(-300, -250)} `
  + `C${P(-250, -40)} ${P(0, -820)} ${P(0, -560)} L${P(0, 0)}`;
scene.compositions.main.layers.splice(layers().indexOf(byId('to')), 0,
  { id: 'to-T', type: 'shape', parent: 'to', fill: RED, shape: { kind: 'rect', size: [stemW, th] }, in: T0,
    transform: {
      anchor: [0, th / 2], rotation: -90, // the foot is the anchor; heading down the last stretch, -90 stands it up
      motionPath: { d: spiral, orient: true, progress: k([T0, 0, [0.35, 0, 0.15, 1]], [T0 + 28, 100]) },
      scale: k([T0 + 26, [88, 114]], [T0 + 28, [128, 78], OUT], [T0 + 33, [95, 105], 'easeInOut'], [T0 + 38, [100, 100]]),
    } },
  ...[['to-T-left', -1], ['to-T-right', 1]].map(([id, side]) => ({
    id, type: 'shape', parent: 'to-T', fill: RED, in: T0 + 32, shape: { kind: 'rect', size: [tw / 2, barH] },
    transform: { anchor: [-side * tw / 4, 0], position: [0, -th / 2 + barH / 2],
      scale: k([T0 + 32, [0, 100], [0.2, 0.9, 0.3, 1.12]], [T0 + 42, [100, 100]]) } })));
{
  const [, oy, , oh] = box(O);
  const foot = O.transform.position[1] + oy + oh, ox = O.transform.position[0];
  O.transform.anchor = [0, oy + oh];
  O.in = T0 + 6;
  const drops = [[T0 + 6, -tops[1] - 700], [T0 + 18, foot], [T0 + 28, foot - 190 * u], [T0 + 37, foot], [T0 + 43, foot - 64 * u], [T0 + 48, foot], [T0 + 51, foot - 18 * u], [T0 + 54, foot]];
  O.transform.position = k(...drops.map(([t, y], i) => [t, [ox, y], i % 2 ? OUT : IN]));
  O.transform.scale = k([T0 + 6, [88, 114]], [T0 + 17, [88, 114]], [T0 + 18, [122, 80], OUT], [T0 + 24, [97, 103]], [T0 + 28, [100, 100], IN],
    [T0 + 36, [94, 106]], [T0 + 37, [112, 90], OUT], [T0 + 42, [100, 100]], [T0 + 48, [106, 95], OUT], [T0 + 53, [100, 100]]);
  O.transform.rotationY = k([192, 0, [0.6, 0, 0.25, 1]], [214, 360]);
}

// ---- 3 MOTION: up out of the baseline, through a matte ------------------------------
{
  const [mx] = motion.origin, base = tops[1] + caps[1];
  scene.compositions.main.layers.splice(layers().indexOf(byId('motion')) + 1, 0, {
    id: 'motion-clip', type: 'shape', fill: INK, transform: { position: [0, 0] },
    shape: { kind: 'path', d: `M${mx - 400},${tops[1] - 300} H${S} V${base + 4} H${mx - 400} Z` } });
  for (const id of motion.letters) {
    const L = byId(id), at = L.transform.position;
    L.matte = { layer: 'motion-clip', mode: 'alpha' };
    L.transform.position = k([0, [at[0], at[1] + caps[1] * 1.08], [0.15, 0.85, 0.3, 1]], [9, [at[0], at[1] - 16], 'easeInOut'], [15, at]);
  }
  scene = sequenceLayers(scene, { children: 'motion', step: 3, from: 58 });
  // A vermilion band behind the word, growing up from the baseline with ragged, crawling edges (Roughen Edges).
  const bw = S - M - (mx - 18) , bh = caps[1] * 0.46;
  scene.compositions.main.layers.splice(layers().indexOf(byId('motion-clip')) + 1, 0, {
    id: 'motion-band', type: 'shape', fill: RED, in: 74, shape: { kind: 'rect', size: [bw, bh] },
    transform: { anchor: [0, bh / 2], position: [mx - 18 + bw / 2, base + bh * 0.18],
      scale: k([74, [100, 0], [0.2, 0.8, 0.3, 1]], [100, [100, 100]]) },
    effects: [{ type: 'roughenEdges', border: 12, size: 16, sharpness: 2, complexity: 4, evolution: { expr: 'time * 500' } }] });
}

// ---- 4 GRAPHICS: outline letters spin and scale in, then share a wiggle that settles --
for (const id of graphics.letters) {
  const L = byId(id);
  delete L.fill;
  L.stroke = { color: INK, width: 5 };
  L.transform.scale = k([0, [0, 0], [0.15, 0.9, 0.3, 1]], [22, [100, 100]]);
  L.transform.rotation = k([0, -360, [0.15, 0.9, 0.3, 1]], [24, 0]);
  // One wiggle for all the letters: busy as they land, then barely breathing.
  L.transform.position = { value: L.transform.position, expr: 'wiggle(linear(time, 3.6, 5.2, 9, 3), linear(time, 3.6, 5.2, 22, 1.5))' };
}
scene = sequenceLayers(scene, { children: 'graphics', step: 3, from: 86 });
// A solid copy behind the outlines, offset like a print shadow, each letter riding on its outline (parented, so it
// spins, scales and wiggles with it), filled in with diagonal blinds once the word has landed (Venetian Blinds).
{
  const fill = word('graphics-fill', 'GRAPHICS', { size: sGraphics, top: tops[2], tracking: 0.015 });
  for (const [n, id] of fill.letters.entries()) {
    const L = byId(id), outline = byId(graphics.letters[n]);
    L.parent = outline.id;
    L.transform = { position: [10, 10] };
    L.in = outline.in; L.startOffset = 0;
    L.effects = [{ type: 'venetianBlinds', direction: 45, width: 14, completion: k([128 + n * 2, 100, [0.3, 0, 0.2, 1]], [150 + n * 2, 52]) }];
  }
  scene.compositions.main.layers.splice(layers().indexOf(byId('graphics-fill')), 1);
}

// ---- 5 2021: the floor rule, a red outline set, the ink set six frames behind; the mark ---
const Y0 = 112;
const standUp = (id) => {
  const L = byId(id);
  const [, top, , h] = box(L);
  L.transform.anchor = [0, top + h];
  L.transform.position = [L.transform.position[0], L.transform.position[1] + top + h];
  L.transform.rotationX = k([0, 90, [0.25, 0.8, 0.35, 1]], [12, -16, 'easeInOut'], [19, 5, 'easeInOut'], [25, 0]);
};
yearRed.letters.forEach((id) => {
  standUp(id);
  const L = byId(id);
  delete L.fill;
  L.stroke = { color: RED, width: 4 };
  L.transform.opacity = k([30, 100, 'hold'], [31, 0]); // gone once the ink digit (six frames behind) has landed
});
year.letters.forEach(standUp);
scene = sequenceLayers(scene, { children: 'year-echo', step: 4, from: Y0 + 8 });
scene = sequenceLayers(scene, { children: 'year', step: 4, from: Y0 + 14 });
{
  const d = caps[3], cx = S - M - d / 2, foot = BASE;
  // An original mark: a disc with a bite out of its upper right, standing on the rule. It pops up from its foot,
  // bending one way as it grows and the other as it overshoots, and settles.
  layers().push({ id: 'mark', type: 'shape', fill: RED, in: Y0 + 30,
    shape: { kind: 'ellipse', size: [d, d], combine: [{ mode: 'subtract', kind: 'ellipse', size: [d * 0.5, d * 0.5], position: [d * 0.36, -d * 0.36] }] },
    transform: { anchor: [0, d / 2], position: [cx, foot],
      scale: k([Y0 + 30, [0, 0], OUT], [Y0 + 45, [112, 108], 'easeInOut'], [Y0 + 52, [97, 101], 'easeInOut'], [Y0 + 58, [100, 100]]),
    },
    effects: [{ type: 'warp', style: 'inflate', bend: k([Y0 + 30, -15, OUT], [Y0 + 45, 30, 'easeInOut'], [Y0 + 52, -10, 'easeInOut'], [Y0 + 58, 0]) }] });
}

// ---- small type and rules ------------------------------------------------------------
const rule = (id, y, from, w = 3) => ({ id, type: 'shape', shape: { kind: 'path', d: `M${M},${y} H${S - M}` }, transform: { position: [0, 0] },
  stroke: { color: INK, width: w, trimEnd: k([from, 0, [0.7, 0, 0.2, 1]], [from + 16, 100]) } });
const small = (id, text, x, y, align, from) => ({ id, type: 'text', text, fontFamily: 'Inter Display', fontWeight: 500, fontSize: 34,
  color: INK, align, transform: { position: [x, y], opacity: k([0, 0, 'hold'], [from, 100]) } });
const col = (n) => M + n * WIDE / 4;
layers().unshift(
  rule('rule-top', 148, 0, 2),
  small('head-l', 'Motion Recipes', M, 108, 'left', 8),
  small('head-c', 'A short course in animated type, in five chapters', S / 2, 108, 'center', 11),
  small('head-r', 'No. 01', S - M, 108, 'right', 14),
  rule('rule-floor', BASE, Y0),
  small('foot-1', '1  Smears and overshoot', col(0), BASE + 46, 'left', Y0 + 10),
  small('foot-2', '2  Paths and bounces', col(1), BASE + 46, 'left', Y0 + 12),
  small('foot-3', '3  Mattes   4  Wiggles', col(2), BASE + 46, 'left', Y0 + 14),
  small('foot-4', '5  Type in 3D', col(3), BASE + 46, 'left', Y0 + 16),
);

// ---- alive, then away: the second half ------------------------------------------------------
/** Appends keys given in comp frames to an animatable value of layer L (layer time = frame - startOffset). */
function addKeys(L, path, keys) {
  let o = L;
  for (const p of path.slice(0, -1)) o = o[p] ??= {};
  const last = path.at(-1);
  const off = L.startOffset ?? 0;
  const ks = keys.map(([f, v, ease]) => ({ t: f - off, v, ...(ease ? { ease } : {}) }));
  const cur = o[last];
  if (cur && cur.keyframes) {
    if (cur.keyframes.at(-1).t >= ks[0].t) throw new Error(`${L.id}.${path.join('.')}: keys overlap`);
    cur.keyframes.push(...ks);
  } else o[last] = { keyframes: ks }; // a constant: the first new key holds its value
}
const SCALE1 = [100, 100];
// Alive: the digits nod forward in a ripple; the hatching opens and closes; the mark wobbles.
year.letters.forEach((id, n) => addKeys(byId(id), ['transform', 'rotationX'],
  [[228 + n * 4, 0, 'easeInOut'], [236 + n * 4, 28, [0.3, 0, 0.2, 1]], [247 + n * 4, -6, 'easeInOut'], [254 + n * 4, 0]]));
layers().filter((l) => l.id.startsWith('graphics-fill-')).forEach((L, n) => {
  const c = L.effects[0];
  c.completion.keyframes.push({ t: 232 + n * 2, v: 52, ease: 'easeInOut' }, { t: 248 + n * 2, v: 80, ease: 'easeInOut' }, { t: 266 + n * 2, v: 52 });
});
{
  const mk = byId('mark');
  mk.effects[0].bend.keyframes.push({ t: 238, v: 0, ease: 'easeInOut' }, { t: 246, v: 24, ease: 'easeInOut' }, { t: 254, v: -12, ease: 'easeInOut' }, { t: 261, v: 0 });
  addKeys(mk, ['transform', 'scale'], [[238, SCALE1, 'easeInOut'], [246, [108, 93], 'easeInOut'], [254, [97, 103], 'easeInOut'], [261, SCALE1]]);
}
// Away, top to bottom, from frame X.
const X = 292, GO = [0.55, 0, 0.9, 0.5];
intro.letters.forEach((id, n) => {
  const L = byId(id), at = L.transform.position.keyframes.at(-1).v;
  addKeys(L, ['transform', 'position'], [[X + n * 2, at, GO], [X + 12 + n * 2, [at[0], at[1] - 1100]]]);
  addKeys(L, ['transform', 'scale'], [[X + n * 2, SCALE1, GO], [X + 10 + n * 2, [70, 170]]]);
});
{
  const st = byId('to-T');
  addKeys(st, ['transform', 'scale'], [[X + 8, SCALE1, [0.3, 0, 0.6, 0.6]], [X + 18, [100, 0]]]); // sinks into its floor
  const O = byId('to-O'), at = O.transform.position.keyframes.at(-1).v;
  // A last bounce: squashes, then leaps up and out of the top (INTRO is gone by then), stretching as it goes.
  addKeys(O, ['transform', 'position'], [[X + 12, at, 'easeInOut'], [X + 17, [at[0], at[1] + 10 * u], [0.2, 0.7, 0.4, 1]], [X + 32, [at[0], at[1] - 2400]]]);
  addKeys(O, ['transform', 'scale'], [[X + 12, SCALE1, 'easeInOut'], [X + 17, [122, 80], OUT], [X + 23, [84, 122]]]);
}
motion.letters.forEach((id, n) => {
  const L = byId(id), at = L.transform.position.keyframes.at(-1).v;
  addKeys(L, ['transform', 'position'], [[X + 14 + n * 2, at, GO], [X + 24 + n * 2, [at[0], at[1] + caps[1] * 1.08]]]);
});
addKeys(byId('motion-band'), ['transform', 'scale'], [[X + 22, SCALE1, GO], [X + 32, [100, 0]]]);
graphics.letters.forEach((id, n) => {
  const L = byId(id);
  addKeys(L, ['transform', 'scale'], [[X + 22 + n * 2, SCALE1, GO], [X + 36 + n * 2, [0, 0]]]);
  addKeys(L, ['transform', 'rotation'], [[X + 22 + n * 2, 0, GO], [X + 36 + n * 2, 300]]);
});
year.letters.forEach((id, n) => addKeys(byId(id), ['transform', 'rotationX'], [[X + 30 + n * 3, 0, GO], [X + 42 + n * 3, 90]])); // fall back flat
{
  const mk = byId('mark');
  addKeys(mk, ['transform', 'scale'], [[X + 34, SCALE1, GO], [X + 46, [0, 0]]]);
  mk.effects[0].bend.keyframes.push({ t: X + 34, v: 0, ease: GO }, { t: X + 46, v: -40 });
}
for (const id of ['rule-top', 'rule-floor']) byId(id).stroke.trimStart = k([X + 40, 0, [0.7, 0, 0.2, 1]], [X + 56, 100]);
for (const L of layers().filter((l) => l.type === 'text' && /^(head|foot)-/.test(l.id))) L.transform.opacity.keyframes.push({ t: X + 44, v: 100, ease: 'hold' }, { t: X + 45, v: 0 });

// ---- paper: three grain stills, looped with time remapping, over everything ------------------
// Like a scanned texture shot three times: each still holds 4 frames inside the "paper" composition, and the layer's
// time remap plays that 12-frame stretch and loops it (loopOut) for the whole poster.
const G = 720, STILLS = 3, HOLD = 4;
function grain(seed0) {
  const png = new pngjs.PNG({ width: G, height: G });
  let seed = seed0;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const coarse = Array.from({ length: 25 * 25 }, rnd);
  const smooth = (x, y) => { // value noise over a 24-cell lattice, for the paper's mottling
    const gx = (x / G) * 24, gy = (y / G) * 24, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    const v = (a, b) => coarse[b * 25 + a];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (v(ix, iy) * (1 - sx) + v(ix + 1, iy) * sx) * (1 - sy) + (v(ix, iy + 1) * (1 - sx) + v(ix + 1, iy + 1) * sx) * sy;
  };
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const n = (rnd() + rnd() + rnd() - 1.5) * 34 + (smooth(x, y) - 0.5) * 26;
    const i = (y * G + x) * 4, v = Math.max(0, Math.min(255, Math.round(128 + n)));
    png.data[i] = png.data[i + 1] = png.data[i + 2] = v; png.data[i + 3] = 255;
  }
  return pngjs.PNG.sync.write(png);
}
delete scene.assets.grain;
const paperLayers = [];
for (let n = 0; n < STILLS; n++) {
  writeFileSync(join(HERE, `paper-${n + 1}.png`), grain(7 + n * 1013));
  scene.assets[`paper${n + 1}`] = { type: 'image', src: `paper-${n + 1}.png` };
  paperLayers.push({ id: `still-${n + 1}`, type: 'image', asset: `paper${n + 1}`, in: n * HOLD, out: (n + 1) * HOLD,
    transform: { position: [S / 2, S / 2], scale: [S / G * 100, S / G * 100] } });
}
scene.compositions.paper = { width: S, height: S, fps: FPS, duration: STILLS * HOLD, layers: paperLayers };
const loopSec = (STILLS * HOLD) / FPS;
layers().unshift(
  { id: 'paper', type: 'precomp', composition: 'paper', blendMode: 'overlay', transform: { opacity: 55 },
    timeRemap: { keyframes: [{ t: 0, v: 0 }, { t: STILLS * HOLD, v: loopSec }], expr: 'loopOut()' } },
  // Ink into paper: a fine wobble on every edge, over everything below (the grain comes from the paper stills).
  { id: 'press', type: 'solid', color: '#000000', size: [S, S], adjustment: true,
    effects: [{ type: 'turbulentDisplace', amount: 2.2, size: 5, complexity: 3 }] },
);

writeFileSync(join(HERE, 'poster.json'), JSON.stringify(scene, null, 2) + '\n');

// ---- the comic cut (poster-comic.json) ---------------------------------------------------------
// The same poster, animated like a printed comic come to life: everything steps on twos (15 drawings a second), and
// the hits land on ones: a frame of inverted colour, then a burst and speed lines behind the type for a few frames.
// The red plate jumps out of register on every hit; a red halftone field sits under the type; speed lines trail the hop and the
// exits; the falling and leaping O leaves multiples behind it.
{
  const C = scene.compositions.main;
  C.posterizeTime = 15;
  const toAt = byId('to').transform.position;
  const oKeys = byId('to-O').transform.position.keyframes;
  const oWorld = (y) => [toAt[0] + oKeys[0].v[0], toAt[1] + y];
  const oFoot = oKeys[1].v[1];
  const d = caps[3];
  const ONES = { posterizeTime: 0 };
  const hits = [
    { f: T0 + 18, at: oWorld(oFoot), r: 260, big: false }, // the O hits the line
    { f: T0 + 28, at: [toAt[0] + TX, toAt[1] + FLOOR], r: 340, big: true }, // the T stem slams down
    { f: T0 + 37, at: oWorld(oFoot), r: 200, big: false },
    { f: Y0 + 45, at: [S - M - d / 2, BASE - d / 2], r: 360, big: true }, // the mark pops
    { f: 195, at: [S / 2, tops[0] + caps[0]], r: 300, big: false }, // INTRO lands from its hop
    { f: X, at: [S / 2, S / 2], r: 0, big: true }, // everything goes
  ];
  const fx = [], behind = [];
  for (const [n, h] of hits.entries()) {
    // One frame of inverted colour (two for the big ones): white over everything in difference mode.
    fx.push({ id: `hit-${n}-invert`, type: 'solid', color: '#ffffff', size: [S, S], blendMode: 'difference', in: h.f, out: h.f + (h.big ? 2 : 1), ...ONES });
    if (!h.r) continue;
    const life = h.big ? 6 : 4, a = h.f + 1;
    // A jagged burst in red ink, then speed lines radiating out of it, both growing fast and gone.
    behind.push({ id: `hit-${n}-burst`, type: 'shape', fill: RED, in: a, out: a + life, ...ONES,
      shape: { kind: 'star', points: 14, outerRadius: h.r, innerRadius: h.r * 0.62 },
      transform: { position: h.at, rotation: n * 23, scale: k([a, [55, 55], OUT], [a + life, [125, 125]]),
        opacity: k([a + life - 2, 100], [a + life - 1, 0]) } });
    behind.push({ id: `hit-${n}-lines`, type: 'shape', fill: INK, in: a, out: a + life + 1, ...ONES,
      shape: { kind: 'path', d: `M-3,${-h.r * 2.4} H3 V${-h.r * 1.5} H-3 Z` },
      repeat: { copies: 28, transform: { rotation: 360 / 28 } },
      transform: { position: h.at, rotation: n * 7, scale: k([a, [80, 80], OUT], [a + life + 1, [140, 140]]) } });
  }
  // Speed lines trailing a move: thin ink strokes of ragged lengths under a word, pulled the opposite way.
  const streaks = (id, x0, x1, y, from, to, dy) => {
    let seed = id.length * 977;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 14; i++) {
      const x = x0 + (x1 - x0) * (i + 0.5) / 14 + (rnd() - 0.5) * 40, len = 120 + rnd() * 260, w = 3 + rnd() * 5;
      const y1 = y + rnd() * 60 * Math.sign(dy);
      behind.push({ id: `${id}-${i}`, type: 'shape', fill: INK, in: from, out: to,
        shape: { kind: 'rect', size: [w, len] }, transform: { anchor: [0, -Math.sign(dy) * len / 2], position: k([from, [x, y1]], [to, [x, y1 + dy]]),
          scale: k([from, [100, 20], OUT], [from + 2, [100, 100]], [to, [100, 0]]) } });
    }
  };
  streaks('hop-lines', M + 60, S - M - 60, tops[0] + caps[0] + 40, 186, 196, 90); // INTRO comes back down
  streaks('exit-lines', M + 60, S - M - 60, tops[0] + caps[0] + 20, X + 2, X + 14, 160); // INTRO flies away
  // Multiples: outline ghosts of the O, a drawing or two behind it, only while it falls and while it leaps away.
  const O = byId('to-O');
  const ghosts = [];
  for (const [w, [from, to]] of [[T0 + 6, T0 + 18], [X + 17, X + 32]].entries()) for (const lag of [2, 4]) {
    const g = structuredClone(O);
    Object.assign(g, { id: `to-O-ghost-${w}-${lag}`, in: from, out: to, startOffset: (O.startOffset ?? 0) + lag });
    delete g.fill;
    g.stroke = { color: RED, width: 6 };
    g.transform.opacity = lag === 2 ? 70 : 35;
    delete g.transform.rotationY;
    ghosts.push(g);
  }
  C.layers.splice(C.layers.indexOf(O) + 1, 0, ...ghosts);
  // Misregistration: on every hit the colour plates jump out of register for a few frames, then settle back.
  const reg = [[0, [0, 0]]];
  for (const h of hits) reg.push([h.f - 1, [0, 0], 'hold'], [h.f, [18, -6], 'hold'], [h.f + 2, [-8, 4], 'hold'], [h.f + 4, [0, 0], 'hold']);
  reg.sort((p, q) => p[0] - q[0]);
  const misreg = { id: 'misreg', type: 'solid', color: '#000000', size: [S, S], adjustment: true, ...ONES,
    effects: [{ type: 'rgbSplit', offset: k(...reg.map(([t, v]) => [t, v, 'hold'])) }] };
  // A red halftone field under the type: dots big in the lower left corner, fading to nothing, slowly turning.
  const dots = { id: 'dots', type: 'solid', size: [S, S], transform: { position: [S / 2, S / 2], opacity: 75 },
    color: { gradient: 'radial', center: [S * 0.06, S * 0.96], radius: k([0, S * 0.3], [DUR, S * 0.5]),
      stops: [{ at: 0, color: '#000000ff' }, { at: 100, color: '#00000000' }] },
    effects: [{ type: 'halftone', size: 16, angle: k([0, 30], [DUR, 60]), source: 'luma', color: RED }] };
  const paperAt = C.layers.findIndex((l) => l.id === 'press');
  C.layers.splice(paperAt + 1, 0, misreg, ...fx);
  C.layers.push(...behind, dots);
  writeFileSync(join(HERE, 'poster-comic.json'), JSON.stringify(scene, null, 2) + '\n');
}
