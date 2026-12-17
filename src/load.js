import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

/** Reads a scene file. @returns {Promise<{raw: object, baseDir: string}>} */
export async function loadScene(path) {
  const file = resolve(path);
  let text;
  try { text = await readFile(file, 'utf8'); } catch (e) { throw new Error(`${path}: cannot read file (${e.code ?? e.message})`); }
  try { return { raw: JSON.parse(text), baseDir: dirname(file) }; } catch (e) { throw new Error(`${path}: invalid JSON: ${e.message}`); }
}
