import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { textToShapes } from '../src/textshapes.js';
import { sequenceLayers } from '../src/sequence.js';
import { decode, tmp } from './helpers/png.js';

after(closeBrowser);
const FONTS = new URL('../examples/step6/fonts/', import.meta.url).pathname;
const sceneWith = (layers, w = 320, h = 160) => ({
  version: 1, main: 'main',
  assets: { sans: { type: 'font', src: join(FONTS, 'DMSans-Regular.ttf'), family: 'DM Sans', weight: 400 },
    med: { type: 'font', src: join(FONTS, 'DMSans-Medium.ttf'), family: 'DM Sans', weight: 500 } },
  compositions: { main: { width: w, height: h, fps: 30, duration: 30, background: '#000000', layers } },
});
async function png(s) {
  const e = await openEngine(s);
  try { return decode(await e.renderPng(0)); } finally { await e.close(); }
}
function meanDiff(a, b) {
  let d = 0;
  for (let i = 0; i < a.data.length; i++) d += Math.abs(a.data[i] - b.data[i]);
  return d / a.data.length;
}

test('text becomes a null with one shape layer per letter, spaces skipped', () => {
  const s = sceneWith([{ id: 'word', type: 'text', text: 'IN TRO', fontFamily: 'DM Sans', fontSize: 60, color: '#4f7cff', transform: { position: [160, 80], rotation: 3 } }]);
  const { scene, layers } = textToShapes(s, { layer: 'word' });
  const L = scene.compositions.main.layers;
  assert.deepEqual(layers, ['word-I', 'word-N', 'word-T', 'word-R', 'word-O']);
  const word = L.find((l) => l.id === 'word');
  assert.equal(word.type, 'null');
  assert.deepEqual(word.transform, { position: [160, 80], rotation: 3 });
  const t = L.find((l) => l.id === 'word-T');
  assert.equal(t.type, 'shape');
  assert.equal(t.parent, 'word');
  assert.equal(t.fill, '#4f7cff');
  assert.equal(t.shape.kind, 'path');
  assert.ok(L.indexOf(t) < L.indexOf(word), 'letters sit just above their null');
  assert.deepEqual(validateScene(scene).errors, []);
});

test('the letters land exactly where the text was drawn', async () => {
  for (const extra of [{ align: 'center' }, { align: 'left', tracking: 6, fontWeight: 500 }, { align: 'right', text: 'TO\nGO' }]) {
    const s = sceneWith([{ id: 'w', type: 'text', text: 'MOTION', fontFamily: 'DM Sans', fontSize: 56, color: '#ffffff', transform: { position: [160, 80] }, ...extra }]);
    const before = await png(s);
    const after = await png(textToShapes(s, { layer: 'w' }).scene);
    const d = meanDiff(before, after);
    assert.ok(d < 1.2, `${JSON.stringify(extra)}: mean difference ${d.toFixed(2)}`);
  }
});

test('text with a stroke keeps it; a font with no font asset is refused', () => {
  const s = sceneWith([{ id: 'w', type: 'text', text: 'A', fontFamily: 'DM Sans', fontSize: 40, color: '#ffffff', stroke: { color: '#ff0000', width: 2 } }]);
  const a = textToShapes(s, { layer: 'w' }).scene.compositions.main.layers.find((l) => l.id === 'w-A');
  assert.deepEqual(a.stroke, { color: '#ff0000', width: 2 });
  const g = sceneWith([{ id: 'w', type: 'text', text: 'A', fontFamily: 'sans-serif', fontSize: 40 }]);
  assert.throws(() => textToShapes(g, { layer: 'w' }), /font asset/);
  assert.throws(() => textToShapes(g, { layer: 'nope' }), /no layer "nope"/);
});

test('sequence layers: each starts a step after the one before, keyframes and all', () => {
  const key = { keyframes: [{ t: 0, v: 0 }, { t: 10, v: 100 }] };
  const s = sceneWith(['a', 'b', 'c'].map((id) => ({ id, type: 'solid', color: '#fff', transform: { opacity: key } })));
  const out = sequenceLayers(s, { layers: ['a', 'b', 'c'], step: 3, from: 5 });
  const L = Object.fromEntries(out.compositions.main.layers.map((l) => [l.id, l]));
  assert.deepEqual([L.a.in, L.b.in, L.c.in], [5, 8, 11]);
  assert.deepEqual([L.a.startOffset, L.b.startOffset, L.c.startOffset], [5, 8, 11]);
  assert.equal(L.c.out, undefined, 'out stays at the comp end');
  const rev = sequenceLayers(s, { layers: ['a', 'b', 'c'], step: 2, order: 'reverse' }).compositions.main.layers;
  assert.deepEqual(rev.map((l) => l.startOffset), [4, 2, 0]);
  // a layer that already starts later keeps its distance from its own in point
  const late = sceneWith([{ id: 'x', type: 'solid', color: '#fff', in: 10, startOffset: 12 }, { id: 'y', type: 'solid', color: '#fff' }]);
  const ly = sequenceLayers(late, { layers: ['x', 'y'], step: 4 }).compositions.main.layers;
  assert.deepEqual([ly[0].in, ly[0].startOffset, ly[1].in, ly[1].startOffset], [10, 12, 14, 14]);
});

test('the CLI: text-to-shapes, then sequence the letters', () => {
  const dir = tmp(), f = join(dir, 's.json');
  writeFileSync(f, JSON.stringify(sceneWith([{ id: 'w', type: 'text', text: 'GO', fontFamily: 'DM Sans', fontSize: 40 }])));
  const cli = (...a) => execFileSync(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname, ...a], { encoding: 'utf8' });
  assert.match(cli('text-to-shapes', f, '--layer', 'w'), /w-G, w-O/);
  assert.match(cli('sequence', f, '--children', 'w', '--step', '3'), /2 layers/);
  const L = JSON.parse(readFileSync(f, 'utf8')).compositions.main.layers;
  assert.equal(L.find((l) => l.id === 'w-O').startOffset, 3);
});
