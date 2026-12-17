import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseExpr, checkExpr, compileScene, noise1 } from '../src/expr.js';
import { valueAt } from '../src/interpolate.js';
import { validateScene } from '../src/validate.js';

// A one-comp scene (30 fps) with the given layers, defaults filled and expressions compiled.
function scene(layers, comp = {}) {
  const r = validateScene({ version: 1, main: 'm', compositions: { m: { width: 200, height: 100, fps: 30, duration: 90, layers, ...comp } } });
  assert.deepEqual(r.errors, []);
  return compileScene(r.scene).compositions.m.layers;
}
const nul = (id, transform, extra = {}) => ({ id, type: 'null', transform, ...extra });
const at = (layers, i, key, f) => valueAt(layers[i].transform[key], f);

test('expr: arithmetic, vectors, strings, precedence, ternary, locals', () => {
  const L = scene([
    nul('a', { position: { expr: '[1, 2] * 3 + [10, 20] - 1' } }),
    nul('b', { rotation: { expr: 'let x = 2\nconst y = x * 3; y > 5 ? -y + 1 : 0' } }),
  ]);
  assert.deepEqual(at(L, 0, 'position', 0), [12, 25]);
  assert.equal(at(L, 1, 'rotation', 0), -5);
});

test('expr: syntax and unknown names are rejected with a path', () => {
  const r = validateScene({ version: 1, main: 'm', compositions: { m: { width: 10, height: 10, fps: 30, duration: 10, layers: [
    nul('a', { rotation: { expr: 'sin(' }, opacity: { expr: 'window.alert(1)' } }),
  ] } } });
  assert.match(r.errors[0], /layers\[0\]\.transform\.rotation\.expr: .*end of expression/);
  assert.match(r.errors[1], /layers\[0\]\.transform\.opacity\.expr: unknown name "window"/);
  assert.throws(() => parseExpr('let x = 3'), /must end with a value/);
  assert.throws(() => checkExpr('constructor'), /unknown name/);
});

test('expr: no way out to JavaScript objects', () => {
  const L = scene([nul('a', {
    rotation: { expr: 'comp.constructor' }, opacity: { expr: '"x".constructor' },
    scale: { expr: '[1].__proto__' }, position: { expr: 'Math.toString' }, anchor: { expr: 'random.call' },
  })]);
  assert.throws(() => at(L, 0, 'rotation', 0), /has no "constructor"/);
  assert.throws(() => at(L, 0, 'opacity', 0), /strings have no "constructor"/);
  assert.throws(() => at(L, 0, 'scale', 0), /arrays have no "__proto__"/);
  assert.throws(() => at(L, 0, 'position', 0), /has no "toString"/);
  assert.throws(() => at(L, 0, 'anchor', 0), /has no "call"/);
});

test('expr: time, frame, value with keyframes, linear/ease mapping', () => {
  const L = scene([
    nul('a', { position: { expr: 'value + [time * 30, 0]', keyframes: [{ t: 0, v: [0, 0] }, { t: 30, v: [0, 30] }] } }),
    nul('b', { opacity: { expr: 'linear(frame, 10, 20, 0, 100)' }, rotation: { expr: 'easeOut(time, 0, 1, 0, 90)' } }, { startOffset: 5 }),
  ]);
  assert.deepEqual(at(L, 0, 'position', 15), [15, 15]);
  // layer b's layer time 0 = comp frame 5; frame is the comp frame
  assert.equal(at(L, 1, 'opacity', 0), 0);
  assert.equal(at(L, 1, 'opacity', 10), 50);
  assert.equal(at(L, 1, 'opacity', 30), 100);
  assert.ok(at(L, 1, 'rotation', 10) > 45, 'easeOut is ahead of linear early on');
});

test('expr: wiggle is smooth, seeded, per component and stays near amplitude', () => {
  const L = scene([nul('a', { position: { expr: 'wiggle(3, 20)', value: [100, 50] } }), nul('b', { position: { expr: 'wiggle(3, 20)', value: [100, 50] } })]);
  const xs = [], ys = [];
  for (let f = 0; f < 90; f += 0.5) { const [x, y] = at(L, 0, 'position', f); xs.push(x); ys.push(y); }
  assert.ok(Math.max(...xs) <= 120 && Math.min(...xs) >= 80);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 15, 'it actually moves');
  for (let i = 1; i < xs.length; i++) assert.ok(Math.abs(xs[i] - xs[i - 1]) < 4, 'no jumps between half frames');
  assert.notDeepEqual(xs, ys, 'components wiggle independently');
  assert.deepEqual(at(L, 0, 'position', 33.3), at(L, 0, 'position', 33.3), 'same every render');
  assert.notDeepEqual(at(L, 0, 'position', 33), at(L, 1, 'position', 33), 'layers differ');
});

test('expr: noise1 stays in [-1, 1]', () => {
  for (let x = -5; x < 50; x += 0.037) { const n = noise1(x, 'k'); assert.ok(n >= -1 && n <= 1); }
});

test('expr: loopOut cycle / pingpong / offset / continue and loopIn', () => {
  const keys = [{ t: 0, v: 0 }, { t: 10, v: 100 }];
  const L = scene([
    nul('c', { rotation: { expr: 'loopOut()', keyframes: keys } }),
    nul('p', { rotation: { expr: 'loopOut("pingpong")', keyframes: keys } }),
    nul('o', { rotation: { expr: 'loopOut("offset")', keyframes: keys } }),
    nul('k', { rotation: { expr: 'loopOut("continue")', keyframes: keys } }),
    nul('i', { rotation: { expr: 'loopIn()', keyframes: [{ t: 20, v: 0 }, { t: 30, v: 100 }] } }),
  ]);
  const r = (i, f) => Math.round(at(L, i, 'rotation', f) * 1000) / 1000;
  assert.deepEqual([r(0, 5), r(0, 13), r(0, 25)], [50, 30, 50]);
  assert.deepEqual([r(1, 13), r(1, 25)], [70, 50]);
  assert.deepEqual([r(2, 13), r(2, 25)], [130, 250]);
  assert.equal(r(3, 15), 150);
  assert.deepEqual([r(4, 17), r(4, 25)], [70, 50]);
});

test('expr: other layers, thisLayer, prop paths, comp and index', () => {
  const L = scene([
    nul('lead', { position: { keyframes: [{ t: 0, v: [0, 0] }, { t: 10, v: [100, 0] }] }, rotation: 30 }),
    nul('follow', { position: { expr: 'layer("lead").position + [0, 40]' }, rotation: { expr: 'layer(0).rotation * 2 + index' } }),
    nul('lag', { position: { expr: 'layer("lead").prop("transform.position") * 0.5' }, opacity: { expr: 'comp.width / 4 + thisLayer.index' } }),
  ]);
  assert.deepEqual(at(L, 1, 'position', 5), [50, 40]);
  assert.equal(at(L, 1, 'rotation', 0), 61);
  assert.deepEqual(at(L, 2, 'position', 10), [50, 0]);
  assert.equal(at(L, 2, 'opacity', 0), 52);
});

test('expr: a loop between expressions is reported, not a crash', () => {
  const L = scene([nul('a', { rotation: { expr: 'layer("b").rotation' } }), nul('b', { rotation: { expr: 'layer("a").rotation' } })]);
  assert.throws(() => at(L, 0, 'rotation', 0), /refer to each other in a loop/);
});

test('expr: random is deterministic per frame; text counters; colors', () => {
  const L = scene([
    nul('a', { rotation: { expr: 'random(10, 20)' }, position: { expr: 'random([100, 50])' } }),
    { id: 't', type: 'text', text: { expr: '"$" + fixed(linear(frame, 0, 30, 0, 1250), 0).padStart(5, "0")' }, color: { expr: 'hsl(frame * 12, 100, 50)' } },
  ]);
  const r0 = at(L, 0, 'rotation', 4);
  assert.equal(r0, at(L, 0, 'rotation', 4));
  assert.ok(r0 >= 10 && r0 < 20);
  assert.notEqual(r0, at(L, 0, 'rotation', 5));
  const p = at(L, 0, 'position', 4);
  assert.ok(p[0] >= 0 && p[0] < 100 && p[1] >= 0 && p[1] < 50);
  assert.equal(valueAt(L[1].text, 15), '$00625');
  assert.equal(valueAt(L[1].color, 0), '#ff0000');
  assert.equal(valueAt(L[1].color, 10), '#00ff00');
});

test('expr: a runtime type error names the property', () => {
  const L = scene([nul('a', { rotation: { expr: '[1, 2] / [1, 2, 3]' } })]);
  assert.throws(() => at(L, 0, 'rotation', 0), /layers\[0\]\.transform\.rotation\.expr: cannot use "\/"/);
});

test('expr: a line starting with [ or ( is a new statement', () => {
  const L = scene([nul('a', { scale: { expr: 'let s = 100 + 2 * 3\n[s, s]' }, rotation: { expr: 'let a = 4\n(a + 1) * 2' }, opacity: { expr: '[10, 20, 30]\n[1]' } })]);
  assert.deepEqual(at(L, 0, 'scale', 0), [106, 106]);
  assert.equal(at(L, 0, 'rotation', 0), 10);
  assert.deepEqual(at(L, 0, 'opacity', 0), [1], 'the last statement wins');
});
