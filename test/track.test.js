import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { renderScene } from '../src/render.js';
import { trackPoint, trackInScene } from '../src/track.js';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { valueAt } from '../src/interpolate.js';
import { tmp, decode, pixel } from './helpers/png.js';

const dir = tmp();
const video = join(dir, 'plate.mp4');
// The target: a white square with a black cross and a dot, moving on a curve.
const path = { keyframes: [{ t: 0, v: [70, 60], ease: 'easeInOut' }, { t: 15, v: [180, 110], ease: 'easeInOut' }, { t: 29, v: [250, 70] }] };
const truth = (f) => valueAt(path, f);

before(async () => {
  const plate = {
    version: 1, main: 'm', compositions: { m: { width: 320, height: 180, fps: 30, duration: 30, background: '#3a4250', layers: [
      { id: 'dot', type: 'shape', shape: { kind: 'ellipse', size: [6, 6] }, fill: '#e0302a', transform: { position: path } },
      { id: 'cross', type: 'shape', shape: { kind: 'path', d: 'M-10,0H10M0,-10V10' }, stroke: { color: '#000000', width: 3 }, transform: { position: path } },
      { id: 'card', type: 'shape', shape: { kind: 'rect', size: [30, 30] }, fill: '#f0f0f0', transform: { position: path, rotation: { keyframes: [{ t: 0, v: 0 }, { t: 29, v: 20 }] } } },
      { id: 'stripes', type: 'shape', shape: { kind: 'path', d: 'M0,0L320,180M0,180L320,0M160,0V180' }, stroke: { color: '#5a6680', width: 6 } , transform: { position: [0, 0] } },
    ] } },
  };
  await renderScene(plate, { baseDir: dir, output: video });
});
after(closeBrowser);

test('tracks a moving mark to within a pixel', async () => {
  const r = await trackPoint(video, { fps: 30, from: 0, to: 29, at: truth(0) });
  assert.equal(r.points.length, 30);
  let worst = 0;
  for (const p of r.points) worst = Math.max(worst, Math.hypot(p.at[0] - truth(p.frame)[0], p.at[1] - truth(p.frame)[1]));
  assert.ok(worst < 1.2, `worst error ${worst.toFixed(2)} px`);
  assert.ok(r.points.every((p) => p.confidence > 0.6), 'confident throughout');
});

test('a target that turns as it travels does not drift', async () => {
  // A long move with a 30° turn: frame-to-frame matching alone creeps several pixels off by the end.
  const long = { keyframes: [{ t: 0, v: [50, 50], ease: 'easeInOut' }, { t: 59, v: [270, 130] }] };
  const turning = join(dir, 'turning.mp4');
  await renderScene({
    version: 1, main: 'm', compositions: { m: { width: 320, height: 180, fps: 30, duration: 60, background: '#16b04a', layers: [
      { id: 'mark', type: 'shape', shape: { kind: 'path', d: 'M-12,-12L12,12M12,-12L-12,12' }, stroke: { color: '#1a1a1a', width: 4 }, parent: 'card' },
      { id: 'card', type: 'shape', shape: { kind: 'rect', size: [36, 36], radius: 4 }, fill: '#f4f4f0', transform: { position: long, rotation: { keyframes: [{ t: 0, v: -10 }, { t: 59, v: 20 }] } } },
    ] } },
  }, { baseDir: dir, output: turning });
  const r = await trackPoint(turning, { fps: 30, from: 0, to: 59, at: [50, 50], patch: 21, search: 12 });
  let worst = 0;
  for (const p of r.points) { const t = valueAt(long, p.frame); worst = Math.max(worst, Math.hypot(p.at[0] - t[0], p.at[1] - t[1])); }
  assert.ok(worst < 1, `worst error ${worst.toFixed(2)} px`);
});

test('a look-alike nearby does not steal the track', async () => {
  // The target turns 50° while drifting; a still twin with its first-frame look sits 34 px away.
  const drift = { keyframes: [{ t: 0, v: [120, 90] }, { t: 39, v: [150, 96] }] };
  const twins = join(dir, 'twins.mp4');
  const cross = (id, extra) => ({ id, type: 'shape', shape: { kind: 'path', d: 'M-9,-9L9,9M9,-9L-9,9' }, stroke: { color: '#ffffff', width: 4 }, ...extra });
  await renderScene({
    version: 1, main: 'm', compositions: { m: { width: 320, height: 180, fps: 30, duration: 40, background: '#202833', layers: [
      cross('target', { transform: { position: drift, rotation: { keyframes: [{ t: 0, v: 0 }, { t: 39, v: 50 }] } } }),
      cross('twin', { transform: { position: [120, 124] } }),
    ] } },
  }, { baseDir: dir, output: twins });
  const r = await trackPoint(twins, { fps: 30, from: 0, to: 39, at: [120, 90], patch: 21, search: 40 });
  let worst = 0;
  for (const p of r.points) { const t = valueAt(drift, p.frame); worst = Math.max(worst, Math.hypot(p.at[0] - t[0], p.at[1] - t[1])); }
  assert.ok(worst < 2, `worst error ${worst.toFixed(2)} px`);
});

test('tracking refuses a featureless spot and the frame edge', async () => {
  await assert.rejects(trackPoint(video, { fps: 30, from: 0, to: 5, at: [3, 3] }), /too close to the edge/);
  await assert.rejects(trackPoint(video, { fps: 30, from: 0, to: 5, at: [290, 90], patch: 11 }), /no detail/);
});

test('track into a scene: a null parented to the video, and a layer stuck to it with toComp', async () => {
  const file = join(dir, 'scene.json');
  writeFileSync(file, JSON.stringify({
    version: 1, main: 'm',
    assets: { plate: { type: 'video', src: 'plate.mp4' } },
    compositions: { m: { width: 640, height: 360, fps: 30, duration: 30, layers: [
      { id: 'clip', type: 'video', asset: 'plate', transform: { position: [320, 180], scale: [200, 200] } },
    ] } },
  }));
  const r = await trackInScene(file, { layer: 'clip', at: truth(0) });
  assert.equal(r.name, 'track1');
  const s = JSON.parse(readFileSync(file, 'utf8'));
  const nul = s.compositions.m.layers[0];
  assert.equal(nul.parent, 'clip');
  assert.equal(nul.transform.position.keyframes.length, 30);
  // A label that follows the track in comp space, drawn on top.
  s.compositions.m.layers.unshift({ id: 'tag', type: 'solid', color: '#00ff00', size: [8, 8], transform: { position: { expr: "layer('track1').toComp([0, 0])" } } });
  assert.deepEqual(validateScene(s).errors, []);
  writeFileSync(file, JSON.stringify(s));
  const e = await openEngine(s, { baseDir: dir });
  try {
    const png = decode(await e.renderPng(20));
    // video scaled 2x about its centre: comp = (v - [160, 90]) * 2 + [320, 180]
    const [x, y] = truth(20).map((v, i) => (v - [160, 90][i]) * 2 + [320, 180][i]);
    assert.deepEqual(pixel(png, Math.round(x), Math.round(y)).slice(0, 3), [0, 255, 0]);
  } finally { await e.close(); }
  // Tracking again with the same name replaces the path, not the layer.
  const again = await trackInScene(file, { layer: 'clip', at: truth(0), name: 'track1', to: 10 });
  assert.equal(again.frames, 11);
  const s2 = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(s2.compositions.m.layers.filter((l) => l.id === 'track1').length, 1);
  assert.equal(s2.compositions.m.layers.find((l) => l.id === 'track1').transform.position.keyframes.length, 11);
});

test('strata track CLI', () => {
  const file = join(dir, 'cli.json');
  writeFileSync(file, JSON.stringify({
    version: 1, main: 'm', assets: { plate: { type: 'video', src: 'plate.mp4' } },
    compositions: { m: { width: 320, height: 180, fps: 30, duration: 30, layers: [{ id: 'clip', type: 'video', asset: 'plate' }] } },
  }));
  const out = execFileSync('node', [join(import.meta.dirname, '..', 'src', 'cli.js'), 'track', file, '--layer', 'clip', '--at', truth(0).join(','), '--to', '12'], { encoding: 'utf8' });
  assert.match(out, /tracked 13 frames into null layer "track1"/);
});
