// Writes looks.json: a vertical 12-second reel of photo looks (direct flash, film, cinematic, inverted mono grid),
// each a 3-second section. The looks are the effect plugins in ../../plugins; `strata restyle` applies the same
// plugins to a single photo. Photos: astronaut (NASA, public domain), chelsea (CC0, Stefan van der Walt), both from
// scikit-image's sample data; backplate (Poly Haven, CC0) from ../vfx. Run: node make.mjs
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const W = 1080, H = 1350, FPS = 30, SEC = 90;
const OUT = [0.16, 1, 0.3, 1];
const comp = (layers, background = '#050505', extra = {}) => ({ width: W, height: H, fps: FPS, duration: SEC, background, layers, ...extra });
const label = (n, name, sub, color = '#ffffff') => [
  { id: 'label', type: 'text', text: `${n}  ${name}`, fontFamily: 'Oswald', fontWeight: 700, fontSize: 34, tracking: 6, color, align: 'left',
    transform: { position: [70, 1235], opacity: { keyframes: [{ t: 6, v: 0, ease: 'easeOut' }, { t: 18, v: 100 }] } },
    animators: [{ stagger: { from: 6, duration: 12, delay: 1 }, position: [0, 18], opacity: 0 }] },
  { id: 'sub', type: 'text', text: sub, fontFamily: 'Oswald', fontWeight: 700, fontSize: 20, tracking: 4, color, align: 'left',
    transform: { position: [72, 1282], opacity: { keyframes: [{ t: 16, v: 0, ease: 'easeOut' }, { t: 28, v: 70 }] } } },
];
const pop = (t) => ({ id: `pop${t}`, type: 'solid', color: '#ffffff', blendMode: 'add', in: t, out: t + 6,
  transform: { opacity: { keyframes: [{ t, v: 90, ease: 'easeOut' }, { t: t + 5, v: 0 }] } } });

const compositions = {
  // 1. Direct flash: a hard on-camera flash pops twice; the background drops away.
  flash: comp([
    pop(0), pop(44),
    ...label('01', 'DIRECT FLASH', 'ON-CAMERA FLASH · HARD LIGHT · DEEP SHADOW'),
    { id: 'photo', type: 'image', asset: 'astronaut',
      transform: { position: [639, 829], scale: { keyframes: [{ t: 0, v: [320, 320], ease: 'easeOut' }, { t: SEC, v: [336, 336] }] } },
      effects: [{ type: 'plugin', plugin: 'flash', params: { center: [0.44, 0.2], power: 0.7, falloff: 0.9, pop: 0.7, warmth: 0 } },
        { type: 'plugin', plugin: 'film', params: { stock: 'cool 800', grain: 0.35, halation: 0.15, fade: 0.05, vignette: 0.3 } }] },
  ]),
  // 2. Film: a snapshot print slides onto a table; warm stock, halation, grain and a drifting light leak.
  film: comp([
    ...label('02', 'FILM', '35MM · WARM 400 · LIGHT LEAK', '#f3e9d6'),
    { id: 'caption', type: 'text', parent: 'print', text: 'chelsea, late summer', fontFamily: 'Abril Fatface', fontSize: 30, color: '#3a2e26',
      transform: { position: [0, 372] } },
    { id: 'photo', type: 'image', asset: 'chelsea', parent: 'print', transform: { position: [0, -40], scale: [200, 200] },
      effects: [{ type: 'plugin', plugin: 'film', params: { stock: 'warm 400', grain: 0.6, halation: 0.6, fade: 0.25, leak: 0.85 } }] },
    { id: 'border', type: 'shape', parent: 'print', shape: { kind: 'rect', size: [960, 820], radius: 4 }, fill: '#f3eee4',
      transform: { position: [0, 40] }, effects: [{ type: 'dropShadow', offset: [14, 22], blur: 30, color: '#00000088' }] },
    { id: 'print', type: 'null', transform: {
      position: { keyframes: [{ t: 0, v: [560, 1700], ease: OUT }, { t: 24, v: [540, 600] }] },
      rotation: { keyframes: [{ t: 0, v: 9, ease: OUT }, { t: 24, v: -3 }, { t: SEC, v: -2 }] } } },
  ], '#211a15', { motionBlur: { samples: 8, shutter: 180 } }),
  // 3. Cinematic: a wide night shot graded teal and orange inside 2.39:1 bars, with a subtitle.
  cine: comp([
    ...label('03', 'CINEMATIC', 'TEAL & ORANGE · 2.39:1 · ANAMORPHIC'),
    { id: 'title', type: 'text', text: 'NIGHT EXTERIOR', fontFamily: 'Oswald', fontWeight: 700, fontSize: 30, tracking: 14, color: '#d8d8d8',
      transform: { position: [540, 400], opacity: { keyframes: [{ t: 4, v: 0, ease: 'easeOut' }, { t: 20, v: 100 }] } } },
    { id: 'subtitle', type: 'text', text: 'We drove until the lights ran out.', fontFamily: 'sans-serif', fontStyle: 'italic', fontSize: 34, color: '#f4f4f4',
      transform: { position: [540, 950] }, reveal: { keyframes: [{ t: 20, v: 0 }, { t: 56, v: 100 }] } },
    { id: 'shot', type: 'image', asset: 'backplate',
      transform: { position: { keyframes: [{ t: 0, v: [560, 675] }, { t: SEC, v: [520, 675] }] }, scale: { keyframes: [{ t: 0, v: [60, 60] }, { t: SEC, v: [64, 64] }] } },
      effects: [{ type: 'plugin', plugin: 'cinematic', params: { grade: 0.85, aspect: 2.39, streaks: 0.6 } },
        { type: 'plugin', plugin: 'film', params: { stock: 'cool 800', grain: 0.4, halation: 0.4, fade: 0.05, vignette: 0 } }] },
  ]),
  // 4. Inversion grid: four crops in hard black and white; two flip to negative and back.
  grid: comp([
    { id: 'name', type: 'text', text: 'NEGATIVE SPACE', fontFamily: 'Oswald', fontWeight: 700, fontSize: 26, tracking: 8, color: '#ffffff', transform: { position: [540, 600] } },
    { id: 'name-box', type: 'solid', color: '#000000', size: [380, 54], transform: { position: [540, 600] } },
    ...label('04', 'INVERSION GRID', 'MONOCHROME · NEGATIVE · TECHNICAL GRID'),
    ...[['close', 0, 0, [0, 0, 1, 1]], ['wide', 1, 0, [1, 1, 0, 0]], ['wide', 0, 1, [0, 1, 1, 0]], ['close', 1, 1, [1, 0, 0, 1]]].map(([c, x, y, inv], i) => ({
      id: `tile${i}`, type: 'precomp', composition: c, transform: { position: [270 + x * 540, 300 + y * 600] },
      effects: [{ type: 'plugin', plugin: 'monogrid', params: { grid: 45, lines: 0.14, glow: 0.5,
        invert: { keyframes: inv.map((v, k) => ({ t: k * 26 + (i % 2) * 4, v, ease: 'hold' })) } } }],
    })),
  ], '#000000'),
  close: { width: 540, height: 600, fps: FPS, duration: SEC, background: '#000000',
    layers: [{ id: 'p', type: 'image', asset: 'astronaut', transform: { position: [330, 800], scale: { keyframes: [{ t: 0, v: [430, 430] }, { t: SEC, v: [460, 460] }] } } }] },
  wide: { width: 540, height: 600, fps: FPS, duration: SEC, background: '#000000',
    layers: [{ id: 'p', type: 'image', asset: 'astronaut', transform: { position: { keyframes: [{ t: 0, v: [250, 380] }, { t: SEC, v: [290, 380] }] }, scale: [150, 150] } }] },
};
const sections = ['flash', 'film', 'cine', 'grid'];
compositions.main = {
  width: W, height: H, fps: FPS, duration: SEC * sections.length, background: '#000000',
  layers: sections.map((id, i) => ({ id, type: 'precomp', composition: id, startOffset: i * SEC, in: i * SEC, out: (i + 1) * SEC })),
};
const scene = {
  version: 1, main: 'main',
  assets: {
    astronaut: { type: 'image', src: 'astronaut.png' },
    chelsea: { type: 'image', src: 'chelsea.png' },
    backplate: { type: 'image', src: '../vfx/backplate.jpg' },
    oswald: { type: 'font', src: '../print/fonts/Oswald-Bold.ttf', family: 'Oswald', weight: 700 },
    abril: { type: 'font', src: '../print/fonts/AbrilFatface.ttf', family: 'Abril Fatface', weight: 400 },
    flash: { type: 'effect', src: '../../plugins/flash.json' },
    film: { type: 'effect', src: '../../plugins/film.json' },
    cinematic: { type: 'effect', src: '../../plugins/cinematic.json' },
    monogrid: { type: 'effect', src: '../../plugins/mono-grid.json' },
  },
  compositions,
};
writeFileSync(join(import.meta.dirname, 'looks.json'), `${JSON.stringify(scene, null, 2)}\n`);
console.log('wrote looks.json');
