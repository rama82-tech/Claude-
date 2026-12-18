// strata restyle: apply looks (effect plugins such as film, flash, cinematic) to a photo, like a filter in a photo
// editor. Builds a one-layer scene the size of the photo, renders one frame, writes PNG (or JPG/WebP via ffmpeg).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { openEngine } from './engine.js';
import { imageSize } from './lottie.js';
import { readPlugin, checkParams } from './plugins.js';
import { FFMPEG } from './video.js';

export const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins');

/** Finds a look: a name of a plugin shipped in plugins/ (e.g. "film") or a path to a plugin file. */
export function findLook(look) {
  const file = existsSync(look) ? resolve(look) : join(PLUGIN_DIR, `${look}.json`);
  if (!existsSync(file)) throw new Error(`restyle: no look "${look}" (shipped looks: film, flash, cinematic, mono-grid, halftone, print, rgb-split, scanlines; or give a plugin file)`);
  const { def, errors } = readPlugin(file, look);
  if (errors.length) throw new Error(errors.join('\n'));
  return { file, def };
}

/** Turns "key=value" strings into params, read by the parameter's type. */
export function parseParams(def, pairs = []) {
  const params = {};
  for (const pair of pairs) {
    const i = pair.indexOf('=');
    if (i < 1) throw new Error(`restyle: --set expects name=value, got "${pair}"`);
    const name = pair.slice(0, i), raw = pair.slice(i + 1), p = def.params?.[name];
    if (!p) throw new Error(`restyle: "${def.name}" has no parameter "${name}" (it has: ${Object.keys(def.params ?? {}).join(', ')})`);
    params[name] = p.type === 'number' ? Number(raw) : p.type === 'vec2' ? raw.split(',').map(Number) : raw;
  }
  return params;
}

/**
 * A scene showing `photo` at its own size with `looks` applied in order.
 * @param {string} photo  path to the image
 * @param {{ look: string, params?: object }[]} looks
 */
export function lookScene(photo, looks, { baseDir = dirname(resolve(photo)), duration = 1, fps = 30 } = {}) {
  const [width, height] = imageSize(readFileSync(photo), photo);
  const assets = { photo: { type: 'image', src: relative(baseDir, resolve(photo)) } };
  const effects = looks.map(({ look, params = {} }, i) => {
    const { file, def } = findLook(look);
    const errors = checkParams(def, params, `looks[${i}].params`, look);
    if (errors.length) throw new Error(errors.join('\n'));
    assets[`look${i}`] = { type: 'effect', src: relative(baseDir, file) };
    return { type: 'plugin', plugin: `look${i}`, params };
  });
  return {
    version: 1, main: 'main', assets,
    compositions: { main: { width, height, fps, duration, layers: [{ id: 'photo', type: 'image', asset: 'photo', effects }] } },
  };
}

/** Restyles a photo and writes the result. @returns {{ out: string, width: number, height: number }} */
export async function restylePhoto(photo, looks, { out, frame = 0 } = {}) {
  const scene = lookScene(photo, looks);
  const { width, height } = scene.compositions.main;
  const target = resolve(out ?? photo.replace(/(\.[^.]+)?$/, `-${looks.map((l) => l.look.replace(/\W+/g, '')).join('-')}.png`));
  const engine = await openEngine(scene, { baseDir: dirname(resolve(photo)) });
  try {
    const png = await engine.renderPng(frame);
    if (extname(target).toLowerCase() === '.png') writeFileSync(target, png);
    else execFileSync(FFMPEG, ['-v', 'error', '-y', '-f', 'png_pipe', '-i', '-', '-q:v', '2', target], { input: png });
  } finally { await engine.close(); }
  return { out: target, width, height };
}
