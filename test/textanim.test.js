import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { unitsOf, selection, staggerWindow, fillAnimator, unitStyles } from '../src/textanim.js';
import { validateScene } from '../src/validate.js';
import { openEngine, closeBrowser } from '../src/engine.js';
import { decode, pixel } from './helpers/png.js';

after(closeBrowser);
const A = (a) => fillAnimator(structuredClone(a));
const r2 = (x) => Math.round(x * 100) / 100;

test('text units: chars skip spaces, words, lines', () => {
  assert.deepEqual(unitsOf('ab c', 'chars'), { of: [0, 1, -1, 2], count: 3 });
  assert.deepEqual(unitsOf('ab  cd\ne', 'words'), { of: [0, 0, -1, -1, 1, 1, -1, 2], count: 3 });
  assert.deepEqual(unitsOf('ab\ncd', 'lines'), { of: [0, 0, -1, 1, 1], count: 2 });
});

test('stagger: units start delay frames apart and ease over duration', () => {
  const a = A({ stagger: { duration: 10, delay: 5, ease: 'linear' } });
  // direction in: fully applied (1) before the unit starts, 0 once done
  assert.deepEqual([0, 1, 2].map((u) => r2(selection(a, u, 3, 0))), [1, 1, 1]);
  assert.deepEqual([0, 1, 2].map((u) => r2(selection(a, u, 3, 5))), [0.5, 1, 1]);
  assert.deepEqual([0, 1, 2].map((u) => r2(selection(a, u, 3, 15))), [0, 0, 0.5]);
  assert.deepEqual(staggerWindow(a.stagger, 3), [0, 20]);
  const rev = A({ stagger: { duration: 10, delay: 5, ease: 'linear', order: 'reverse', direction: 'out' } });
  assert.deepEqual([0, 1, 2].map((u) => r2(selection(rev, u, 3, 5))), [0, 0, 0.5]);
  const center = A({ stagger: { duration: 1, delay: 10, order: 'center', ease: 'linear' } });
  assert.deepEqual([0, 1, 2, 3, 4].map((u) => selection(center, u, 5, 1)), [1, 1, 0, 1, 1]);
});

test('random order is a seeded permutation', () => {
  const a = A({ stagger: { duration: 1, delay: 1, order: 'random', seed: 7, ease: 'linear' } });
  const starts = [...Array(8).keys()].map((u) => [...Array(10).keys()].find((t) => selection(a, u, 8, t + 1) === 0));
  assert.deepEqual([...starts].sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.notDeepEqual(starts, [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('range selector: square coverage and shapes, offset, amount', () => {
  const sq = A({ range: { start: 0, end: 50 } });
  assert.deepEqual([0, 1, 2, 3].map((u) => selection(sq, u, 4, 0)), [1, 1, 0, 0]);
  const part = A({ range: { start: 0, end: 37.5 } });
  assert.deepEqual([0, 1, 2].map((u) => r2(selection(part, u, 4, 0))), [1, 0.5, 0]);
  const up = A({ range: { start: 0, end: 100, shape: 'rampUp' } });
  assert.deepEqual([0, 1, 2, 3].map((u) => r2(selection(up, u, 4, 0))), [0.13, 0.38, 0.63, 0.88]);
  const tri = A({ range: { start: 0, end: 100, shape: 'triangle' }, amount: 50 });
  assert.deepEqual([0, 1].map((u) => r2(selection(tri, u, 2, 0))), [0.25, 0.25]);
  const sweep = A({ range: { start: 0, end: 25, offset: { keyframes: [{ t: 0, v: 0 }, { t: 10, v: 75 }] } } });
  assert.deepEqual([0, 1, 2, 3].map((u) => selection(sweep, u, 4, 10)), [0, 0, 0, 1]);
});

test('unitStyles combines animators per character', () => {
  const st = unitStyles([
    A({ position: [0, 40], opacity: 0, scale: [50, 50], stagger: { duration: 10, delay: 10, ease: 'linear' } }),
    A({ rotation: 90, color: '#ff0000', tracking: 4 }),
  ], 'a b', 5);
  assert.deepEqual([st[0].dy, st[0].alpha, st[0].sx], [20, 0.5, 0.75]);
  assert.deepEqual([st[2].dy, st[2].alpha], [40, 0]);
  assert.equal(st[1].rot, 0, 'space untouched');
  assert.deepEqual([st[0].rot, st[0].track, st[0].colors], [90, 4, [['#ff0000', 1]]]);
});

test('animators validate; range and stagger together is an error', () => {
  const mk = (anims) => validateScene({ version: 1, main: 'm', compositions: { m: { width: 10, height: 10, fps: 30, duration: 10, layers: [{ id: 't', type: 'text', text: 'hi', animators: anims }] } } });
  const ok = mk([{ stagger: { duration: 8 }, position: [0, 20], opacity: 0 }]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.scene.compositions.m.layers[0].animators[0].stagger, { duration: 8, from: 0, delay: 2, order: 'forward', ease: 'easeOut', direction: 'in' });
  assert.match(mk([{ stagger: { duration: 8 }, range: {} }]).errors.join(), /either range or stagger/);
  assert.match(mk([{ stagger: { duration: 0 } }]).errors.join(), /stagger\.duration/);
  assert.match(mk([{ based: 'glyphs' }]).errors.join(), /based/);
});

// ---- rendering ----

const textScene = (animators, extra = {}) => ({
  version: 1, main: 'm',
  compositions: { m: { width: 240, height: 80, fps: 30, duration: 60, background: '#000000', layers: [
    { id: 't', type: 'text', text: 'IIII', fontSize: 48, fontWeight: 900, color: '#ffffff', align: 'left', tracking: 20, transform: { position: [20, 40] }, animators, ...extra },
  ] } },
});
async function render(s, f) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
// Lit columns along y, as runs [start, end].
const columns = (png, y, min = 128) => {
  const runs = [];
  for (let x = 0; x < png.width; x++) {
    if (pixel(png, x, y)[0] > min) {
      if (runs.length && runs.at(-1)[1] === x - 1) runs.at(-1)[1] = x;
      else runs.push([x, x]);
    }
  }
  return runs;
};
const litRows = (png, x0, x1, min = 128) => {
  const ys = [];
  for (let y = 0; y < png.height; y++) for (let x = x0; x <= x1; x++) if (pixel(png, x, y)[0] > min) { ys.push(y); break; }
  return [ys[0], ys.at(-1)];
};

test('render: no animators and empty animators draw the same text', async () => {
  const plain = await render(textScene(undefined), 0);
  const anim = await render(textScene([{ amount: 0, position: [0, 30] }]), 0);
  const a = columns(plain, 40), b = columns(anim, 40);
  assert.equal(a.length, 4);
  assert.equal(b.length, 4);
  a.forEach(([s, e], i) => assert.ok(Math.abs(s - b[i][0]) <= 1 && Math.abs(e - b[i][1]) <= 1, `glyph ${i}: ${a[i]} vs ${b[i]}`));
});

test('render: stagger moves and fades letters one after another', async () => {
  const s = textScene([{ stagger: { duration: 10, delay: 10, ease: 'linear' }, position: [0, 30], opacity: 0 }]);
  const png = await render(s, 15); // letter 0 done, letter 1 halfway, letters 2-3 not started (invisible)
  const runs = columns(png, 40, 40);
  assert.equal(runs.length, 2, `runs ${JSON.stringify(runs)}`);
  const [top0] = litRows(png, runs[0][0], runs[0][1], 40);
  const [top1] = litRows(png, runs[1][0], runs[1][1], 40);
  assert.ok(Math.abs(top1 - top0 - 15) <= 1, `second letter 15 px lower (got ${top1 - top0})`);
  const done = await render(s, 59);
  assert.equal(columns(done, 40).length, 4);
});

test('render: per-letter motion is sub-pixel smooth', async () => {
  // One letter slides 0..4 px over 8 frames; its left edge coverage must change gradually.
  const s = textScene([{ position: { keyframes: [{ t: 0, v: [0, 0] }, { t: 8, v: [4, 0] }] } }], { text: 'I' });
  const edge = [];
  for (let f = 0; f <= 8; f++) {
    const png = await render(s, f);
    let sum = 0;
    for (let x = 0; x < 80; x++) sum += pixel(png, x, 40)[0] * x;
    let w = 0;
    for (let x = 0; x < 80; x++) w += pixel(png, x, 40)[0];
    edge.push(sum / w);
  }
  for (let f = 1; f <= 8; f++) {
    const step = edge[f] - edge[f - 1];
    assert.ok(Math.abs(step - 0.5) < 0.12, `frame ${f}: moved ${step.toFixed(3)} px`);
  }
});

test('render: animator color, scale and rotation apply per letter', async () => {
  const s = textScene([{ range: { start: 50, end: 100 }, color: '#ff0000', scale: [100, 200] }]);
  const png = await render(s, 0);
  const runs = columns(png, 40);
  const mid = (r) => Math.round((r[0] + r[1]) / 2);
  assert.deepEqual(pixel(png, mid(runs[0]), 40).slice(0, 3), [255, 255, 255]);
  assert.deepEqual(pixel(png, mid(runs[3]), 40).slice(0, 3), [255, 0, 0]);
  const h0 = litRows(png, runs[0][0], runs[0][1]), h3 = litRows(png, runs[3][0], runs[3][1]);
  assert.ok(h3[1] - h3[0] > 1.7 * (h0[1] - h0[0]), `scaled letter taller: ${h0} vs ${h3}`);
});

test('render: expressions drive layers in the browser', async () => {
  const s = textScene(undefined, { text: { expr: '"N" + fixed(frame, 0)' }, transform: { position: { expr: '[20 + frame * 2, 40]' } } });
  const a = columns(await render(s, 0), 40), b = columns(await render(s, 10), 40);
  assert.ok(Math.abs(b[0][0] - a[0][0] - 20) <= 1, `moved ${b[0][0] - a[0][0]}`);
  assert.ok(b.length > a.length, 'text changed from N0 to N10');
});
