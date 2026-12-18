import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { exportLottie } from '../src/lottie.js';
import { decode, pixel, near, scene } from './helpers/png.js';

after(closeBrowser);
async function frame(s, f = 0) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
const bw = (extra = {}) => ({ gradient: 'linear', stops: [{ at: 0, color: '#000000' }, { at: 100, color: '#ffffff' }], ...extra });
const rect = (fill, extra = {}) => ({ id: 'r', type: 'shape', shape: { kind: 'rect', size: [64, 64] }, fill, transform: { position: [32, 32] }, ...extra });

test('a linear gradient runs across the shape by default, left to right', async () => {
  const p = await frame(scene([rect(bw())]));
  assert.ok(pixel(p, 1, 32)[0] < 12, `left ${pixel(p, 1, 32)}`);
  assert.ok(pixel(p, 62, 32)[0] > 243, `right ${pixel(p, 62, 32)}`);
  assert.ok(near(pixel(p, 32, 32), [128, 128, 128, 255], 8), `middle ${pixel(p, 32, 32)}`);
  assert.ok(near(pixel(p, 32, 2), pixel(p, 32, 60), 2), 'the same down a column');
});

test('start and end points are in layer space; stops can sit anywhere along the line', async () => {
  // top to bottom (the rect is centred on its layer origin), red until a quarter of the way, then to blue
  const g = { gradient: 'linear', start: [0, -32], end: [0, 32], stops: [{ at: 0, color: '#ff0000' }, { at: 25, color: '#ff0000' }, { at: 100, color: '#0000ff' }] };
  const p = await frame(scene([rect(g)]));
  assert.ok(near(pixel(p, 32, 8), [255, 0, 0, 255], 8), `${pixel(p, 32, 8)}`);
  assert.ok(near(pixel(p, 32, 63), [0, 0, 255, 255], 12), `${pixel(p, 32, 63)}`);
  assert.ok(near(pixel(p, 2, 40), pixel(p, 60, 40), 2), 'the same along a row');
});

test('a radial gradient is centred on the shape by default and reaches its edge', async () => {
  const g = { gradient: 'radial', stops: [{ at: 0, color: '#ffffff' }, { at: 100, color: '#000000' }] };
  const p = await frame(scene([rect(g)]));
  assert.ok(pixel(p, 32, 32)[0] > 240, `centre ${pixel(p, 32, 32)}`);
  assert.ok(pixel(p, 1, 32)[0] < 14, `edge ${pixel(p, 1, 32)}`);
  assert.ok(Math.abs(pixel(p, 16, 32)[0] - pixel(p, 32, 16)[0]) < 3, 'round');
});

test('gradient stops, points and radius animate', async () => {
  const g = { gradient: 'linear', stops: [{ at: 0, color: { keyframes: [{ t: 0, v: '#000000' }, { t: 10, v: '#ff0000' }] } }, { at: 100, color: '#ff0000' }] };
  const s = scene([rect(g)]);
  assert.ok(pixel(await frame(s, 0), 1, 32)[0] < 12);
  assert.ok(pixel(await frame(s, 10), 1, 32)[0] > 243);
  const r = { gradient: 'radial', radius: { keyframes: [{ t: 0, v: 4 }, { t: 10, v: 64 }] }, stops: [{ at: 0, color: '#ffffff' }, { at: 100, color: '#000000' }] };
  const sr = scene([rect(r)]);
  assert.ok(pixel(await frame(sr, 0), 40, 32)[0] < 10);
  assert.ok(pixel(await frame(sr, 10), 40, 32)[0] > 200);
});

test('gradients paint strokes, solids and text', async () => {
  const red2blue = { gradient: 'linear', stops: [{ at: 0, color: '#ff0000' }, { at: 100, color: '#0000ff' }] };
  const stroked = await frame(scene([{ id: 's', type: 'shape', shape: { kind: 'rect', size: [56, 56] }, stroke: { color: red2blue, width: 6 }, transform: { position: [32, 32] } }]));
  const l = pixel(stroked, 4, 32), r = pixel(stroked, 60, 32);
  assert.ok(l[0] > 200 && l[2] < 60 && r[2] > 200 && r[0] < 60, `${l} ${r}`);

  const solid = await frame(scene([{ id: 's', type: 'solid', color: red2blue }]));
  assert.ok(pixel(solid, 1, 10)[0] > 240 && pixel(solid, 62, 10)[2] > 240);

  for (const animators of [undefined, [{ range: { start: 0, end: 100 }, position: [0, 0] }]]) {
    const txt = await frame(scene([{ id: 't', type: 'text', text: 'IIIIIIIIII', fontFamily: 'sans-serif', fontWeight: 900, fontSize: 40, color: red2blue,
      align: 'center', tracking: 2, transform: { position: [32, 32], scale: [100, 160] }, ...(animators ? { animators } : {}) }]));
    const cols = (x0, x1) => { let best = [0, 0, 0]; for (let x = x0; x < x1; x++) { const q = pixel(txt, x, 32); if (q[0] + q[2] > best[0] + best[2]) best = q; } return best; };
    const a = cols(0, 20), b = cols(44, 64);
    assert.ok(a[0] > a[2] + 60, `left of the text is red (animators: ${!!animators}): ${a}`);
    assert.ok(b[2] > b[0] + 60, `right of the text is blue (animators: ${!!animators}): ${b}`);
  }
});

test('gradient fields are checked', () => {
  const v = (fill) => validateScene(scene([rect(fill)]));
  assert.ok(v(bw()).ok);
  const one = v({ gradient: 'linear', stops: [{ at: 0, color: '#000' }] });
  assert.ok(!one.ok && one.errors.some((e) => /stops/.test(e)), one.errors.join('\n'));
  const mixed = v({ gradient: 'radial', start: [0, 0], stops: bw().stops });
  assert.ok(!mixed.ok && mixed.errors.some((e) => /fill\.start: .*linear/.test(e)), mixed.errors.join('\n'));
  const at = v({ gradient: 'linear', stops: [{ at: 0, color: '#000' }, { at: 140, color: '#fff' }] });
  assert.ok(!at.ok && at.errors.some((e) => /stops\[1\]\.at: .*0 to 100/.test(e)), at.errors.join('\n'));
  const kind = v({ gradient: 'conic', stops: bw().stops });
  assert.ok(!kind.ok && kind.errors.some((e) => /fill\.gradient/.test(e)), kind.errors.join('\n'));
});

test('lottie export writes gradient fills and strokes', () => {
  const { lottie, warnings } = exportLottie(scene([
    rect(bw({ start: [-32, 0], end: [32, 0] })),
    { id: 's', type: 'shape', shape: { kind: 'ellipse', size: [40, 40] }, stroke: { color: { gradient: 'radial', stops: [{ at: 0, color: '#ff0000' }, { at: 100, color: '#0000ff80' }] }, width: 4 } },
  ]));
  const items = JSON.stringify(lottie);
  const gf = lottie.layers.flatMap((l) => l.shapes ?? []).flatMap((g) => g.it ?? []).find((i) => i.ty === 'gf');
  const gs = lottie.layers.flatMap((l) => l.shapes ?? []).flatMap((g) => g.it ?? []).find((i) => i.ty === 'gs');
  assert.ok(gf && gs, items.slice(0, 400));
  assert.equal(gf.t, 1);
  assert.deepEqual(gf.s.k, [-32, 0]);
  assert.equal(gf.g.p, 2);
  assert.deepEqual(gf.g.k.k, [0, 0, 0, 0, 1, 1, 1, 1]);
  assert.equal(gs.t, 2);
  assert.deepEqual(gs.g.k.k.slice(8), [0, 1, 1, 0.502], 'alpha stops follow the colour stops');
  assert.deepEqual(warnings.filter((w) => !/background/.test(w)), []);
  const text = exportLottie(scene([{ id: 't', type: 'text', text: 'Hi', color: bw() }]));
  assert.ok(text.warnings.some((w) => /first stop/.test(w)), text.warnings.join('\n'));
  assert.deepEqual(text.lottie.layers[0].t.d.k[0].s.fc, [0, 0, 0]);
});
