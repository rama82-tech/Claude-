import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { decode, pixel, near } from './helpers/png.js';

after(closeBrowser);
async function frame(s, f = 0) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
// A "plate": green screen with a red block, a yellow block, a dark green shadow and a greenish-grey block.
const plate = (screen = '#00ff00') => ({
  width: 200, height: 40, fps: 30, duration: 10, layers: [
    { id: 'red', type: 'solid', color: '#e02020', size: [20, 40], transform: { position: [30, 20] } },
    { id: 'yellow', type: 'solid', color: '#ffff00', size: [20, 40], transform: { position: [70, 20] } },
    { id: 'shadow', type: 'solid', color: '#00800080', size: [20, 40], transform: { position: [110, 20] } },
    { id: 'spilly', type: 'solid', color: '#80c080', size: [20, 40], transform: { position: [150, 20] } },
    { id: 'screen', type: 'solid', color: screen },
  ],
});
const keyed = (effect, screen) => ({
  version: 1, main: 'm', compositions: {
    m: { width: 200, height: 40, fps: 30, duration: 10, background: '#0000ff', layers: [{ id: 'p', type: 'precomp', composition: 'plate', effects: [effect] }] },
    plate: plate(screen),
  },
});

test('keying effects validate with defaults', () => {
  const r = validateScene(keyed({ type: 'chromaKey' }));
  assert.deepEqual(r.errors, []);
  assert.match(validateScene(keyed({ type: 'lumaKey', remove: 'grey' })).errors.join(), /remove/);
});

test('chroma key removes the screen and keeps other colors', async () => {
  const png = await frame(keyed({ type: 'chromaKey', color: '#00ff00', spill: 0 }));
  assert.ok(near(pixel(png, 190, 20), [0, 0, 255, 255], 2), `screen -> background: ${pixel(png, 190, 20)}`);
  assert.ok(near(pixel(png, 30, 20), [224, 32, 32, 255], 2), `red kept: ${pixel(png, 30, 20)}`);
  assert.ok(near(pixel(png, 70, 20), [255, 255, 0, 255], 2), `yellow kept: ${pixel(png, 70, 20)}`);
});

test('chroma key: tolerance and softness grade the edge; spill removes the green cast', async () => {
  // #80c080 over the screen: screen-ness = (192-128)/255 = 0.25 of pure green.
  const tight = await frame(keyed({ type: 'chromaKey', tolerance: 30, softness: 20, spill: 0 }));
  assert.ok(near(pixel(tight, 150, 20), [128, 192, 128, 255], 2), 'below the soft band: fully kept');
  const loose = await frame(keyed({ type: 'chromaKey', tolerance: 70, softness: 10, spill: 0 }));
  const a = pixel(loose, 150, 20);
  assert.ok(a[2] > 60, `mostly see-through to blue at high tolerance: ${a}`);
  const despill = await frame(keyed({ type: 'chromaKey', tolerance: 30, softness: 20, spill: 100 }));
  const d = pixel(despill, 150, 20);
  assert.ok(d[1] <= d[0] + 2, `green pulled down to the other channels: ${d}`);
});

test('full spill turns a cyan edge (blue light mixed with the screen) blue, not teal', async () => {
  const s = keyed({ type: 'chromaKey', spill: 100 });
  s.compositions.plate.layers.unshift({ id: 'cyan', type: 'solid', color: '#2090b0', size: [20, 40], transform: { position: [190, 20] } });
  const c = pixel(await frame(s), 190, 20);
  assert.ok(c[1] <= (c[0] + c[2]) / 2 + 3, `green at most the average of red and blue: ${c}`);
  const half = pixel(await frame(keyed({ type: 'chromaKey', spill: 50 })), 70, 20);
  assert.ok(near(half, [255, 255, 0, 255], 3), `yellow is left alone at the default spill: ${half}`);
});

test('chroma key works with a blue screen too', async () => {
  const png = await frame(keyed({ type: 'chromaKey', color: '#1030e0' }, '#1030e0'));
  assert.ok(near(pixel(png, 190, 20), [0, 0, 255, 255], 3), `blue screen removed: ${pixel(png, 190, 20)}`);
  assert.ok(near(pixel(png, 70, 20), [255, 255, 0, 255], 3), 'yellow kept');
});

test('luma key removes dark or light parts', async () => {
  const s = (remove) => ({
    version: 1, main: 'm', compositions: {
      m: { width: 100, height: 20, fps: 30, duration: 10, background: '#ff0000', layers: [{ id: 'p', type: 'precomp', composition: 'g', effects: [{ type: 'lumaKey', remove, threshold: 50, softness: 4 }] }] },
      g: { width: 100, height: 20, fps: 30, duration: 10, layers: [
        { id: 'w', type: 'solid', color: '#ffffff', size: [50, 20], transform: { position: [75, 10] } },
        { id: 'k', type: 'solid', color: '#101010' },
      ] },
    },
  });
  const dark = await frame(s('dark'));
  assert.ok(near(pixel(dark, 20, 10), [255, 0, 0, 255], 2) && near(pixel(dark, 80, 10), [255, 255, 255, 255], 2));
  const light = await frame(s('light'));
  assert.ok(near(pixel(light, 20, 10), [16, 16, 16, 255], 2) && near(pixel(light, 80, 10), [255, 0, 0, 255], 2));
});
