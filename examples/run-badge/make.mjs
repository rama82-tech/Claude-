// Run summary: the activity screen a running app shows after a run that set a personal best, at phone size.
// A city map with the route drawing on and kilometre markers, the stats counting up, the splits chart growing, then
// a "fastest 10K" banner sliding in over the map. Built from shapes: streets, blocks and parks, the medal (a star with
// a ring cut out of it, round corners), the burst (repeat) and the dashed average-pace line.
// Run `node make.mjs` to write run-badge.json (build.sh renders it).
import { writeFileSync } from 'node:fs';

const W = 1080, H = 1920, FPS = 30, DUR = 210;
const INK = '#111317', GREY = '#6b7079', RULE = '#e6e8eb', ACCENT = '#2f5bea', BG = '#ffffff';
const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const text = (id, t, size, x, y, extra = {}) => ({ id, type: 'text', text: t, fontFamily: 'DM Sans', fontSize: size, color: INK, align: 'left', ...extra,
  transform: { position: [x, y], ...(extra.transform ?? {}) } });
const path = (id, d, extra) => ({ id, type: 'shape', shape: { kind: 'path', d }, ...extra });
const poly = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join('');

// ---- the map (its own composition, so it is clipped to its box) ----------------------------------------------------
const MW = 1080, MH = 800;
const gx = (i) => i * 150, gy = (j) => j * 130; // street grid, before the map is turned
const GX = [-3, 10], GY = [-3, 8];
const OX = -525, OY = -260; // grid point that sits at the map's centre
const map = [];
const inMap = (L) => ({ ...L, parent: 'city', transform: { position: [OX, OY], ...(L.transform ?? {}) } });
// Blocks between the streets: most are buildings, a few are parks.
const PARKS = new Set(['2,2', '2,3', '7,4', '-1,5', '8,0', '0,-1']);
const blocks = [], parks = [];
for (let i = GX[0]; i < GX[1]; i++) for (let j = GY[0]; j < GY[1]; j++) {
  const r = `M${gx(i) + 14},${gy(j) + 14}H${gx(i + 1) - 14}V${gy(j + 1) - 14}H${gx(i) + 14}Z`;
  (PARKS.has(`${i},${j}`) ? parks : blocks).push(r);
}
const streetsD = [];
for (let i = GX[0]; i <= GX[1]; i++) streetsD.push(`M${gx(i)},${gy(GY[0])}V${gy(GY[1])}`);
for (let j = GY[0]; j <= GY[1]; j++) streetsD.push(`M${gx(GX[0])},${gy(j)}H${gx(GX[1])}`);
const avenue = `M${gx(-3)},${gy(7.4)} L${gx(10)},${gy(-1.2)}`;
const river = `M${gx(-3)},${gy(5.6)} C${gx(1)},${gy(4.4)} ${gx(2)},${gy(6.8)} ${gx(5)},${gy(5.5)} S${gx(8)},${gy(3.4)} ${gx(10.5)},${gy(4.3)}`;
// The route: a loop along the streets, and where each kilometre falls on it.
const ROUTE = [[1, 4], [1, 1], [4, 1], [4, 0], [6, 0], [6, 3], [5, 3], [5, 4], [1, 4]].map(([i, j]) => [gx(i), gy(j)]);
const segs = ROUTE.slice(1).map((p, n) => Math.hypot(p[0] - ROUTE[n][0], p[1] - ROUTE[n][1]));
const total = segs.reduce((a, b) => a + b, 0);
const along = (d) => {
  for (let n = 0; n < segs.length; n++) {
    if (d <= segs[n]) { const t = d / segs[n], a = ROUTE[n], b = ROUTE[n + 1]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    d -= segs[n];
  }
  return ROUTE.at(-1);
};
const DRAW = [10, 92]; // frames the route draws over
const pop = (t) => k([t, [0, 0], [0.3, 1.6, 0.5, 1]], [t + 8, [100, 100]]);
map.push(
  { id: 'city', type: 'null', transform: { position: [MW / 2, 300], rotation: -6, scale: k([0, [90, 90], 'easeOut'], [DUR, [95, 95]]) } },
  ...Array.from({ length: 9 }, (_, n) => {
    const km = n + 1, [x, y] = along((total * km) / 10), t = Math.round(DRAW[0] + ((DRAW[1] - DRAW[0]) * km) / 10);
    return [
      text(`km${km}`, String(km), 19, 0, 0, { align: 'center', fontWeight: 500, color: '#ffffff', parent: 'city',
        transform: { position: [x + OX, y + OY + 1], rotation: 6, opacity: k([t, 0], [t + 4, 100]) } }),
      inMap({ id: `kmDot${km}`, type: 'shape', shape: { kind: 'ellipse', size: [34, 34] }, fill: INK, stroke: { color: '#ffffff', width: 4 },
        transform: { position: [x + OX, y + OY], scale: pop(t) } }),
    ];
  }).flat(),
  inMap({ id: 'start', type: 'shape', shape: { kind: 'ellipse', size: [44, 44] }, fill: '#1fae55', stroke: { color: '#ffffff', width: 6 },
    transform: { position: [ROUTE[0][0] + OX, ROUTE[0][1] + OY], scale: pop(4) } }),
  inMap(path('route', poly(ROUTE), { stroke: { color: ACCENT, width: 13, cap: 'round', join: 'round', trimEnd: k([DRAW[0], 0, 'easeInOut'], [DRAW[1], 100]) } })),
  inMap(path('routeCase', poly(ROUTE), { stroke: { color: '#ffffff', width: 25, cap: 'round', join: 'round', trimEnd: k([DRAW[0], 0, 'easeInOut'], [DRAW[1], 100]) } })),
  text('label1', 'HARBOUR ROAD', 17, 0, 0, { align: 'center', color: '#8d9198', tracking: 2, parent: 'city', transform: { position: [gx(2.5) + OX, gy(0) + OY + 1] } }),
  text('label2', 'MILL STREET', 17, 0, 0, { align: 'center', color: '#8d9198', tracking: 2, parent: 'city', transform: { position: [gx(3) + OX + 1, gy(5.5) + OY], rotation: 90 } }),
  text('label3', 'Victoria Park', 20, 0, 0, { align: 'center', color: '#4f8a46', parent: 'city', transform: { position: [gx(2.5) + OX, gy(3) + OY] } }),
  text('label4', 'Canal', 20, 0, 0, { align: 'center', color: '#5b8db3', parent: 'city', transform: { position: [gx(7.4) + OX, gy(4.05) + OY], rotation: -12 } }),
  inMap(path('avenue', avenue, { stroke: { color: '#ffffff', width: 30 } })),
  inMap(path('avenueCase', avenue, { stroke: { color: '#dcd9d2', width: 36 } })),
  inMap(path('streets', streetsD.join(''), { stroke: { color: '#ffffff', width: 18 } })),
  inMap(path('river', river, { stroke: { color: '#b8d6ec', width: 70, cap: 'round' } })),
  inMap({ id: 'parks', type: 'shape', shape: { kind: 'path', d: parks.join(''), roundCorners: 10 }, fill: '#cfe6c3' }),
  inMap({ id: 'blocks', type: 'shape', shape: { kind: 'path', d: blocks.join(''), roundCorners: 8 }, fill: '#e7e5e0' }),
  { id: 'land', type: 'solid', color: '#f1efeb', size: [MW, MH] },
);

// ---- the screen ----------------------------------------------------------------------------------------------------
const MAP_Y = 250;
const fadeIn = (t) => ({ opacity: k([t, 0], [t + 10, 100]) });
const stat = (id, label, value, x, y, t, extra = {}) => [
  text(`${id}L`, label, 29, x, y, { color: GREY, transform: fadeIn(t) }),
  text(`${id}V`, value, 62, x, y + 62, { fontWeight: 500, tracking: -1, ...extra, transform: fadeIn(t) }),
];
const PACE = [301, 297, 294, 291, 293, 288, 289, 285, 284, 272]; // seconds per km
const BASE = 1812, bh = (p) => (330 - p) * 3.7 + 36;
const avg = PACE.reduce((a, b) => a + b, 0) / PACE.length;
const bars = PACE.map((p, n) => {
  const x = 60 + n * 98 + 37, h = bh(p), t = 40 + n * 4, fastest = p === Math.min(...PACE);
  return [
    text(`kmL${n}`, String(n + 1), 24, x, BASE + 34, { align: 'center', color: fastest ? INK : GREY, fontWeight: fastest ? 500 : 400 }),
    { id: `bar${n}`, type: 'shape', shape: { kind: 'rect', size: [74, h], radius: 12 }, fill: fastest ? ACCENT : '#c9d5fb',
      transform: { anchor: [0, h / 2], position: [x, BASE], scale: k([t, [100, 0], [0.2, 0.9, 0.3, 1]], [t + 22, [100, 100]]) } },
  ];
}).flat();
const avgY = Math.round(BASE - bh(avg));

// The personal-best banner that slides down over the map.
const BX = 150, BY = 938, BT = 108, slide = [0.2, 1.2, 0.35, 1];
const drop = ([x, y]) => k([BT, [x, y + 90], slide], [BT + 18, [x, y]]);
const toast = (L) => ({ ...L, in: BT, transform: { ...L.transform, opacity: k([BT, 0, 'easeOut'], [BT + 8, 100]) } });
const banner = [
  text('pbSub', '48:31  ·  1:12 faster than your previous best', 28, 0, 0, { color: GREY, transform: { position: drop([228, BY + 26]) } }),
  text('pbTitle', 'Fastest 10K yet', 40, 0, 0, { fontWeight: 500, transform: { position: drop([228, BY - 22]) } }),
  { id: 'medalStar', type: 'shape', shape: { kind: 'star', points: 5, outerRadius: 17, innerRadius: 7.5, roundCorners: 2 }, fill: '#ffffff',
    transform: { position: drop([BX, BY]), rotation: k([BT + 12, -72, 'easeOut'], [BT + 30, 0]) } },
  { id: 'medal', type: 'shape',
    shape: { kind: 'star', points: 14, outerRadius: 46, innerRadius: 41, roundCorners: 5,
      combine: [{ mode: 'subtract', kind: 'ellipse', size: [66, 66] }, { mode: 'add', kind: 'ellipse', size: [58, 58] }] },
    fill: { gradient: 'linear', start: [-30, -46], end: [30, 46], stops: [{ at: 0, color: '#ffd76b' }, { at: 55, color: '#f0a92a' }, { at: 100, color: '#d98a12' }] },
    transform: { position: drop([BX, BY]), rotation: k([BT + 12, -72, 'easeOut'], [BT + 30, 0]) } },
  { id: 'burst', type: 'shape', shape: { kind: 'rect', size: [5, 14], roundCorners: 2.5 }, fill: '#f0a92a', in: BT + 20,
    repeat: { copies: 12, transform: { anchor: [0, 62], rotation: 30 } },
    transform: { anchor: [0, 62], position: [BX, BY], scale: k([BT + 20, [80, 80], 'easeOut'], [BT + 38, [125, 125]]), opacity: k([BT + 20, 100], [BT + 28, 100, 'easeIn'], [BT + 40, 0]) } },
  { id: 'card', type: 'shape', shape: { kind: 'rect', size: [960, 168], radius: 30 }, fill: '#ffffff',
    effects: [{ type: 'dropShadow', offset: [0, 10], blur: 30, color: '#0f172a2e' }],
    transform: { position: drop([540, BY]) } },
];

const layers = [
  // Status bar and navigation
  text('clock', '9:41', 44, 128, 72, { fontWeight: 500, align: 'center' }),
  ...[12, 18, 24, 31].map((h, n) => ({ id: `sig${n}`, type: 'shape', shape: { kind: 'rect', size: [8, h], radius: 2 }, fill: INK, transform: { position: [826 + n * 12, 86 - h / 2] } })),
  path('wifi', 'M-22,-4 A31,31 0 0 1 22,-4 M-14,4 A20,20 0 0 1 14,4 M-6,12 A9,9 0 0 1 6,12', { stroke: { color: INK, width: 5, cap: 'round' }, transform: { position: [912, 70] } }),
  { id: 'battFill', type: 'shape', shape: { kind: 'rect', size: [44, 17], radius: 4 }, fill: INK, transform: { position: [988, 72] } },
  { id: 'batt', type: 'shape', shape: { kind: 'rect', size: [56, 27], radius: 8 }, stroke: { color: '#11131766', width: 3 }, transform: { position: [990, 72] } },
  { id: 'battNub', type: 'shape', shape: { kind: 'rect', size: [4, 10], radius: 2 }, fill: '#11131766', transform: { position: [1022, 72] } },
  path('back', 'M12,-22 L-10,0 L12,22', { stroke: { color: ACCENT, width: 6, cap: 'round', join: 'round' }, transform: { position: [64, 186] } }),
  text('navTitle', 'Morning Run', 46, 540, 186, { align: 'center', fontWeight: 500 }),
  path('share', 'M-14,-4 V16 H14 V-4 M0,-24 V6 M-10,-14 L0,-24 L10,-14', { stroke: { color: ACCENT, width: 5, cap: 'round', join: 'round' }, transform: { position: [1010, 184] } }),

  ...banner.map((L) => (L.id === 'burst' ? L : toast(L))),
  // The map fades into the page at its foot.
  { id: 'mapFade', type: 'shape', shape: { kind: 'rect', size: [MW, 120] }, transform: { position: [540, MAP_Y + MH - 60] },
    fill: { gradient: 'linear', start: [0, -60], end: [0, 60], stops: [{ at: 0, color: '#ffffff00' }, { at: 100, color: '#ffffff' }] } },
  { id: 'map', type: 'precomp', composition: 'map', transform: { position: [540, MAP_Y + MH / 2] } },

  // Stats
  text('when', 'Today at 7:42  ·  Riverside  ·  14°C, light wind', 29, 60, 1078, { color: GREY }),
  ...stat('dist', 'Distance', '10.02 km', 60, 1150, 20, { text: { expr: "fixed(easeOut(time, 0.7, 2.7, 0, 10.02), 2) + ' km'" } }),
  ...stat('time', 'Moving time', '48:31', 410, 1150, 24, { text: { expr: "let s = round(easeOut(time, 0.8, 2.8, 0, 2911))\nfloor(s / 60) + ':' + pad(s % 60, 2)" } }),
  ...stat('pace', 'Avg pace', '4:51 /km', 740, 1150, 28),
  ...stat('elev', 'Elevation', '64 m', 60, 1300, 32),
  ...stat('hr', 'Avg heart rate', '152 bpm', 410, 1300, 36, { text: { expr: "round(easeOut(time, 1.2, 3, 90, 152)) + ' bpm'" } }),
  ...stat('cal', 'Calories', '712', 740, 1300, 40),
  { id: 'rule1', type: 'solid', color: RULE, size: [960, 2], transform: { anchor: [0, 0], position: [60, 1440] } },

  // Splits
  text('splitsT', 'Splits', 40, 60, 1505, { fontWeight: 500 }),
  text('splitsS', 'Pace per kilometre', 27, 1020, 1507, { align: 'right', color: GREY }),
  text('avgL', 'avg 4:51', 22, 60, avgY - 20, { align: 'left', color: GREY, transform: fadeIn(92) }),
  path('avgLine', `M60,${avgY}H1020`, { stroke: { color: '#7d828b', width: 3, dash: [10, 8], trimEnd: k([84, 0, 'easeOut'], [104, 100]) }, transform: { position: [0, 0] } }),
  ...bars,
  { id: 'home', type: 'shape', shape: { kind: 'rect', size: [400, 14], radius: 7 }, fill: INK, transform: { position: [540, 1892] } },
];

const scene = {
  version: 1, main: 'main',
  assets: {
    sans: { type: 'font', src: '../step6/fonts/DMSans-Regular.ttf', family: 'DM Sans', weight: 400 },
    sansMed: { type: 'font', src: '../step6/fonts/DMSans-Medium.ttf', family: 'DM Sans', weight: 500 },
  },
  compositions: {
    main: { width: W, height: H, fps: FPS, duration: DUR, background: BG, layers },
    map: { width: MW, height: MH, fps: FPS, duration: DUR, layers: map },
  },
};
writeFileSync(new URL('./run-badge.json', import.meta.url), JSON.stringify(scene, null, 2) + '\n');
