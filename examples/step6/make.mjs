// Step 6 demo reel, written as a Strata script: `strata run make.mjs` (build.sh does it).
//   00 title · 01 16-bit colour, 8 vs 16 split · 02 batch: a CSV in, six name cards out · 03 editor handoff: the
//   exported edit drawn as tracks from edit.otio, with the cut playing above it · 04 the three commands.
// It reads edit.otio for the timeline, so the drawing always matches what was exported.
import { readFileSync } from 'node:fs';

export default async ({ strata }) => {
  const W = 1280, H = 720;
  const k = (...pairs) => ({ keyframes: pairs.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
  const ACCENT = '#2de0c8', INK = '#c9ced8', BG = '#0e1015';
  const span = (start, len) => ({ in: start, out: start + len, startOffset: start });
  const fade = (len, a = 0, b = 10) => ({ opacity: k([a, 0], [a + b, 100], [len - 10, 100], [len - 1, 0]) });
  const mono = { fontFamily: 'DejaVu Sans Mono', fontSize: 19, color: INK, align: 'left' };

  const label = (n, words, start, len) => [
    { id: `label${n}`, type: 'text', text: `${String(n).padStart(2, '0')}   ${words}`, fontFamily: 'Oswald', fontWeight: 700, fontSize: 26, tracking: 2,
      color: '#ffffff', align: 'left', ...span(start, len), transform: { position: k([0, [70, 66], 'easeOut'], [10, [58, 66]]), ...fade(len) } },
    { id: `bar${n}`, type: 'solid', color: ACCENT, size: [6, 32], ...span(start, len), transform: { position: [36, 56], scale: k([0, [100, 0], 'easeOut'], [10, [100, 100]]) } },
  ];

  const T0 = 0, T1 = 60, T2 = T1 + 165, T3 = T2 + 180, T4 = T3 + 190, END = T4 + 75;
  const layers = [];

  // 04 — the commands
  const cmds = ['strata render sky.json -o sky.mp4     "bitDepth": 16', 'strata batch card.json --data people.csv -o "cards/{{#}}.mp4"', 'strata export-timeline edit.json -o edit.otio | .fcpxml | .xml', 'strata run make.mjs'];
  cmds.forEach((c, i) => layers.push({ id: `cmd${i}`, type: 'text', text: c, ...mono, fontSize: 22, ...span(T4, END - T4),
    transform: { position: k([6 + 5 * i, [150, 250 + 62 * i], 'easeOut'], [18 + 5 * i, [130, 250 + 62 * i]]), opacity: k([6 + 5 * i, 0], [18 + 5 * i, 100]) } }));
  layers.push({ id: 'end', type: 'text', text: 'STEP 6', fontFamily: 'Anton', fontSize: 64, color: '#ffffff', align: 'left', ...span(T4, END - T4), transform: { position: [130, 170], opacity: k([0, 0], [10, 100]) } });

  // 03 — editor handoff: the cut above, its tracks below, one playhead over both
  const otio = JSON.parse(readFileSync('edit.otio', 'utf8'));
  const fps = 30, LEN = 150, X0 = 250, X1 = 1180, px = (f) => X0 + ((X1 - X0) * f) / LEN;
  const colors = ['#3a4a66', '#2e6b62', ACCENT];
  otio.tracks.children.forEach((tr, i) => {
    const y = 600 - 50 * i;
    layers.push({ id: `trk${i}`, type: 'text', text: `V${i + 1}`, fontFamily: 'Oswald', fontWeight: 700, fontSize: 18, color: INK, align: 'left', ...span(T3, T4 - T3),
      transform: { position: [200, y + 6], ...fade(T4 - T3, 8 + 4 * i) } });
    let at = 0;
    for (const c of tr.children) {
      const d = c.source_range.duration.value;
      if (c.OTIO_SCHEMA.startsWith('Clip')) {
        const src = c.source_range.start_time.value;
        layers.push({ id: `clipname${i}-${at}`, type: 'text', text: `${c.name}  ·  src ${src}–${src + d}`, fontFamily: 'Oswald', fontWeight: 700, fontSize: 15, color: i === 2 ? '#0e1015' : '#ffffff', align: 'left', ...span(T3, T4 - T3),
          transform: { position: [px(at) + 14, y + 6], ...fade(T4 - T3, 20 + 4 * i) } });
        const w = px(d) - X0 - 4; // the rect is centred on its layer origin; anchor on its left edge so it grows rightwards
        layers.push({ id: `clip${i}-${at}`, type: 'shape', shape: { kind: 'rect', size: [w, 38], radius: 5 }, fill: colors[i] ?? INK, ...span(T3, T4 - T3),
          transform: { anchor: [-w / 2, 0], position: [px(at) + 2, y], scale: k([8 + 4 * i, [0, 100], 'easeOut'], [24 + 4 * i, [100, 100]]) } });
      }
      at += d;
    }
  });
  layers.push({ id: 'playhead', type: 'solid', color: '#ff4f9a', size: [3, 190], ...span(T3 + 30, LEN), transform: { position: k([0, [X0, 548]], [LEN, [X1, 548]]) } });
  layers.push({ id: 'cut', type: 'video', asset: 'cut', ...span(T3 + 30, LEN), transform: { position: [W / 2, 250], scale: [42, 42], opacity: k([0, 0], [6, 100]) } });
  layers.push({ id: 'files', type: 'text', text: 'edit.otio   edit.fcpxml   edit.xml   edit-graphics.mov', ...mono, fontSize: 16, color: ACCENT, ...span(T3, T4 - T3), transform: { position: [X0, 680], ...fade(T4 - T3, 30) } });
  layers.push(...label(3, 'EDITOR HANDOFF · FOOTAGE STAYS FOOTAGE', T3, T4 - T3));

  // 02 — batch: rows in, cards out
  const rows = readFileSync('people.csv', 'utf8').trim().split('\n');
  rows.forEach((r, i) => layers.push({ id: `row${i}`, type: 'text', text: r.replace(/"/g, ''), ...mono, color: i ? INK : ACCENT, ...span(T2, T3 - T2),
    transform: { position: k([6 + 4 * i, [70, 190 + 40 * i], 'easeOut'], [16 + 4 * i, [60, 190 + 40 * i], ]), ...fade(T3 - T2, 6 + 4 * i) } }));
  for (let i = 0; i < 6; i++) {
    const col = i % 2, row = Math.floor(i / 2), s = 40 + 6 * i;
    layers.push({ id: `card${i}`, type: 'video', asset: `card${i + 1}`, ...span(T2 + s, T3 - T2 - s),
      transform: { position: [770 + 290 * col, 220 + 170 * row], scale: [43, 43], opacity: k([0, 0], [4, 100]) } });
    layers.push({ id: `arrow${i}`, type: 'solid', color: ACCENT, size: [4, 4], ...span(T2 + s, 6), transform: { position: [600, 230 + 40 * (i + 1)] } });
  }
  layers.push({ id: 'batchcmd', type: 'text', text: 'strata batch card.json --data people.csv -o "cards/{{#}}.mp4"', ...mono, fontSize: 17, color: ACCENT, ...span(T2, T3 - T2), transform: { position: [60, 680], ...fade(T3 - T2, 20) } });
  layers.push(...label(2, 'BATCH · ONE TEMPLATE, SIX VERSIONS', T2, T3 - T2));

  // 01 — 16-bit colour: the same dusk sky, composited at 8 and at 16 bits
  layers.push(...label(1, '16-BIT COLOUR', T1, T2 - T1));
  for (const [i, t] of [['8-BIT  ·  BANDS', 300], ['16-BIT  ·  SMOOTH', 980]].entries()) {
    layers.push({ id: `depth${i}`, type: 'text', text: t[0], fontFamily: 'Oswald', fontWeight: 700, fontSize: 24, tracking: 3, color: '#ffffff', align: 'center', ...span(T1, T2 - T1),
      transform: { position: [t[1], 660], ...fade(T2 - T1, 14) } });
  }
  layers.push({ id: 'split', type: 'solid', color: '#ffffff', size: [3, H], ...span(T1, T2 - T1), transform: { position: [W / 2, H / 2], scale: k([4, [100, 0], 'easeOut'], [16, [100, 100]]) } });
  layers.push({ id: 'sky16', type: 'video', asset: 'sky16', ...span(T1, T2 - T1), masks: [{ path: { kind: 'rect', size: [480, 540], position: [720, 270] } }], transform: { position: [W / 2, H / 2], scale: [133.334, 133.334] } });
  layers.push({ id: 'sky8', type: 'video', asset: 'sky8', ...span(T1, T2 - T1), transform: { position: [W / 2, H / 2], scale: [133.334, 133.334] } });

  // 00 — title
  layers.push({ id: 'title', type: 'text', text: 'STEP 6', fontFamily: 'Anton', fontSize: 120, color: '#ffffff', align: 'center', ...span(T0, T1),
    transform: { position: [W / 2, 350], opacity: k([46, 100], [58, 0]) }, animators: [{ stagger: { duration: 12, delay: 2, ease: 'easeOut' }, opacity: 0, position: [0, 50] }] });
  layers.push({ id: 'sub', type: 'text', text: '16-BIT COLOUR  ·  BATCH VERSIONS  ·  EDITOR HANDOFF', fontFamily: 'Oswald', fontWeight: 700, fontSize: 24, tracking: 4, color: ACCENT, align: 'center',
    ...span(T0, T1), transform: { position: [W / 2, 420], opacity: k([10, 0], [22, 100], [46, 100], [58, 0]) } });

  const assets = {
    anton: { type: 'font', src: 'fonts/Anton.ttf', family: 'Anton', weight: 400 },
    oswald: { type: 'font', src: 'fonts/Oswald-Bold.ttf', family: 'Oswald', weight: 700 },
    sky8: { type: 'video', src: 'sky8.mp4' }, sky16: { type: 'video', src: 'sky16.mp4' }, cut: { type: 'video', src: 'edit.mp4' },
  };
  for (let i = 1; i <= 6; i++) assets[`card${i}`] = { type: 'video', src: `cards/${i}.mp4` };
  const scene = { version: 1, main: 'reel', assets, compositions: { reel: { width: W, height: H, fps, duration: END, background: BG, layers } } };
  const v = strata.validateScene(scene, { baseDir: process.cwd() });
  if (!v.ok) throw new Error(v.errors.join('\n'));
  console.log(`wrote ${await strata.saveScene('step6.json', scene)} (${END} frames)`);
};
