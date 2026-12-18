// Step 6 demo, part 1. The job: launch ads for a water bottle that comes in six colours.
//   ad.json        the 5-second ad, a template: colour name, coat colour, backdrop, price
//   colours.csv    the six colourways, one row each (strata batch renders one ad per row)
//   grade.json     the Slate ad with a contrast grade on top; grade16.json is the same at 16 bits per channel
//   edit.json      a short cut for the editor: footage, then the packshot and name as graphics
//   lineup.json    all six bottles in one shot, for the end of the case study
// The product and its name are made up for this demo.
import { writeFileSync } from 'node:fs';
import { resolveControls } from '../../src/controls.js';

const k = (...p) => ({ keyframes: p.map(([t, v, ease]) => ({ t, v, ...(ease ? { ease } : {}) })) });
const fonts = {
  serif: { type: 'font', src: 'fonts/SourceSerif4-Regular.ttf', family: 'Source Serif 4', weight: 400 },
  sans: { type: 'font', src: 'fonts/DMSans-Regular.ttf', family: 'DM Sans', weight: 400 },
  sansMed: { type: 'font', src: 'fonts/DMSans-Medium.ttf', family: 'DM Sans', weight: 500 },
};

export const COLOURS = [
  { colour: 'Sage', coat: '#8a9a7b', backdrop: '#dfe3d6', price: '€34' },
  { colour: 'Clay', coat: '#b86a4d', backdrop: '#efdcd1', price: '€34' },
  { colour: 'Slate', coat: '#4d5560', backdrop: '#d8dbdf', price: '€34' },
  { colour: 'Sand', coat: '#d6c29f', backdrop: '#f1ebdf', price: '€34' },
  { colour: 'Lake', coat: '#40708f', backdrop: '#d5e0e8', price: '€36' },
  { colour: 'Ink', coat: '#23262b', backdrop: '#d9d8d4', price: '€36' },
];

/** One bottle with its base at y = 0: powder-coated body, steel base and neck, matte cap with a carry loop. */
function bottle(id, coat, { position = [0, 0, 0], rotation = [0, 0, 0] } = {}) {
  const steel = { color: '#c9ccd1', metalness: 1, roughness: 0.28 };
  const paint = { type: 'physical', color: coat, roughness: 0.62, clearcoat: 0.15 };
  const black = { color: '#1d1f22', roughness: 0.7 };
  const part = (p, geometry, material, y, extra = {}) => ({ id: `${id}-${p}`, parent: id, geometry, material, position: [0, y, 0], castShadow: true, ...extra });
  return [
    { id, position, rotation },
    part('base', { type: 'cylinder', radiusTop: 0.5, radiusBottom: 0.48, height: 0.12 }, steel, 0.06),
    part('body', { type: 'cylinder', radiusTop: 0.5, radiusBottom: 0.5, height: 2.0 }, paint, 1.12),
    part('shoulder', { type: 'sphere', radius: 0.5 }, paint, 2.12, { scale: [1, 0.5, 1] }),
    part('neck', { type: 'cylinder', radiusTop: 0.3, radiusBottom: 0.3, height: 0.2 }, steel, 2.42),
    part('cap', { type: 'cylinder', radiusTop: 0.33, radiusBottom: 0.34, height: 0.34 }, black, 2.68),
    part('loop', { type: 'torus', radius: 0.17, tube: 0.05 }, black, 2.92),
  ];
}

const floor = (opacity = 0.22) => ({ id: 'floor', geometry: { type: 'plane', size: [40, 40] }, material: { type: 'shadow', opacity }, rotation: [-90, 0, 0], receiveShadow: true });
const studio = {
  environment: { preset: 'studio', intensity: 0.7 }, toneMapping: 'neutral',
  // a soft key from above (a short shadow), a rim from behind on the right, a little fill
  lights: [{ type: 'directional', position: [-3, 10, 4], intensity: 2.1, castShadow: true }, { type: 'directional', position: [5, 3, -4], intensity: 1.3 }, { type: 'ambient', intensity: 0.3 }],
};
// soft studio light on the backdrop: lighter behind the product, falling off to the corners
const falloff = (size, position, opacity) => ({ id: 'falloff', type: 'shape', shape: { kind: 'ellipse', size }, fill: '#ffffff', transform: { position, opacity }, effects: [{ type: 'blur', radius: 240 }] });

// -- the ad: 1080x1080, five seconds
const ink = '#1b1c1e';
const ad = {
  version: 1, main: 'ad', assets: fonts,
  controls: {
    colour: { type: 'text', default: 'Sage', label: 'Colour name' },
    coat: { type: 'color', default: '#8a9a7b', label: 'Bottle colour' },
    backdrop: { type: 'color', default: '#dfe3d6', label: 'Backdrop colour' },
    price: { type: 'text', default: '€34' },
  },
  compositions: { ad: { width: 1080, height: 1080, fps: 30, duration: 150, background: { control: 'backdrop' }, layers: [
    { id: 'name', type: 'text', text: 'Field Bottle', fontFamily: 'DM Sans', fontWeight: 500, fontSize: 40, color: ink, align: 'left',
      transform: { position: k([6, [72, 124], 'easeOut'], [30, [72, 116]]), opacity: k([6, 0], [24, 100]) } },
    { id: 'spec', type: 'text', text: '750 ml, double-wall steel.\nCold for 24 hours.', fontFamily: 'DM Sans', fontSize: 26, lineHeight: 1.4, color: ink, align: 'left',
      transform: { position: k([14, [72, 176], 'easeOut'], [38, [72, 168]]), opacity: k([14, 0], [32, 75]) } },
    { id: 'colour', type: 'text', text: '{{colour}}', fontFamily: 'Source Serif 4', fontSize: 96, color: ink, align: 'left',
      transform: { position: k([40, [72, 990], 'easeOut'], [66, [72, 972]]), opacity: k([40, 0], [58, 100]) } },
    { id: 'price', type: 'text', text: '{{price}}', fontFamily: 'DM Sans', fontWeight: 500, fontSize: 40, color: ink, align: 'right',
      transform: { position: [1008, 966], opacity: k([52, 0], [68, 100]) } },
    { id: 'stage', type: 'scene3d', ...studio,
      camera: { position: k([0, [-1.0, 1.75, 9.4], 'easeInOut'], [149, [-0.7, 1.6, 8.5]]), target: [-0.75, 1.45, 0], fov: 32 },
      objects: [floor(), ...bottle('bottle', { control: 'coat' }, { rotation: k([0, [0, -40, 0], 'easeInOut'], [149, [0, 25, 0]]) })] },
    falloff([1000, 820], [600, 470], 50),
  ] } },
};
writeFileSync('ad.json', JSON.stringify(ad, null, 2));
writeFileSync('colours.csv', ['colour,coat,backdrop,price', ...COLOURS.map((c) => [c.colour, c.coat, c.backdrop, c.price].join(','))].join('\n') + '\n');

// -- the grade: the Slate ad with its backdrop plate taken low-key, darker and with much more contrast. The bottle
// and copy sit on top, ungraded. The plate's soft light is a gradient a few levels deep, so 8 bits band once stretched.
const slate = resolveControls(ad, COLOURS[2]).scene.compositions.ad;
const { layers: adLayers, background: plateColour, ...size } = slate;
const grade = {
  version: 1, main: 'graded', assets: fonts,
  compositions: {
    plate: { ...size, background: plateColour, layers: adLayers.filter((l) => l.id === 'falloff') },
    graded: { ...size, layers: [
      ...adLayers.filter((l) => l.id !== 'falloff'),
      { id: 'plate', type: 'precomp', composition: 'plate', effects: [{ type: 'adjust', brightness: k([10, 100, 'easeInOut'], [60, 58]), contrast: k([10, 100, 'easeInOut'], [60, 300]) }] },
    ] },
  },
};
writeFileSync('grade.json', JSON.stringify(grade, null, 2));
writeFileSync('grade16.json', JSON.stringify({ ...grade, bitDepth: 16 }, null, 2));

// -- the cut for the editor: two shots of the plaza at night, then the packshot end card wipes in over them.
// The footage goes to the edit as clips; the card, bottle and copy go as one graphics track with alpha.
const clay = COLOURS[1];
writeFileSync('edit.json', JSON.stringify({
  version: 1, main: 'edit',
  assets: { ...fonts, plaza: { type: 'video', src: '../cleanup/plate-clean.mp4' } },
  compositions: { edit: { width: 960, height: 540, fps: 30, duration: 150, background: '#000000', layers: [
    { id: 'title', type: 'text', text: 'Field Bottle', fontFamily: 'DM Sans', fontWeight: 500, fontSize: 32, color: ink, align: 'left', in: 108, startOffset: 108,
      transform: { position: k([0, [56, 92], 'easeOut'], [18, [56, 86]]), opacity: k([0, 0], [14, 100]) } },
    { id: 'colour', type: 'text', text: clay.colour, fontFamily: 'Source Serif 4', fontSize: 72, color: ink, align: 'left', in: 116, startOffset: 116,
      transform: { position: k([0, [56, 488], 'easeOut'], [20, [56, 478]]), opacity: k([0, 0], [16, 100]) } },
    { id: 'pack', type: 'scene3d', ...studio, in: 100, startOffset: 100,
      camera: { position: [0, 1.6, 7.6], target: [-1.6, 1.45, 0], fov: 32 },
      objects: [floor(), ...bottle('bottle', clay.coat, { position: k([0, [3.5, 0, 0], 'easeOut'], [22, [0, 0, 0]]), rotation: k([0, [0, -80, 0], 'easeOut'], [50, [0, 15, 0]]) })] },
    { id: 'card', type: 'solid', color: clay.backdrop, size: [960, 540], in: 96, startOffset: 96,
      transform: { anchor: [0, 0], position: k([0, [960, 0], 'easeInOut'], [16, [0, 0]]) } },
    { id: 'second', name: 'plaza, start of take', type: 'video', asset: 'plaza', in: 54, out: 120, startOffset: 54 },
    { id: 'first', name: 'plaza, end of take', type: 'video', asset: 'plaza', out: 54, startOffset: -36 },
  ] } },
}, null, 2));

// -- the lineup: six bottles on one floor, the camera drifting along them
writeFileSync('lineup.json', JSON.stringify({
  version: 1, main: 'lineup',
  compositions: { lineup: { width: 1280, height: 720, fps: 30, duration: 120, background: '#e9e6de', layers: [
    { id: 'stage', type: 'scene3d', ...studio,
      camera: { position: k([0, [-0.6, 2.0, 10.8], 'easeInOut'], [119, [0.6, 1.9, 10.3]]), target: k([0, [-0.2, 1.55, -0.3], 'easeInOut'], [119, [0.2, 1.5, -0.3]]), fov: 30 },
      objects: [floor(), ...COLOURS.flatMap((c, i) => bottle(`b${i}`, c.coat, { position: [(i - 2.5) * 1.35, 0, (i % 2) * -0.6], rotation: [0, -20 + 9 * i, 0] }))] },
    falloff([1300, 700], [640, 330], 55),
  ] } },
}, null, 2));
