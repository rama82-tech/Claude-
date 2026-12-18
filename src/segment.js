// AI object selection: Google's MediaPipe interactive segmenter ("magic touch", Apache-2.0) runs in the headless
// Chromium that renders scenes. Given an image and one point on an object, it returns how sure it is, per pixel,
// that the pixel belongs to that object. The model (about 6 MB) is downloaded once into a cache folder.
import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { getBrowser } from './engine.js';

const require = createRequire(import.meta.url);
const TASKS = dirname(require.resolve('@mediapipe/tasks-vision'));
const ORIGIN = 'http://strata-ai.local';
export const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite';
export const MODEL_DIR = process.env.STRATA_MODELS || join(homedir(), '.cache', 'strata', 'models');

/** Path of the segmentation model, downloading it on first use. */
export async function modelFile() {
  const file = join(MODEL_DIR, 'magic_touch.tflite');
  if (existsSync(file)) return file;
  mkdirSync(MODEL_DIR, { recursive: true });
  const tmp = `${file}.part`;
  try {
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  } catch {
    // Node's fetch ignores HTTPS_PROXY; curl honours it.
    try { execFileSync('curl', ['-sfL', '-o', tmp, MODEL_URL], { stdio: 'ignore' }); } catch (e) {
      throw new Error(`could not download the segmentation model from ${MODEL_URL} (${e.message}). Download it yourself into ${MODEL_DIR}, or set STRATA_MODELS to a folder holding magic_touch.tflite`);
    }
  }
  renameSync(tmp, file);
  return file;
}

const PAGE = `<!doctype html><script type="module">
import { FilesetResolver, InteractiveSegmenter } from '${ORIGIN}/tasks/vision_bundle.mjs';
const files = await FilesetResolver.forVisionTasks('${ORIGIN}/tasks/wasm');
const seg = await InteractiveSegmenter.createFromOptions(files, {
  baseOptions: { modelAssetPath: '${ORIGIN}/model.tflite', delegate: 'CPU' },
  outputCategoryMask: false, outputConfidenceMasks: true,
});
const canvas = new OffscreenCanvas(1, 1), ctx = canvas.getContext('2d', { willReadFrequently: true });
// rgba: base64 of width*height*4 bytes; point in pixels. Returns base64 of width*height confidence bytes (0..255).
window.segment = (b64, width, height, x, y) => {
  const bytes = Uint8ClampedArray.from(atob(b64), (c) => c.charCodeAt(0));
  canvas.width = width; canvas.height = height;
  ctx.putImageData(new ImageData(bytes, width, height), 0, 0);
  let out;
  seg.segment(canvas, { keypoint: { x: x / width, y: y / height } }, (r) => {
    const m = r.confidenceMasks[0], f = m.getAsFloat32Array();
    const u = new Uint8Array(f.length);
    for (let i = 0; i < f.length; i++) u[i] = Math.max(0, Math.min(255, Math.round(f[i] * 255)));
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    out = { mask: btoa(s), width: m.width, height: m.height };
    m.close();
  });
  return out;
};
window.ready = true;
</script>`;

/** Opens the segmenter. @returns {{ segment(rgba: Uint8Array, w, h, [x, y]): Promise<Uint8Array>, close(): Promise<void> }} */
export async function openSegmenter() {
  const model = await modelFile();
  const browser = await getBrowser();
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.STRATA_DEBUG) page.on('console', (m) => console.error('[segmenter]', m.text()));
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (path === '/model.tflite') return route.fulfill({ contentType: 'application/octet-stream', body: await readFile(model) });
    if (path.startsWith('/tasks/')) {
      const file = join(TASKS, path.slice('/tasks/'.length));
      if (!file.startsWith(TASKS) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
      const type = file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
      return route.fulfill({ contentType: type, body: await readFile(file) });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto(`${ORIGIN}/`);
  try {
    await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  } catch {
    await context.close();
    throw new Error(`the segmentation model did not start${errors.length ? `: ${errors.join('; ')}` : ''}`);
  }
  return {
    async segment(rgba, width, height, [x, y]) {
      const r = await page.evaluate(([b, w, h, px, py]) => window.segment(b, w, h, px, py), [Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength).toString('base64'), width, height, x, y]);
      if (!r) throw new Error(`segmentation failed${errors.length ? `: ${errors.join('; ')}` : ''}`);
      if (r.width !== width || r.height !== height) throw new Error(`mask came back ${r.width}x${r.height}, expected ${width}x${height}`);
      return new Uint8Array(Buffer.from(r.mask, 'base64'));
    },
    close: () => context.close(),
  };
}
