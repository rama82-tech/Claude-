// Resolves a scene's assets on disk and builds the manifest the browser
// renderer loads them from. Video layers are pre-extracted to PNG frames.
import { stat, mkdtemp, rm } from 'node:fs/promises';
import { readPlugin } from './plugins.js';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeVideo, extractVideoFrames } from './video.js';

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
 * @param scene validated scene (defaults filled)
 * @param baseDir asset paths resolve against this
 * @param origin URL prefix for asset URLs ('' for same-origin paths)
 * @returns {Promise<{files: Record<string,string>, manifest: object, cleanup: () => Promise<void>}>}
 */
export async function prepareAssets(scene, baseDir, origin = '') {
  const files = {};
  for (const [id, a] of Object.entries(scene.assets)) {
    const file = resolve(baseDir, a.src);
    const s = await stat(file).catch(() => null);
    if (!s?.isFile()) throw new Error(`asset "${id}": file not found: ${file}`);
    files[id] = file;
  }
  let workDir = null;
  const cleanup = async () => { if (workDir) await rm(workDir, { recursive: true, force: true }); };
  const manifest = { assets: {} };
  const needs = videoNeeds(scene);
  try {
    for (const [id, a] of Object.entries(scene.assets)) {
      const entry = { type: a.type, url: `${origin}/asset/${encodeURIComponent(id)}` };
      if (a.type === 'font') Object.assign(entry, { family: a.family, weight: a.weight, style: a.style });
      if (a.type === 'effect') {
        const r = readPlugin(files[id], a.src);
        if (r.errors.length) throw new Error(`asset "${id}": ${r.errors.join('; ')}`);
        entry.def = r.def;
      }
      if (a.type === 'video') {
        const n = needs[id] ?? { fps: 30, seconds: 0 };
        workDir ??= await mkdtemp(join(tmpdir(), 'strata-'));
        const info = await probeVideo(files[id]);
        const outDir = join(workDir, id);
        const { count } = await extractVideoFrames(files[id], n.fps, Math.max(n.seconds, 1 / n.fps), outDir);
        if (count === 0) throw new Error(`asset "${id}": no frames could be decoded from ${files[id]}`);
        Object.assign(entry, { fps: n.fps, count, width: info.width, height: info.height, url: `${origin}/video/${encodeURIComponent(id)}/` });
        files[`video:${id}`] = outDir;
      }
      manifest.assets[id] = entry;
    }
  } catch (e) {
    await cleanup();
    throw e;
  }
  return { files, manifest, cleanup };
}

// three.js package root, served to the renderer page at /three/ (see the import map in index.html).
export const THREE_DIR = dirname(dirname(fileURLToPath(import.meta.resolve('three'))));

// polygon-clipping (cutting shapes), served to the renderer page as a classic script at /vendor/.
export const CLIPPER_FILE = fileURLToPath(import.meta.resolve('polygon-clipping').replace(/[^/]*$/, 'polygon-clipping.umd.min.js'));

/** Maps a request path split into parts (['asset', id], ['video', id, 'N.png'] or ['three', ...path]) to a file, or null. */
export function assetFile(files, parts) {
  if (parts[0] === 'vendor' && parts[1] === 'polygon-clipping.js') return CLIPPER_FILE;
  if (parts[0] === 'three') {
    const f = resolve(THREE_DIR, ...parts.slice(1));
    return f.startsWith(THREE_DIR + sep) ? f : null;
  }
  if (parts[0] === 'asset') return files[parts[1]] ?? null;
  if (parts[0] === 'video' && files[`video:${parts[1]}`]) return join(files[`video:${parts[1]}`], `${parseInt(parts[2], 10)}.png`);
  return null;
}
