import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { renderScene } from '../src/render.js';
import { fillVideo, fillInScene } from '../src/fill.js';
import { closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { valueAt } from '../src/interpolate.js';
import { tmp } from './helpers/png.js';

const dir = tmp();
const N = 20, W = 320, H = 180;
// A camera pan: the background slides left 30 px; a disc crosses the other way.
const pan = { keyframes: [{ t: 0, v: [0, 0] }, { t: N - 1, v: [-30, 4] }] };
const disc = { keyframes: [{ t: 0, v: [80, 90] }, { t: N - 1, v: [240, 96] }] };
const background = [
  { id: 'grid', type: 'shape', shape: { kind: 'path', d: 'M0,20H400M0,60H400M0,100H400M0,140H400M20,0V200M70,0V200M130,0V200M200,0V200M260,0V200M330,0V200' }, stroke: { color: '#c8b070', width: 5 }, transform: { position: pan } },
  { id: 'blob', type: 'shape', shape: { kind: 'ellipse', size: [60, 40] }, fill: '#3f8fd0', transform: { position: { keyframes: pan.keyframes.map((k) => ({ t: k.t, v: [k.v[0] + 170, k.v[1] + 80] })) } } },
];
const comp = (layers, bg = '#30343c') => ({ version: 1, main: 'm', compositions: { m: { width: W, height: H, fps: 30, duration: N, background: bg, layers } } });
const read = (file) => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 });
  const out = [];
  for (let i = 0; i + W * H * 3 <= b.length; i += W * H * 3) out.push(b.subarray(i, i + W * H * 3));
  return out;
};

before(async () => {
  const ball = { id: 'disc', type: 'shape', shape: { kind: 'ellipse', size: [44, 44] }, fill: '#e83a1c', transform: { position: disc } };
  await renderScene(comp([ball, ...background]), { baseDir: dir, output: join(dir, 'shot.mp4') });
  await renderScene(comp(background), { baseDir: dir, output: join(dir, 'truth.mp4') });
  await renderScene(comp([{ ...ball, fill: '#ffffff' }], '#000000'), { baseDir: dir, output: join(dir, 'disc.mp4') });
});
after(closeBrowser);

test('content-aware fill rebuilds what an object hid from other frames, through a camera pan', async () => {
  const r = await fillVideo(join(dir, 'shot.mp4'), join(dir, 'disc.mp4'), { fps: 30, out: join(dir, 'clean.mp4') });
  assert.equal(r.frames, N);
  assert.equal(r.invented, 0, 'every hidden pixel is visible on some other frame');
  // the measured camera move: frame f shows what frame 0 shows 30 * f/(N-1) px further left... i.e. p + motion
  const last = r.motion[N - 1];
  assert.ok(Math.abs(last[0] - 30) < 1 && Math.abs(last[1] + 4) < 1, `camera move ${last.map((v) => v.toFixed(2))}`);
  const clean = read(join(dir, 'clean.mp4')), truth = read(join(dir, 'truth.mp4')), shot = read(join(dir, 'shot.mp4'));
  for (const f of [0, 9, N - 1]) {
    const [cx, cy] = valueAt(disc, f);
    let err = 0, before = 0, n = 0;
    for (let y = Math.round(cy - 20); y < cy + 20; y++) for (let x = Math.round(cx - 20); x < cx + 20; x++) {
      if (Math.hypot(x - cx, y - cy) > 19) continue;
      for (let c = 0; c < 3; c++) {
        const i = (y * W + x) * 3 + c;
        err += Math.abs(clean[f][i] - truth[f][i]);
        before += Math.abs(shot[f][i] - truth[f][i]);
        n++;
      }
    }
    assert.ok(before / n > 40, 'the disc was there');
    assert.ok(err / n < 6, `frame ${f}: mean error under the disc ${(err / n).toFixed(1)}`);
  }
});

test('what no frame shows is made up from the surroundings', async () => {
  // A disc that never moves, on a still two-tone background: nothing behind it is ever seen.
  const still = { id: 'disc', type: 'shape', shape: { kind: 'ellipse', size: [40, 40] }, fill: '#e83a1c', transform: { position: [160, 90] } };
  const halves = { id: 'left', type: 'shape', shape: { kind: 'rect', size: [160, 180] }, fill: '#2060a0', transform: { position: [80, 90] } };
  await renderScene({ ...comp([still, halves], '#c0c0c0'), compositions: { m: { ...comp([]).compositions.m, duration: 4, background: '#c0c0c0', layers: [still, halves] } } }, { baseDir: dir, output: join(dir, 'still.mp4') });
  await renderScene({ ...comp([]), compositions: { m: { ...comp([]).compositions.m, duration: 4, background: '#000000', layers: [{ ...still, fill: '#ffffff' }] } } }, { baseDir: dir, output: join(dir, 'still-m.mp4') });
  const r = await fillVideo(join(dir, 'still.mp4'), join(dir, 'still-m.mp4'), { fps: 30, out: join(dir, 'still-clean.mp4') });
  assert.ok(r.filled < r.invented * 0.05, 'next to nothing came from other frames');
  assert.ok(r.invented > 4 * 3.14 * 20 * 20, 'the whole hole was made up');
  const f = read(join(dir, 'still-clean.mp4'))[0];
  const px = (x, y) => [...f.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
  // left of the centre takes after the blue half, right after the grey; no red is left
  const l = px(148, 90), r2 = px(172, 90);
  assert.ok(l[2] > l[0] + 40, `left fill is bluish ${l}`);
  assert.ok(Math.abs(r2[0] - r2[2]) < 25 && r2[0] > 140, `right fill is grey ${r2}`);
  for (const p of [px(160, 90), px(160, 75), px(160, 105)]) assert.ok(p[0] < p[2] + 60, `no red left ${p}`);
});

test('fill in a scene adds the clean plate above the hidden original', async () => {
  const scene = join(dir, 'scene.json');
  writeFileSync(scene, JSON.stringify({
    version: 1, main: 's',
    assets: { shot: { type: 'video', src: 'shot.mp4' }, discMatte: { type: 'video', src: 'disc.mp4' } },
    compositions: { s: { width: W, height: H, fps: 30, duration: N, layers: [
      { id: 'title', type: 'text', text: 'x' },
      { id: 'm', type: 'video', asset: 'discMatte', visible: false },
      { id: 'shot', type: 'video', asset: 'shot', transform: { scale: [100, 100] }, matte: { layer: 'm', mode: 'lumaInverted' } },
    ] } },
  }));
  await assert.rejects(fillInScene(scene, { layer: 'shot', write: false }), /no matte for "shot"/);
  await assert.rejects(fillInScene(scene, { layer: 'title', matte: 'm', write: false }), /a text; content-aware fill needs a video layer/);
  await assert.rejects(fillInScene(scene, { layer: 'shot', matte: 'title', write: false }), /matte layer "title" is a text/);
  const r = await fillInScene(scene, { layer: 'shot', matte: 'm' });
  assert.equal(r.name, 'shot-clean');
  const saved = JSON.parse(readFileSync(scene, 'utf8'));
  assert.ok(validateScene(saved, { baseDir: dir }).ok);
  const ids = saved.compositions.s.layers.map((l) => l.id);
  assert.deepEqual(ids, ['title', 'm', 'shot-clean', 'shot']);
  const clean = saved.compositions.s.layers[2], orig = saved.compositions.s.layers[3];
  assert.equal(saved.assets['shot-clean'].src, 'shot-clean.mp4');
  assert.deepEqual(clean.transform, { scale: [100, 100] });
  assert.equal(clean.matte, undefined, 'the cutout matte is not carried over');
  assert.equal(orig.visible, false);
});
