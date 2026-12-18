// Step 5 demo: remove a ball from a moving shot with two clicks.
//   01 the shot · 02 the AI matte (a click on the ball, one on its shadow) · 03 content-aware fill, wiped
//   in over the original · 04 all three side by side, under a title.
// The reel is itself a template: title, tagline and accent are controls (strata template cleanup.json).
import { writeFileSync } from 'node:fs';

const W = 960, H = 540, S = 90; // section length = the clip length
const CLICK = [110, 280], SHADOW = [160, 318];
const fonts = {
  anton: { type: 'font', src: 'fonts/Anton.ttf', family: 'Anton', weight: 400 },
  oswald: { type: 'font', src: 'fonts/Oswald-Bold.ttf', family: 'Oswald', weight: 700 },
};
const k = (...pairs) => ({ keyframes: pairs.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const clip = (id, asset, start, extra = {}) => ({ id, type: 'video', asset, startOffset: start, in: start, out: start + S, ...extra });
const HOLD = 24; // section 02 opens on the first frame, frozen, for the clicks

/** A section label: accent bar, number and words, sliding in. */
const label = (n, words, start, len = S) => [
  {
    id: `label${n}`, type: 'text', text: `${String(n).padStart(2, '0')}   ${words}`, fontFamily: 'Oswald', fontWeight: 700, fontSize: 24, tracking: 2,
    color: '#ffffff', align: 'left', in: start, out: start + len, startOffset: start,
    transform: { position: k([0, [54, 61], 'easeOut'], [10, [44, 61]]), opacity: k([0, 0], [8, 100], [len - 8, 100], [len - 1, 0]) },
  },
  {
    id: `bar${n}`, type: 'solid', color: { control: 'accent' }, size: [6, 30], in: start, out: start + len, startOffset: start,
    transform: { position: [28, 52], scale: k([0, [100, 0], 'easeOut'], [10, [100, 100]]) },
  },
];

/** One click: a ring that pops out of the point and fades, and a dot that stays a moment. */
const click = (id, [x, y], start) => [
  { id: `${id}Ring`, type: 'shape', shape: { kind: 'ellipse', size: [70, 70] }, stroke: { color: { control: 'accent' }, width: 4 },
    in: start, out: start + 24, startOffset: start, transform: { position: [x, y], scale: k([0, [10, 10], 'easeOut'], [20, [100, 100]]), opacity: k([0, 100], [20, 0]) } },
  { id: `${id}Dot`, type: 'shape', shape: { kind: 'ellipse', size: [12, 12] }, fill: '#ffffff', stroke: { color: '#000000', width: 2 },
    in: start, out: start + 30, startOffset: start, transform: { position: [x, y], opacity: k([0, 100], [22, 100], [30, 0]) } },
];

const A = 0, B = S, C = B + HOLD + S, D = C + S, END = D + 120;
const layers = [
  // 04 — side by side under the title
  {
    id: 'title', type: 'text', text: '{{title}}', fontFamily: 'Anton', fontSize: 78, align: 'center', color: '#ffffff', in: D, out: END, startOffset: D,
    transform: { position: [W / 2, 132] },
    animators: [{ stagger: { duration: 12, delay: 1.5, ease: 'easeOut' }, opacity: 0, position: [0, 40] }],
  },
  {
    id: 'tagline', type: 'text', text: '{{tagline}}', fontFamily: 'Oswald', fontWeight: 700, fontSize: 22, tracking: 3, align: 'center', color: { control: 'accent' },
    in: D, out: END, startOffset: D, transform: { position: [W / 2, 190], opacity: k([10, 0], [24, 100]) },
  },
  ...['THE SHOT', 'AI MATTE', 'CLEAN PLATE'].map((t, i) => ({
    id: `cap${i}`, type: 'text', text: t, fontFamily: 'Oswald', fontWeight: 700, fontSize: 18, tracking: 2, align: 'center', color: '#c9ced8',
    in: D, out: END, startOffset: D, transform: { position: [170 + 310 * i, 430], opacity: k([14 + 6 * i, 0], [26 + 6 * i, 100]) },
  })),
  ...[['plate', 'p4a'], ['ballMatte', 'p4b'], ['clean', 'p4c']].map(([asset, id], i) => ({
    id, type: 'video', asset, loop: true, startOffset: D, in: D, out: END,
    transform: { position: k([10 + 6 * i, [170 + 310 * i, 330], 'easeOut'], [26 + 6 * i, [170 + 310 * i, 310]]), scale: [30, 30], opacity: k([10 + 6 * i, 0], [26 + 6 * i, 100]) },
  })),
  { id: 'bg4', type: 'solid', color: '#14161b', in: D, out: END },

  // 03 — the clean plate, wiped in over the original
  ...label(3, 'CONTENT-AWARE FILL', C),
  { id: 'divider', type: 'solid', color: '#ffffff', size: [3, H], in: C, out: C + S, startOffset: C, transform: { position: k([6, [-4, H / 2], 'easeInOut'], [60, [W + 4, H / 2]]) } },
  { id: 'wipe', type: 'solid', color: '#ffffff', size: [W, H], visible: false, in: C, out: C + S, startOffset: C, transform: { position: k([6, [W / 2, H / 2], 'easeInOut'], [60, [W * 1.5 + 4, H / 2]]) } },
  clip('orig3', 'plate', C, { matte: { layer: 'wipe', mode: 'alpha' } }),
  clip('clean3', 'clean', C),

  // 02 — the AI matte: two clicks on the frozen first frame, then the ball glows in the accent colour as it rolls
  ...label(2, 'AI MATTE · CLICK TO SELECT', B, HOLD + S),
  ...click('c1', CLICK, B + 2),
  ...click('c2', SHADOW, B + 11),
  { id: 'glowHold', type: 'solid', color: { control: 'accent' }, in: B, out: B + HOLD, startOffset: B, matte: { layer: 'matteHold', mode: 'luma' }, transform: { opacity: k([12, 0], [22, 70]) } },
  { id: 'glow', type: 'solid', color: { control: 'accent' }, in: B + HOLD, out: C, matte: { layer: 'matte2', mode: 'luma' }, transform: { opacity: 70 } },
  { id: 'dim', type: 'solid', color: '#000000', in: B, out: C, startOffset: B, transform: { opacity: k([12, 0], [22, 45]) } },
  { id: 'matteHold', type: 'image', asset: 'matteFirst', visible: false, in: B, out: B + HOLD },
  clip('matte2', 'ballMatte', B + HOLD, { visible: false }),
  { id: 'hold2', type: 'image', asset: 'plateFirst', in: B, out: B + HOLD },
  clip('shot2', 'plate', B + HOLD),

  // 01 — the shot as filmed
  ...label(1, 'THE SHOT', A),
  clip('shot1', 'plate', A),
];

const scene = {
  version: 1,
  main: 'reel',
  controls: {
    title: { type: 'text', default: 'CLICK. GONE.', label: 'Title' },
    tagline: { type: 'text', default: 'AI MATTE  +  CONTENT-AWARE FILL', label: 'Tagline' },
    accent: { type: 'color', default: '#2de0c8', label: 'Accent colour' },
  },
  assets: {
    ...fonts,
    plate: { type: 'video', src: 'plate.mp4' },
    ballMatte: { type: 'video', src: 'plate-ball.mp4' },
    clean: { type: 'video', src: 'plate-clean.mp4' },
    plateFirst: { type: 'image', src: 'plate-first.png' },
    matteFirst: { type: 'image', src: 'plate-ball-first.png' },
  },
  compositions: { reel: { width: W, height: H, fps: 30, duration: END, background: '#000000', layers } },
};
writeFileSync(new URL('./cleanup.json', import.meta.url), JSON.stringify(scene, null, 2) + '\n');
