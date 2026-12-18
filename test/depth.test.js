import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { renderScene, ditherTo8, ditherToYuv420 } from '../src/render.js';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { tmp } from './helpers/png.js';

const dir = tmp();
const W = 480, H = 270;
// A dim glow: a soft falloff over a few dozen 8-bit levels, where banding shows first.
const glow = (bitDepth) => ({
  version: 1, main: 'm', ...(bitDepth ? { bitDepth } : {}), compositions: { m: { width: W, height: H, fps: 30, duration: 2, background: '#0a0c12', layers: [
    { id: 'glow', type: 'shape', shape: { kind: 'ellipse', size: [250, 250] }, fill: '#2a3550', transform: { position: [W / 2, H / 2] }, effects: [{ type: 'blur', radius: 80 }] },
  ] } },
});
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', ...args], { maxBuffer: 1 << 28 });
after(closeBrowser);

test('bitDepth is 8 or 16', () => {
  assert.ok(validateScene(glow(16)).ok);
  const r = validateScene({ ...glow(), bitDepth: 32 });
  assert.ok(!r.ok && r.errors.some((e) => e.startsWith('bitDepth')), r.errors.join('\n'));
});

test('16-bit frames hold far finer steps than 8-bit ones', async () => {
  for (const b of [8, 16]) await renderScene(glow(b), { baseDir: dir, output: join(dir, `png${b}/`), to: 1 });
  const levels = (b) => {
    const p = ff(['-i', join(dir, `png${b}`, '00000.png'), '-f', 'rawvideo', '-pix_fmt', 'rgba64le', '-']);
    const s = new Set();
    for (let x = 0; x < W / 2; x++) s.add(p.readUInt16LE(((H / 2) * W + x) * 8 + 4));
    return s.size;
  };
  assert.match(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', join(dir, 'png16', '00000.png')]).toString(), /rgba64be/);
  const l8 = levels(8), l16 = levels(16);
  assert.ok(l16 > 1.8 * l8, `blue levels across the falloff: 8-bit ${l8}, 16-bit ${l16}`);
});

test('a 16-bit scene renders to MP4 without banding', async () => {
  for (const b of [8, 16]) await renderScene(glow(b), { baseDir: dir, output: join(dir, `g${b}.mp4`), to: 1 });
  // The eye blends fine noise and sees steady steps: compare the luma plane with the ideal (from 16-bit frames),
  // both blurred a little. Bands survive the blur; dither does not.
  const truth = ff(['-i', join(dir, 'png16', '00000.png'), '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-']);
  const tv = (x, y, c) => truth.readUInt16LE((y * W + x) * 6 + 2 * c) / 65535;
  const ideal = (x, y) => 16 + 65.481 * tv(x, y, 0) + 128.553 * tv(x, y, 1) + 24.966 * tv(x, y, 2);
  const R = 3, blur = (get, x, y) => { let s = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) s += get(x + i, y + j); return s / (2 * R + 1) ** 2; };
  const err = (b) => {
    const m = ff(['-i', join(dir, `g${b}.mp4`), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-']);
    let e = 0, n = 0;
    for (let y = 20; y < H - 20; y += 2) for (let x = 20; x < W - 20; x += 2) { e += (blur((a, c) => m[c * W + a], x, y) - blur(ideal, x, y)) ** 2; n++; }
    return Math.sqrt(e / n);
  };
  const e8 = err(8), e16 = err(16);
  assert.ok(e16 < 0.3 && e16 < 0.6 * e8, `banding error in 8-bit steps: 8-bit ${e8.toFixed(3)}, 16-bit ${e16.toFixed(3)}`);
});

test('OpenEXR frames from a 16-bit scene; 8-bit scenes are told to switch', async () => {
  const r = await renderScene(glow(16), { baseDir: dir, output: join(dir, 'exr/'), frames: 'exr' });
  assert.equal(r.format, 'exr');
  assert.deepEqual(readdirSync(join(dir, 'exr')).sort(), ['00000.exr', '00001.exr']);
  assert.match(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,pix_fmt', '-of', 'csv=p=0', join(dir, 'exr', '00000.exr')]).toString(), /exr,gbrapf32le/);
  await assert.rejects(renderScene(glow(), { baseDir: dir, output: join(dir, 'exr8/'), frames: 'exr' }), /need "bitDepth": 16/);
  const mov = await renderScene(glow(16), { baseDir: dir, output: join(dir, 'g.mov'), to: 1 });
  assert.equal(mov.bitDepth, 16);
  assert.match(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', join(dir, 'g.mov')]).toString(), /yuva444p1[02]le/);
});

test('16-bit compositing looks the same as 8-bit apart from the steps: 3D, keying, puppet and blur passes', async () => {
  const scene = (bitDepth) => ({
    version: 1, main: 'm', bitDepth, compositions: { m: { width: 240, height: 160, fps: 30, duration: 4, background: '#304050', motionBlur: { samples: 4, shutter: 180 }, layers: [
      { id: 'mark', type: 'shape', shape: { kind: 'rect', size: [60, 40] }, fill: '#00b140', stroke: { color: '#ff3366', width: 6 }, effects: [{ type: 'chromaKey', color: '#00b140' }], transform: { position: [60, 40] } },
      { id: 'bend', type: 'shape', shape: { kind: 'rect', size: [80, 30] }, fill: '#ffcc33', transform: { position: [170, 40] },
        puppet: { pins: [{ at: [0, 15] }, { at: [80, 15], position: { keyframes: [{ t: 0, v: [80, 15] }, { t: 3, v: [80, 35] }] } }] } },
      { id: 'mover', type: 'shape', shape: { kind: 'ellipse', size: [30, 30] }, fill: '#ff3366', motionBlur: true, transform: { position: { keyframes: [{ t: 0, v: [20, 120] }, { t: 3, v: [220, 120] }] } } },
      { id: 'box', type: 'scene3d', camera: { position: [0, 0, 5] }, lights: [{ type: 'directional', position: [1, 2, 3] }],
        objects: [{ id: 'b', geometry: { type: 'box' }, material: { color: '#66ccff' }, rotation: [20, 30, 0] }] },
    ] } },
  });
  const px = [];
  for (const b of [8, 16]) {
    const e = await openEngine(scene(b));
    px.push(execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { input: await e.renderPng(2), maxBuffer: 1 << 28 }));
    await e.close();
  }
  let s = 0;
  for (let i = 0; i < px[0].length; i++) s += Math.abs(px[0][i] - px[1][i]);
  const mean = s / px[0].length;
  assert.ok(mean < 1.5, `mean difference ${mean.toFixed(2)} levels`);
  // the 3D box is there (not lost on the way back from WebGL)
  const c = ((80 * 240) + 120) * 4;
  assert.ok(px[1][c + 2] > px[1][c] + 40, `blue box at the centre: ${[...px[1].subarray(c, c + 4)]}`);
});

test('colour adjust keeps 16-bit precision and matches the 8-bit look', async () => {
  const scene = (bitDepth) => ({
    version: 1, main: 'm', bitDepth, compositions: { m: { width: 200, height: 100, fps: 30, duration: 1, background: '#101820', layers: [
      { id: 'a', type: 'shape', shape: { kind: 'rect', size: [180, 80] }, fill: '#c86432', transform: { position: [100, 50], opacity: 80 },
        effects: [{ type: 'blur', radius: 30 }, { type: 'adjust', brightness: 140, contrast: 130, saturation: 60, hueRotate: 40 }] },
      { id: 'dim', type: 'shape', shape: { kind: 'ellipse', size: [200, 200] }, fill: '#1a2233', transform: { position: [100, 50] },
        effects: [{ type: 'blur', radius: 60 }, { type: 'adjust', brightness: 400 }] },
    ] } },
  });
  const px = [], raws = [];
  for (const b of [8, 16]) {
    const e = await openEngine(scene(b));
    px.push(execFileSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { input: await e.renderPng(0), maxBuffer: 1 << 28 }));
    if (b === 16) raws.push(await e.renderRaw(0));
    await e.close();
  }
  let s = 0;
  for (let i = 0; i < px[0].length; i++) s += Math.abs(px[0][i] - px[1][i]);
  assert.ok(s / px[0].length < 2, `mean difference ${(s / px[0].length).toFixed(2)} levels`);
  // a dim sky brightened 4x as a whole (a precomp with an adjust): 16-bit keeps the fine steps through the adjust
  const sky = { version: 1, main: 'm', bitDepth: 16, compositions: {
    light: { width: 400, height: 50, fps: 30, duration: 1, background: '#07090f', layers: [
      { id: 'g', type: 'shape', shape: { kind: 'ellipse', size: [300, 300] }, fill: '#2b2433', transform: { position: [200, 25] }, effects: [{ type: 'blur', radius: 120 }] }] },
    m: { width: 400, height: 50, fps: 30, duration: 1, layers: [{ id: 'l', type: 'precomp', composition: 'light', effects: [{ type: 'adjust', brightness: 400 }] }] },
  } };
  const e = await openEngine(sky);
  const raw = await e.renderRaw(0);
  await e.close();
  const u = new Uint16Array(raw.buffer, raw.byteOffset, raw.length / 2), seen = new Set();
  for (let x = 0; x < 400; x++) seen.add(u[(25 * 400 + x) * 4 + 2]);
  assert.ok(seen.size >= 15, `${seen.size} distinct values along the row (an 8-bit adjust leaves about 4)`);
});

test('dither is unbiased: averaged over frames it lands on the exact value', () => {
  const v = 0.5011; // between two 8-bit steps (127.78)
  const half = Buffer.alloc(8 * 64);
  const h = 0x3800 + Math.round((v / 0.5 - 1) * 1024); // half-float bits of v (exponent for 0.5..1)
  for (let i = 0; i < 64 * 4; i++) half.writeUInt16LE(i % 4 === 3 ? 0x3c00 : h, i * 2);
  const exact = (0.5 * (1 + (h - 0x3800) / 1024)) * 255;
  let s = 0, n = 0;
  for (let f = 0; f < 200; f++) { const o = ditherTo8(half, f); for (let i = 0; i < o.length; i += 4) { s += o[i]; n++; } }
  assert.ok(Math.abs(s / n - exact) < 0.05, `mean ${(s / n).toFixed(3)} vs ${exact.toFixed(3)}`);
  const y = ditherToYuv420(half, 8, 8, 0);
  assert.equal(y.length, 8 * 8 + 2 * 16);
});
