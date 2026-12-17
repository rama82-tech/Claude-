import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layerMatrix, multiply, apply, IDENTITY } from '../src/transform.js';

const close = (a, b) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-9, `${a} vs ${b}`));

test('anchor maps to position', () => {
  close(apply(layerMatrix({ anchor: [50, 50], position: [100, 100], scale: [100, 100], rotation: 0 }), [50, 50]), [100, 100]);
});
test('rotation 90 is clockwise in screen space', () => {
  close(apply(layerMatrix({ anchor: [0, 0], position: [0, 0], scale: [100, 100], rotation: 90 }), [1, 0]), [0, 1]);
});
test('scale 200 doubles distance from anchor', () => {
  close(apply(layerMatrix({ anchor: [10, 10], position: [0, 0], scale: [200, 50], rotation: 0 }), [20, 20]), [20, 5]);
});
test('parent then child composition', () => {
  const parent = layerMatrix({ anchor: [0, 0], position: [100, 0], scale: [200, 200], rotation: 0 });
  const child = layerMatrix({ anchor: [0, 0], position: [10, 0], scale: [100, 100], rotation: 0 });
  close(apply(multiply(parent, child), [0, 0]), [120, 0]);
  close(apply(multiply(IDENTITY, child), [0, 0]), [10, 0]);
});
