// Step 6 demo reel, as a Strata script: `strata run make.mjs` (build.sh runs it).
// A case study of one job: launch ads for a water bottle (made up for this demo) in six colours.
// Set on warm ivory with near-black ink and one clay accent; a serif for headlines, a plain sans for the rest,
// pictures in rounded frames.
//   1 brief     the job, and the ad template with the values of its controls
//   2 versions  the six ads, batch-rendered from colours.csv
//   3 grade     the graded master, composited at 8 and at 16 bits, compared with a wipe
//   4 handoff   the cut as it goes to an editor: the picture, and its tracks drawn from edit.otio
//   5 lineup    the six bottles together
import { readFileSync } from 'node:fs';
const IVORY = '#f0eee6', CARD = '#faf9f5', INK = '#141413', MUTED = '#87867f', LINE = '#d9d6cc', CLAY = '#d97757';

export default async ({ strata }) => {
  const W = 1280, H = 720, fps = 30;
  const SERIF = 'Source Serif 4', SANS = 'DM Sans', MONO = 'JetBrains Mono';
  const k = (...pairs) => ({ keyframes: pairs.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
  const span = (start, len) => ({ in: start, out: start + len, startOffset: start });
  const rise = (a = 0) => ({ opacity: k([a, 0], [a + 16, 100]) });
  const text = (id, t, font, size, color, x, y, extra = {}) => ({ id, type: 'text', text: t, fontFamily: font, fontSize: size, color, align: 'left', ...extra, transform: { position: [x, y], ...(extra.transform ?? {}) } });
  const rule = (id, x, y, w, extra = {}) => ({ id, type: 'solid', color: LINE, size: [w, 1], ...extra, transform: { anchor: [0, 0], position: [x, y], ...(extra.transform ?? {}) } });
  // a square 1080 px video shown at `size` px with its top-left at [x, y] and rounded corners
  const framed = (id, asset, x, y, size, t, extra = {}) => {
    const s = (100 * size) / 1080;
    return { id, type: 'video', asset, ...t, masks: [{ path: { kind: 'rect', size: [1080, 1080], position: [540, 540], radius: (16 * 100) / s } }],
      ...extra, transform: { anchor: [0, 0], position: [x, y], scale: [s, s], ...(extra.transform ?? {}) } };
  };

  const rows = strata.parseCsv(readFileSync('colours.csv', 'utf8'));
  const A = 0, B = 150, C = 300, D = 450, E = 690, END = 820;
  const layers = [];
  const add = (...ls) => layers.push(...ls);
  const page = (n, start, len, right) => [
    text(`mast${n}`, 'Field Bottle, launch', SERIF, 24, INK, 72, 74, span(start, len)),
    { ...text(`right${n}`, right, SANS, 14, MUTED, 1208, 72, span(start, len)), align: 'right' },
    { ...text(`folio${n}`, `${n} / 5`, SANS, 13, MUTED, 1208, 690, span(start, len)), align: 'right' },
    rule(`top${n}`, 72, 96, 1136, span(start, len)),
  ];

  // ---- 5 lineup: the six bottles together
  add(
    { ...text('lineCap', 'Field Bottle, in six colours.', SERIF, 26, INK, W / 2, 690, { ...span(E, END - E), transform: rise(30) }), align: 'center' },
    { id: 'lineup', type: 'video', asset: 'lineup', ...span(E, END - E), masks: [{ path: { kind: 'rect', size: [1280, 720], position: [640, 360], radius: 26 } }],
      transform: { anchor: [0, 0], position: [96, 36], scale: [85, 85], opacity: k([0, 0], [14, 100]) } },
  );

  // ---- 4 handoff: the cut as it goes to an editor
  const otio = JSON.parse(readFileSync('edit.otio', 'utf8'));
  const LEN = 150, X0 = 132, X1 = 1208, px = (f) => X0 + ((X1 - X0) * f) / LEN;
  const CUT = D + 24;
  add(...page(4, D, E - D, 'Handoff'));
  otio.tracks.children.forEach((tr, i) => {
    const y = 650 - 42 * i;
    add(text(`trk${i}`, `V${i + 1}`, SANS, 13, MUTED, 72, y + 5, span(D, E - D)));
    let at = 0;
    for (const c of tr.children) {
      const d = c.source_range.duration.value;
      if (c.OTIO_SCHEMA.startsWith('Clip')) {
        const src = c.source_range.start_time.value, w = px(d) - px(0) - 4;
        const graphics = c.name === 'Graphics';
        add(text(`cn${i}${at}`, graphics ? 'End card, bottle and copy: ProRes 4444 with alpha' : c.name[0].toUpperCase() + c.name.slice(1), SANS, 13, INK, px(at) + 12, y + 5, { ...span(D, E - D), transform: rise(12 + 6 * i) }));
        if (!graphics) add({ ...text(`cs${i}${at}`, `frames ${src}–${src + d}`, SANS, 12, MUTED, px(at) + w - 10, y + 5, { ...span(D, E - D), transform: rise(12 + 6 * i) }), align: 'right' });
        add({ id: `c${i}${at}`, type: 'shape', shape: { kind: 'rect', size: [w, 30], radius: 8 }, fill: graphics ? '#ecc7b6' : '#e3dacc', ...span(D, E - D),
          transform: { anchor: [-w / 2, 0], position: [px(at) + 2, y], scale: k([6 + 6 * i, [0, 100], 'easeInOut'], [34 + 6 * i, [100, 100]]) } });
      }
      at += d;
    }
  });
  add(
    { id: 'playhead', type: 'solid', color: CLAY, size: [2, 100], ...span(CUT, LEN), transform: { anchor: [0, 0], position: k([0, [X0, 562]], [LEN, [X1, 562]]) } },
    text('handoffHead', 'The cut, for the agency’s editor', SERIF, 30, INK, 728, 152, { ...span(D, E - D), transform: rise(4) }),
    text('handoffBody', 'It leaves as an edit, not a flattened movie.\nThe footage stays as clips with their in and\nout points, so the editor can still trim and\ngrade it. The end card comes along as one\ntransparent track over them.', SANS, 17, INK, 728, 254, { ...span(D, E - D), lineHeight: 1.5, transform: rise(10) }),
    rule('handoffRule', 728, 344, 480, span(D, E - D)),
    text('handoffFiles', 'edit.otio\nedit.fcpxml\nedit.xml', MONO, 13, INK, 728, 386, { ...span(D, E - D), lineHeight: 1.8, transform: rise(18) }),
    text('handoffApps', 'OpenTimelineIO\nFinal Cut Pro, DaVinci Resolve\nPremiere Pro, DaVinci Resolve', SANS, 14, MUTED, 860, 386, { ...span(D, E - D), lineHeight: 1.67, transform: rise(18) }),
    { id: 'cut', type: 'video', asset: 'cut', ...span(CUT, LEN), masks: [{ path: { kind: 'rect', size: [960, 540], position: [480, 270], radius: 26 } }],
      transform: { anchor: [0, 0], position: [72, 132], scale: [62.5, 62.5] } },
    { id: 'cutHold', type: 'shape', shape: { kind: 'rect', size: [600, 337.5], radius: 16 }, fill: '#2a2925', ...span(D, E - D), transform: { anchor: [-300, -168.75], position: [72, 132] } },
  );

  // ---- 3 grade: the master, more contrast on a soft backdrop; composited at 8 and at 16 bits
  const FS = 500, FX = 708, FY = 112, WIPE = 70;
  add(
    ...page(3, C, D - C, 'Grade'),
    text('gradeHead', 'The graded master', SERIF, 40, INK, 72, 170, { ...span(C, D - C), transform: rise(4) }),
    text('gradeBody', 'The grade adds contrast to a soft studio\nbackdrop. Composited at 8 bits per channel,\nits gradient breaks into bands; at 16, with\n"bitDepth": 16 in the scene, it stays smooth.', SANS, 17, INK, 72, 276, { ...span(C, D - C), lineHeight: 1.5, transform: rise(12) }),
    text('gradeOut', 'Delivered as 10-bit ProRes, so the steps survive.', SANS, 14, MUTED, 72, 372, { ...span(C, D - C), transform: rise(20) }),
    text('l8', '8 bits', SANS, 14, INK, FX, FY + FS + 28, { ...span(C + WIPE + 20, D - C - WIPE - 20), transform: rise() }),
    { ...text('l16', '16 bits', SANS, 14, INK, FX + FS, FY + FS + 28, { ...span(C + WIPE + 20, D - C - WIPE - 20), transform: rise() }), align: 'right' },
    { id: 'gline', type: 'solid', color: CARD, size: [2, FS], ...span(C + WIPE, D - C - WIPE), transform: { anchor: [0, 0], position: k([0, [FX, FY], 'easeInOut'], [30, [FX + FS / 2 - 1, FY]]) } },
    { id: 'gwipe', type: 'solid', color: '#ffffff', size: [W, H], visible: false, ...span(C + WIPE, D - C - WIPE), transform: { anchor: [0, 0], position: k([0, [FX - W, 0], 'easeInOut'], [30, [FX + FS / 2 - W, 0]]) } },
    framed('g8', 'grade8', FX, FY, FS, { in: C + WIPE, out: D, startOffset: C }, { matte: { layer: 'gwipe', mode: 'alpha' } }),
    framed('g16', 'grade16', FX, FY, FS, span(C, D - C)),
  );

  // ---- 2 versions: the six ads, batch-rendered from colours.csv
  const CELL = 260, GAP = 24, GX = 380, GY = 128;
  add(
    ...page(2, B, C - B, 'Versions'),
    text('verHead', 'Six versions,\none template', SERIF, 40, INK, 72, 180, { ...span(B, C - B), lineHeight: 1.1, transform: rise(4) }),
    text('verBody', 'One row of colours.csv\nper colourway. Every row\nis checked before any\nframe is rendered.', SANS, 17, MUTED, 72, 290, { ...span(B, C - B), lineHeight: 1.5, transform: rise(12) }),
    text('verCmd', 'strata batch ad.json --data colours.csv -o "ads/{{colour}}.mp4"', MONO, 12, MUTED, 72, 690, span(B, C - B)),
  );
  rows.forEach((r, i) => {
    const x = GX + (CELL + GAP) * (i % 3), y = GY + (CELL + GAP) * Math.floor(i / 3), at = B + 10 + 9 * i;
    add(framed(`ad${i}`, `ad${r.colour}`, x, y, CELL, { in: at, out: C, startOffset: at - 30 },
      { transform: { position: k([0, [x, y + 14], 'easeOut'], [18, [x, y]]), opacity: k([0, 0], [12, 100]) } }));
  });

  // ---- 1 brief: the job, and the template's controls
  const ad = JSON.parse(readFileSync('ad.json', 'utf8'));
  const sage = rows[0];
  add(
    ...page(1, A, B - A, 'Brief'),
    text('briefHead', 'A launch ad in\nsix colours', SERIF, 56, INK, 72, 190, { ...span(A, B - A), lineHeight: 1.05, transform: rise(6) }),
    text('briefBody', 'Five seconds, square, for a steel water bottle:\none version for each colour, a graded master,\nand the cut for the agency’s editor.', SANS, 17, INK, 72, 318, { ...span(A, B - A), lineHeight: 1.5, transform: rise(16) }),
    text('tplName', 'ad.json, a template with four controls', SANS, 14, MUTED, 72, 438, { ...span(A, B - A), transform: rise(30) }),
    rule('tplRule', 72, 452, 470, { ...span(A, B - A), transform: { opacity: k([30, 0], [46, 100]) } }),
  );
  Object.keys(ad.controls).forEach((name, i) => {
    const y = 486 + 34 * i, v = sage[name], at = 36 + 8 * i;
    add(
      text(`ck${i}`, name, MONO, 13, INK, 72, y, { ...span(A, B - A), transform: rise(at) }),
      text(`cv${i}`, v, MONO, 13, INK, 230, y, { ...span(A, B - A), transform: rise(at) }),
      rule(`cr${i}`, 72, y + 14, 470, { ...span(A, B - A), transform: { opacity: k([at, 0], [at + 16, 100]) } }),
    );
    if (/^#/.test(v)) add({ id: `sw${i}`, type: 'shape', shape: { kind: 'rect', size: [22, 14], radius: 4 }, fill: v, ...span(A, B - A), transform: { position: [330, y - 4], opacity: k([at, 0], [at + 16, 100]) } });
  });
  add(framed('briefAd', `ad${sage.colour}`, 668, 120, 540, span(A, B - A), { transform: { opacity: k([0, 0], [12, 100]) } }));

  const assets = {
    serif: { type: 'font', src: 'fonts/SourceSerif4-Regular.ttf', family: SERIF, weight: 400 },
    sans: { type: 'font', src: 'fonts/DMSans-Regular.ttf', family: SANS, weight: 400 },
    mono: { type: 'font', src: 'fonts/JetBrainsMono-Regular.ttf', family: MONO, weight: 400 },
    grade8: { type: 'video', src: 'grade8.mov' }, grade16: { type: 'video', src: 'grade16.mov' },
    cut: { type: 'video', src: 'edit.mp4' }, lineup: { type: 'video', src: 'lineup.mov' },
  };
  for (const r of rows) assets[`ad${r.colour}`] = { type: 'video', src: `ads/${r.colour}.mp4` };
  // 16-bit, so the graded backdrop's fine steps reach the final MP4 (dithered on the way out)
  const scene = { version: 1, main: 'reel', bitDepth: 16, assets, compositions: { reel: { width: W, height: H, fps, duration: END, background: IVORY, layers } } };
  const v = strata.validateScene(scene, { baseDir: process.cwd() });
  if (!v.ok) throw new Error(v.errors.join('\n'));
  console.log(`wrote ${await strata.saveScene('step6.json', scene)} (${END} frames)`);
};
