import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { renderScene } from '../src/render.js';
import { matteInScene } from '../src/matte.js';
import { modelFile } from '../src/segment.js';
import { closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { valueAt } from '../src/interpolate.js';
import { tmp } from './helpers/png.js';

const dir = tmp();
const N = 16, W = 320, H = 180, R = 26;
// A glossy-looking orange ball on a busy, textured background, moving left to right.
const path = { keyframes: [{ t: 0, v: [70, 95] }, { t: N - 1, v: [250, 85] }] };
let model = null;
const cached = existsSync(join(process.env.STRATA_MODELS || join(process.env.HOME, '.cache/strata/models'), 'magic_touch.tflite'));
const skip = !cached && !process.env.STRATA_TEST_DOWNLOAD && 'needs the segmentation model (set STRATA_TEST_DOWNLOAD=1 to fetch it)';

before(async () => {
  if (!skip) model = await modelFile();
  await renderScene({
    version: 1, main: 'm', compositions: { m: { width: W, height: H, fps: 30, duration: N, background: '#2c3440', layers: [
      { id: 'shine', type: 'shape', shape: { kind: 'ellipse', size: [16, 10] }, fill: '#ffd2b0', parent: 'ball', transform: { position: [-8, -10] } },
      { id: 'ball', type: 'shape', shape: { kind: 'ellipse', size: [2 * R, 2 * R] }, fill: '#f0581e', transform: { position: path } },
      { id: 'stripes', type: 'shape', shape: { kind: 'path', d: 'M0,40H320M0,90H320M0,140H320M60,0V180M160,0V180M260,0V180' }, stroke: { color: '#56627a', width: 8 }, transform: { position: [0, 0] } },
    ] } },
  }, { baseDir: dir, output: join(dir, 'ball.mp4') });
  writeFileSync(join(dir, 'shot.json'), JSON.stringify({
    version: 1, main: 'shot', assets: { clip: { type: 'video', src: 'ball.mp4' } },
    compositions: { shot: { width: W, height: H, fps: 30, duration: N, layers: [{ id: 'clip', type: 'video', asset: 'clip' }, { id: 'txt', type: 'text', text: 'x' }] } },
  }));
});
after(closeBrowser);

/** Greyscale frames of a video, as one buffer per frame. */
function frames(file) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 });
  const out = [];
  for (let i = 0; i + W * H <= b.length; i += W * H) out.push(b.subarray(i, i + W * H));
  return out;
}

test('an AI matte follows the clicked object and lands in the scene as a hidden layer', { skip }, async () => {
  assert.ok(model, 'model available');
  const scene = join(dir, 'shot.json');
  const r = await matteInScene(scene, { layer: 'clip', at: valueAt(path, 0), cutout: 'remove', feather: 0 });
  assert.equal(r.name, 'matte1');
  assert.equal(r.frames, N);
  assert.deepEqual(r.held, []);
  const ms = frames(r.file);
  assert.equal(ms.length, N);
  for (const f of [0, 7, N - 1]) {
    const [cx, cy] = valueAt(path, f);
    const m = ms[f];
    let inside = 0, outside = 0, n = 0, sx = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - cx, y - cy), v = m[y * W + x];
      if (d < R - 4) inside += v > 128 ? 1 : 0, n++;
      else if (d > R + 6 && v > 128) outside++;
      if (v > 128) sx += x;
    }
    assert.ok(inside / n > 0.97, `frame ${f}: ball covered (${(inside / n).toFixed(2)})`);
    assert.ok(outside < 40, `frame ${f}: little outside the ball (${outside} px)`);
  }
  const saved = JSON.parse(readFileSync(scene, 'utf8'));
  assert.ok(validateScene(saved, { baseDir: dir }).ok);
  const layers = saved.compositions.shot.layers;
  const ml = layers.find((l) => l.id === 'matte1');
  assert.equal(ml.visible, false);
  assert.equal(ml.asset, 'matte1');
  assert.equal(saved.assets.matte1.src, 'clip-matte1.mp4');
  assert.deepEqual(layers.find((l) => l.id === 'clip').matte, { layer: 'matte1', mode: 'lumaInverted' });
  // Redoing it under the same name replaces the matte instead of adding another.
  await matteInScene(scene, { layer: 'clip', at: valueAt(path, 0), name: 'matte1', from: 0, to: 5 });
  const again = JSON.parse(readFileSync(scene, 'utf8')).compositions.shot.layers;
  assert.equal(again.filter((l) => l.id === 'matte1').length, 1);
  assert.equal(again.find((l) => l.id === 'matte1').out, 6);
});

test('matte refuses what it cannot do, before loading the model', async () => {
  const scene = join(dir, 'shot.json');
  await assert.rejects(matteInScene(scene, { layer: 'txt', at: [10, 10], write: false }), /a text; an AI matte needs a video layer/);
  await assert.rejects(matteInScene(scene, { layer: 'nope', at: [10, 10], write: false }), /no layer "nope"/);
  await assert.rejects(matteInScene(scene, { layer: 'clip', at: [10, 10], name: 'txt', write: false }), /"txt" exists and is not an AI matte/);
  await assert.rejects(matteInScene(scene, { layer: 'clip', at: [999, 10], write: false }), /outside the 320x180 video/);
});
