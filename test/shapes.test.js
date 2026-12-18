import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { decode, pixel, near, scene } from './helpers/png.js';

after(closeBrowser);
async function frame(s, f = 0) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
const W = [255, 255, 255, 255], B = [0, 0, 0, 255];
const shape = (geom, extra = {}) => ({ id: 's', type: 'shape', shape: geom, fill: '#ffffff', transform: { position: [32, 32] }, ...extra });
const lit = (p, x, y) => pixel(p, x, y)[0] > 200;
const dark = (p, x, y) => pixel(p, x, y)[0] < 50;

test('a star has its first point straight up and dips to the inner radius between points', async () => {
  const p = await frame(scene([shape({ kind: 'star', points: 5, outerRadius: 30, innerRadius: 12 })]));
  assert.ok(lit(p, 32, 32) && lit(p, 32, 5), 'centre and top point');
  const a = (-54 * Math.PI) / 180; // halfway between the top point and the next, past the inner radius
  assert.ok(dark(p, Math.round(32 + 24 * Math.cos(a)), Math.round(32 + 24 * Math.sin(a))), 'notch between points');
});

test('a polygon has corners on its radius and flat sides between them', async () => {
  const p = await frame(scene([shape({ kind: 'polygon', points: 6, outerRadius: 30 })]));
  assert.ok(lit(p, 32, 4) && lit(p, 32 + 23, 32), 'top corner, inside the right side');
  assert.ok(dark(p, 32 + 28, 32), 'outside the flat right side (at 26 px)');
});

test('roundness bows a polygon\'s sides out into curves', async () => {
  const sharp = await frame(scene([shape({ kind: 'polygon', points: 4, outerRadius: 28 })]));
  const round = await frame(scene([shape({ kind: 'polygon', points: 4, outerRadius: 28, roundness: 100 })]));
  // a diamond: the middle of its upper-right side is at (14, -14) from the centre
  assert.ok(dark(sharp, 32 + 17, 32 - 17) && lit(round, 32 + 17, 32 - 17));
});

test('round corners replace a rect\'s sharp corners and leave its sides', async () => {
  const p = await frame(scene([shape({ kind: 'rect', size: [60, 60], roundCorners: 20 })]));
  assert.ok(dark(p, 3, 3) && lit(p, 32, 3) && lit(p, 3, 32) && lit(p, 12, 12));
  const star = await frame(scene([shape({ kind: 'star', points: 5, outerRadius: 30, innerRadius: 12, roundCorners: 8 })]));
  assert.ok(dark(star, 32, 3), 'the star\'s top tip is rounded off');
});

test('a wiggled outline moves with time, stays near the shape, and is still when amount is 0', async () => {
  const geom = (amount) => ({ kind: 'ellipse', size: [40, 40], wiggle: { amount, detail: 8, speed: 3, seed: 2 } });
  const s = scene([shape(geom(6))]);
  const a = await frame(s, 0), b = await frame(s, 15);
  let diff = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i] - b.data[i]) > 100) diff++;
  assert.ok(diff > 20, `${diff} pixels changed`);
  assert.ok(lit(a, 32, 32) && lit(b, 32, 32) && dark(a, 2, 2) && dark(b, 2, 2));
  const still = scene([shape(geom(0))]);
  assert.deepEqual([...(await frame(still, 0)).data], [...(await frame(still, 15)).data]);
});

test('dashes break a stroke into on and off runs; the offset slides them', async () => {
  const line = (stroke) => ({ id: 'l', type: 'shape', shape: { kind: 'path', d: 'M-30,0 H30' }, stroke: { color: '#ffffff', width: 4, ...stroke }, transform: { position: [32, 32] } });
  const p = await frame(scene([line({ dash: [10, 10] })]));
  assert.ok(lit(p, 7, 32) && dark(p, 17, 32) && lit(p, 27, 32), `${pixel(p, 7, 32)} ${pixel(p, 17, 32)} ${pixel(p, 27, 32)}`);
  const q = await frame(scene([line({ dash: [10, 10], dashOffset: 10 })]));
  assert.ok(dark(q, 7, 32) && lit(q, 17, 32));
  const t = await frame(scene([line({ dash: [10, 10], trimEnd: 50 })]));
  assert.ok(lit(t, 27, 32) && dark(t, 47, 32), 'trimmed, then dashed');
});

test('repeat draws copies stepped by the transform, fading from start to end opacity', async () => {
  const dot = { id: 'd', type: 'shape', shape: { kind: 'rect', size: [8, 8] }, fill: '#ffffff', transform: { position: [8, 32] },
    repeat: { copies: 4, transform: { position: [16, 0] }, startOpacity: 100, endOpacity: 25 } };
  const p = await frame(scene([dot]));
  assert.ok(near(pixel(p, 8, 32), W, 3) && dark(p, 16, 32));
  assert.ok(near(pixel(p, 56, 32), [64, 64, 64, 255], 6), `last copy ${pixel(p, 56, 32)}`);
  assert.ok(near(pixel(p, 24, 32), [191, 191, 191, 255], 6), `second copy ${pixel(p, 24, 32)}`);
  // turned about an anchor: 4 copies a quarter turn apart around the layer origin
  const spoke = { id: 'k', type: 'shape', shape: { kind: 'rect', size: [6, 20] }, fill: '#ffffff', transform: { position: [32, 32] },
    repeat: { copies: 4, transform: { anchor: [0, 0], rotation: 90 } } };
  const r = await frame(scene([{ ...spoke, shape: { kind: 'path', d: 'M-3,-28 H3 V-8 H-3 Z' } }]));
  assert.ok(lit(r, 32, 12) && lit(r, 52, 32) && lit(r, 32, 52) && lit(r, 12, 32) && dark(r, 32, 32));
});

test('combine cuts shapes: subtract, intersect, add and exclude', async () => {
  const sq = (mode, extra = {}) => shape({ kind: 'rect', size: [60, 60], combine: [{ mode, kind: 'ellipse', size: [30, 30], ...extra }] });
  const sub = await frame(scene([sq('subtract')]));
  assert.ok(dark(sub, 32, 32) && lit(sub, 8, 32) && lit(sub, 4, 4));
  const int = await frame(scene([sq('intersect')]));
  assert.ok(lit(int, 32, 32) && dark(int, 8, 32));
  const add = await frame(scene([shape({ kind: 'rect', size: [20, 20], combine: [{ mode: 'add', kind: 'rect', size: [20, 20], position: [20, 0] }] })]));
  assert.ok(lit(add, 32, 32) && lit(add, 52, 32) && dark(add, 32, 50));
  const ex = await frame(scene([shape({ kind: 'rect', size: [40, 40], combine: [{ mode: 'exclude', kind: 'rect', size: [40, 40], position: [20, 20] }] })]));
  assert.ok(lit(ex, 20, 20) && dark(ex, 42, 42) && lit(ex, 58, 58));
  // the cutter moves
  const moving = scene([sq('subtract', { position: { keyframes: [{ t: 0, v: [0, 0] }, { t: 10, v: [30, 0] }] } })]);
  assert.ok(dark(await frame(moving, 0), 32, 32) && lit(await frame(moving, 10), 32, 32));
});

test('shape tools validate their fields', () => {
  const bad = (geom, extra = {}) => validateScene(scene([shape(geom, extra)])).errors.join('\n');
  assert.match(bad({ kind: 'star', points: 1, outerRadius: 30 }), /points/);
  assert.match(bad({ kind: 'polygon', points: 5, outerRadius: -3 }), /outerRadius/);
  assert.match(bad({ kind: 'polygon', points: 2 }), /at least 3 corners/);
  assert.match(bad({ kind: 'rect', size: [10, 10], combine: [{ mode: 'cut', kind: 'rect', size: [5, 5] }] }), /mode/);
  assert.match(bad({ kind: 'rect', size: [10, 10] }, { repeat: { copies: 0 } }), /copies/);
  assert.match(bad({ kind: 'rect', size: [10, 10] }, { stroke: { color: '#fff', dash: [] } }), /dash/);
  assert.deepEqual(validateScene(scene([shape({ kind: 'star', points: 5, outerRadius: 30, innerRadius: 10, roundCorners: 4, wiggle: { amount: 3 },
    combine: [{ mode: 'subtract', kind: 'polygon', points: 3, outerRadius: 8 }] }, { repeat: { copies: 3, transform: { rotation: 30 } }, stroke: { color: '#fff', dash: [4, 2] } })])).errors, []);
});
