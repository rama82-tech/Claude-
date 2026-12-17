import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/studio/model.js';
import { validateScene } from '../src/validate.js';

const mk = () => ({
  version: 1, main: 'main',
  compositions: { main: { width: 100, height: 100, fps: 30, duration: 60, layers: [
    { id: 'a', type: 'solid', color: '#ff0000', transform: { opacity: 50 } },
    { id: 'b', type: 'null', startOffset: 10 },
  ] } },
});

test('getPath / setPath', () => {
  const l = mk().compositions.main.layers[0];
  assert.equal(M.getPath(l, ['transform', 'opacity']), 50);
  M.setPath(l, ['transform', 'rotation'], 45);
  assert.equal(l.transform.rotation, 45);
  M.setPath(l, ['effects', 0, 'radius'], 3);
  assert.deepEqual(l.effects, [{ radius: 3 }]);
});

test('toggleAnimated makes a key at layer time and back to a constant', () => {
  const s = mk();
  const b = s.compositions.main.layers[1];
  M.toggleAnimated(b, ['transform', 'rotation'], 25, 0);
  assert.deepEqual(b.transform.rotation, { keyframes: [{ t: 15, v: 0 }] });
  M.setValue(b, ['transform', 'rotation'], 35, 90); // layer time 25
  assert.deepEqual(b.transform.rotation.keyframes.map((k) => k.t), [15, 25]);
  M.toggleAnimated(b, ['transform', 'rotation'], 20, null);
  assert.equal(b.transform.rotation, 0); // layer time 10 is before the first key (15): holds its value
});

test('setValue on a constant sets it; on keyframes replaces or inserts at the frame', () => {
  const a = mk().compositions.main.layers[0];
  M.setValue(a, ['transform', 'opacity'], 5, 80);
  assert.equal(a.transform.opacity, 80);
  a.transform.opacity = { keyframes: [{ t: 0, v: 0 }, { t: 20, v: 100 }] };
  M.setValue(a, ['transform', 'opacity'], 20, 70);
  assert.deepEqual(a.transform.opacity.keyframes, [{ t: 0, v: 0 }, { t: 20, v: 70 }]);
  M.setValue(a, ['transform', 'opacity'], 10, 30);
  assert.deepEqual(a.transform.opacity.keyframes.map((k) => [k.t, k.v]), [[0, 0], [10, 30], [20, 70]]);
});

test('moveKey keeps order and refuses collisions; removeKey falls back to a constant', () => {
  const a = mk().compositions.main.layers[0];
  a.transform.opacity = { keyframes: [{ t: 0, v: 0 }, { t: 20, v: 100 }] };
  assert.equal(M.moveKey(a, ['transform', 'opacity'], 0, 30), 1); // new index
  assert.deepEqual(a.transform.opacity.keyframes.map((k) => k.t), [20, 30]);
  assert.equal(M.moveKey(a, ['transform', 'opacity'], 0, 30), 0); // collision: stays
  M.removeKey(a, ['transform', 'opacity'], 0);
  M.removeKey(a, ['transform', 'opacity'], 0);
  assert.equal(a.transform.opacity, 0);
});

test('setEase', () => {
  const a = mk().compositions.main.layers[0];
  a.transform.opacity = { keyframes: [{ t: 0, v: 0 }, { t: 20, v: 100 }] };
  M.setEase(a, ['transform', 'opacity'], 0, 'easeOut');
  assert.equal(a.transform.opacity.keyframes[0].ease, 'easeOut');
  M.setEase(a, ['transform', 'opacity'], 0, 'linear');
  assert.equal('ease' in a.transform.opacity.keyframes[0], false);
});

test('shiftLayer moves in/out/startOffset together; trimLayer clamps', () => {
  const s = mk();
  const b = s.compositions.main.layers[1];
  M.shiftLayer(b, 5, 60);
  assert.deepEqual([b.in, b.out, b.startOffset], [5, 65, 15]);
  M.trimLayer(b, 'in', 70, 60);
  assert.equal(b.in, 64);
  M.trimLayer(b, 'out', 2, 60);
  assert.equal(b.out, 65); // can't go below in + 1
});

test('animatedPaths lists keyframed properties with labels', () => {
  const a = mk().compositions.main.layers[0];
  a.transform.position = { keyframes: [{ t: 0, v: [0, 0] }, { t: 5, v: [1, 1] }] };
  a.effects = [{ type: 'blur', radius: { keyframes: [{ t: 0, v: 1 }, { t: 3, v: 2 }] } }];
  assert.deepEqual(M.animatedPaths(a).map((p) => p.label), ['Position', 'Blur › Radius']);
});

test('addLayer / deleteLayer / reorderLayer / uniqueId', () => {
  const s = mk();
  const comp = s.compositions.main;
  const t = M.addLayer(comp, 'text');
  assert.equal(comp.layers[0], t);
  assert.equal(t.id, 'text1');
  assert.equal(M.addLayer(comp, 'text').id, 'text2');
  comp.layers.find((l) => l.id === 'a').parent = 'b';
  comp.layers.find((l) => l.id === 'a').matte = { layer: 'b', mode: 'alpha' };
  M.deleteLayer(comp, 'b');
  const a = comp.layers.find((l) => l.id === 'a');
  assert.equal(a.parent, undefined);
  assert.equal(a.matte, undefined);
  M.reorderLayer(comp, 'a', 0);
  assert.equal(comp.layers[0].id, 'a');
});

test('renameLayer updates references', () => {
  const comp = mk().compositions.main;
  comp.layers[0].parent = 'b';
  assert.equal(M.renameLayer(comp, 'b', 'ctrl'), true);
  assert.equal(comp.layers[0].parent, 'ctrl');
  assert.equal(M.renameLayer(comp, 'a', 'ctrl'), false); // taken
});

test('3D: addLayer scene3d template validates; animatedPaths names objects and the camera', async () => {
  const { validateScene } = await import('../src/validate.js');
  const s = mk();
  const L = M.addLayer(s.compositions.main, 'scene3d');
  assert.equal(L.id, 'scene3d1');
  assert.deepEqual(validateScene(s).errors, []);
  assert.ok(L.objects.length >= 1 && L.lights.length >= 1);
  M.toggleAnimated(L, ['objects', 0, 'rotation'], 0, [0, 0, 0]);
  M.toggleAnimated(L, ['camera', 'position'], 0, [0, 0, 8]);
  assert.deepEqual(M.animatedPaths(L).map((p) => p.label), ['Camera › Position', `${L.objects[0].id} › Rotation`]);
});

test('3D: addObject / removeObject keep ids unique and clear parents', () => {
  const s = mk();
  const L = M.addLayer(s.compositions.main, 'scene3d');
  const a = M.addObject(L, 'sphere');
  const b = M.addObject(L, 'sphere');
  assert.notEqual(a.id, b.id);
  b.parent = a.id;
  M.removeObject(L, a.id);
  assert.equal(L.objects.some((o) => o.id === a.id), false);
  assert.equal(b.parent, undefined);
  assert.equal(M.addObject(L, 'text').geometry.text, 'Text');
  assert.equal(M.addObject(L, 'group').geometry, undefined);
});

test('easeKey: easy ease shapes both sides of a key; in/out/linear touch one side', () => {
  const L = { id: 'x', type: 'null', transform: { position: { keyframes: [{ t: 0, v: [0, 0] }, { t: 10, v: [10, 0], ease: 'easeIn' }, { t: 20, v: [20, 0] }] } } };
  const P = ['transform', 'position'];
  M.easeKey(L, P, 1, 'both');
  const k = L.transform.position.keyframes;
  assert.deepEqual(k[0].ease, [0, 0, 0.67, 1]);      // arriving at key 1 slows down
  assert.deepEqual(k[1].ease, [0.33, 0, 1, 1]);      // leaving key 1 speeds up (was easeIn: x2,y2 kept)
  M.easeKey(L, P, 1, 'linear');
  assert.equal(k[0].ease, undefined);
  assert.equal(k[1].ease, undefined);
  M.easeKey(L, P, 0, 'out');
  assert.deepEqual(k[0].ease, [0.33, 0, 1, 1]);
  M.easeKey(L, P, 2, 'in');
  assert.deepEqual(k[1].ease, [0, 0, 0.67, 1]);
  M.easeKey(L, P, 2, 'out');                          // the last key has no outgoing segment
  assert.equal(k[2].ease, undefined);
});

test('setHandle edits one bezier handle of a segment; x stays in 0..1, y may overshoot', () => {
  const L = { id: 'x', type: 'null', transform: { opacity: { keyframes: [{ t: 0, v: 0 }, { t: 10, v: 100 }] } } };
  const P = ['transform', 'opacity'];
  M.setHandle(L, P, 0, 1, [-0.5, 0.2]);
  assert.deepEqual(L.transform.opacity.keyframes[0].ease, [0, 0.2, 1, 1]);
  M.setHandle(L, P, 0, 2, [0.6, 1.4]);
  assert.deepEqual(L.transform.opacity.keyframes[0].ease, [0, 0.2, 0.6, 1.4]);
});

test('expressions: add, edit value, keyframe and remove keep each other', () => {
  const L = { id: 'a', type: 'null', transform: { rotation: 10 } };
  const path = ['transform', 'rotation'];
  M.setExpression(L, path, 'value * 2', 0);
  assert.deepEqual(L.transform.rotation, { expr: 'value * 2', value: 10 });
  M.setValue(L, path, 0, 20);
  assert.deepEqual(L.transform.rotation, { expr: 'value * 2', value: 20 });
  M.toggleAnimated(L, path, 5, 20);
  assert.deepEqual(L.transform.rotation, { expr: 'value * 2', keyframes: [{ t: 5, v: 20 }] });
  M.removeKey(L, path, 0);
  assert.deepEqual(L.transform.rotation, { expr: 'value * 2', value: 20 });
  M.setExpression(L, path, null);
  assert.equal(L.transform.rotation, 20);
  M.setExpression(L, ['transform', 'position'], 'wiggle(1, 5)', [3, 4]);
  assert.deepEqual(L.transform.position, { expr: 'wiggle(1, 5)', value: [3, 4] });
});

test('text animators: presets add valid animators; timeline labels them', () => {
  const L = { id: 't', type: 'text', text: 'Hello' };
  for (const p of Object.keys(M.ANIMATOR_PRESETS)) M.addAnimator(L, p);
  const r = validateScene({ version: 1, main: 'm', compositions: { m: { width: 100, height: 100, fps: 30, duration: 60, layers: [L] } } });
  assert.deepEqual(r.errors, []);
  assert.ok(M.animatedPaths(L).some((p) => p.label === 'Sweep › Range › Offset'), JSON.stringify(M.animatedPaths(L).map((p) => p.label)));
  M.removeAnimator(L, 0);
  assert.equal(L.animators.length, Object.keys(M.ANIMATOR_PRESETS).length - 1);
});
