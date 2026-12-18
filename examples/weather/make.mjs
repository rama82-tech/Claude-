// Weather cards: three glass cards (a sunny afternoon, a clear night, rain) on a dark backdrop, coming in one after
// another. Run `node make.mjs` here to write weather.json, then render it (build.sh). Everything is drawn with
// shapes and gradients: the sun, the moon's surface, the cloud's puffs, the rain and the icons.
import { writeFileSync } from 'node:fs';

const W = 1920, H = 1080, FPS = 30, DUR = 240;
const CW = 420, CH = 470, SH = 104; // card, and its stats strip at the bottom
const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const lin = (start, end, stops) => ({ gradient: 'linear', start, end, stops: stops.map(([at, color]) => ({ at, color })) });
const rad = (center, radius, stops) => ({ gradient: 'radial', center, radius, stops: stops.map(([at, color]) => ({ at, color })) });
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const text = (id, t, size, x, y, extra = {}) => ({ id, type: 'text', text: t, fontFamily: 'DM Sans', fontSize: size, color: '#ffffff', align: 'center', ...extra, transform: { position: [x, y], ...(extra.transform ?? {}) } });
const icon = (id, d, x, y, { scale = 100, ...extra } = {}) => ({ id, type: 'shape', shape: { kind: 'path', d }, stroke: { color: '#ffffffd9', width: 1.3, cap: 'round', join: 'round' }, ...extra, transform: { position: [x, y], scale: [scale, scale] } });
const ICONS = {
  wind: 'M-8,-4 C-5,-6.5 -2,-1.5 1,-4 C3,-5.8 5.5,-5.2 7,-3.5 M-8,0.5 C-5,-2 -2,3 1,0.5 C3,-1.3 5.5,-0.7 7,1 M-8,5 C-5,2.5 -2,7.5 1,5 C3,3.2 5.5,3.8 7,5.5',
  drop: 'M0,-7.5 C2.5,-4 6,-0.5 6,2.8 A6,6 0 0 1 -6,2.8 C-6,-0.5 -2.5,-4 0,-7.5 Z',
  dropFill: 'M-6,2.8 A6,6 0 0 0 6,2.8 Z',
  sun: 'M0,-3.2 A3.2,3.2 0 1 1 0,3.2 A3.2,3.2 0 1 1 0,-3.2 Z M0,-8 V-6 M0,6 V8 M-8,0 H-6 M6,0 H8 M-5.7,-5.7 L-4.3,-4.3 M4.3,4.3 L5.7,5.7 M-5.7,5.7 L-4.3,4.3 M4.3,-4.3 L5.7,-5.7',
  pin: 'M0,8 C-3.5,4 -6,1 -6,-2 A6,6 0 1 1 6,-2 C6,1 3.5,4 0,8 Z M0,-4.2 A2,2 0 1 1 0,0.2 A2,2 0 1 1 0,-4.2 Z',
};

/** What every card shows: the temperature counting up, the place, a line about the sun, and the stats strip. */
function face(c, delay) {
  const cols = [['wind', 'Wind', c.wind], ['drop', 'Humidity', c.humidity], ['sun', 'UVI', c.uvi]];
  const layers = [];
  cols.forEach(([ic, label, value], i) => {
    const x = 72 + i * 138, w = label.length * 10.2;
    layers.push(
      text(`l${i}`, label, 19, x + 11, CH - 66, { color: '#ffffffd9' }),
      icon(`i${i}`, ICONS[ic], x + 11 - w / 2 - 17, CH - 66, { scale: 125 }),
      ...(ic === 'drop' ? [{ id: `if${i}`, type: 'shape', shape: { kind: 'path', d: ICONS.dropFill }, fill: '#ffffffd9', transform: { position: [x + 11 - w / 2 - 17, CH - 66], scale: [125, 125] } }] : []),
      text(`v${i}`, value, 17, x + 2, CH - 33, { color: '#ffffffb3' }),
    );
  });
  const t0 = delay / FPS + 0.3;
  layers.push(
    { id: 'strip', type: 'solid', color: '#0000005c', size: [CW, SH], transform: { anchor: [0, 0], position: [0, CH - SH] } },
    text('temp', String(c.temp), 86, CW / 2 - 8, 150, { fontWeight: 500, tracking: -1, text: { expr: `String(round(easeOut(time, ${t0}, ${t0 + 1.4}, ${c.temp - 9}, ${c.temp})))` } }),
    text('deg', '°', 40, CW / 2 + 52, 124, { fontWeight: 500 }),
    icon('pin', ICONS.pin, CW / 2 - 46, 210, { scale: 120, stroke: { color: '#ffffff', width: 1.3, join: 'round' } }),
    text('place', c.place, 24, CW / 2 + 6, 211),
    text('sunline', c.line, 22, CW / 2, 266, { color: '#ffffffcc' }),
  );
  return layers;
}

// ---- the sunny card: a soft sun in the corner, warm grey glass
function sunny() {
  return [
    { id: 'sheen', type: 'solid', size: [CW, CH], color: lin([0, 0], [0, CH * 0.6], [[0, '#ffffff14'], [100, '#ffffff00']]) },
    { id: 'sun', type: 'shape', shape: { kind: 'ellipse', size: [250, 250] }, effects: [{ type: 'blur', radius: 5 }],
      fill: rad([0, 0], 125, [[0, '#ffe46e'], [55, '#f7c83d'], [86, '#f2b530'], [100, '#f2b53000']]),
      transform: { position: [26, 60], scale: { expr: 'value * (1 + 0.012 * sin(time * 1.6))', value: [100, 100] } } },
    { id: 'haze', type: 'shape', shape: { kind: 'ellipse', size: [760, 760] }, fill: rad([0, 0], 380, [[0, '#f8d76a70'], [40, '#e9cf7a26'], [100, '#e9cf7a00']]), transform: { position: [30, 60] } },
    { id: 'bg', type: 'solid', size: [CW, CH], color: lin([0, 0], [CW * 0.7, CH], [[0, '#9d9a86'], [50, '#76756b'], [100, '#4f4f4c']]) },
  ];
}

// ---- the night card: stars and a moon, its surface made of blurred patches and craters on a shaded disc
function night() {
  const stars = Array.from({ length: 30 }, (_, i) => {
    const s = 1.5 + rnd() * 2.2;
    return { id: `star${i}`, type: 'shape', shape: { kind: 'ellipse', size: [s, s] }, fill: '#ffffff',
      transform: { position: [150 + rnd() * (CW - 170), 20 + rnd() * (CH - SH - 40)], opacity: { expr: `${45 + rnd() * 30} + 35 * noise(time * 1.3 + ${i * 7.3})` } } };
  });
  return [
    { id: 'limb', type: 'shape', shape: { kind: 'ellipse', size: [200, 200] }, fill: rad([14, -10], 112, [[0, '#00000000'], [70, '#00000014'], [100, '#0000008c']]), transform: { position: [36, 52] } },
    { id: 'moon', type: 'precomp', composition: 'moonSurface', masks: [{ path: { kind: 'ellipse', size: [200, 200], position: [100, 100] }, feather: 1.5 }],
      transform: { anchor: [100, 100], position: [36, 52], rotation: { expr: 'time * 1.5' } } },
    ...stars,
    { id: 'bg', type: 'solid', size: [CW, CH], color: lin([0, 0], [0, CH], [[0, '#161616'], [100, '#050505']]) },
  ];
}
function moonSurface() {
  const maria = [[70, 62, 70, 52], [120, 80, 58, 64], [88, 120, 64, 46], [140, 135, 40, 32], [52, 105, 34, 40], [112, 40, 40, 26]];
  const craters = Array.from({ length: 24 }, (_, i) => {
    const s = 4 + rnd() * 13;
    return { id: `cr${i}`, type: 'shape', shape: { kind: 'ellipse', size: [s, s * 0.92] }, fill: '#00000022', stroke: { color: '#ffffff2e', width: 0.9 }, transform: { position: [18 + rnd() * 164, 18 + rnd() * 164] } };
  });
  return [
    ...craters,
    ...maria.map(([x, y, w, h], i) => ({ id: `mare${i}`, type: 'shape', shape: { kind: 'ellipse', size: [w, h] }, fill: '#3d3d3d', effects: [{ type: 'blur', radius: 7 }],
      transform: { position: [x, y], rotation: rnd() * 90, opacity: 45 + rnd() * 25 } })),
    { id: 'disc', type: 'solid', size: [200, 200], color: rad([120, 80], 150, [[0, '#e2e2e0'], [55, '#b4b4b1'], [100, '#7c7c79']]) },
  ];
}

// ---- the rain card: a heavy cloud and rain slanting out of it
function rainy() {
  const streaks = Array.from({ length: 110 }, (_, i) => {
    const x0 = 30 + rnd() * 300, off = rnd() * 420, v = 620 + rnd() * 200, a = 26 + rnd() * 42, len = 22 + rnd() * 26;
    const y = `let y = (${off.toFixed(1)} + time * ${v.toFixed(0)}) % 420 + 100`;
    return { id: `rain${i}`, type: 'shape', shape: { kind: 'path', d: `M0,0 L${(-len * 0.28).toFixed(1)},${len.toFixed(1)}` }, stroke: { color: '#dfe7ea', width: 1.8, cap: 'round' },
      transform: { position: { expr: `${y}\n[${x0.toFixed(1)} - (y - 100) * 0.28, y]` }, opacity: { expr: `${y}\n${a.toFixed(0)} * clamp((${CH - SH} - y) / 90, 0, 1) * clamp((y - 110) / 40, 0, 1)` } } };
  });
  return [
    { id: 'cloud', type: 'precomp', composition: 'cloud', transform: { anchor: [0, 0], position: { expr: '[-50 + 6 * sin(time * 0.5), -20]' }, scale: [106, 106] } },
    ...streaks,
    { id: 'mist', type: 'solid', size: [CW, CH], color: lin([0, 0], [0, CH], [[0, '#ffffff00'], [60, '#ffffff0a'], [100, '#ffffff00']]) },
    { id: 'bg', type: 'solid', size: [CW, CH], color: lin([0, 0], [CW, CH], [[0, '#4a5961'], [60, '#2c383e'], [100, '#1c2529']]) },
  ];
}
function cloud() {
  // Seventy small soft puffs inside a cloud outline (tallest in the middle), each lit from above and fading out at
  // its edge, so they merge into one fluffy mass; a dark belly underneath.
  const puffs = Array.from({ length: 70 }, () => {
    const x = 10 + rnd() * 380, top = 150 - 110 * Math.sin((Math.PI * x) / 400) ** 0.7;
    const y = top + rnd() * (200 - top), r = 20 + rnd() * 30 * (1 - (y - top) / 260);
    return [x, y, r];
  }).sort((p, q) => q[1] - p[1]);
  return [
    ...puffs.map(([x, y, r], i) => ({ id: `puff${i}`, type: 'shape', shape: { kind: 'ellipse', size: [r * 2.4, r * 2] }, effects: [{ type: 'blur', radius: 2.5 }],
      fill: rad([-r * 0.15, -r * 0.45], r * 1.2, [[0, '#f3f5f6f2'], [40, '#bcc4c8dd'], [75, '#7b868d88'], [100, '#7b868d00']]),
      transform: { position: [x, y], scale: { expr: `value * (1 + 0.03 * sin(time * 0.7 + ${i * 0.9}))`, value: [100, 100] } } })).reverse(),
    { id: 'belly', type: 'shape', shape: { kind: 'ellipse', size: [400, 120] }, fill: '#3a4449', effects: [{ type: 'blur', radius: 24 }], transform: { position: [200, 176], opacity: 90 } },
  ];
}

// ---- the board: the cards come in one after another, each with a soft shadow and a glassy edge
const cards = [
  { id: 'sunny', layers: sunny(), temp: 26, place: 'Paris', line: 'Sunset at 18:08', wind: '3.4 km/h', humidity: '50%', uvi: '4', at: [480, 330], delay: 8 },
  { id: 'night', layers: night(), temp: 12, place: 'Paris', line: 'Sunrise at 8:02', wind: '4.2 km/h', humidity: '65%', uvi: '1', at: [960, 560], delay: 20 },
  { id: 'rainy', layers: rainy(), temp: 17, place: 'Paris', line: 'Sunset at 18:08', wind: '15 km/h', humidity: '75%', uvi: '1', at: [1440, 790], delay: 32 },
];
const compositions = {
  moonSurface: { width: 200, height: 200, fps: FPS, duration: DUR, layers: moonSurface() },
  cloud: { width: 460, height: 280, fps: FPS, duration: DUR, layers: cloud() },
};
const board = [];
for (const c of cards) {
  compositions[c.id] = { width: CW, height: CH, fps: FPS, duration: DUR, layers: [...face(c, c.delay), ...c.layers] };
  const d = c.delay, rise = [0.16, 0.84, 0.24, 1];
  const fade = k([d, 0], [d + 16, 100]);
  const enter = (dy) => k([d, [c.at[0], c.at[1] + dy], rise], [d + 30, c.at]);
  board.push(
    { id: `${c.id}Edge`, type: 'shape', shape: { kind: 'rect', size: [CW, CH], radius: 18 }, stroke: { color: lin([-CW / 2, -CH / 2], [CW / 2, CH / 2], [[0, '#ffffff5c'], [50, '#ffffff1f'], [100, '#ffffff3d']]), width: 1.2 },
      transform: { position: enter(70), opacity: fade } },
    { id: c.id, type: 'precomp', composition: c.id, masks: [{ path: { kind: 'rect', size: [CW, CH], position: [CW / 2, CH / 2], radius: 18 } }],
      transform: { anchor: [CW / 2, CH / 2], position: enter(70), opacity: fade } },
    { id: `${c.id}Shadow`, type: 'shape', shape: { kind: 'rect', size: [CW, CH], radius: 18 }, fill: '#000000', effects: [{ type: 'blur', radius: 40 }],
      transform: { position: enter(96), opacity: k([d, 0], [d + 24, 55]) } },
  );
}
board.push({ id: 'backdrop', type: 'solid', color: rad([300, 120], 1900, [[0, '#5b5b5b'], [22, '#2f2f2f'], [55, '#141414'], [100, '#0a0a0a']]) });

const scene = {
  version: 1, main: 'board', bitDepth: 16,
  assets: {
    sans: { type: 'font', src: '../step6/fonts/DMSans-Regular.ttf', family: 'DM Sans', weight: 400 },
    sansMed: { type: 'font', src: '../step6/fonts/DMSans-Medium.ttf', family: 'DM Sans', weight: 500 },
  },
  compositions: { board: { width: W, height: H, fps: FPS, duration: DUR, background: '#0a0a0a', layers: board }, ...compositions },
};
writeFileSync('weather.json', JSON.stringify(scene, null, 2));
console.log('wrote weather.json');
