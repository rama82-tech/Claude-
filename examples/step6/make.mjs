// Step 6 demo reel, as a Strata script: `strata run make.mjs` (build.sh runs it).
// The reel is the programme of a small cinema night, "Night Shorts":
//   cover   an underexposed dusk is lifted in the grade; a wipe compares it composited at 8 and at 16 bits
//   page 2  the running order, typeset from programme.csv, and the six film cards batch-rendered from it
//   page 3  the cut of one film as it goes to an editor: the picture, and its tracks drawn from edit.otio
//   back    the cover again
import { readFileSync } from 'node:fs';

export default async ({ strata }) => {
  const W = 1280, H = 720, fps = 30;
  const PAPER = '#efe9de', INK = '#161514', GREY = '#6d665d', RED = '#d9412b';
  const k = (...pairs) => ({ keyframes: pairs.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
  const span = (start, len) => ({ in: start, out: start + len, startOffset: start });
  const text = (id, t, font, size, color, x, y, extra = {}) => ({ id, type: 'text', text: t, fontFamily: font, fontSize: size, color, align: 'left', ...extra, transform: { position: [x, y], ...(extra.transform ?? {}) } });
  const rule = (id, x, y, w, extra = {}) => ({ id, type: 'solid', color: INK, size: [w, 1], ...extra, transform: { anchor: [0, 0], position: [x, y], ...(extra.transform ?? {}) } });

  const A = 0, B = 225, C = B + 245, D = C + 245, END = D + 75;
  const layers = [];
  const add = (...ls) => layers.push(...ls);

  // ---- back cover: the lifted dusk, the title again
  add(
    text('backTitle', 'Night Shorts', 'Abril Fatface', 120, PAPER, 72, 560, span(D, END - D)),
    text('backWhen', 'Friday, 9 pm', 'Inter', 20, PAPER, 76, 650, span(D, END - D)),
    { id: 'backSky', type: 'video', asset: 'sky16', in: D, out: END, startOffset: D - 160 },
  );

  // ---- page 3: the cut as it goes to an editor
  const otio = JSON.parse(readFileSync('edit.otio', 'utf8'));
  const LEN = 150, X0 = 136, X1 = 1216, px = (f) => X0 + ((X1 - X0) * f) / LEN;
  const CUT = C + 24;
  otio.tracks.children.forEach((tr, i) => {
    const y = 640 - 44 * i;
    add(text(`trk${i}`, `V${i + 1}`, 'JetBrains Mono', 13, GREY, 64, y + 5, span(C, D - C)));
    let at = 0;
    for (const c of tr.children) {
      const d = c.source_range.duration.value;
      if (c.OTIO_SCHEMA.startsWith('Clip')) {
        const src = c.source_range.start_time.value, w = px(d) - X0 - 3;
        const graphics = c.name === 'Graphics';
        const appear = { opacity: k([10 + 5 * i, 0], [18 + 5 * i, 100]) };
        add(text(`cn${i}${at}`, graphics ? 'title (ProRes 4444 with alpha)' : c.name, 'Inter', 13, INK, px(at) + 10, y + 5, { ...span(C, D - C), transform: appear }));
        if (!graphics) add(text(`cs${i}${at}`, `source ${src}–${src + d}`, 'JetBrains Mono', 11, GREY, px(at) + w - 112, y + 5, { ...span(C, D - C), transform: appear }));
        add({ id: `c${i}${at}`, type: 'shape', shape: { kind: 'rect', size: [w, 30] }, fill: graphics ? '#f1cfc6' : '#e2d9c9', stroke: { color: INK, width: 1 }, ...span(C, D - C),
          transform: { anchor: [-w / 2, 0], position: [px(at) + 1, y], scale: k([4 + 5 * i, [0, 100], 'easeOut'], [22 + 5 * i, [100, 100]]) } });
      }
      at += d;
    }
  });
  add(
    { id: 'playhead', type: 'solid', color: RED, size: [2, 150], ...span(CUT, LEN), transform: { anchor: [0, 0], position: k([0, [X0, 540]], [LEN, [X1, 540]]) } },
    text('handoffBody', 'The cut leaves Strata as an edit, not a\nflattened movie. The footage stays as clips\nwith their in and out points, so the editor\ncan still trim and grade it. The title comes\nalong as one transparent ProRes track.', 'Inter', 17, INK, 724, 196, { ...span(C, D - C), lineHeight: 1.5 }),
    text('handoffFiles', 'edit.otio      OpenTimelineIO\nedit.fcpxml    Final Cut Pro, Resolve\nedit.xml       Premiere Pro, Resolve', 'JetBrains Mono', 13, INK, 724, 384, { ...span(C, D - C), lineHeight: 1.7 }),
    rule('handoffRule', 724, 352, 492, span(C, D - C)),
    { id: 'cut', type: 'video', asset: 'cut', ...span(CUT, LEN), transform: { anchor: [0, 0], position: [64, 150], scale: [62.5, 62.5] } },
    { id: 'cutHold', type: 'solid', color: '#0d0c0b', size: [600, 337.5], ...span(C, D - C), transform: { anchor: [0, 0], position: [64, 150] } },
  );

  // ---- page 2: the running order and the cards
  const rows = strata.parseCsv(readFileSync('programme.csv', 'utf8'));
  const R0 = 200, RH = 46, CARD = 34; // first row baseline, row height, frames per card
  const markerKeys = [];
  rows.forEach((_, i) => {
    const at = 18 + CARD * i, pos = [60, R0 + RH * i - 20];
    if (i) markerKeys.push([at - 6, [60, R0 + RH * (i - 1) - 20], 'easeInOut']);
    markerKeys.push([at, pos, 'easeInOut']);
  });
  add(
    { id: 'marker', type: 'solid', color: RED, size: [3, 28], ...span(B, C - B), transform: { anchor: [0, 0], position: k(...markerKeys) } },
    text('colophon', 'strata batch card.json --data programme.csv -o "cards/{{no}}.mp4"', 'JetBrains Mono', 12, GREY, 64, 676, span(B, C - B)),
    text('hNo', 'No.', 'Inter', 12, GREY, 72, 156, span(B, C - B)),
    text('hFilm', 'Film', 'Inter', 12, GREY, 116, 156, span(B, C - B)),
    text('hDir', 'Director', 'Inter', 12, GREY, 336, 156, span(B, C - B)),
    text('hMin', 'Min.', 'Inter', 12, GREY, 530, 156, span(B, C - B)),
    rule('hRule', 64, 168, 512, span(B, C - B)),
  );
  rows.forEach((r, i) => {
    const y = R0 + RH * i;
    add(
      text(`rNo${i}`, r.no, 'JetBrains Mono', 14, RED, 72, y, span(B, C - B)),
      text(`rFilm${i}`, r.title.replace(/\n/g, ' '), 'Inter', 17, INK, 116, y, span(B, C - B)),
      text(`rDir${i}`, r.director, 'Inter', 15, GREY, 336, y, span(B, C - B)),
      text(`rMin${i}`, r.minutes, 'JetBrains Mono', 14, INK, 534, y, span(B, C - B)),
      rule(`rRule${i}`, 64, y + 18, 512, { ...span(B, C - B), color: '#cfc6b6' }),
      { id: `card${i}`, type: 'video', asset: `card${r.no}`, in: B + 18 + CARD * i, out: i === rows.length - 1 ? C : B + 18 + CARD * (i + 1), startOffset: B + 18 + CARD * i,
        transform: { anchor: [0, 0], position: [640, 168], scale: [90, 90] } },
    );
  });
  add({ id: 'cardShadow', type: 'solid', color: '#ddd4c4', size: [576, 324], ...span(B, C - B), transform: { anchor: [0, 0], position: [645, 173] } });

  // ---- page furniture for pages 2 and 3
  for (const [n, start, len, right] of [[2, B, C - B, 'Programme'], [3, C, D - C, 'Last Bus: the cut']]) {
    add(
      text(`mast${n}`, 'Night Shorts', 'Abril Fatface', 34, INK, 64, 84, span(start, len)),
      { ...text(`right${n}`, right, 'Inter', 14, GREY, 1216, 80, span(start, len)), align: 'right' },
      { ...text(`folio${n}`, String(n), 'JetBrains Mono', 12, GREY, 1216, 676, span(start, len)), align: 'right' },
      rule(`top${n}`, 64, 104, 1152, span(start, len)),
      { id: `paper${n}`, type: 'solid', color: PAPER, ...span(start, len) },
    );
  }

  // ---- cover: the night lifted in the grade, then 8 vs 16 bits
  const WIPE = 128;
  add(
    text('coverTitle', 'Night Shorts', 'Abril Fatface', 120, PAPER, 72, 560, { ...span(A, WIPE - 6), transform: { opacity: k([0, 0], [14, 100]) } }),
    text('coverWhen', 'Six short films. Friday, 9 pm.', 'Inter', 20, PAPER, 76, 650, { ...span(A, WIPE - 6), transform: { opacity: k([8, 0], [22, 100]) } }),
    { ...text('l8', '8 bits', 'Inter', 14, PAPER, 626, 44, { ...span(A + WIPE + 20, B - WIPE - 20), transform: { opacity: k([0, 0], [8, 100]) } }), align: 'right' },
    text('l16', '16 bits', 'Inter', 14, PAPER, 654, 44, { ...span(A + WIPE + 20, B - WIPE - 20), transform: { opacity: k([0, 0], [8, 100]) } }),
    text('lNote', 'The same dusk, its exposure lifted in the grade, composited at 8 and at 16 bits per channel.', 'Inter', 14, PAPER, 72, 690, { ...span(A + WIPE + 30, B - WIPE - 30), transform: { opacity: k([0, 0], [10, 100]) } }),
    { id: 'line', type: 'solid', color: PAPER, size: [2, H], ...span(A + WIPE, B - WIPE), transform: { anchor: [0, 0], position: k([0, [0, 0], 'easeInOut'], [22, [W / 2 - 1, 0]]) } },
    { id: 'wipe', type: 'solid', color: '#ffffff', size: [W, H], visible: false, ...span(A + WIPE, B - WIPE), transform: { anchor: [0, 0], position: k([0, [-W, 0], 'easeInOut'], [22, [-W / 2, 0]]) } },
    { id: 'sky8', type: 'video', asset: 'sky8', in: A + WIPE, out: B, startOffset: A, matte: { layer: 'wipe', mode: 'alpha' } },
    { id: 'sky16', type: 'video', asset: 'sky16', in: A, out: B, startOffset: A },
  );

  const assets = {
    abril: { type: 'font', src: 'fonts/AbrilFatface.ttf', family: 'Abril Fatface', weight: 400 },
    inter: { type: 'font', src: 'fonts/Inter-Regular.otf', family: 'Inter', weight: 400 },
    mono: { type: 'font', src: 'fonts/JetBrainsMono-Regular.ttf', family: 'JetBrains Mono', weight: 400 },
    sky8: { type: 'video', src: 'sky8.mov' }, sky16: { type: 'video', src: 'sky16.mov' }, cut: { type: 'video', src: 'edit.mp4' },
  };
  for (const r of rows) assets[`card${r.no}`] = { type: 'video', src: `cards/${r.no}.mp4` };
  // 16-bit, so the sky's fine steps reach the final MP4 (dithered on the way out)
  const scene = { version: 1, main: 'reel', bitDepth: 16, assets, compositions: { reel: { width: W, height: H, fps, duration: END, background: PAPER, layers } } };
  const v = strata.validateScene(scene, { baseDir: process.cwd() });
  if (!v.ok) throw new Error(v.errors.join('\n'));
  console.log(`wrote ${await strata.saveScene('step6.json', scene)} (${END} frames)`);
};
