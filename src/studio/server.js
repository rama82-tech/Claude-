// Strata Studio server: serves the editor, reads/validates/saves the scene
// file, pushes external edits (e.g. from an agent) to the browser, renders.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync, watch } from 'node:fs';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScene } from '../validate.js';
import { prepareAssets, assetFile } from '../assets.js';
import { renderScene } from '../render.js';
import { closeBrowser } from '../engine.js';

const SRC_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.json': 'application/json',
};

/**
 * @param {string} scenePath scene JSON file (must exist)
 * @param {{port?: number, host?: string}} opts port 0 picks a free port
 * @returns {Promise<{url: string, close: () => Promise<void>}>}
 */
export async function startStudio(scenePath, { port = 4173, host = '127.0.0.1' } = {}) {
  const file = resolve(scenePath);
  const baseDir = dirname(file);
  let lastText = await readFile(file, 'utf8');
  let assets = { key: null, files: {}, manifest: { assets: {} }, cleanup: async () => {}, error: null };
  const clients = new Set();

  async function refreshAssets(scene) {
    const key = JSON.stringify(scene.assets ?? {});
    if (key === assets.key) return;
    await assets.cleanup();
    try {
      const p = await prepareAssets(scene, baseDir, '');
      assets = { key, ...p, error: null };
    } catch (e) {
      assets = { key, files: {}, manifest: { assets: {} }, cleanup: async () => {}, error: e.message };
    }
  }

  async function snapshot(text) {
    let raw;
    try { raw = JSON.parse(text); } catch (e) {
      return { file: basename(file), text, scene: null, errors: [`invalid JSON: ${e.message}`], warnings: [], manifest: assets.manifest };
    }
    const v = validateScene(raw, { baseDir });
    if (v.ok) await refreshAssets(v.scene);
    const errors = [...v.errors, ...(v.ok && assets.error ? [assets.error] : [])];
    return { file: basename(file), text, scene: raw, errors, warnings: v.warnings, manifest: assets.manifest };
  }

  function send(event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) c.write(msg);
  }

  // Watch the directory (editors and agents often replace the file atomically).
  let debounce = null;
  const watcher = watch(baseDir, (_, name) => {
    if (name && name !== basename(file)) return;
    clearTimeout(debounce);
    debounce = setTimeout(async () => {
      const text = await readFile(file, 'utf8').catch(() => null);
      if (text === null || text === lastText) return;
      lastText = text;
      send('changed', await snapshot(text));
    }, 60);
  });

  const body = async (req) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  };
  const json = (res, status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const serveFile = async (res, f) => {
    if (!f || !existsSync(f)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[extname(f).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(f));
  };
  let rendering = false;

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (url.pathname === '/') return serveFile(res, join(SRC_DIR, 'studio', 'index.html'));
      if (parts[0] === 'src') {
        const f = resolve(SRC_DIR, ...parts.slice(1));
        return serveFile(res, f.startsWith(SRC_DIR + sep) ? f : null);
      }
      if (parts[0] === 'asset' || parts[0] === 'video' || parts[0] === 'three' || parts[0] === 'vendor') return serveFile(res, assetFile(assets.files, parts));

      if (url.pathname === '/api/scene' && req.method === 'GET') return json(res, 200, await snapshot(lastText));
      if (url.pathname === '/api/scene' && req.method === 'PUT') {
        const { scene } = await body(req);
        const v = validateScene(scene, { baseDir });
        if (!v.ok) return json(res, 422, { errors: v.errors });
        const text = JSON.stringify(scene, null, 2) + '\n';
        lastText = text;
        await writeFile(file, text);
        await refreshAssets(v.scene);
        return json(res, 200, { ok: true, warnings: v.warnings, manifest: assets.manifest, assetError: assets.error });
      }
      if (url.pathname === '/api/validate' && req.method === 'POST') {
        const { scene } = await body(req);
        const v = validateScene(scene, { baseDir });
        return json(res, 200, { ok: v.ok, errors: v.errors, warnings: v.warnings });
      }
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': hello\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (url.pathname === '/api/render' && req.method === 'POST') {
        if (rendering) return json(res, 409, { error: 'a render is already running' });
        const { output, from, to, scale } = await body(req);
        if (!output) return json(res, 400, { error: 'output is required' });
        rendering = true;
        try {
          const out = resolve(baseDir, output) + (output.endsWith('/') ? '/' : '');
          const r = await renderScene(JSON.parse(lastText), {
            baseDir, output: out, from, to, scale,
            onProgress: (done, total) => send('render', { done, total }),
          });
          send('render', { done: r.frames, total: r.frames, output: r.output });
          return json(res, 200, r);
        } catch (e) {
          send('render', { error: e.message });
          return json(res, 500, { error: e.message });
        } finally {
          rendering = false;
        }
      }
      if (url.pathname === '/api/track' && req.method === 'POST') {
        if (rendering) return json(res, 409, { error: 'busy rendering' });
        const { comp, layer, at, from, to, name } = await body(req);
        rendering = true;
        try {
          const { trackInScene } = await import('../track.js');
          const r = await trackInScene(file, { comp, layer, at, from, to, name, onProgress: (done, total) => send('track', { done, total }) });
          const text = await readFile(file, 'utf8');
          lastText = text;
          send('changed', await snapshot(text));
          return json(res, 200, { name: r.name, frames: r.frames, lowConfidence: r.lowConfidence });
        } catch (e) {
          return json(res, 400, { error: e.message });
        } finally {
          rendering = false;
        }
      }
      if (url.pathname === '/api/text-to-shapes' && req.method === 'POST') {
        const { comp, layer } = await body(req);
        try {
          const { textToShapes } = await import('../textshapes.js');
          const r = textToShapes(JSON.parse(await readFile(file, 'utf8')), { comp, layer, baseDir });
          const text = JSON.stringify(r.scene, null, 2) + '\n';
          lastText = text;
          await writeFile(file, text);
          send('changed', await snapshot(text));
          return json(res, 200, { layers: r.layers, warnings: r.warnings });
        } catch (e) {
          return json(res, 400, { error: e.message });
        }
      }
      if ((url.pathname === '/api/matte' || url.pathname === '/api/fill') && req.method === 'POST') {
        if (rendering) return json(res, 409, { error: 'busy rendering' });
        const { comp, layer, at, from, name, matte } = await body(req);
        rendering = true;
        try {
          let out;
          if (url.pathname === '/api/matte') {
            const { matteInScene } = await import('../matte.js');
            const r = await matteInScene(file, { comp, layer, at, from, name, onProgress: (done, total) => send('track', { done, total, what: 'Selecting' }) });
            out = { name: r.name, frames: r.frames, held: r.held };
          } else {
            const { fillInScene } = await import('../fill.js');
            const r = await fillInScene(file, { comp, layer, matte, onProgress: (stage, done, total) => send('track', { done, total, what: stage === 'align' ? 'Lining up' : 'Filling' }) });
            out = { name: r.name, frames: r.frames, filled: r.filled, invented: r.invented };
          }
          const text = await readFile(file, 'utf8');
          lastText = text;
          send('changed', await snapshot(text));
          return json(res, 200, out);
        } catch (e) {
          return json(res, 400, { error: e.message });
        } finally {
          rendering = false;
        }
      }
      res.writeHead(404);
      res.end('not found');
    } catch (e) {
      json(res, 500, { error: e.message });
    }
  });

  await new Promise((ok, fail) => server.once('error', fail).listen(port, host, ok));
  const addr = server.address();
  return {
    url: `http://${host}:${addr.port}/`,
    async close() {
      watcher.close();
      for (const c of clients) c.end();
      clients.clear();
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      await assets.cleanup();
      await closeBrowser();
    },
  };
}
