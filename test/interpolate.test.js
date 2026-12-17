import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valueAt, cubicBezier, parseColor, formatColor, isAnimated } from '../src/interpolate.js';

const kf = (...k) => ({ keyframes: k });

test('constant passes through', () => {
  assert.equal(valueAt(5, 10), 5);
  assert.deepEqual(valueAt([1, 2], 3), [1, 2]);
  assert.equal(valueAt('#ff0000', 3), '#ff0000');
  assert.equal(isAnimated(5), false);
  assert.equal(isAnimated(kf({ t: 0, v: 1 })), true);
});

test('linear midpoint', () => {
  assert.equal(valueAt(kf({ t: 0, v: 0 }, { t: 10, v: 100 }), 5), 50);
});

test('clamps before first and after last keyframe', () => {
  const a = kf({ t: 10, v: 3 }, { t: 20, v: 7 });
  assert.equal(valueAt(a, 0), 3);
  assert.equal(valueAt(a, 99), 7);
});

test('hold keeps the start value until the next key', () => {
  const a = kf({ t: 0, v: 0, ease: 'hold' }, { t: 10, v: 100 });
  assert.equal(valueAt(a, 9.9), 0);
  assert.equal(valueAt(a, 10), 100);
});

test('easeInOut is symmetric at 0.5', () => {
  assert.ok(Math.abs(cubicBezier(0.42, 0, 0.58, 1)(0.5) - 0.5) < 1e-6);
  const a = kf({ t: 0, v: 0, ease: 'easeInOut' }, { t: 10, v: 100 });
  assert.ok(Math.abs(valueAt(a, 5) - 50) < 1e-4);
  assert.ok(valueAt(a, 2) < 20);
});

test('easeOut is fast at the start', () => {
  const a = kf({ t: 0, v: 0, ease: 'easeOut' }, { t: 10, v: 100 });
  assert.ok(valueAt(a, 2) > 20);
});

test('custom bezier array', () => {
  const a = kf({ t: 0, v: 0, ease: [0, 0, 1, 1] }, { t: 10, v: 100 });
  assert.ok(Math.abs(valueAt(a, 3) - 30) < 1e-4);
});

test('arrays interpolate per component', () => {
  assert.deepEqual(valueAt(kf({ t: 0, v: [0, 100] }, { t: 4, v: [40, 0] }), 1), [10, 75]);
});

test('hex colors interpolate', () => {
  assert.deepEqual(parseColor('#ff000080'), [255, 0, 0, 128 / 255]);
  assert.deepEqual(parseColor('#f00'), [255, 0, 0, 1]);
  assert.equal(formatColor([255, 0, 0, 1]), 'rgba(255,0,0,1)');
  assert.equal(valueAt(kf({ t: 0, v: '#000000' }, { t: 2, v: '#ffffff' }), 1), '#808080');
});

test('non-interpolable values hold', () => {
  assert.equal(valueAt(kf({ t: 0, v: 'hello' }, { t: 2, v: 'world' }), 1), 'hello');
  assert.equal(valueAt(kf({ t: 0, v: 'hello' }, { t: 2, v: 'world' }), 2), 'world');
});
