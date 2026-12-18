// Step 6 demo, part 1: the scenes the reel is made from.
//   sky.json   a dim dusk glow with its contrast pushed: 8-bit compositing breaks it into bands, 16-bit does not
//   card.json  a name-card template (controls: name, role, accent) for the batch section
//   people.csv the rows: six made-up people
//   edit.json  a short cut of the step 5 footage under a title, for the timeline export
import { writeFileSync } from 'node:fs';

const k = (...pairs) => ({ keyframes: pairs.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const fonts = {
  anton: { type: 'font', src: 'fonts/Anton.ttf', family: 'Anton', weight: 400 },
  oswald: { type: 'font', src: 'fonts/Oswald-Bold.ttf', family: 'Oswald', weight: 700 },
};

// -- sky: no text, just light falling off over a few dozen levels, then a strong contrast curve
const sky = {
  version: 1, main: 'sky',
  compositions: { sky: { width: 960, height: 540, fps: 30, duration: 150, background: '#07090f', layers: [
    { id: 'sun', type: 'shape', shape: { kind: 'ellipse', size: [520, 520] }, fill: '#2b2433',
      transform: { position: k([0, [520, 560]], [149, [440, 520]]) }, effects: [{ type: 'blur', radius: 190 }] },
    { id: 'haze', type: 'shape', shape: { kind: 'ellipse', size: [900, 300] }, fill: '#141c2c',
      transform: { position: k([0, [380, 160]], [149, [460, 190]]) }, effects: [{ type: 'blur', radius: 160 }] },
    { id: 'grade', type: 'solid', color: '#000000', transform: { opacity: 0 } },
  ] } },
};
// the grade goes on a precomp so it acts on the composited light
sky.compositions.light = sky.compositions.sky;
sky.compositions.sky = { width: 960, height: 540, fps: 30, duration: 150, layers: [
  { id: 'light', type: 'precomp', composition: 'light', effects: [{ type: 'adjust', brightness: 380, contrast: 115, saturation: 130 }] },
] };
sky.compositions.light.layers.pop();
writeFileSync('sky.json', JSON.stringify(sky, null, 2));
writeFileSync('sky16.json', JSON.stringify({ ...sky, bitDepth: 16 }, null, 2));

// -- card: a name card template
writeFileSync('card.json', JSON.stringify({
  version: 1, main: 'card', assets: fonts,
  controls: {
    name: { type: 'text', default: 'MIRA OKONJO', label: 'Name' },
    role: { type: 'text', default: 'DIRECTOR', label: 'Role' },
    accent: { type: 'color', default: '#2de0c8' },
  },
  compositions: { card: { width: 640, height: 360, fps: 30, duration: 40, background: '#101318', layers: [
    { id: 'name', type: 'text', text: '{{name}}', fontFamily: 'Anton', fontSize: 64, color: '#ffffff', align: 'left',
      transform: { position: k([4, [92, 196], 'easeOut'], [20, [72, 196]]), opacity: k([4, 0], [16, 100]) } },
    { id: 'role', type: 'text', text: '{{role}}', fontFamily: 'Oswald', fontWeight: 700, fontSize: 22, tracking: 4, color: { control: 'accent' }, align: 'left',
      transform: { position: k([10, [92, 246], 'easeOut'], [26, [74, 246]]), opacity: k([10, 0], [22, 100]) } },
    { id: 'bar', type: 'solid', color: { control: 'accent' }, size: [8, 120], transform: { position: [48, 206], scale: k([0, [100, 0], 'easeOut'], [14, [100, 100]]) } },
    { id: 'corner', type: 'shape', shape: { kind: 'ellipse', size: [420, 420] }, fill: { control: 'accent' },
      transform: { position: [640, 0], opacity: 14 }, effects: [{ type: 'blur', radius: 90 }] },
  ] } },
}, null, 2));
writeFileSync('people.csv', [
  'name,role,accent',
  'MIRA OKONJO,DIRECTOR,#2de0c8',
  'TEO VALLANCE,EDITOR,#ff6a3d',
  '"SUN-HEE PARK",COLOURIST,#ffd23f',
  'IDRIS MAREK,SOUND,#7aa2ff',
  'LOU ABERNATHY,PRODUCER,#ff4f9a',
  'NIKO RASK,MOTION DESIGN,#9be564',
].join('\n') + '\n');

// -- edit: the step 5 shot, then its clean plate, with a title over the cut
writeFileSync('edit.json', JSON.stringify({
  version: 1, main: 'edit',
  assets: { ...fonts, shot: { type: 'video', src: '../cleanup/plate.mp4' }, clean: { type: 'video', src: '../cleanup/plate-clean.mp4' } },
  compositions: { edit: { width: 960, height: 540, fps: 30, duration: 150, background: '#000000', layers: [
    { id: 'title', type: 'text', text: 'PLAZA · TAKE 3', fontFamily: 'Anton', fontSize: 60, color: '#ffffff', in: 20, out: 130, startOffset: 20,
      transform: { position: [480, 470], opacity: k([0, 0], [12, 100], [98, 100], [110, 0]) },
      animators: [{ stagger: { duration: 10, delay: 1.5, ease: 'easeOut' }, opacity: 0, position: [0, 30] }] },
    { id: 'clean', name: 'clean plate', type: 'video', asset: 'clean', in: 75, startOffset: 60 },
    { id: 'shot', name: 'shot', type: 'video', asset: 'shot', out: 75, startOffset: -10 },
  ] } },
}, null, 2));
