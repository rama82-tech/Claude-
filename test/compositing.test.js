import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { decode, pixel, near, scene } from './helpers/png.js';

after(closeBrowser);
async function frame(s, f = 0) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
const white = (extra = {}) => ({ id: 'w', type: 'solid', color: '#ffffff', ...extra });
const box = (extra = {}) => ({ id: 'b', type: 'shape', shape: { kind: 'rect', size: [20, 20] }, fill: '#ffffff', ...extra });

test('blur spreads color past the shape edge', async () => {
  const sharp = await frame(scene([box()]));
  const blurred = await frame(scene([box({ effects: [{ type: 'blur', radius: 6 }] })]));
  assert.ok(near(pixel(sharp, 32, 19), [0, 0, 0, 255]));
  assert.ok(pixel(blurred, 32, 19)[0] > 30, `got ${pixel(blurred, 32, 19)}`);
});

test('multiply: 50% gray over white = gray; add brightens', async () => {
  const mul = await frame(scene([{ id: 'g', type: 'solid', color: '#808080', blendMode: 'multiply' }, white()]));
  assert.ok(near(pixel(mul, 5, 5), [128, 128, 128, 255]));
  const add = await frame(scene([{ id: 'g', type: 'solid', color: '#404040', blendMode: 'add' }, { id: 'g2', type: 'solid', color: '#404040' }]));
  assert.ok(near(pixel(add, 5, 5), [128, 128, 128, 255]));
});

test('rect mask crops; subtract punches a hole', async () => {
  const cropped = await frame(scene([white({ masks: [{ path: { kind: 'rect', size: [20, 20], position: [32, 32] } }] })]));
  assert.ok(near(pixel(cropped, 32, 32), [255, 255, 255, 255]));
  assert.ok(near(pixel(cropped, 5, 5), [0, 0, 0, 255]));
  const holed = await frame(scene([white({ masks: [{ path: { kind: 'rect', size: [20, 20], position: [32, 32] }, mode: 'subtract' }] })]));
  assert.ok(near(pixel(holed, 32, 32), [0, 0, 0, 255]));
  assert.ok(near(pixel(holed, 5, 5), [255, 255, 255, 255]));
});

test('svg path mask and inverted mask', async () => {
  const p = await frame(scene([white({ masks: [{ path: 'M0,0H32V64H0Z', inverted: true }] })]));
  assert.ok(near(pixel(p, 10, 10), [0, 0, 0, 255]));
  assert.ok(near(pixel(p, 50, 10), [255, 255, 255, 255]));
});

test('alpha matte limits the layer and hides the matte source', async () => {
  const p = await frame(scene([
    { id: 'm', type: 'shape', shape: { kind: 'rect', size: [20, 20] }, fill: '#00ff00' },
    { id: 'red', type: 'solid', color: '#ff0000', matte: { layer: 'm', mode: 'alpha' } },
  ]));
  assert.ok(near(pixel(p, 32, 32), [255, 0, 0, 255]), `${pixel(p, 32, 32)}`);
  assert.ok(near(pixel(p, 5, 5), [0, 0, 0, 255]));
});

test('alphaInverted matte', async () => {
  const p = await frame(scene([
    { id: 'm', type: 'shape', shape: { kind: 'rect', size: [20, 20] }, fill: '#00ff00' },
    { id: 'red', type: 'solid', color: '#ff0000', matte: { layer: 'm', mode: 'alphaInverted' } },
  ]));
  assert.ok(near(pixel(p, 32, 32), [0, 0, 0, 255]));
  assert.ok(near(pixel(p, 5, 5), [255, 0, 0, 255]));
});

test('luma matte: black hides, white shows', async () => {
  const p = await frame(scene([
    { id: 'm', type: 'shape', shape: { kind: 'rect', size: [64, 32] }, fill: '#ffffff', transform: { position: [32, 16] } },
    { id: 'red', type: 'solid', color: '#ff0000', matte: { layer: 'm', mode: 'luma' } },
  ]));
  assert.ok(near(pixel(p, 32, 8), [255, 0, 0, 255]), `${pixel(p, 32, 8)}`);
  assert.ok(near(pixel(p, 32, 50), [0, 0, 0, 255]));
});

test('drop shadow appears at offset', async () => {
  const p = await frame(scene([box({ effects: [{ type: 'dropShadow', offset: [20, 0], blur: 0, color: '#ff0000' }] })]));
  assert.ok(near(pixel(p, 52, 32), [255, 0, 0, 255]), `${pixel(p, 52, 32)}`);
  assert.ok(near(pixel(p, 32, 32), [255, 255, 255, 255]));
});

test('fill and adjust effects', async () => {
  const f = await frame(scene([box({ effects: [{ type: 'fill', color: '#0000ff' }] })]));
  assert.ok(near(pixel(f, 32, 32), [0, 0, 255, 255]));
  assert.ok(near(pixel(f, 5, 5), [0, 0, 0, 255]));
  const a = await frame(scene([white({ effects: [{ type: 'adjust', brightness: 50 }] })]));
  assert.ok(near(pixel(a, 5, 5), [128, 128, 128, 255]), `${pixel(a, 5, 5)}`);
});

test('glow brightens around the shape', async () => {
  const p = await frame(scene([box({ fill: '#ff0000', effects: [{ type: 'glow', radius: 8, color: '#ff0000', intensity: 2 }] })]));
  assert.ok(pixel(p, 32, 18)[0] > 40, `${pixel(p, 32, 18)}`);
});

test('glow followed by a matte keeps the layer fully opaque', async () => {
  const p = await frame(scene([
    { id: 'red', type: 'solid', color: '#ff0000', effects: [{ type: 'glow', radius: 4, intensity: 0.15 }], matte: { layer: 'm', mode: 'alpha' } },
    { id: 'm', type: 'shape', shape: { kind: 'rect', size: [40, 40] }, fill: '#ffffff' },
  ]));
  assert.ok(near(pixel(p, 32, 32), [255, 0, 0, 255]), `${pixel(p, 32, 32)}`);
});
