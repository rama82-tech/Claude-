// Node side of the renderer: validates the scene, resolves assets, drives a
// headless Chromium page that draws frames with Canvas 2D.
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScene } from './validate.js';
import { prepareAssets, assetFile } from './assets.js';

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'http://strata.local';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.json': 'application/json',
};

export class SceneError extends Error {
  constructor(errors) {
    super(`scene is invalid:\n  ${errors.join('\n  ')}`);
    this.errors = errors;
  }
}

let browserPromise = null;
export function getBrowser() {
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
export function checkScene(raw, baseDir) {
  const r = validateScene(raw, { baseDir });
  if (!r.ok) throw new SceneError(r.errors);
  return r.scene;
}

/**
 * @param {object} rawScene scene JSON (validated here)
 * @param {{baseDir?: string}} opts asset paths resolve against baseDir
 */
export async function openEngine(rawScene, { baseDir = process.cwd() } = {}) {
  const scene = checkScene(rawScene, baseDir);
  const prepared = await prepareAssets(scene, baseDir, ORIGIN);
  const { files, manifest } = prepared;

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
    } else file = assetFile(files, parts);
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
    await prepared.cleanup();
    throw fail(e);
  }

  const decode = (dataUrl) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  const main = scene.compositions[scene.main];

  return {
    scene,
    comp: main,
    page, // the renderer page (tests inspect window.strata through it)
    /** PNG of one frame of the main composition. */
    async renderPng(frame, { scale = 1 } = {}) {
      try {
        return decode(await page.evaluate(([f, s]) => window.strata.renderPng(f, s), [frame, scale]));
      } catch (e) { throw fail(e); }
    },
    /** One frame as raw half-float RGBA (rgbaf16le), for scenes with bitDepth 16. */
    async renderRaw(frame, { scale = 1 } = {}) {
      try {
        return Buffer.from(await page.evaluate(([f, s]) => window.strata.renderRaw(f, s), [frame, scale]), 'base64');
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
      await prepared.cleanup();
    },
  };
}
