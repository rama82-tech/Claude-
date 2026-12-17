import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { deformPoint, puppetMesh } from '../src/puppet.js';
import { validateScene } from '../src/validate.js';
import { openEngine, closeBrowser } from '../src/engine.js';
import { decode, pixel } from './helpers/png.js';

after(closeBrowser);
const close = (a, b, tol = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < tol);

test('deform: pins at rest change nothing; one pin translates', () => {
  const still = [{ from: [0, 0], to: [0, 0] }, { from: [100, 0], to: [100, 0] }, { from: [50, 80], to: [50, 80] }];
  for (const p of [[10, 10], [70, 33], [-20, 5]]) assert.ok(close(deformPoint(...p, still), p));
  assert.deepEqual(deformPoint(5, 6, [{ from: [0, 0], to: [10, -4] }]), [15, 2]);
});

test('deform: moving every pin by one rotation rotates everything (rigid)', () => {
  const rot = ([x, y]) => [-y, x]; // 90° about the origin
  const pins = [[0, 0], [100, 0], [0, 50], [80, 60]].map((p) => ({ from: p, to: rot(p) }));
  for (const p of [[30, 20], [90, 45], [10, 70]]) assert.ok(close(deformPoint(...p, pins), rot(p), 1e-6), `${p} -> ${deformPoint(...p, pins)}`);
});

test('deform: a pin point lands exactly on its target; far points follow their nearest pins', () => {
  const pins = [{ from: [0, 0], to: [0, 0] }, { from: [100, 0], to: [100, 40] }];
  assert.deepEqual(deformPoint(100, 0, pins), [100, 40]);
  const nearFixed = deformPoint(5, 0, pins), nearMoved = deformPoint(95, 0, pins);
  assert.ok(Math.abs(nearFixed[1]) < 4 && nearMoved[1] > 36, `${nearFixed} ${nearMoved}`);
});

test('mesh covers the box and keeps triangle count', () => {
  const m = puppetMesh([0, 0, 100, 50], [{ from: [0, 0], to: [0, 0] }], { cell: 25 });
  assert.equal(m.rest.length / 2, 5 * 3);
  assert.equal(m.indices.length, 4 * 2 * 6);
  assert.deepEqual(m.bounds, [0, 0, 100, 50]);
});

test('puppet validates and fills defaults', () => {
  const r = validateScene({ version: 1, main: 'm', compositions: { m: { width: 10, height: 10, fps: 30, duration: 10, layers: [
    { id: 'a', type: 'solid', color: '#fff', puppet: { pins: [{ id: 'p', at: [1, 2] }] } },
  ] } } });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.scene.compositions.m.layers[0].puppet, { pins: [{ id: 'p', at: [1, 2], position: [1, 2] }], mesh: 16, rigidity: 1 });
  const bad = validateScene({ version: 1, main: 'm', compositions: { m: { width: 10, height: 10, fps: 30, duration: 10, layers: [
    { id: 'n', type: 'null', puppet: { pins: [{ id: 'p', at: [0, 0] }, { id: 'p', at: [1, 1] }] } },
  ] } } });
  assert.match(bad.errors.join('\n'), /null layer has no picture/);
  assert.match(bad.errors.join('\n'), /duplicate pin id "p"/);
});

// A white 120×20 bar on black; the bar's layer space is its own pixels (0..120, 0..20).
const bar = (puppet) => ({
  version: 1, main: 'm', compositions: { m: { width: 200, height: 120, fps: 30, duration: 10, background: '#000000', layers: [
    { id: 'bar', type: 'solid', color: '#ffffff', size: [120, 20], transform: { position: [100, 40] }, ...(puppet ? { puppet } : {}) },
  ] } },
});
async function frame(s, f = 0) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
const litY = (png, x) => { const ys = []; for (let y = 0; y < png.height; y++) if (pixel(png, x, y)[0] > 128) ys.push(y); return ys.length ? [ys[0], ys.at(-1)] : null; };

test('render: pins at rest match the unbent layer', async () => {
  const plain = await frame(bar());
  const pinned = await frame(bar({ pins: [{ at: [0, 10] }, { at: [120, 10] }] }));
  for (const x of [45, 100, 155]) assert.deepEqual(litY(pinned, x), litY(plain, x), `column ${x}`);
});

test('render: one end pinned, the other pulled down: the bar bends', async () => {
  const png = await frame(bar({ pins: [{ at: [0, 10] }, { at: [30, 10] }, { at: [120, 10], position: { keyframes: [{ t: 0, v: [120, 10] }, { t: 5, v: [110, 60] }] } }] }), 5);
  const left = litY(png, 45), mid = litY(png, 110), right = litY(png, 145);
  assert.ok(left && Math.abs(left[0] - 30) <= 2, `left end stays: ${left}`);
  assert.ok(mid && mid[0] > 33, `middle sags: ${mid}`);
  assert.ok(right && right[0] > mid[0] + 5, `right end lowest: ${right} vs ${mid}`);
  // thickness stays about 20 px (rigid, not stretched)
  assert.ok(right[1] - right[0] < 30, `thickness ${right[1] - right[0]}`);
});
