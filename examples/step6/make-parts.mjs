// Step 6 demo, part 1: the pieces of a small cinema night's programme.
//   sky.json / sky16.json  the cover: a dusk sky, graded, composited at 8 and at 16 bits per channel
//   card.json              one film card (a template: number, title, director, minutes, photo)
//   programme.csv          the six films, one row each (titles with a line break are quoted, as CSV allows)
//   edit.json              a short cut of the step 5 footage under a title, for the timeline export
import { writeFileSync } from 'node:fs';

const k = (...pairs) => ({ keyframes: pairs.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
export const PAPER = '#efe9de', INK = '#161514', RED = '#d9412b';
const fonts = {
  abril: { type: 'font', src: 'fonts/AbrilFatface.ttf', family: 'Abril Fatface', weight: 400 },
  inter: { type: 'font', src: 'fonts/Inter-Regular.otf', family: 'Inter', weight: 400 },
  interSemi: { type: 'font', src: 'fonts/Inter-SemiBold.otf', family: 'Inter', weight: 600 },
  mono: { type: 'font', src: 'fonts/JetBrainsMono-Regular.ttf', family: 'JetBrains Mono', weight: 400 },
};

// -- the cover sky: an underexposed dusk (soft bands of colour, a hill line) whose exposure is lifted in the grade
const band = (id, color, y, h, drift) => ({
  id, type: 'shape', shape: { kind: 'rect', size: [2200, h] }, fill: color,
  transform: { position: k([0, [640, y]], [239, [640, y - drift]]) }, effects: [{ type: 'blur', radius: 150 }],
});
const sky = {
  version: 1, main: 'sky',
  compositions: {
    light: { width: 1280, height: 720, fps: 30, duration: 240, background: '#04061a', layers: [
      { id: 'hill', type: 'shape', shape: { kind: 'path', d: 'M0 720 L0 640 C 180 610 330 618 470 632 C 640 650 760 600 930 596 C 1080 592 1190 620 1280 612 L1280 720 Z' }, fill: '#0b0a10', transform: { anchor: [0, 0], position: [0, 0] } },
      band('horizon', '#6b4426', 700, 160, 10),
      band('rose', '#4b2a33', 600, 260, 16),
      band('violet', '#1f1a37', 430, 360, 22),
      band('blue', '#0c1132', 210, 420, 26),
    ] },
    sky: { width: 1280, height: 720, fps: 30, duration: 240, layers: [
      { id: 'graded', type: 'precomp', composition: 'light', effects: [{ type: 'adjust', brightness: k([60, 100, 'easeInOut'], [130, 255]), contrast: k([60, 100, 'easeInOut'], [130, 112]), saturation: 115 }] },
    ] },
  },
};
writeFileSync('sky.json', JSON.stringify(sky, null, 2));
writeFileSync('sky16.json', JSON.stringify({ ...sky, bitDepth: 16 }, null, 2));

// -- the film card: photo on the left, the type set on paper on the right
writeFileSync('card.json', JSON.stringify({
  version: 1, main: 'card',
  assets: { ...fonts, photo: { type: 'image', src: { control: 'photo' } } },
  controls: {
    no: { type: 'text', default: '01', label: 'Running order' },
    title: { type: 'text', default: 'Launch Window', label: 'Film title (a line break is allowed)' },
    director: { type: 'text', default: 'Ada Ferreira' },
    minutes: { type: 'number', default: 12, min: 1, max: 60 },
    photo: { type: 'image', default: 'photos/1.jpg', label: 'A 5:6 still, 600x720' },
  },
  compositions: { card: { width: 640, height: 360, fps: 30, duration: 45, background: PAPER, layers: [
    { id: 'no', type: 'text', text: '{{no}}', fontFamily: 'JetBrains Mono', fontSize: 14, color: RED, align: 'left', transform: { position: [336, 52], opacity: k([6, 0], [12, 100]) } },
    { id: 'rule', type: 'solid', color: INK, size: [272, 1], transform: { anchor: [0, 0], position: [336, 66], scale: k([4, [0, 100], 'easeOut'], [18, [100, 100]]) } },
    { id: 'title', type: 'text', text: '{{title}}', fontFamily: 'Abril Fatface', fontSize: 38, lineHeight: 1.05, color: INK, align: 'left',
      transform: { position: k([8, [336, 124], 'easeOut'], [22, [336, 116]]), opacity: k([8, 0], [16, 100]) } },
    { id: 'director', type: 'text', text: 'Directed by {{director}}', fontFamily: 'Inter', fontSize: 15, color: INK, align: 'left', transform: { position: [336, 300], opacity: k([14, 0], [22, 100]) } },
    { id: 'minutes', type: 'text', text: '{{minutes}} min', fontFamily: 'JetBrains Mono', fontSize: 13, color: '#6d665d', align: 'left', transform: { position: [336, 324], opacity: k([16, 0], [24, 100]) } },
    // the photo is revealed top to bottom by a mask, like a print coming out
    { id: 'photo', type: 'image', asset: 'photo', masks: [{ path: { kind: 'rect', size: k([0, [600, 0], 'easeInOut'], [16, [600, 1440]]), position: [300, 0] } }],
      transform: { anchor: [0, 0], position: [0, 0], scale: [50, 50] } },
  ] } },
}, null, 2));
writeFileSync('programme.csv', [
  'no,title,director,minutes,photo',
  '01,Launch Window,Ada Ferreira,12,photos/1.jpg',
  '02,"Ten Thousand\nLights",Okon Bassey,9,photos/2.jpg',
  '03,"The Cat\nWho Stayed",Lena Voss,7,photos/3.jpg',
  '04,Second Cup,Mateo Ruiz,11,photos/4.jpg',
  '05,Last Bus,Hana Kurata,14,photos/5.jpg',
  '06,Suit Up,Priya Nair,8,photos/6.jpg',
].join('\n') + '\n');

// -- the cut for the editor handoff: the step 5 shot, then its clean plate, a title over the join
writeFileSync('edit.json', JSON.stringify({
  version: 1, main: 'edit',
  assets: { abril: fonts.abril, shot: { type: 'video', src: '../cleanup/plate.mp4' }, clean: { type: 'video', src: '../cleanup/plate-clean.mp4' } },
  compositions: { edit: { width: 960, height: 540, fps: 30, duration: 150, background: '#000000', layers: [
    { id: 'title', type: 'text', text: 'Last Bus', fontFamily: 'Abril Fatface', fontSize: 64, color: PAPER, align: 'left', in: 20, out: 130, startOffset: 20,
      transform: { position: [56, 480], opacity: k([0, 0], [10, 100], [100, 100], [110, 0]) } },
    { id: 'clean', name: 'clean plate', type: 'video', asset: 'clean', in: 75, startOffset: 60 },
    { id: 'shot', name: 'shot', type: 'video', asset: 'shot', out: 75, startOffset: -10 },
  ] } },
}, null, 2));
