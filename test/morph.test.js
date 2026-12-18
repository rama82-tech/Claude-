import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { svgToShapes, normalizeKeys, lerpShapes, shapesBox } from '../src/pathops.js';
import { decode, pixel, scene } from './helpers/png.js';

after(closeBrowser);
async function frame(s, f = 0) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
const lit = (p, x, y) => pixel(p, x, y)[0] > 200;
const dark = (p, x, y) => pixel(p, x, y)[0] < 50;
const box = (s) => shapesBox(s).map((n) => Math.round(n * 100) / 100);

test('paths with the same points move each point straight to its partner', () => {
  const [a, b] = normalizeKeys([svgToShapes('M0,0 L10,0 L10,10 Z'), svgToShapes('M0,20 L30,0 L10,10 Z')]);
  assert.deepEqual(lerpShapes(a, b, 0.5)[0].v, [[0, 10], [20, 0], [10, 10]]);
});

test('paths with different numbers of points are matched without changing either end', () => {
  const sq = svgToShapes('M-10,-10 H10 V10 H-10 Z'), tri = svgToShapes('M0,-20 L20,15 L-20,15 Z');
  const [a, b] = normalizeKeys([sq, tri]);
  assert.equal(a[0].v.length, b[0].v.length);
  assert.deepEqual(box(a), box(sq));
  assert.deepEqual(box(b), box(tri));
  // a ring (two subpaths) into a disc (one): the extra subpath shrinks to a point
  const ring = svgToShapes('M-20,0 A20,20 0 1 0 20,0 A20,20 0 1 0 -20,0 Z M-8,0 A8,8 0 1 1 8,0 A8,8 0 1 1 -8,0 Z');
  const disc = svgToShapes('M-20,0 A20,20 0 1 0 20,0 A20,20 0 1 0 -20,0 Z');
  const [r, d] = normalizeKeys([ring, disc]);
  assert.equal(r.length, d.length);
  assert.deepEqual(box([d[1]]).slice(2), [0, 0], 'the missing subpath is a point');
});

test('a keyframed path morphs between keys instead of jumping', async () => {
  const shape = (d) => ({ id: 's', type: 'shape', fill: '#ffffff', transform: { position: [32, 32] },
    shape: { kind: 'path', d: { keyframes: [{ t: 0, v: 'M-4,-4 H4 V4 H-4 Z' }, { t: 10, v: d }] } } });
  const grow = scene([shape('M-28,-28 H28 V28 H-28 Z')]);
  const mid = await frame(grow, 5);
  assert.ok(lit(mid, 32 + 14, 32) && dark(mid, 32 + 20, 32), 'halfway: about 16 px out');
  // a square into a triangle (4 points into 3)
  const tri = scene([shape('M0,-28 L28,24 L-28,24 Z')]);
  const end = await frame(tri, 10), half = await frame(tri, 5);
  assert.ok(lit(end, 32, 10) && dark(end, 8, 10), 'ends as the triangle');
  assert.ok(lit(half, 32, 32) && dark(half, 32, 6), 'in between');
});

test('a smear: the same letter with its points dragged, keyed three times', async () => {
  // the recipe: squashed off screen, then a long thin whip, then the letter
  const s = scene([{ id: 'I', type: 'shape', fill: '#ffffff', transform: { position: [32, 32] },
    shape: { kind: 'path', d: { keyframes: [
      { t: 0, v: 'M-2,60 H2 V62 H-2 Z', ease: 'easeOut' },
      { t: 3, v: 'M-3,-30 H3 V20 H-3 Z', ease: 'easeOut' },
      { t: 9, v: 'M-5,-12 H5 V12 H-5 Z' }] } } }]);
  assert.ok(lit(await frame(s, 3), 32, -25 + 32), 'whip reaches high');
  const done = await frame(s, 9);
  assert.ok(lit(done, 32, 32 + 10) && dark(done, 32, 32 - 16));
});
