import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { pointAlong } from '../src/pathops.js';
import { decode, pixel, scene } from './helpers/png.js';

after(closeBrowser);
async function frames(s, fs) {
  const e = await openEngine(s);
  try { const out = []; for (const f of fs) out.push(decode(await e.renderPng(f))); return out; } finally { await e.close(); }
}
const lit = (p, x, y) => pixel(p, x, y)[0] > 200;
const dark = (p, x, y) => pixel(p, x, y)[0] < 50;
const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol;

test('a point and its direction a given percent along a path, by length', () => {
  const a = pointAlong('M0,0 H100', 50);
  assert.ok(near(a.point[0], 50) && near(a.point[1], 0) && near(a.angle, 0));
  const l = 'M0,0 H30 V10'; // 40 long: 75% is 30 along, at the corner; 90% is down the second leg
  assert.deepEqual(pointAlong(l, 90).point.map((n) => Math.round(n * 1000) / 1000), [30, 6]);
  assert.ok(near(pointAlong(l, 90).angle, 90));
  assert.deepEqual(pointAlong(l, 0).point, [0, 0]);
  assert.deepEqual(pointAlong(l, 140).point, [30, 10], 'clamped to the end');
});

const dot = (extra) => ({ id: 'd', type: 'shape', shape: { kind: 'rect', size: [6, 6] }, fill: '#ffffff', ...extra });
const progress = { keyframes: [{ t: 0, v: 0 }, { t: 10, v: 100 }] };

test('a layer follows a path as its progress runs', async () => {
  const [a, b, c] = await frames(scene([dot({ transform: { motionPath: { d: 'M8,32 H56', progress } } })]), [0, 5, 10]);
  assert.ok(lit(a, 8, 32) && lit(b, 32, 32) && dark(b, 8, 32) && lit(c, 56, 32));
});

test('orient turns the layer along the path; a parent carries the path', async () => {
  const bar = { id: 'b', type: 'shape', shape: { kind: 'rect', size: [20, 4] }, fill: '#ffffff', transform: { motionPath: { d: 'M0,-24 V24', progress: 50, orient: true } } };
  const [p] = await frames(scene([{ ...bar, parent: 'n' }, { id: 'n', type: 'null', transform: { position: [32, 32] } }]), [0]);
  assert.ok(lit(p, 32, 24) && lit(p, 32, 40) && dark(p, 22, 32) && dark(p, 42, 32), 'the bar stands upright at the middle of a downward path');
});

test('expressions see the position on the path', async () => {
  const [p] = await frames(scene([
    dot({ id: 'follower', transform: { position: { expr: "layer('lead').position + [0, 16]" } } }),
    dot({ id: 'lead', transform: { motionPath: { d: 'M10,20 H50', progress: 100 } } }),
  ]), [0]);
  assert.ok(lit(p, 50, 20) && lit(p, 50, 36));
});

test('a motion path takes the place of position; validation says so', () => {
  const errs = validateScene(scene([dot({ transform: { position: [1, 1], motionPath: { d: 'M0,0 H10', progress: 0 } } })])).errors.join();
  assert.match(errs, /motionPath.*position|position.*motionPath/);
  assert.match(validateScene(scene([dot({ transform: { motionPath: { d: 'nonsense', progress: 0 } } })])).errors.join(), /path data/);
});

const square = (t, extra = {}) => ({ id: 'sq', type: 'solid', color: '#ffffff', size: [40, 40], transform: { position: [32, 32], ...t }, ...extra });
const rows = (p, x) => { let n = 0; for (let y = 0; y < 64; y++) if (lit(p, x, y)) n++; return n; };
const cols = (p, y) => { let n = 0; for (let x = 0; x < 64; x++) if (lit(p, x, y)) n++; return n; };

test('tilt: rotationX leans the top away, in perspective', async () => {
  const [flat, tilt] = await frames(scene([square({ rotationX: 0 })]), [0]).then(async (a) => [a[0], (await frames(scene([square({ rotationX: 60, perspective: 60 })]), [0]))[0]]);
  assert.equal(rows(flat, 32), 40);
  assert.ok(rows(tilt, 32) < 30 && rows(tilt, 32) > 12, `height ${rows(tilt, 32)}`);
  const topW = cols(tilt, 32 - rows(tilt, 32) / 2 + 2), botW = cols(tilt, 32 + rows(tilt, 32) / 2 - 2);
  assert.ok(topW < botW - 4, `the far (top) edge is narrower: ${topW} vs ${botW}`);
});

test('tilt about a bottom anchor, edge on at 90; rotationY 180 mirrors', async () => {
  const hinge = square({ anchor: [20, 40], position: [32, 52], rotationX: { keyframes: [{ t: 0, v: 90 }, { t: 10, v: 0 }] } });
  const [edge, up] = await frames(scene([hinge]), [0, 10]);
  assert.ok(rows(edge, 32) <= 1, 'edge on');
  assert.equal(rows(up, 32), 40);
  const half = { id: 'h', type: 'shape', shape: { kind: 'rect', size: [20, 40] }, fill: '#ffffff', transform: { position: [22, 32], anchor: [10, 0] } };
  const [plain] = await frames(scene([half]), [0]);
  const [turned] = await frames(scene([{ ...half, transform: { ...half.transform, rotationY: 180 } }]), [0]);
  assert.ok(lit(plain, 16, 32) && dark(plain, 40, 32));
  assert.ok(dark(turned, 16, 32) && lit(turned, 40, 32), 'turned about its anchor at x 32');
});

test('no tilt draws exactly as before', async () => {
  const s = scene([square({ rotation: 20 })]);
  const [a] = await frames(s, [0]);
  const [b] = await frames(scene([square({ rotation: 20, rotationX: 0, rotationY: 0 })]), [0]);
  assert.deepEqual([...a.data], [...b.data]);
});
