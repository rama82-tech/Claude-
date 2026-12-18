// Run summary: the screen a running app shows after a workout that set a personal best. The dial's ticks sweep in,
// the progress ring closes, the distance counts up, then a seal stamps in with a small burst and a note under it.
// Built from the shape tools: repeat (ticks, burst), dashes (inner ring), stars and cutting (the seal), round corners
// and a wiggled outline (the blob behind the seal). Run `node make.mjs` to write run-badge.json (build.sh renders it).
import { writeFileSync } from 'node:fs';

const W = 1080, H = 1350, FPS = 30, DUR = 180;
const IVORY = '#f0eee6', CARD = '#faf9f5', INK = '#141413', MUTED = '#87867f', LINE = '#e3dfd4', CLAY = '#d97757', PALE = '#f2d8cb';
const CX = 540, CY = 640; // dial centre
const SX = 214, SY = 1130; // seal centre
const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const circle = (r) => `M0,${-r} A${r},${r} 0 1 1 0,${r} A${r},${r} 0 1 1 0,${-r}`;
const text = (id, t, size, x, y, extra = {}) => ({ id, type: 'text', text: t, fontFamily: 'DM Sans', fontSize: size, color: INK, align: 'center', ...extra,
  transform: { position: [x, y], ...(extra.transform ?? {}) } });
/** Fades in while rising 18 px, from frame `t`. */
const rise = (t, [x, y]) => ({ position: k([t, [x, y + 18], 'easeOut'], [t + 18, [x, y]]), opacity: k([t, 0, 'easeOut'], [t + 14, 100]) });

const layers = [
  // Header
  text('kicker', 'Saturday, 7:42', 30, CX, 150, { color: MUTED, transform: rise(0, [CX, 150]) }),
  text('title', 'Morning run', 58, CX, 208, { fontWeight: 500, tracking: -1, transform: rise(4, [CX, 208]) }),

  // The note under the dial: a card with the seal on its left.
  text('note2', '1:12 faster than your last 10K, on 14 September', 27, 330, 1162, { align: 'left', color: MUTED, transform: rise(104, [330, 1162]) }),
  text('note1', 'New personal best', 40, 330, 1106, { align: 'left', fontWeight: 500, transform: rise(98, [330, 1106]) }),

  // Burst: copies of one small shape turned about a point below it, so they sit on a circle round the seal;
  // scaling the layer from that point pushes them out.
  { id: 'burstA', type: 'shape', shape: { kind: 'polygon', points: 3, outerRadius: 7, roundCorners: 1.5 }, fill: CLAY,
    repeat: { copies: 10, transform: { anchor: [0, 64], rotation: 36 } }, in: 84,
    transform: { anchor: [0, 64], position: [SX, SY], scale: k([84, [70, 70], 'easeOut'], [112, [205, 205]]), opacity: k([84, 100], [100, 100, 'easeIn'], [116, 0]) } },
  { id: 'burstB', type: 'shape', shape: { kind: 'ellipse', size: [6, 6] }, fill: INK,
    repeat: { copies: 10, transform: { anchor: [0, 56], rotation: 36 } }, in: 86,
    transform: { anchor: [0, 56], position: [SX, SY], rotation: 18, scale: k([86, [80, 80], 'easeOut'], [112, [175, 175]]), opacity: k([86, 100], [100, 100, 'easeIn'], [114, 0]) } },

  // The seal: a scalloped star with a thin ring cut out of it (cut a disc away, add a smaller one back), and a
  // five-point star in the middle. It stamps in with a turn.
  { id: 'sealStar', type: 'shape', shape: { kind: 'star', points: 5, outerRadius: 25, innerRadius: 11, roundCorners: 3 }, fill: IVORY,
    transform: { position: [SX, SY], rotation: k([80, -40, 'easeOut'], [98, 0]), scale: k([80, [0, 0], [0.2, 1.5, 0.4, 1]], [96, [100, 100]]) } },
  { id: 'seal', type: 'shape', fill: CLAY,
    shape: { kind: 'star', points: 16, outerRadius: 76, innerRadius: 67, roundCorners: 7,
      combine: [{ mode: 'subtract', kind: 'ellipse', size: [110, 110] }, { mode: 'add', kind: 'ellipse', size: [100, 100] }] },
    transform: { position: [SX, SY], rotation: k([80, -40, 'easeOut'], [98, 0]), scale: k([80, [0, 0], [0.2, 1.5, 0.4, 1]], [96, [100, 100]]) } },
  // A soft blob behind the seal, its outline drifting.
  { id: 'blob', type: 'shape', shape: { kind: 'ellipse', size: [196, 184], wiggle: { amount: 8, speed: 0.7, detail: 3, seed: 4 } }, fill: PALE,
    transform: { position: [SX + 6, SY + 4], scale: k([84, [40, 40], 'easeOut'], [104, [100, 100]]), opacity: k([84, 0], [96, 100]) } },
  { id: 'card', type: 'shape', shape: { kind: 'rect', size: [920, 250], radius: 30 }, fill: CARD, stroke: { color: LINE, width: 2 },
    transform: rise(76, [CX, 1130]) },

  // Centre of the dial: distance counting up, then time and pace.
  text('pace', '48:31  ·  4:51 /km', 32, CX, 760, { transform: rise(30, [CX, 760]) }),
  text('unit', 'kilometres', 30, CX, 706, { color: MUTED, transform: rise(26, [CX, 706]) }),
  text('dist', '10.02', 156, CX, 610, { fontWeight: 500, tracking: -4,
    text: { expr: 'fixed(easeOut(time, 0.4, 2.4, 0, 10.02), 2)' }, transform: rise(10, [CX, 610]) }),

  // The dial: the progress ring closing over its track, a dotted inner ring drifting round, and the ticks.
  { id: 'progress', type: 'shape', shape: { kind: 'path', d: circle(282) }, stroke: { color: CLAY, width: 18, cap: 'round', trimEnd: k([12, 0, [0.5, 0, 0.2, 1]], [74, 100]) },
    transform: { position: [CX, CY] } },
  { id: 'track', type: 'shape', shape: { kind: 'path', d: circle(282) }, stroke: { color: LINE, width: 18 }, transform: { position: [CX, CY], opacity: k([0, 0], [12, 100]) } },
  { id: 'dots', type: 'shape', shape: { kind: 'path', d: circle(242) }, stroke: { color: '#c3bfb2', width: 4, cap: 'round', dash: [0.1, 11.9], dashOffset: { expr: 'time * -14' } },
    transform: { position: [CX, CY], opacity: k([16, 0], [34, 100]) } },
  { id: 'majorTicks', type: 'shape', shape: { kind: 'rect', size: [4, 26], roundCorners: 2 }, fill: INK,
    repeat: { copies: k([0, 1], [40, 12]), transform: { anchor: [0, 326], rotation: 30 } },
    transform: { anchor: [0, 326], position: [CX, CY] } },
  { id: 'ticks', type: 'shape', shape: { kind: 'rect', size: [2.5, 14] }, fill: '#b5b1a4',
    repeat: { copies: k([0, 1], [40, 60]), transform: { anchor: [0, 320], rotation: 6 } },
    transform: { anchor: [0, 320], position: [CX, CY] } },
];

const scene = {
  version: 1, main: 'main',
  assets: {
    sans: { type: 'font', src: '../step6/fonts/DMSans-Regular.ttf', family: 'DM Sans', weight: 400 },
    sansMed: { type: 'font', src: '../step6/fonts/DMSans-Medium.ttf', family: 'DM Sans', weight: 500 },
  },
  compositions: { main: { width: W, height: H, fps: FPS, duration: DUR, background: IVORY, layers } },
};
writeFileSync(new URL('./run-badge.json', import.meta.url), JSON.stringify(scene, null, 2) + '\n');
