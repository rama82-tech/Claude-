import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { decode, pixel, near } from './helpers/png.js';

after(closeBrowser);
const mk = (layers, motionBlur, extra = {}) => ({
  version: 1, main: 'main',
  compositions: { main: { width: 200, height: 40, fps: 30, duration: 30, background: '#000000', layers, ...(motionBlur ? { motionBlur } : {}) }, ...extra },
});
async function frame(s, f) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
// 10 px box moving 60 px per frame: x = 20 + 60 f (center).
const mover = (extra = {}) => ({
  id: 'm', type: 'shape', shape: { kind: 'rect', size: [10, 40] }, fill: '#ffffff',
  transform: { position: { keyframes: [{ t: 0, v: [20, 20] }, { t: 2, v: [140, 20] }] } }, ...extra,
});
const row = (png) => [...Array(200).keys()].map((x) => pixel(png, x, 20)[0]);

test('motion blur: settings validate and fill defaults', () => {
  const r = validateScene(mk([mover()], {}));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.scene.compositions.main.motionBlur, { samples: 8, shutter: 180 });
  assert.equal(r.scene.compositions.main.layers[0].motionBlur, true);
  assert.match(validateScene(mk([mover()], { samples: 1 })).errors.join(), /motionBlur\.samples/);
});

test('motion blur smears a fast mover along its path; off = sharp', async () => {
  const sharp = row(await frame(mk([mover()]), 1));
  const blurred = row(await frame(mk([mover()], { samples: 16, shutter: 180 }), 1));
  // sharp: box covers 75..85 only
  assert.equal(sharp.filter((v) => v > 0).length, 10);
  // blurred: 180° shutter = half a frame = 30 px of travel, centered on the frame: covers ~60..100, dimmer
  const lit = blurred.map((v, x) => [x, v]).filter(([, v]) => v > 0);
  assert.ok(lit[0][0] <= 63 && lit.at(-1)[0] >= 97, `spans ${lit[0][0]}..${lit.at(-1)[0]}`);
  assert.ok(Math.max(...blurred) < 140 && Math.max(...blurred) > 60, `peak ${Math.max(...blurred)}`);
});

test('motion blur leaves still pixels exact (no 8-bit drift)', async () => {
  const still = { id: 's', type: 'solid', color: '#64a0c8', transform: { rotation: { keyframes: [{ t: 0, v: 0 }, { t: 29, v: 0.0001 }] } } };
  const png = await frame(mk([still], { samples: 8 }), 5);
  assert.deepEqual(pixel(png, 100, 20), [100, 160, 200, 255]);
});

test('a layer can opt out; a layer starting this frame is fully visible', async () => {
  const optOut = row(await frame(mk([mover({ motionBlur: false })], { samples: 16 }), 1));
  assert.equal(optOut.filter((v) => v > 0).length, 10);
  const late = { id: 'l', type: 'solid', color: '#ffffff', in: 5, transform: { position: { keyframes: [{ t: 0, v: [100, 20] }, { t: 29, v: [101, 20] }] } } };
  const png = await frame(mk([late], { samples: 8 }), 5);
  assert.ok(near(pixel(png, 100, 20), [255, 255, 255, 255], 1), `got ${pixel(png, 100, 20)}`);
});

test('motion blur reaches inside a precomp layer (inner motion is sampled once)', async () => {
  const s = mk([{ id: 'p', type: 'precomp', composition: 'inner' }], { samples: 16 },
    { inner: { width: 200, height: 40, fps: 30, duration: 30, layers: [mover()] } });
  const r = row(await frame(s, 1));
  assert.ok(r.filter((v) => v > 0).length > 25, `lit ${r.filter((v) => v > 0).length}`);
});

test('text moves smoothly by fractions of a pixel', async () => {
  const L = { id: 't', type: 'text', text: 'Hello', fontSize: 40, color: '#ffffff', transform: { position: { keyframes: [{ t: 0, v: [100, 20] }, { t: 29, v: [101, 20] }] } } };
  const e = await openEngine(mk([L]));
  try {
    const xs = [];
    for (const f of [0, 6, 12, 18, 24, 29]) {
      const p = decode(await e.renderPng(f));
      let s = 0, w = 0;
      for (let y = 0; y < 40; y++) for (let x = 0; x < 200; x++) { const v = pixel(p, x, y)[0]; s += v * x; w += v; }
      xs.push(s / w);
    }
    const steps = xs.slice(1).map((x, i) => x - xs[i]);
    const expect = [6, 6, 6, 6, 5].map((d) => d / 29);
    steps.forEach((d, i) => assert.ok(Math.abs(d - expect[i]) < 0.06, `steps ${steps.map((v) => v.toFixed(3))}`));
  } finally { await e.close(); }
});

test('adaptive: only layers that change during the shutter are sampled', async () => {
  const counter = (id, extra) => ({ id, type: 'shape', shape: { kind: 'rect', size: [10, 10] }, fill: '#ffffff', ...extra });
  const s = mk([
    { id: 'p', type: 'precomp', composition: 'inner' },
    counter('settled', { transform: { position: { keyframes: [{ t: 0, v: [10, 10] }, { t: 3, v: [30, 10] }] } } }),
  ], { samples: 8 }, { inner: { width: 200, height: 40, fps: 30, duration: 30, layers: [
    counter('still', { transform: { position: [100, 20] } }),
    mover(),
  ] } });
  const e = await openEngine(s);
  try {
    const count = () => e.page.evaluate(() => window.strata.stats());
    await e.page.evaluate(() => window.strata.stats(true));
    await e.renderPng(1);
    // frame 1: 'settled' and the inner mover change -> 8 each; the precomp layer itself and 'still' are drawn once
    assert.deepEqual(await count(), { settled: 8, m: 8, still: 1, p: 1 });
    await e.page.evaluate(() => window.strata.stats(true));
    await e.renderPng(20);
    // frame 20: everything has finished moving -> one draw each
    assert.deepEqual(await count(), { settled: 1, m: 1, still: 1, p: 1 });
  } finally { await e.close(); }
});

test('video frames are never blended by motion blur (footage carries its own blur)', async () => {
  const { tmp } = await import('./helpers/png.js');
  const { execFileSync } = await import('node:child_process');
  const { join } = await import('node:path');
  const dir = tmp();
  // Frame n is a flat grey of 40 + 60n: any blend between two frames shows up as an in-between grey.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=s=64x32:r=30:d=1', '-vf', "format=yuv444p,geq=lum='40+60*N':cb=128:cr=128", '-frames:v', '4', '-c:v', 'libx264', '-qp', '0', join(dir, 'steps.mp4')]);
  const s = {
    version: 1, main: 'main', assets: { v: { type: 'video', src: 'steps.mp4' } },
    compositions: { main: { width: 64, height: 32, fps: 30, duration: 4, motionBlur: { samples: 8, shutter: 360 }, layers: [{ id: 'v', type: 'video', asset: 'v' }] } },
  };
  const e = await openEngine(s, { baseDir: dir });
  try {
    for (const f of [1, 2]) {
      const g = pixel(decode(await e.renderPng(f)), 32, 16)[0];
      const want = ((40 + 60 * f) - 16) * 255 / 219; // video range to full range
      assert.ok(Math.abs(g - want) <= 2, `frame ${f}: grey ${g}, expected ${want.toFixed(0)}`);
    }
  } finally { await e.close(); }
});
