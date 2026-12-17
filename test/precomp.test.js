import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { openEngine, closeBrowser } from '../src/engine.js';
import { extractVideoFrames } from '../src/video.js';
import { decode, pixel, near, tmp, scene } from './helpers/png.js';

after(closeBrowser);
async function frame(s, f = 0, baseDir) {
  const e = await openEngine(s, { baseDir });
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}

test('precomp shows nested comp at nested time', async () => {
  const s = scene([{ id: 'p', type: 'precomp', composition: 'inner', startOffset: 5 }], {
    compositions: {
      inner: { width: 64, height: 64, fps: 30, duration: 30, layers: [
        { id: 'r', type: 'solid', color: '#ff0000', in: 0, out: 3 },
        { id: 'g', type: 'solid', color: '#00ff00', in: 3, out: 30 },
      ] },
    },
  });
  assert.ok(near(pixel(await frame(s, 6), 10, 10), [255, 0, 0, 255]), 'inner frame 1 is red');
  assert.ok(near(pixel(await frame(s, 9), 10, 10), [0, 255, 0, 255]), 'inner frame 4 is green');
  assert.ok(near(pixel(await frame(s, 2), 10, 10), [0, 0, 0, 255]), 'before startOffset: nothing');
});

test('precomp can be transformed like any layer', async () => {
  const s = scene([{ id: 'p', type: 'precomp', composition: 'inner', transform: { scale: [50, 50] } }], {
    compositions: { inner: { width: 64, height: 64, fps: 30, duration: 30, layers: [{ id: 'w', type: 'solid', color: '#ffffff' }] } },
  });
  const p = await frame(s, 0);
  assert.ok(near(pixel(p, 32, 32), [255, 255, 255, 255]));
  assert.ok(near(pixel(p, 5, 5), [0, 0, 0, 255]));
});

// 2s video: first second red, second second blue.
function makeVideo(dir) {
  const file = join(dir, 'clip.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=red:s=32x32:r=30:d=1',
    '-f', 'lavfi', '-i', 'color=c=blue:s=32x32:r=30:d=1',
    '-filter_complex', '[0][1]concat=n=2:v=1', '-pix_fmt', 'yuv420p', file]);
  return file;
}

test('extractVideoFrames samples at fps', async () => {
  const dir = tmp();
  const { count } = await extractVideoFrames(makeVideo(dir), 10, 2, join(dir, 'frames'));
  assert.ok(count >= 19 && count <= 21, `count=${count}`);
});

test('video layer shows the frame for the current time', async () => {
  const dir = tmp();
  makeVideo(dir);
  const s = scene([{ id: 'v', type: 'video', asset: 'clip', transform: { scale: [200, 200] } }], {
    assets: { clip: { type: 'video', src: 'clip.mp4' } },
  });
  s.compositions.main.duration = 60;
  const red = pixel(await frame(s, 5, dir), 32, 32);
  const blue = pixel(await frame(s, 45, dir), 32, 32);
  assert.ok(red[0] > 200 && red[2] < 60, `red=${red}`);
  assert.ok(blue[2] > 200 && blue[0] < 60, `blue=${blue}`);
});
