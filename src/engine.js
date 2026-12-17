// Node side of the renderer: validates the scene, resolves assets, drives a
// headless Chromium page that draws frames with Canvas 2D.
import { chromium } from 'playwright-core';
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScene } from './validate.js';
import { probeVideo, extractVideoFrames } from './video.js';

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'http://strata.local';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
};

export class SceneError extends Error {
  constructor(errors) {
    super(`scene is invalid:\n  ${errors.join('\n  ')}`);
    this.errors = errors;
  }
}

let browserPromise = null;
function getBrowser() {
  browserPromise ??= chromium.launch({
    executablePath: process.env.STRATA_CHROMIUM_PATH || undefined,
    args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb', '--disable-gpu'],
  }).catch((e) => {
    browserPromise = null;
    throw new Error(`could not start Chromium (set STRATA_CHROMIUM_PATH or run "npx playwright install chromium"): ${e.message}`);
  });
  return browserPromise;
}

/** Closes the shared browser. Call once when the process is done rendering. */
export async function closeBrowser() {
  if (!browserPromise) return;
  const b = await browserPromise.catch(() => null);
  browserPromise = null;
  await b?.close();
}

/** Throws SceneError if invalid; otherwise returns the scene with defaults filled. */
export function checkScene(raw) {
  const r = validateScene(raw);
  if (!r.ok) throw new SceneError(r.errors);
  return r.scene;
}

// fps each video asset is sampled at = highest fps of any composition using it.
function videoNeeds(scene) {
  const needs = {};
  for (const comp of Object.values(scene.compositions)) {
    for (const l of comp.layers) {
      if (l.type !== 'video') continue;
      const n = (needs[l.asset] ??= { fps: 0, seconds: 0 });
      n.fps = Math.max(n.fps, comp.fps);
      n.seconds = Math.max(n.seconds, (l.out - l.startOffset) / comp.fps);
    }
  }
  return needs;
}

/**
 * @param {object} rawScene scene JSON (validated here)
 * @param {{baseDir?: string}} opts asset paths resolve against baseDir
 */
export async function openEngine(rawScene, { baseDir = process.cwd() } = {}) {
  const scene = checkScene(rawScene);
  const files = {};
  for (const [id, a] of Object.entries(scene.assets)) {
    const file = resolve(baseDir, a.src);
    const s = await stat(file).catch(() => null);
    if (!s?.isFile()) throw new Error(`asset "${id}": file not found: ${file}`);
    files[id] = file;
  }

  let workDir = null;
  const manifest = { assets: {} };
  const needs = videoNeeds(scene);
  for (const [id, a] of Object.entries(scene.assets)) {
    const entry = { type: a.type, url: `${ORIGIN}/asset/${encodeURIComponent(id)}` };
    if (a.type === 'font') Object.assign(entry, { family: a.family, weight: a.weight, style: a.style });
    if (a.type === 'video') {
      const n = needs[id] ?? { fps: 30, seconds: 0 };
      workDir ??= await mkdtemp(join(tmpdir(), 'strata-'));
      const info = await probeVideo(files[id]);
      const outDir = join(workDir, id);
      const { count } = await extractVideoFrames(files[id], n.fps, Math.max(n.seconds, 1 / n.fps), outDir);
      if (count === 0) throw new Error(`asset "${id}": no frames could be decoded from ${files[id]}`);
      Object.assign(entry, { fps: n.fps, count, width: info.width, height: info.height, url: `${ORIGIN}/video/${encodeURIComponent(id)}/` });
      files[`video:${id}`] = outDir;
    }
    manifest.assets[id] = entry;
  }

  const browser = await getBrowser();
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    let file = null;
    if (parts[0] === 'src') {
      file = resolve(SRC_DIR, ...parts.slice(1));
      if (!file.startsWith(SRC_DIR + sep)) file = null;
    } else if (parts[0] === 'asset') file = files[parts[1]];
    else if (parts[0] === 'video' && files[`video:${parts[1]}`]) file = join(files[`video:${parts[1]}`], `${parseInt(parts[2], 10)}.png`);
    if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, body: await readFile(file), contentType: MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' });
  });

  const fail = (e) => {
    const extra = pageErrors.length ? ` (page errors: ${pageErrors.join('; ')})` : '';
    return new Error(`${e.message.replace(/^page\.evaluate: /, '')}${extra}`);
  };

  try {
    await page.goto(`${ORIGIN}/src/renderer/index.html`);
    await page.waitForFunction(() => window.strata, null, { timeout: 15000 });
    await page.evaluate(([s, m]) => window.strata.init(s, m), [scene, manifest]);
  } catch (e) {
    await context.close();
    if (workDir) await rm(workDir, { recursive: true, force: true });
    throw fail(e);
  }

  const decode = (dataUrl) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const main = scene.compositions[scene.main];

  return {
    scene,
    comp: main,
    /** PNG of one frame of the main composition. */
    async renderPng(frame, { scale = 1 } = {}) {
      try {
        return decode(await page.evaluate(([f, s]) => window.strata.renderPng(f, s), [frame, scale]));
      } catch (e) { throw fail(e); }
    },
    /** One PNG grid of the given frames, each labelled with its frame number. */
    async contactSheet(frames, { scale = 0.5, columns } = {}) {
      try {
        return decode(await page.evaluate(([fs, s, c]) => window.strata.contactSheet(fs, s, c), [frames, scale, columns ?? null]));
      } catch (e) { throw fail(e); }
    },
    async close() {
      await context.close();
      if (workDir) await rm(workDir, { recursive: true, force: true });
    },
  };
}
