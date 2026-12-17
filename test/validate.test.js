import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateScene, sceneJsonSchema } from '../src/validate.js';

const base = () => ({
  version: 1,
  main: 'main',
  assets: { logo: { type: 'image', src: 'logo.png' } },
  compositions: {
    main: {
      width: 640, height: 360, fps: 30, duration: 60,
      layers: [
        { id: 'bg', type: 'solid', color: '#202020' },
        { id: 'title', type: 'text', text: 'Hi', transform: { position: { keyframes: [{ t: 0, v: [0, 0], ease: 'easeOut' }, { t: 10, v: [100, 100] }] } } },
      ],
    },
  },
});

const errs = (s) => validateScene(s).errors;

test('valid minimal scene passes and gets defaults', () => {
  const r = validateScene(base());
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
  const bg = r.scene.compositions.main.layers[0];
  assert.equal(bg.in, 0);
  assert.equal(bg.out, 60);
  assert.equal(bg.startOffset, 0);
  assert.equal(bg.blendMode, 'normal');
  assert.deepEqual(bg.transform.position, [320, 180]);
  assert.deepEqual(bg.transform.scale, [100, 100]);
  assert.equal(bg.transform.opacity, 100);
});

test('wrong type reports exact path', () => {
  const s = base();
  s.compositions.main.layers[1].transform.position.keyframes[1].t = 'ten';
  const e = errs(s);
  assert.equal(e.length, 1, e.join('\n'));
  assert.match(e[0], /^compositions\.main\.layers\[1\]\.transform\.position\.keyframes\[1\]\.t: /);
});

test('unknown key is rejected with its path', () => {
  const s = base();
  s.compositions.main.layers[0].colour = 'red';
  assert.match(errs(s)[0], /^compositions\.main\.layers\[0\]: .*colour/);
});

test('unknown layer type', () => {
  const s = base();
  s.compositions.main.layers[0].type = 'sprite';
  assert.match(errs(s)[0], /^compositions\.main\.layers\[0\]\.type: /);
});

test('unsorted keyframes', () => {
  const s = base();
  s.compositions.main.layers[1].transform.position.keyframes[1].t = 0;
  assert.deepEqual(errs(s), ['compositions.main.layers[1].transform.position.keyframes[1].t: keyframes must be in increasing t order']);
});

test('keyframe value shape mismatch', () => {
  const s = base();
  s.compositions.main.layers[1].transform.position.keyframes[1].v = [1];
  assert.match(errs(s)[0], /^compositions\.main\.layers\[1\]\.transform\.position\.keyframes\[1\]\.v: /);
});

test('reference errors', () => {
  let s = base(); s.main = 'nope';
  assert.match(errs(s)[0], /^main: unknown composition "nope"/);

  s = base(); s.compositions.main.layers[1].parent = 'ghost';
  assert.match(errs(s)[0], /^compositions\.main\.layers\[1\]\.parent: unknown layer "ghost"/);

  s = base(); s.compositions.main.layers[0].parent = 'title'; s.compositions.main.layers[1].parent = 'bg';
  assert.ok(errs(s).some((e) => /parent: parent cycle/.test(e)), errs(s).join('\n'));

  s = base(); s.compositions.main.layers.push({ id: 'img', type: 'image', asset: 'missing' });
  assert.match(errs(s)[0], /^compositions\.main\.layers\[2\]\.asset: unknown asset "missing"/);

  s = base(); s.compositions.main.layers[1].matte = { layer: 'nope', mode: 'alpha' };
  assert.match(errs(s)[0], /^compositions\.main\.layers\[1\]\.matte\.layer: unknown layer "nope"/);

  s = base(); s.compositions.main.layers.push({ id: 'bg', type: 'null' });
  assert.match(errs(s)[0], /^compositions\.main\.layers\[2\]\.id: duplicate layer id "bg"/);
});

test('precomp cycle', () => {
  const s = base();
  s.compositions.a = { width: 10, height: 10, fps: 30, duration: 10, layers: [{ id: 'x', type: 'precomp', composition: 'b' }] };
  s.compositions.b = { width: 10, height: 10, fps: 30, duration: 10, layers: [{ id: 'y', type: 'precomp', composition: 'a' }] };
  assert.ok(errs(s).some((e) => /composition: precomp cycle/.test(e)), errs(s).join('\n'));
});

test('json schema is exported', () => {
  const js = sceneJsonSchema();
  assert.equal(typeof js, 'object');
  assert.ok(JSON.stringify(js).includes('compositions'));
});

test('parented layers default to the parent origin', () => {
  const s = base();
  s.compositions.main.layers.push({ id: 'n', type: 'null' }, { id: 'kid', type: 'shape', parent: 'n', shape: { kind: 'rect', size: [4, 4] } });
  const r = validateScene(s);
  assert.deepEqual(r.scene.compositions.main.layers[3].transform.position, [0, 0]);
  assert.deepEqual(r.scene.compositions.main.layers[2].transform.position, [320, 180]);
});

test('warns about keyframes that never play in layer time', () => {
  const s = base();
  s.compositions.main.layers[0].startOffset = 30;
  s.compositions.main.layers[0].in = 30;
  s.compositions.main.layers[0].transform = { opacity: { keyframes: [{ t: 30, v: 0 }, { t: 40, v: 100 }] } };
  const r = validateScene(s);
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /^compositions\.main\.layers\[0\]\.transform\.opacity: keyframes at t=30\.\.40 never play; this layer's time runs 0\.\.30 \(keyframe t is comp frame minus startOffset 30\)/);
  assert.deepEqual(validateScene(base()).warnings, []);
});
