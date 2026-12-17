import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { writePsdBuffer, initializeCanvas } from 'ag-psd';
import { importPsd } from '../src/psd.js';
import { validateScene } from '../src/validate.js';
import { openEngine, closeBrowser } from '../src/engine.js';
import { decode, pixel, near, tmp } from './helpers/png.js';

after(closeBrowser);
// ag-psd draws a preview when it writes a text layer; Node has no canvas, and the importer never needs one.
const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
initializeCanvas((w, h) => ({ width: w, height: h, getContext: () => ({ getImageData: (x, y, a, b) => blank(a, b), putImageData() {}, drawImage() {}, createImageData: blank }) }));

const fill = (w, h, rgba) => { const d = blank(w, h); for (let i = 0; i < w * h; i++) d.data.set(rgba, i * 4); return d; };
const layer = (name, left, top, w, h, rgba, extra = {}) => ({ name, left, top, right: left + w, bottom: top + h, imageData: fill(w, h, rgba), ...extra });

function fixture(dir) {
  // A 2x2 green dot inside a mostly transparent 20x20 layer: the importer trims it to the dot.
  const sparse = blank(20, 20);
  for (const [x, y] of [[9, 9], [10, 9], [9, 10], [10, 10]]) sparse.data.set([0, 200, 0, 255], (y * 20 + x) * 4);
  const psd = {
    width: 200, height: 100,
    children: [
      layer('Background', 0, 0, 200, 100, [255, 255, 255, 255]),
      layer('Red box', 20, 30, 40, 40, [255, 0, 0, 255], { opacity: 0.5 }),
      layer('Secret', 0, 0, 30, 30, [0, 0, 0, 255], { hidden: true }),
      { name: 'Card group', opacity: 0.5, children: [layer('Blue card', 120, 20, 30, 30, [0, 0, 255, 255])] },
      layer('Shade', 160, 60, 30, 30, [128, 128, 128, 255], { blendMode: 'multiply' }),
      { name: 'Dot', left: 70, top: 60, right: 90, bottom: 80, imageData: sparse },
      { name: 'Headline', text: { text: 'Hello', style: { font: { name: 'Inter-Bold' }, fontSize: 24, fillColor: { r: 20, g: 30, b: 40 } }, paragraphStyle: { justification: 'center' }, transform: [1, 0, 0, 1, 100, 90] } },
    ],
  };
  const file = join(dir, 'design.psd');
  writeFileSync(file, writePsdBuffer(psd, { invalidateTextLayers: true }));
  return file;
}

test('PSD import: layers, order, opacity, groups, blend modes, text', async () => {
  const dir = tmp();
  const r = importPsd(fixture(dir));
  assert.equal(r.file, join(dir, 'design.json'));
  const { errors, scene } = validateScene(structuredClone(r.scene));
  assert.deepEqual(errors, []);
  const L = Object.fromEntries(scene.compositions.main.layers.map((l, i) => [l.id, { ...l, index: i }]));
  // Top of the Photoshop stack is Strata layer 0.
  assert.equal(scene.compositions.main.layers[0].id, 'headline');
  assert.equal(L.background.index, scene.compositions.main.layers.length - 1);
  assert.equal(L['red-box'].transform.opacity, 50);
  assert.deepEqual(L['red-box'].transform.position, [40, 50]);
  assert.equal(L.secret.visible, false);
  assert.equal(L['card-group'].type, 'null');
  assert.equal(L['blue-card'].parent, 'card-group');
  assert.equal(L['blue-card'].transform.opacity, 50, 'group opacity passes to its children');
  assert.equal(L.shade.blendMode, 'multiply');
  assert.deepEqual(L.dot.transform.position, [80, 70], 'transparent border trimmed');
  assert.ok(existsSync(join(dir, 'design-layers', 'dot.png')));
  const h = L.headline;
  assert.equal(h.type, 'text');
  assert.equal(h.text, 'Hello');
  assert.equal(h.fontSize, 24);
  assert.equal(h.fontWeight, 700);
  assert.equal(h.color, '#141e28');
  assert.equal(h.align, 'center');
  assert.equal(h.lineHeight, 1.2, 'line height as a multiple of the font size');
  assert.match(h.fontFamily, /^Inter, /);

  const e = await openEngine(r.scene, { baseDir: dir });
  try {
    const png = decode(await e.renderPng(0));
    assert.ok(near(pixel(png, 40, 50), [255, 128, 128, 255], 3), `red box at half opacity over white: ${pixel(png, 40, 50)}`);
    assert.ok(near(pixel(png, 135, 35), [128, 128, 255, 255], 3), `blue card at the group's half opacity: ${pixel(png, 135, 35)}`);
    assert.ok(near(pixel(png, 175, 75), [128, 128, 128, 255], 3), `multiply grey over white: ${pixel(png, 175, 75)}`);
    assert.ok(near(pixel(png, 5, 5), [255, 255, 255, 255], 1), 'hidden layer not drawn');
    assert.ok(near(pixel(png, 80, 70), [0, 200, 0, 255], 3), `trimmed dot drawn in place: ${pixel(png, 80, 70)}`);
  } finally { await e.close(); }
});

test('strata import-psd CLI', () => {
  const dir = tmp();
  const file = fixture(dir);
  const out = execFileSync('node', [join(import.meta.dirname, '..', 'src', 'cli.js'), 'import-psd', file, '-o', join(dir, 'scene.json'), '--duration', '60'], { encoding: 'utf8' });
  assert.match(out, /imported 8 layers/);
  assert.match(out, /scene\.json/);
  const s = JSON.parse(execFileSync('cat', [join(dir, 'scene.json')], { encoding: 'utf8' }));
  assert.equal(s.compositions.main.duration, 60);
});
