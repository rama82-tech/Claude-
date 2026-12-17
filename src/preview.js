// Stills for checking work: individual frames plus one labelled contact sheet.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openEngine } from './engine.js';

/** n evenly spaced frames from 0 to duration-1. */
export function defaultFrames(duration, n = 6) {
  if (duration <= n) return [...Array(duration).keys()];
  return [...new Set([...Array(n).keys()].map((i) => Math.round((i * (duration - 1)) / (n - 1))))];
}

/**
 * @param {object} raw scene JSON
 * @param {{baseDir?: string, frames?: number[], outDir?: string|null, sheet?: boolean, scale?: number, columns?: number}} opts
 *   outDir null = do not write files, only return buffers.
 * @returns {Promise<{frames: number[], files: string[], sheet: string|null, sheetPng: Buffer|null, pngs: Buffer[]}>}
 */
export async function previewScene(raw, { baseDir, frames, outDir = null, sheet = true, scale = 0.5, columns } = {}) {
  const engine = await openEngine(raw, { baseDir });
  try {
    const dur = engine.comp.duration;
    frames ??= defaultFrames(dur);
    for (const f of frames) {
      if (!(Number.isFinite(f) && f >= 0 && f < dur)) throw new Error(`frame ${f} is outside 0..${dur - 1}`);
    }
    const pngs = [];
    for (const f of frames) pngs.push(await engine.renderPng(f, { scale }));
    const sheetPng = sheet ? await engine.contactSheet(frames, { scale: Math.min(scale, 0.5), columns }) : null;
    const files = [];
    let sheetFile = null;
    if (outDir) {
      await mkdir(outDir, { recursive: true });
      for (let i = 0; i < frames.length; i++) {
        const p = join(outDir, `frame_${String(frames[i]).padStart(5, '0')}.png`);
        await writeFile(p, pngs[i]);
        files.push(p);
      }
      if (sheetPng) await writeFile((sheetFile = join(outDir, 'sheet.png')), sheetPng);
    }
    return { frames, files, sheet: sheetFile, sheetPng, pngs };
  } finally {
    await engine.close();
  }
}
