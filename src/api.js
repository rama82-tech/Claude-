// Strata as a library, for scripts (`strata run script.mjs`) and other Node programs:
//   import * as strata from 'strata';
// Everything here works on scene files or scene objects; nothing needs the CLI.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export { loadScene } from './load.js';
export { validateScene, sceneJsonSchema } from './validate.js';
export { renderScene } from './render.js';
export { previewScene } from './preview.js';
export { openEngine, closeBrowser } from './engine.js';
export { resolveControls, describeControls, parseSets } from './controls.js';
export { renderBatch, planBatch, parseCsv, readRows } from './batch.js';
export { trackInScene } from './track.js';
export { matteInScene } from './matte.js';
export { fillInScene } from './fill.js';
export { exportLottie } from './lottie.js';
export { importPsd } from './psd.js';
export { restylePhoto } from './restyle.js';

/** Reads a scene file as a plain object (no validation). */
export async function readScene(file) {
  return JSON.parse(await readFile(resolve(file), 'utf8'));
}

/** Writes a scene object to a file, pretty-printed. */
export async function saveScene(file, scene) {
  await writeFile(resolve(file), JSON.stringify(scene, null, 2) + '\n');
  return resolve(file);
}
