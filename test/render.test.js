import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { decode, pixel, near, tmp, writePng, scene } from './helpers/png.js';

after(closeBrowser);

async function frame(s, f = 0, opts = {}) {
  const e = await openEngine(s, { baseDir: opts.baseDir ?? process.cwd() });
  try { return decode(await e.renderPng(f, opts)); } finally { await e.close(); }
}

test('solid fills the frame', async () => {
  const p = await frame(scene([{ id: 'r', type: 'solid', color: '#ff0000' }]));
  assert.equal(p.width, 64);
  assert.ok(near(pixel(p, 1, 1), [255, 0, 0, 255]));
  assert.ok(near(pixel(p, 62, 62), [255, 0, 0, 255]));
});

test('shape rect draws centered on its position', async () => {
  const p = await frame(scene([{ id: 's', type: 'shape', shape: { kind: 'rect', size: [10, 10] }, fill: '#00ff00', transform: { position: [16, 16] } }]));
  assert.ok(near(pixel(p, 16, 16), [0, 255, 0, 255]));
  assert.ok(near(pixel(p, 40, 40), [0, 0, 0, 255]));
});

test('text renders pixels', async () => {
  const p = await frame(scene([{ id: 't', type: 'text', text: 'MMMM', fontSize: 30, color: '#ffffff' }]));
  let lit = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (pixel(p, x, y)[0] > 128) lit++;
  assert.ok(lit > 50, `lit=${lit}`);
});

test('opacity 50 over black halves the color', async () => {
  const p = await frame(scene([{ id: 'r', type: 'solid', color: '#ffffff', transform: { opacity: 50 } }]));
  assert.ok(near(pixel(p, 5, 5), [128, 128, 128, 255]));
});

test('keyframed position animates', async () => {
  const s = scene([{ id: 's', type: 'shape', shape: { kind: 'rect', size: [8, 8] }, fill: '#ffffff',
    transform: { position: { keyframes: [{ t: 0, v: [8, 32] }, { t: 10, v: [56, 32] }] } } }]);
  const p = await frame(s, 10);
  assert.ok(near(pixel(p, 56, 32), [255, 255, 255, 255]));
  assert.ok(near(pixel(p, 8, 32), [0, 0, 0, 255]));
});

test('parent movement moves the child', async () => {
  const p = await frame(scene([
    { id: 'c', type: 'shape', parent: 'n', shape: { kind: 'rect', size: [6, 6] }, fill: '#ffffff', transform: { position: [10, 0] } },
    { id: 'n', type: 'null', transform: { position: [20, 20] } },
  ]));
  assert.ok(near(pixel(p, 30, 20), [255, 255, 255, 255]));
});

test('layer outside in/out is not drawn; startOffset shifts keyframes', async () => {
  const s = scene([{ id: 'r', type: 'solid', color: '#ffffff', in: 5, out: 10 }]);
  assert.ok(near(pixel(await frame(s, 2), 5, 5), [0, 0, 0, 255]));
  assert.ok(near(pixel(await frame(s, 5), 5, 5), [255, 255, 255, 255]));
  assert.ok(near(pixel(await frame(s, 10), 5, 5), [0, 0, 0, 255]));
  const s2 = scene([{ id: 'r', type: 'solid', color: '#ffffff', startOffset: 10,
    transform: { opacity: { keyframes: [{ t: 0, v: 0 }, { t: 10, v: 100 }] } } }]);
  assert.ok(near(pixel(await frame(s2, 10), 5, 5), [0, 0, 0, 255]));
  assert.ok(near(pixel(await frame(s2, 20), 5, 5), [255, 255, 255, 255]));
});

test('image asset draws, centered by default', async () => {
  const dir = tmp();
  writePng(dir, 'blue.png', 20, 20, [0, 0, 255, 255]);
  const s = scene([{ id: 'i', type: 'image', asset: 'blue' }], { assets: { blue: { type: 'image', src: 'blue.png' } } });
  const p = await frame(s, 0, { baseDir: dir });
  assert.ok(near(pixel(p, 32, 32), [0, 0, 255, 255]));
  assert.ok(near(pixel(p, 24, 24), [0, 0, 255, 255]));
  assert.ok(near(pixel(p, 20, 20), [0, 0, 0, 255]));
});

test('preview scale shrinks output', async () => {
  const p = await frame(scene([{ id: 'r', type: 'solid', color: '#ff0000' }]), 0, { scale: 0.5 });
  assert.equal(p.width, 32);
});

test('missing asset file fails early with id and path', async () => {
  const s = scene([{ id: 'i', type: 'image', asset: 'gone' }], { assets: { gone: { type: 'image', src: 'nothere.png' } } });
  await assert.rejects(openEngine(s, { baseDir: '/tmp' }), /asset "gone".*\/tmp\/nothere\.png/);
});

test('invalid scene rejects with validation errors', async () => {
  await assert.rejects(openEngine({ version: 1 }, {}), (e) => Array.isArray(e.errors) && e.errors.length > 0);
});
