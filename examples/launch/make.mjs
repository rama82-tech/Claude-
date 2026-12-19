// The Strata launch film (1920 x 1080, 30 fps, 43 s), made in Strata from real material only: the JSON an agent wrote
// for the course poster, screenshots of the actual Studio editor (capture.mjs), and videos Strata rendered (the
// poster, its comic cut, the weather card, the ad in six colourways). Each section has its own look, cut hard:
//
//   A  0-6 s     the agent writes poster.json        a dark code editor: syntax colours, caret, status bar
//   B  6-12 s    the same file in Studio              a light keynote stage, screenshots on rounded cards
//   C  12-21 s   the poster plays, in numbers         print: warm paper, black ink, one red, grain
//   D  21-28 s   one line added, the comic cut        a comic page on twos: panels, halftone, bursts, speed lines
//   E  28-32 s   the comic cut in Studio              the same comic page
//   F  32-38 s   other work                           a white gallery, like a portfolio page
//   G  38-43 s   STRATA                               black and cinematic: a slow light sweep, grain
//
// Run `node make.mjs` (writes launch.json), then `strata render launch.json -o launch.mp4`; build.sh does both.
// Needs ../course-poster/poster.mp4 and poster-comic.mp4, ../weather/weather.mp4 and ../step6/ads/*.mp4 rendered first.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const W = 1920, H = 1080, FPS = 30, DUR = 1290;
const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const SNAP = [0.16, 1, 0.3, 1], BACK = [0.34, 1.56, 0.64, 1];

const scene = {
  version: 1, main: 'main',
  assets: {
    black: { type: 'font', src: '../promo/fonts/InterDisplay-Black.otf', family: 'Inter Display', weight: 900 },
    bold: { type: 'font', src: '../promo/fonts/InterDisplay-Bold.otf', family: 'Inter Display', weight: 700 },
    medium: { type: 'font', src: '../promo/fonts/InterDisplay-Medium.otf', family: 'Inter Display', weight: 500 },
    mono: { type: 'font', src: '../promo/fonts/JetBrainsMono-Medium.ttf', family: 'JetBrains Mono', weight: 500 },
    studioJson: { type: 'image', src: 'studio-json.png' },
    studioProps: { type: 'image', src: 'studio-props.png' },
    studioComic: { type: 'image', src: 'studio-comic.png' },
    poster: { type: 'video', src: '../course-poster/poster.mp4' },
    comic: { type: 'video', src: '../course-poster/poster-comic.mp4' },
    weather: { type: 'video', src: '../weather/weather.mp4' },
    ...Object.fromEntries(['Clay', 'Ink', 'Lake', 'Sage'].map((c) => [`ad${c}`, { type: 'video', src: `../step6/ads/${c}.mp4` }])),
    paper1: { type: 'image', src: '../course-poster/paper-1.png' },
    paper2: { type: 'image', src: '../course-poster/paper-2.png' },
    paper3: { type: 'image', src: '../course-poster/paper-3.png' },
  },
  compositions: { main: { width: W, height: H, fps: FPS, duration: DUR, background: '#000000', layers: [] } },
};
// Each section is a list, top layer first; the sections never overlap in time, so they are simply joined.
const sections = [];
const section = (...ls) => sections.push(ls.flat().filter(Boolean));

const T = (id, text, x, y, o) => ({ id, type: 'text', text, align: 'left', transform: { position: [x, y] }, ...o });
const solid = (id, color, from, to, extra = {}) => ({ id, type: 'solid', color, size: [W, H], in: from, out: to, ...extra });
const rise = (from, x, y, dy = 30) => ({ position: k([from, [x, y + dy], SNAP], [from + 10, [x, y]]), opacity: k([from, 0, SNAP], [from + 6, 100]) });
// Grain from the course poster's paper stills, looped, laid over a section.
const grain = (id, from, to, blendMode, opacity) => ({ id, type: 'precomp', composition: 'paper', in: from, out: to, startOffset: from, blendMode,
  transform: { opacity }, timeRemap: { keyframes: [{ t: 0, v: 0 }, { t: 12, v: 0.4 }], expr: 'loopOut()' } });
scene.compositions.paper = { width: W, height: H, fps: FPS, duration: 12,
  layers: [1, 2, 3].map((n) => ({ id: `still-${n}`, type: 'image', asset: `paper${n}`, in: (n - 1) * 4, out: n * 4,
    transform: { position: [W / 2, H / 2], scale: [W / 720 * 100, W / 720 * 100] } })) };

// ---- A 0-180: a dark code editor; the agent writes poster.json ---------------------------------------
{
  const A1 = 180, BG = '#111110', WIN = '#1a1917', BAR = '#151413', LINE = '#2a2825', DIM = '#5a564f';
  const text = readFileSync(join(HERE, '../course-poster/poster.json'), 'utf8');
  const mark = JSON.parse(text).compositions.main.layers.find((l) => l.id === 'mark');
  const lines = JSON.stringify(mark, (key, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v), 2).split('\n').slice(0, 20);
  const code = lines.join('\n');
  // Syntax colours: the same text four times, each copy keeping one kind of token and blanking the rest with spaces.
  // The font is monospaced, so the copies line up exactly, and one typewriter reveal drives all four.
  const kinds = code.replace(/"[^"]*"(?=:)/g, (m) => 'K'.repeat(m.length)).replace(/"[^"]*"/g, (m) => 'S'.repeat(m.length))
    .replace(/-?\d+(\.\d+)?/g, (m) => 'N'.repeat(m.length));
  const only = (c) => [...code].map((ch, i) => (ch === '\n' ? '\n' : kinds[i] === c || (c === 'P' && !'KSN'.includes(kinds[i])) ? ch : ' ')).join('');
  const SIZE = 25, LH = 1.45, X0 = 300, Y0 = 560, ADV = SIZE * 0.6, LHP = SIZE * LH, R0 = 8, R1 = 150;
  const mono = (id, s, x, y, size, color, o = {}) => T(id, s, x, y, { fontFamily: 'JetBrains Mono', fontWeight: 500, fontSize: size, color, in: 0, out: A1, ...o });
  const codeLayer = (c, color) => mono(`a-code-${c}`, only(c), X0, Y0, SIZE, color, { lineHeight: LH, reveal: k([R0, 0], [R1, 100]) });
  // The caret follows the typing (the reveal is linear in characters), then blinks.
  const caret = [];
  for (let f = R0; f <= R1; f += 2) {
    let c = Math.round(code.length * (f - R0) / (R1 - R0)), line = 0;
    for (const L of lines) { if (c <= L.length) break; c -= L.length + 1; line++; }
    caret.push([f, [X0 + c * ADV + 2, Y0 + (line - (lines.length - 1) / 2) * LHP], 'hold']);
  }
  const blink = [];
  for (let f = R1 + 8, on = false; f < A1; f += 15, on = !on) blink.push([f, on ? 100 : 0, 'hold']);
  section(
    codeLayer('K', '#e3b778'), codeLayer('S', '#9fc28a'), codeLayer('N', '#e5876b'), codeLayer('P', '#8b867c'),
    { id: 'a-caret', type: 'shape', fill: '#e8e2d6', in: R0, out: A1, shape: { kind: 'rect', size: [3, SIZE * 1.2] },
      transform: { position: k(...caret), opacity: k([0, 100, 'hold'], ...blink) } },
    mono('a-gutter', lines.map((_, i) => String(i + 412)).join('\n'), 236, Y0, SIZE, DIM, { lineHeight: LH, align: 'right' }),
    mono('a-tab', 'poster.json', 168, 152, 19, '#d8d2c4'),
    mono('a-tab2', 'make.mjs', 368, 152, 19, DIM),
    { id: 'a-tab-on', type: 'shape', fill: WIN, in: 0, out: A1, shape: { kind: 'rect', size: [190, 52] }, transform: { position: [233, 152] } },
    { id: 'a-tabbar', type: 'shape', fill: BAR, in: 0, out: A1, shape: { kind: 'rect', size: [1680, 52] }, transform: { position: [W / 2, 152] } },
    mono('a-status-l', `agent  ·  wrote poster.json, ${text.split('\n').length.toLocaleString('en')} lines  ·  valid`, 168, 958, 18, '#8b867c',
      { reveal: k([R1 - 4, 0], [R1 + 10, 100]) }),
    mono('a-status-r', 'JSON  ·  UTF-8  ·  Ln 431, Col 7', W - 168, 958, 18, DIM, { align: 'right' }),
    { id: 'a-statusbar', type: 'shape', fill: BAR, in: 0, out: A1, shape: { kind: 'rect', size: [1680, 44] }, transform: { position: [W / 2, 958] } },
    { id: 'a-window', type: 'shape', fill: WIN, stroke: { color: LINE, width: 2 }, in: 0, out: A1, shape: { kind: 'rect', size: [1680, 858], radius: 12 },
      transform: { position: [W / 2, 555], scale: k([0, [97, 97], SNAP], [14, [100, 100]]) } },
    solid('a-bg', BG, 0, A1),
  );
}

// ---- B 180-360: Strata Studio on a light stage ---------------------------------------------------------
{
  // A screenshot on a rounded card, pushed in slowly towards `focus` (a point in the screenshot's own pixels).
  const card = (id, asset, from, to, focus, fade = true) => ({ id, type: 'image', asset, in: from, out: to,
    masks: [{ path: { kind: 'rect', size: [1920, 1080], position: [960, 540], radius: 26 } }],
    transform: { anchor: focus, position: [W / 2 + (focus[0] - 960) * 0.7, 600 + (focus[1] - 540) * 0.7],
      scale: k([from, [fade ? 66 : 70, fade ? 66 : 70], SNAP], [from + 10, [70, 70]], [to, [73.5, 73.5]]), opacity: fade ? k([from, 0, SNAP], [from + 5, 100]) : 100 },
    effects: [{ type: 'dropShadow', color: '#0000003a', offset: [0, 28], blur: 56 }] });
  const head = (id, text, sub, from, to) => [
    T(id, text, W / 2, 104, { fontFamily: 'Inter Display', fontWeight: 700, fontSize: 50, color: '#1d1d1f', align: 'center', in: from, out: to,
      transform: rise(from, W / 2, 104, 16) }),
    T(`${id}-sub`, sub, W / 2, 158, { fontFamily: 'Inter Display', fontWeight: 500, fontSize: 26, color: '#6e6e73', align: 'center', in: from + 3, out: to,
      transform: rise(from + 3, W / 2, 158, 16) })];
  section(
    head('b-h1', 'The same file, open in Strata Studio.', 'Edit it by hand or let the agent edit it. Both see every change.', 182, 270),
    head('b-h2', 'Every value is a field.', 'Key it, scrub it, ease it, or hand it back to the agent.', 270, 360),
    card('b-json', 'studioJson', 180, 270, [1180, 560]),
    card('b-props', 'studioProps', 270, 360, [1100, 520], false), // a straight cut from the first card
    solid('b-bg', { gradient: 'radial', center: [W / 2, 420], radius: 1300, stops: [{ at: 0, color: '#f7f7f9' }, { at: 100, color: '#d6d6dc' }] }, 180, 360),
  );
}

// ---- C 360-630: print. The poster plays; what it is, in numbers ---------------------------------------
{
  const PAPER = '#ece6da', INK = '#1a1814', RED = '#e2462a', M = 96;
  const rule = (id, y) => ({ id, type: 'shape', in: 360, out: 630, shape: { kind: 'path', d: `M${M},${y} H${W - M}` }, transform: { position: [0, 0] },
    stroke: { color: INK, width: 2, trimEnd: k([360, 0, [0.7, 0, 0.2, 1]], [374, 100]) } });
  const small = (id, text, x, y, align, from, o = {}) => T(id, text, x, y, { fontFamily: 'Inter Display', fontWeight: 500, fontSize: 26, color: INK,
    align, in: from, out: 630, ...o });
  section(
    grain('c-grain', 360, 630, 'overlay', 50),
    small('c-head-l', 'Motion Recipes, No. 01', M, 44, 'left', 360),
    small('c-head-r', 'Rendered by Strata', W - M, 44, 'right', 360),
    rule('c-rule-top', 74), rule('c-rule-foot', H - 74),
    ...[['1920 × 1920', 372], ['12 s, loops', 380], ['70 layers', 388], ['0 drawn by hand', 396]].map(([t, f], i) =>
      T(`c-fact-${i}`, t, 1104, 260 + i * 140, { fontFamily: 'Inter Display', fontWeight: 900, fontSize: 100, tracking: -2.5, color: i === 3 ? RED : INK,
        in: f, out: 630, transform: rise(f, 1104, 260 + i * 140, 40) })),
    small('c-note', 'Five chapters of a motion course on one poster:\nsmears, paths and bounces, mattes, wiggles, type in 3D.', 1110, 880, 'left', 410,
      { fontSize: 30, lineHeight: 1.35 }),
    small('c-cap', 'Rendered in headless Chromium, frame by frame, to MP4.', M, H - 44, 'left', 364),
    { id: 'c-poster', type: 'video', asset: 'poster', in: 360, out: 630, startOffset: 360,
      transform: { position: [M + 450, H / 2], scale: [900 / 19.2, 900 / 19.2] } },
    solid('c-bg', PAPER, 360, 630),
  );
}

// ---- D 630-840 and E 840-960: a comic page, on twos ----------------------------------------------------
{
  const D0 = 630, E0 = 840, E1 = 960, INK = '#151310', RED = '#e2462a', YEL = '#ffd23f', CREAM = '#f6eedb';
  const twos = { posterizeTime: 15 };
  // A panel: content with a heavy black border and a hard red shadow, tilted.
  const panel = (id, content, [cx, cy], [w, h], rot, from, to) => [
    { ...content, id: `${id}-in`, in: from, out: to, ...twos },
    { id: `${id}-border`, type: 'shape', fill: INK, in: from, out: to, ...twos, shape: { kind: 'rect', size: [w + 28, h + 28] },
      transform: { position: [cx, cy], rotation: rot } },
    { id: `${id}-shadow`, type: 'shape', fill: RED, in: from, out: to, ...twos, shape: { kind: 'rect', size: [w + 28, h + 28] },
      transform: { position: [cx + 18, cy + 18], rotation: rot } }];
  const slam = (from) => k([from, [140, 140], SNAP], [from + 6, [100, 100]]);
  const shout = (id, text, x, y, size, rot, from, to) => [[id, INK, 0], [`${id}-red`, RED, 7]].map(([lid, color, o]) =>
    T(lid, text, x + o, y + o, { fontFamily: 'Inter Display', fontWeight: 900, fontSize: size, tracking: -0.02 * size, lineHeight: 0.92, color,
      in: from, out: to, ...twos, transform: { position: [x + o, y + o], rotation: rot, scale: slam(from) } }));
  const pop = (from) => k([from, [0, 0], BACK], [from + 8, [100, 100]]);
  const burst = (id, text, [x, y], r, rot, from, to) => [
    T(`${id}-t`, text, x, y, { fontFamily: 'Inter Display', fontWeight: 900, fontSize: r * 0.3, lineHeight: 0.95, color: INK, align: 'center',
      in: from, out: to, ...twos, transform: { position: [x, y], rotation: rot, scale: pop(from) } }),
    { id: `${id}-s`, type: 'shape', fill: YEL, stroke: { color: INK, width: 7 }, in: from, out: to, ...twos,
      shape: { kind: 'star', points: 16, outerRadius: r, innerRadius: r * 0.74 }, transform: { position: [x, y], rotation: rot, scale: pop(from) } }];
  const caption = (id, text, x, y, w, from, to, code = false) => [
    T(id, text, x + 28, y, { fontFamily: code ? 'JetBrains Mono' : 'Inter Display', fontWeight: code ? 500 : 900, fontSize: code ? 38 : 30, lineHeight: 1.2,
      color: INK, in: from, out: to, ...twos, ...(code ? { reveal: k([from + 4, 0], [from + 22, 100]) } : {}) }),
    { id: `${id}-box`, type: 'shape', fill: '#ffffff', stroke: { color: INK, width: 6 }, in: from, out: to, ...twos,
      shape: { kind: 'rect', size: [w, code ? 100 : 120] }, transform: { position: [x + w / 2, y] } }];
  const square = (asset, startOffset) => ({ type: 'video', asset, startOffset, transform: { position: [500, 560], rotation: -2, scale: [760 / 19.2, 760 / 19.2] } });
  section(
    // The cut from the plain poster to the comic one is itself a hit: one frame inverted.
    solid('d-invert', '#ffffff', D0 + 30, D0 + 31, { blendMode: 'difference' }),
    shout('d-title', 'ONE LINE\nADDED.', 1030, 250, 128, -4, D0 + 4, E0),
    caption('d-code', '"posterizeTime": 15,', 1030, 470, 760, D0 + 10, E0, true),
    burst('d-twos', 'ON\nTWOS!', [1250, 740], 180, -8, D0 + 38, E0),
    burst('d-ones', 'HITS ON\nONES!', [1660, 840], 160, 10, D0 + 60, E0),
    panel('d-panel', square('comic', D0 + 30 - 36), [500, 560], [760, 760], -2, D0 + 30, E0), // the comic from its frame 36
    panel('d-panel0', square('poster', D0 - 270), [500, 560], [760, 760], -2, D0, D0 + 30), // the poster carries on from section C
    caption('e-cap', 'FRAME 158. ONE INVERTED FRAME,\nTHE RED PLATE KNOCKED 18 PX.', 150, 150, 620, E0 + 6, E1),
    panel('e-panel', { type: 'image', asset: 'studioComic', transform: { position: [1000, 590], rotation: 1.5, scale: k([E0, [74, 74]], [E1, [77, 77]]) } },
      [1000, 590], [1920 * 0.74, 1080 * 0.74], 1.5, E0, E1),
    // Speed lines out of the page's centre, and a field of red halftone dots.
    { id: 'd-lines', type: 'shape', fill: INK, in: D0, out: E1, ...twos, shape: { kind: 'path', d: 'M-4,-1500 H4 L1,-430 H-1 Z' },
      repeat: { copies: 48, transform: { rotation: 7.5 } }, transform: { position: [W / 2, H / 2], opacity: 22, rotation: k([D0, 0], [E1, 20]) } },
    { id: 'd-dots', type: 'solid', size: [W, H], in: D0, out: E1, ...twos,
      color: { gradient: 'radial', center: [W * 0.9, H * 0.08], radius: 1150, stops: [{ at: 0, color: '#000000ff' }, { at: 100, color: '#00000000' }] },
      effects: [{ type: 'halftone', size: 22, angle: 45, source: 'luma', color: RED }] },
    solid('d-bg', CREAM, D0, E1),
  );
}

// ---- F 960-1140: a white gallery -------------------------------------------------------------------------
{
  const F0 = 960, F1 = 1140, M = 120, top = 250, ww = 1060, wh = ww * 9 / 16, gap = 28;
  const ad = (W - M - (M + ww + gap) - gap) / 2;
  // A video on a rounded card; `px` is its scale (screen px per video px), so the mask is set in video pixels.
  const tile = (id, asset, [cx, cy], w, h, f, px, o = {}) => ({ id, type: 'video', asset, in: f, out: F1, startOffset: f, ...o,
    masks: [{ path: { kind: 'rect', size: [w / px, h / px], radius: 18 / px } }],
    transform: { position: k([0, [cx, cy + 24], SNAP], [10, [cx, cy]]), opacity: k([0, 0, SNAP], [6, 100]), scale: [px * 100, px * 100] },
    effects: [{ type: 'dropShadow', color: '#00000022', offset: [0, 16], blur: 36 }] });
  const label = (id, text, x, y, f) => T(id, text, x, y, { fontFamily: 'Inter Display', fontWeight: 500, fontSize: 22, color: '#6b6b70', in: f, out: F1 });
  section(
    T('f-h', 'Made with Strata', M, 130, { fontFamily: 'Inter Display', fontWeight: 700, fontSize: 52, color: '#111113', in: F0, out: F1, transform: rise(F0, M, 130, 14) }),
    T('f-sub', 'Real jobs, rendered from JSON, with the same CLI, MCP server and Studio.', M, 184,
      { fontFamily: 'Inter Display', fontWeight: 500, fontSize: 26, color: '#6b6b70', in: F0 + 3, out: F1, transform: rise(F0 + 3, M, 184, 14) }),
    tile('f-weather', 'weather', [M + ww / 2, top + wh / 2], ww, wh, F0 + 4, ww / 1920),
    label('f-weather-cap', 'Weather card. Live data in, an 8-second loop out.', M, top + wh + 40, F0 + 10),
    ...['Clay', 'Ink', 'Lake', 'Sage'].map((c, i) => tile(`f-ad-${c}`, `ad${c}`,
      [M + ww + gap + ad / 2 + (i % 2) * (ad + gap), top + ad / 2 + Math.floor(i / 2) * (ad + gap)], ad, ad, F0 + 8 + i * 4, ad / 1080, { loop: true })),
    label('f-ad-cap', 'One ad, six colourways, from a template and a spreadsheet.', M + ww + gap, top + wh + 40, F0 + 26),
    solid('f-bg', '#fafafa', F0, F1),
  );
}

// ---- G 1140-1290: black, cinematic --------------------------------------------------------------------------
{
  const G0 = 1140, RED = '#e2462a', SZ = 168, d = 46;
  // A light sweep: a bright band in the word's gradient crosses it once, from left to right.
  const band = (off) => k(...[G0 + 20, G0 + 90].map((f, j) => [f, Math.min(100, Math.max(0, (j ? 120 : -20) + off))]));
  const sweep = { gradient: 'linear', start: [-760, 0], end: [760, 0], stops: [
    { at: 0, color: '#c4beb3' }, { at: band(-12), color: '#c4beb3' }, { at: band(0), color: '#ffffff' }, { at: band(12), color: '#c4beb3' }, { at: 100, color: '#c4beb3' }] };
  section(
    grain('g-grain', G0, DUR, 'screen', 7),
    T('g-word', 'STRATA', W / 2 + SZ * 0.16, 500, { fontFamily: 'Inter Display', fontWeight: 500, fontSize: SZ, tracking: SZ * 0.32, align: 'center',
      color: sweep, in: G0, out: DUR,
      transform: { position: [W / 2 + SZ * 0.16, 500], scale: k([G0, [106, 106], [0.2, 0.6, 0.2, 1]], [DUR, [100, 100]]), opacity: k([G0 + 4, 0], [G0 + 34, 100]) } }),
    { id: 'g-mark', type: 'shape', fill: RED, in: G0 + 50, out: DUR,
      shape: { kind: 'ellipse', size: [d, d], combine: [{ mode: 'subtract', kind: 'ellipse', size: [d * 0.5, d * 0.5], position: [d * 0.36, -d * 0.36] }] },
      transform: { position: [W / 2, 330], scale: k([G0 + 50, [0, 0], BACK], [G0 + 62, [100, 100]]) } },
    T('g-line', 'MOTION GRAPHICS, WRITTEN AS JSON', W / 2 + 4, 660, { fontFamily: 'Inter Display', fontWeight: 500, fontSize: 24, tracking: 24 * 0.34, align: 'center',
      color: '#8f897e', in: G0 + 40, out: DUR, transform: { position: [W / 2 + 4, 660], opacity: k([G0 + 40, 0], [G0 + 64, 100]) } }),
    T('g-cmd', 'strata render scene.json', W / 2, 740, { fontFamily: 'JetBrains Mono', fontWeight: 500, fontSize: 22, align: 'center', color: '#5d5850',
      in: G0 + 60, out: DUR, transform: { position: [W / 2, 740], opacity: k([G0 + 60, 0], [G0 + 80, 100]) } }),
    solid('g-bg', '#060606', G0, DUR),
  );
}

scene.compositions.main.layers = sections.flat();
writeFileSync(join(HERE, 'launch.json'), JSON.stringify(scene, null, 2) + '\n');
